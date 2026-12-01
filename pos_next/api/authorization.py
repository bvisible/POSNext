# Copyright (c) 2026, BrainWise and contributors
# For license information, please see license.txt

"""Whitelisted endpoints for the POS authorization gate.

None of these decide anything. The authority is
:func:`pos_next.authorization.gate.enforce_document`, which runs on ``before_submit`` and
refuses an action whose grant is missing, expired or bound to something else. These
endpoints exist so the POS can ask *whether* approval is needed, *who* can give it, and
*mint a grant* once someone has proved their PIN.
"""

import json

import frappe
from frappe import _

# //// Neoffice — Frappe's rate_limit gave way to rate_limit_by_peer, imported below (maintenance#2296).
from frappe.utils import flt

from pos_next.authorization import gate, grants, log, policy, registry
from pos_next.authorization import pin as pin_store

# //// Neoffice — the limit counts the address nginx accepted, not the first entry of X-Forwarded-For
# //// (maintenance#2296)
from pos_next.rate_limits import rate_limit_by_peer

# //// Neoffice — the « Void Cash Movement » action of the till's drawer movements (ours); see request_grant.
from pos_next.authorization.actions.cash_movement import (
	ACTION_VOID_CASH_MOVEMENT,
)
from pos_next.authorization.actions.cash_movement import (
	resolve_void_context as resolve_void_cash_movement_context,
)
from pos_next.authorization.actions.pos_expense import ACTION_VOID_POS_EXPENSE, resolve_void_context

# //// Neoffice — the « Open a card outside its hours » action of the restaurant till (ours); see request_grant.
from pos_next.authorization.actions.card_hours import (
	ACTION_OPEN_CARD_OUTSIDE_HOURS,
	resolve_open_card_context,
)

# //// Neoffice — the « Write off an order » action of the restaurant's closing (ours); see request_grant.
from pos_next.authorization.actions.write_off_order import (
	ACTION_WRITE_OFF_ORDER,
	resolve_write_off_context,
)

# //// Neoffice — who sets the approvals of a till: the client's own administrator (the role Admin) beside System
# //// Manager. Upstream kept these endpoints to System Manager, which on our instances only Administrator holds, so
# //// no account of the client could read the readiness of its approval rules nor set or remove the PIN of a person
# //// of its team (bvisible/neoffice-maintenance#3283, decision of 01.12.2026). System Manager keeps its access.
APPROVAL_ADMIN_ROLES = ("System Manager", "Admin")


def _the_account(user: str) -> str:
	"""//// Neoffice — the account as the database names it: the PIN store finds an account whatever the case of its name, so
	a check made on the spelling sent (« administrator ») missed the account the PIN reached: the tester set Administrator's
	PIN that way (01.12.2026, maintenance#3283). An account that does not exist is refused."""
	name = frappe.db.get_value("User", user, "name") if user else None
	if not name:
		frappe.throw(_("User {0} does not exist").format(user), frappe.DoesNotExistError)
	return name


def _refuse_the_pin_of_a_system_manager(user: str) -> None:
	"""//// Neoffice — the client's administrator sets the PIN of the people of its company, never the PIN of an account
	that holds System Manager (on our instances Administrator alone): with it, the client would approve in that
	account's name. A System Manager may still set it (maintenance#3283)."""
	if "System Manager" in frappe.get_roles():
		return
	if user == "Administrator" or "System Manager" in frappe.get_roles(user):
		frappe.throw(
			_("Only a System Manager can set the PIN of a System Manager."),
			frappe.PermissionError,
		)


def _parse_context(context) -> dict:
	"""Normalise the context a client sends alongside an authorization request."""
	if isinstance(context, str):
		context = json.loads(context) if context else {}

	context = dict(context or {})

	context["amount"] = abs(flt(context.get("amount")))
	return context


@frappe.whitelist()
def get_authorization_policy(pos_profile: str | None = None) -> dict:
	# //// Neoffice — the till's own endpoint: only its users pass, a desk account with access to the POS
	# //// Profile when one is named (cash_entry.require_till_access). The bootstrap asks it for the
	# //// cashier's own open shift, so the till itself is never refused.
	from pos_next.api.cash_entry import require_till_access

	require_till_access(pos_profile, profile_optional=True)
	policy_map = {}
	for action in registry.all_actions():
		if gate.is_required(action.name, pos_profile):
			policy_map[action.name] = True

	return policy_map


