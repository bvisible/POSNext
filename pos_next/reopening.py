# //// Neoffice — added file (no upstream equivalent). A day closed by mistake is opened again (asked on 2026-12-23). The cancellation of
# //// a closing already gave the session back; anybody with the cashier role could do it from the desk, whenever, without a word.
"""Reopening a day.

A till manager gives a closed session back to its person, with a reason, as long as nobody opened the till since: after that, two sessions
would hold the same drawer, and a mistake is corrected by a new sale or a return. The closing is cancelled and kept, with its count, its
entries are cancelled with it, and it says who reopened the day, when and why. The closing made next says which one it replaces.

The rule is asked by the closing itself (`POSClosingShift.before_cancel`), so that every way to cancel one follows it: the till, the desk
and the API.
"""

import frappe
from frappe import _
from frappe.utils import cstr, formatdate, get_datetime, get_fullname, now_datetime

OPENING = "POS Opening Shift"
CLOSING = "POS Closing Shift"

# Why a day is reopened, as the closing keeps it; the last one asks for a few words
OTHER = "Other"
REASONS = ("Closed too early", "Counted wrong", "A ticket to correct", OTHER)
NOTE_LENGTH = 280
# How many closings a till proposes to reopen: the sessions of one day
OFFERED = 10
# What a reopened closing keeps of its reopening
TRACE = ("reopened_on", "reopened_by", "reopened_reason", "reopened_note")


def _last_opening(pos_profile):
	"""When this till was opened for the last time."""
	return frappe.db.get_value(
		OPENING,
		{"pos_profile": pos_profile, "docstatus": 1},
		["user", "creation"],
		as_dict=True,
		order_by="creation desc",
	)


def refusal(closing):
	"""Why this closing stays closed, in words; None when the day can be reopened."""
	last = _last_opening(closing.pos_profile)
	if last and last.creation > closing.creation:
		return _(
			"{0} opened this till again on {1}: the day stays closed. Correct it with a new sale or a return."
		).format(get_fullname(last.user), frappe.utils.format_datetime(last.creation))
	other = frappe.db.get_value(
		OPENING,
		{
			"user": closing.user,
			"docstatus": 1,
			"status": "Open",
			"name": ["!=", closing.pos_opening_shift],
		},
		"pos_profile",
	)
	if other:
		return _("{0} has a session open at {1}: close it first.").format(get_fullname(closing.user), other)
	deposit = (
		frappe.db.get_value(CLOSING, closing.name, "custom_bank_deposit")
		if frappe.db.has_column(CLOSING, "custom_bank_deposit")
		else None
	)
	if deposit and frappe.db.get_value("Bank Deposits", deposit, "docstatus") == 1:
		return _("The takings of this closing are in the bank deposit {0}: cancel it first.").format(deposit)
	return None


def before_the_cancel(closing):
	"""Asked by every cancellation of a closing: a till manager, a day that can still be reopened, and a reason. The answer is the trace the
	closing keeps."""
	if frappe.flags.in_patch or frappe.flags.in_migrate:
		return
	_require_a_manager(closing)
	refused = refusal(closing)
	if refused:
		frappe.throw(refused, title=_("Reopen the day"))
	said = closing.flags.get("reopening") or frappe._dict()
	if said.reason not in REASONS or (said.reason == OTHER and not said.note):
		frappe.throw(_("Say why the day is reopened."), title=_("Reopen the day"))
	closing.reopened_on = now_datetime()
	closing.reopened_by = frappe.session.user
	closing.reopened_reason = said.reason
	closing.reopened_note = said.note


def _require_a_manager(closing):
	from pos_next.api.cash_entry import is_till_manager, require_till_access

	if not is_till_manager():
		frappe.throw(_("Only a till manager reopens a day."), frappe.PermissionError)
	require_till_access(closing.pos_profile)


def replaced_by(closing):
	"""The closing of the same session that was reopened last, which this one replaces; None for a day never reopened."""
	return frappe.db.get_value(
		CLOSING,
		{
			"pos_opening_shift": closing.pos_opening_shift,
			"docstatus": 2,
			"name": ["!=", closing.name or ""],
		},
		order_by="creation desc",
	)