@frappe.whitelist()
def get_authorizers(action: str, pos_profile: str | None = None, context=None) -> list[dict]:
	# //// Neoffice — the approvers' user ids and full names, for the till: only its users pass, a desk
	# //// account with access to the POS Profile the rule is resolved for (the context's wins, as below).
	from pos_next.api.cash_entry import require_till_access

	require_till_access(_parse_context(context).get("pos_profile", pos_profile), profile_optional=True)
	action_def = registry.get(action)
	if not action_def:
		return []

	context = _parse_context(context)
	context.setdefault("pos_profile", pos_profile)

	rule = policy.resolve_rule(action, context.get("pos_profile"))
	if not rule:
		return []

	candidates = policy.eligible_approvers(rule, context)

	if not rule.get("allow_self_approval"):
		candidates.discard(frappe.session.user)

	with_pin = pin_store.users_with_pin(candidates)
	if not with_pin:
		return []

	rows = frappe.get_all(
		"User",
		filters={"name": ("in", list(with_pin))},
		fields=["name as user", "full_name"],
		order_by="full_name asc",
	)
	return rows


@frappe.whitelist()
def get_authorization_readiness(action: str, pos_profile: str | None = None) -> dict:
	# //// Neoffice — the client's administrator too (APPROVAL_ADMIN_ROLES, maintenance#3283).
	frappe.only_for(APPROVAL_ADMIN_ROLES)

	rule = policy.resolve_rule(action, pos_profile)
	if not rule:
		return {"rule": None, "ready": [], "missing_pin": []}

	candidates = policy.eligible_approvers(rule, {"pos_profile": pos_profile})
	with_pin = pin_store.users_with_pin(candidates)

	return {
		"rule": rule.name,
		"ready": sorted(with_pin),
		"missing_pin": sorted(candidates - with_pin),
	}


RATE_LIMIT_PER_MINUTE = 20


@frappe.whitelist()
# //// Neoffice — by the address nginx accepted: a PIN is guessed here (maintenance#2296).
@rate_limit_by_peer(key="approver", limit=RATE_LIMIT_PER_MINUTE, seconds=60)
def request_grant(action: str, approver: str, pin: str, context=None) -> dict:

	# //// Neoffice — it tries an approver's PIN and logs the attempt. Its callers are the till's
	# //// authorization dialog and cancel_pos_expense, run by desk accounts, so a desk account is
	# //// required (cash_entry.require_system_user).
	from pos_next.api.cash_entry import require_system_user

	require_system_user()
	approver = (approver or "").strip()
	if not approver:
		return {"authorized": False, "message": _("Select an approver")}

	action_def = registry.get(action)
	if not action_def:
		return {"authorized": False, "message": _("Unknown authorization action")}

	context = _parse_context(context)
	if action == ACTION_VOID_POS_EXPENSE:
		# Profile and amount are derived from the Journal Entry/shift, never the client.
		context.update(resolve_void_context(context.get("journal_entry"), context))
	# //// Neoffice — the void of a till's drawer movement (ours, pos_next.api.cash_entry) binds the same way:
	# //// its till and amount are read from the movement and its shift, never taken from the client.
	elif action == ACTION_VOID_CASH_MOVEMENT:
		context.update(resolve_void_cash_movement_context(context.get("journal_entry"), context))
	# //// Neoffice — opening a card outside its hours (ours, pos_next.api.restaurant) binds the grant to the card
	# //// and to the till of the caller's open shift, read here and not taken from the client.
	elif action == ACTION_OPEN_CARD_OUTSIDE_HOURS:
		context.update(resolve_open_card_context(context.get("restaurant_card"), context))
	# //// Neoffice — writing off an order when the service closes (ours, pos_next.restaurant.settlement) binds the grant to the
	# //// order, to its total and to the till of the caller's open shift, read here and not taken from the client.
	elif action == ACTION_WRITE_OFF_ORDER:
		context.update(resolve_write_off_context(context.get("invoice"), context))
	pos_profile = context.get("pos_profile")

	rule = policy.resolve_rule(action, pos_profile)
	if not rule:
		return {"authorized": False, "message": _("No authorization rule applies to this action.")}

	def _deny(result: str, message: str) -> dict:
		log.record(
			action=action,
			approver=approver,
			result=result,
			pos_profile=pos_profile,
			reference=context.get("return_against"),
		)
		return {"authorized": False, "message": message}

	if pin_store.is_locked_out(approver):
		return _deny(
			log.RESULT_LOCKED_OUT,
			_("Too many failed attempts. Approval is locked for {0} minutes.").format(
				pin_store.lockout_seconds() // 60
			),
		)

	if not policy.is_approver(rule, approver, context):
		return _deny(
			log.RESULT_NOT_AUTHORIZED,
			_("This user is not permitted to approve this action."),
		)

	if not pin_store.has_pin(approver):
		return _deny(
			log.RESULT_NO_PIN,
			# //// Neoffice — the client's administrator sets it too (APPROVAL_ADMIN_ROLES, maintenance#3283).
			_("{0} has no authorization PIN yet. An administrator can set one on the User record.").format(
				approver
			),
		)

	if not pin_store.verify(approver, pin):
		locked = pin_store.register_failure(approver)
		if locked:
			return _deny(
				log.RESULT_LOCKED_OUT,
				_("Too many failed attempts. Approval is locked for {0} minutes.").format(
					pin_store.lockout_seconds() // 60
				),
			)
		return _deny(log.RESULT_INVALID_PIN, _("Incorrect PIN"))

	pin_store.clear_failures(approver)
	token = grants.issue(action, approver, action_def.binding(context))

	return {
		"authorized": True,
		"grant_token": token,
		"expires_in": grants.ttl_seconds(),
		"approved_by": approver,
	}


@frappe.whitelist()
def set_authorization_pin(user: str, new_pin: str, current_pin: str | None = None) -> dict:
	user = user or frappe.session.user
	pin_store.validate_format(new_pin)
	# //// Neoffice — one's own account, whatever the case it is written in (see _the_account)
	if str(user).lower() == str(frappe.session.user).lower():
		user = frappe.session.user

	if user == frappe.session.user:
		if pin_store.has_pin(user) and not pin_store.verify(user, current_pin):
			return {"success": False, "message": _("Current PIN is incorrect")}
	else:
		# Setting someone else's PIN is an admin action, same as clearing one —
		# generic User-write permission is far broader than the authority this grants.
		# //// Neoffice — the client's administrator too, never on a System Manager's account (maintenance#3283).
		frappe.only_for(APPROVAL_ADMIN_ROLES)
		user = _the_account(user)
		_refuse_the_pin_of_a_system_manager(user)

	pin_store.set_pin(user, new_pin)
	log.record(action="set_authorization_pin", approver=user, result=log.RESULT_PIN_SET)

	return {"success": True, "message": _("PIN updated")}


@frappe.whitelist()
def clear_authorization_pin(user: str) -> dict:
	"""Remove a user's PIN. System Manager or the client's administrator — this revokes their ability to approve."""
	# //// Neoffice — the client's administrator too, never on a System Manager's account (maintenance#3283).
	frappe.only_for(APPROVAL_ADMIN_ROLES)
	# //// Neoffice — the account as the database names it, before the check (see _the_account)
	user = _the_account(user)
	_refuse_the_pin_of_a_system_manager(user)

	pin_store.clear_pin(user)
	log.record(action="clear_authorization_pin", approver=user, result=log.RESULT_PIN_SET)

	return {"success": True}


@frappe.whitelist()
def has_authorization_pin(user: str | None = None) -> dict:
	# //// Neoffice — its caller is the desk's User form (public/js/user.js), so a desk account is
	# //// required (cash_entry.require_system_user).
	from pos_next.api.cash_entry import require_system_user

	require_system_user()
	user = user or frappe.session.user
	if user != frappe.session.user:
		frappe.has_permission("User", ptype="read", doc=user, throw=True)

	return {
		"has_pin": pin_store.has_pin(user),
		"pin_length": pin_store.pin_length(),
		"strict_pin_enforced": pin_store.strict_pin_enforced(),
	}