def trace_of(name):
	"""What a reopened closing says of its reopening; None when it was not reopened."""
	row = name and frappe.db.get_value(
		CLOSING,
		name,
		["name", "creation", *TRACE],
		as_dict=True,
	)
	if not row or not row.reopened_on:
		return None
	why = _(row.reopened_reason or "")
	if why and row.reopened_note:
		why = _("{0}: {1}").format(why, row.reopened_note)
	return {
		"closing": row.name,
		# the hour the till says of a closed day (`_offered`), not the one its figures were read at
		"closed_on": cstr(row.creation),
		"reopened_on": cstr(row.reopened_on),
		"by": get_fullname(row.reopened_by),
		"why": why or row.reopened_note or "",
	}


def what_it_replaces(doc):
	"""« Replaces POSCS-00012, reopened on 23.12.2026 18:55 by Anna (Closed too early) », for the papers of a closing; "" for a first one."""
	replaced = trace_of(doc.get("replaces_closing"))
	if not replaced:
		return ""
	when = f"{formatdate(replaced['reopened_on'])} {get_datetime(replaced['reopened_on']):%H:%M}"
	return _("Replaces {0}, reopened on {1} by {2} ({3})").format(
		replaced["closing"], when, replaced["by"], replaced["why"]
	)


def _offered(row):
	"""What is said of a closing before it is reopened, and why it stays closed when it does."""
	return {
		"closing": row.name,
		"person": get_fullname(row.user),
		"mine": row.user == frappe.session.user,
		"closed_on": cstr(row.creation),
		"tickets": frappe.db.count("Sales Invoice Reference", {"parent": row.name, "parenttype": CLOSING}),
		"refused": refusal(row) or "",
	}


@frappe.whitelist()
def before_reopening(closing_shift: str):
	"""The same for the closing on screen in the desk; None for who does not reopen days, and for one that is not closed."""
	from pos_next.api.cash_entry import is_till_manager

	closing = frappe.get_doc(CLOSING, closing_shift)
	closing.check_permission("read")
	return _offered(closing) if closing.docstatus == 1 and is_till_manager() else None


@frappe.whitelist()
def get_the_closed_day(pos_profile: str):
	"""The closings of a till that can be reopened: those made since it was last opened, the last one first. Nothing for a cashier."""
	from pos_next.api.cash_entry import is_till_manager, require_till_user

	require_till_user(pos_profile)
	if not is_till_manager():
		return []
	filters = {"pos_profile": pos_profile, "docstatus": 1}
	last = _last_opening(pos_profile)
	if last:
		filters["creation"] = [">", last.creation]
	rows = frappe.get_all(
		CLOSING,
		filters=filters,
		fields=["name", "user", "pos_opening_shift", "pos_profile", "creation", "grand_total"],
		order_by="creation desc",
		limit=OFFERED,
	)
	return [_offered(row) for row in rows]


@frappe.whitelist(methods=["POST"])
def reopen_the_day(closing_shift: str, reason: str, note: str | None = None):
	"""Cancel a closing, with the reason, and give its session back to its person."""
	from pos_next.api.cash_entry import require_system_user

	require_system_user()
	if not frappe.db.exists(CLOSING, closing_shift):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	closing = frappe.get_doc(CLOSING, closing_shift)
	_require_a_manager(closing)
	if closing.docstatus != 1:
		frappe.throw(_("This closing is not one to reopen."), title=_("Reopen the day"))
	closing.flags.reopening = frappe._dict(reason=reason, note=cstr(note).strip()[:NOTE_LENGTH] or None)
	# A till manager works on the session of any person of the till (require_shift_access), whatever the desk lets them write
	closing.flags.ignore_permissions = True
	closing.cancel()
	return {
		"opening_shift": closing.pos_opening_shift,
		"person": get_fullname(closing.user),
		"mine": closing.user == frappe.session.user,
	}
