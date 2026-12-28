# //// Neoffice — added file (no upstream equivalent). A waiter signs in on a phone or a tablet by scanning a code shown at the till, with no
# //// password typed (product owner, 28.12.2026: the till is installed as an app, whose camera reads the code). The token is the tablets'
# //// (pos_next.restaurant.devices): random, kept as its hash, valid five minutes, spent once. This module holds what is a person's: who a
# //// code may be made for, the sign-in as that person, and the sign-out of a phone that is lost.
"""The waiters of a restaurant: who a one-time code may sign in, the session it opens, and how it is ended from the till.

A tablet of the kitchen has an account of its own, made here, that opens its screen and nothing else. A waiter is a PERSON: the code signs
him in with his own account, as his password does. So the code is made for a waiter, and for nobody else (`why_not`):

* he is on the list of a till in use of this restaurant, and holds the cashier's role: an account that opens the till already;
* he manages neither the restaurant nor the till: whoever does keeps his password;
* his account asks for no second code when he signs in: a code from the till would step over it;
* his account opens no more than the account of whoever makes the code. A manager who may write that account could set its password
  anyway; any other maker holds every role of the desk the person holds. Without this, a manager of the dining room would open the
  accounting of a colleague who also waits on tables.

All of it is asked when the code is made, and again when it is scanned (the maker's account must still be on by then). The session is an
ordinary one: the hours, the addresses and the other apps' hooks of a sign-in apply, the till keeps it as long as its settings say
(pos_next.api.session.keep_signed_in), and the person signs out as usual. The Activity Log names who made the code.
"""

import frappe
from frappe import _, sessions
from frappe.utils import get_datetime, get_fullname

from pos_next.restaurant import devices
from pos_next.restaurant.door import RESTAURANT_DOOR, restaurants_of_the_restaurant_tills
from pos_next.restaurant.permissions import CASHIER_ROLE, KITCHEN_ROLE, MANAGER_ROLES, TILL_MANAGER_ROLE

# What a code made for a person says in the place of a tablet's screen: the till itself
TILL = "Till"
# Where the browser goes once it is signed in: the till, by the restaurant's door
TILL_ADDRESS = f"/pos?mode={RESTAURANT_DOOR}"
MANAGING_ROLES = frozenset({*MANAGER_ROLES, TILL_MANAGER_ROLE})
# Roles that open only the person's own file: they never make one account more than another
OWN_FILE_ROLES = frozenset({"Employee", "Employee Self Service"})
# What an account a code is refused for is told, by the reason `why_not` gives (each names the person)
NOT_LISTED, DISABLED, MANAGER, NO_ROLE, SECOND_CODE, MORE_RIGHTS = (
	"not_listed",
	"disabled",
	"manager",
	"no_role",
	"second_code",
	"more_rights",
)
# Whose sessions the till neither tells nor ends, for whoever asks
NONE_OF_THEIR_BUSINESS = frozenset({NOT_LISTED, MANAGER, MORE_RIGHTS})


def tills_of(restaurant: str) -> list[str]:
	"""The tills in use of a restaurant: its POS Profiles that are on and work as its restaurant tills."""
	profiles = frappe.get_all("POS Profile", filters={"disabled": 0}, pluck="name")
	return [name for name, of in restaurants_of_the_restaurant_tills(profiles).items() if of == restaurant]


def people_of(restaurant: str) -> list[str]:
	"""Everybody the tills of a restaurant list, each once."""
	tills = tills_of(restaurant)
	if not tills:
		return []
	listed = frappe.get_all(
		"POS Profile User",
		filters={"parenttype": "POS Profile", "parent": ["in", tills]},
		pluck="user",
		order_by="idx asc",
	)
	return [user for user in dict.fromkeys(listed) if user]


def _rights_beyond(user: str, maker: str) -> list[str]:
	"""The roles of the desk `user` holds and `maker` does not, when the maker may not write that account either."""
	if frappe.has_permission("User", "write", doc=user, user=maker):
		return []
	leave_out = {CASHIER_ROLE, KITCHEN_ROLE, *OWN_FILE_ROLES, *frappe.get_roles(maker)}
	return sorted(set(devices.desk_roles(user)) - leave_out)


def why_not(user: str, maker: str, restaurant: str) -> str | None:
	"""Why no code may be made for `user` by `maker` (one of the reasons above), or None when one may."""
	from frappe.twofactor import should_run_2fa

	if user in frappe.STANDARD_USERS or devices.minted_here(user) or user not in people_of(restaurant):
		return NOT_LISTED
	account = frappe.db.get_value("User", user, ["enabled", "user_type"], as_dict=True)
	if not account:
		return NOT_LISTED
	if not account.enabled:
		return DISABLED
	roles = set(frappe.get_roles(user))
	if roles & MANAGING_ROLES:
		return MANAGER
	if account.user_type != "System User" or CASHIER_ROLE not in roles:
		return NO_ROLE
	if should_run_2fa(user):
		return SECOND_CODE
	if _rights_beyond(user, maker):
		return MORE_RIGHTS
	return None


def refuse(reason: str, user: str, maker: str) -> None:
	"""Say in words why no code is made for a person, and what he does instead."""
	name = get_fullname(user) or user
	if reason == NOT_LISTED:
		message = _("{0} is not on the list of this restaurant's tills.").format(name)
	elif reason == DISABLED:
		message = _("The account of {0} is switched off.").format(name)
	elif reason == MANAGER:
		message = _("{0} manages the restaurant or the till: sign in with the password.").format(name)
	elif reason == NO_ROLE:
		message = _("{0} cannot open the till: the cashier role is missing.").format(name)
	elif reason == SECOND_CODE:
		message = _("{0} signs in with a password and a second code: a code from the till cannot replace them.").format(
			name
		)
	else:
		message = _("{0} has rights that you do not have ({1}): sign in with the password.").format(
			name, ", ".join(_(role) for role in _rights_beyond(user, maker))
		)
	frappe.throw(message)


def _is_over(row: frappe._dict) -> bool:
	"""Whether a session is past its life, though its row waits for the nightly sweep."""
	# The Neoffice Frappe lets a session carry its own life; a stock one knows the site's alone
	judge = getattr(sessions, "has_session_expired", None)
	if judge:
		return bool(judge(row.lastupdate, row.sessiondata))
	return get_datetime(row.lastupdate) < get_datetime(sessions.get_expired_threshold())


def open_sessions(users: list[str]) -> dict[str, frappe._dict]:
	"""{user: {sessions, last_seen}} of the people who are signed in somewhere now."""
	if not users:
		return {}
	found = {}
	for row in frappe.db.sql(
		"select user, lastupdate, sessiondata from `tabSessions` where user in %(users)s",
		{"users": tuple(users)},
		as_dict=True,
	):
		if _is_over(row):
			continue
		of_the_user = found.setdefault(row.user, frappe._dict(sessions=0, last_seen=None))
		of_the_user.sessions += 1
		of_the_user.last_seen = max(filter(None, (of_the_user.last_seen, row.lastupdate)), default=None)
	return found


def codes_used(restaurant: str) -> dict:
	"""{user: when he last signed in by a code of this restaurant}. A code is forgotten a day after it expired (devices.forget_old_tokens)."""
	used = frappe.get_all(
		devices.PAIRING,
		filters={"restaurant": restaurant, "screen": TILL, "used_at": ["is", "set"]},
		fields=["staff_user", "used_at"],
		order_by="used_at asc",
	)
	return {row.staff_user: row.used_at for row in used}


def staff_of(restaurant: str, maker: str) -> list[dict]:
	"""The people the restaurant's tills list: whether `maker` may make a code for each (else why not) and, for a waiter, on how many
	devices he is signed in, when he was last seen, and when he last used a code: the till that shows him one waits for that. What a
	manager has open is not told, nor what somebody with more rights than `maker` has."""
	people = people_of(restaurant)
	reasons = {user: why_not(user, maker, restaurant) for user in people}
	seen = open_sessions([user for user in people if reasons[user] not in NONE_OF_THEIR_BUSINESS])
	used = codes_used(restaurant)
	staff = []
	for user in people:
		if reasons[user] == NOT_LISTED:
			continue
		now = seen.get(user) or frappe._dict(sessions=0, last_seen=None)
		staff.append(
			{
				"user": user,
				"full_name": get_fullname(user) or user,
				"code": reasons[user] is None,
				"why": reasons[user],
				"sessions": now.sessions,
				"last_seen": now.last_seen,
				"code_used_at": used.get(user),
			}
		)
	return sorted(staff, key=lambda row: row["full_name"].casefold())


def sign_in(user: str) -> None:
	"""Open the person's own session in the browser that scanned the code: the cookie of a normal sign-in.

	No audit user is named: the till never keeps a session minted in somebody's name (keep_signed_in), and this one is the person's.
	The session the browser came with is ended once the new one is open: nobody could reach it any more. The session's id stays in its
	HttpOnly cookie: the fork's login answers it in the body too (for the mobile application), which is taken out here.
	"""
	from frappe.sessions import delete_session

	earlier = frappe.session.sid if frappe.session.user != "Guest" else None
	frappe.local.login_manager.login_as(user)
	if earlier and earlier != frappe.session.sid:
		delete_session(earlier, reason=_("Signed in again by a code of the till"))
	for key in ("sid", "user_id", "full_name", "user_image", "home_page", "redirect_to"):
		frappe.local.response.pop(key, None)


def undo_sign_in(pairing: frappe._dict) -> None:
	"""A sign-in another app refused once the session was made: the session is ended and the code is the till's again until it expires.
	Committed: the session's start committed the spend already."""
	from frappe.sessions import delete_session

	session_obj = getattr(frappe.local, "session_obj", None)
	sid = getattr(session_obj, "sid", None)
	if sid and sid != "Guest" and getattr(session_obj, "user", None) == pairing.staff_user:
		delete_session(sid, user=pairing.staff_user, reason=_("Sign-in by a code refused"))
	# Nothing more of this request runs as the person
	frappe.set_user("Guest")
	frappe.db.set_value(devices.PAIRING, pairing.name, "used_at", None, update_modified=False)
	frappe.db.commit()


def log_sign_in(user: str, maker: str) -> None:
	"""The Activity Log says who signed in by a code, and who made it."""
	frappe.get_doc(
		{
			"doctype": "Activity Log",
			"user": user,
			"operation": "Login",
			"status": "Success",
			"subject": _("{0} signed in on a device with a code made by {1}").format(
				get_fullname(user), get_fullname(maker)
			),
			"link_doctype": "User",
			"link_name": maker,
		}
	).insert(ignore_permissions=True, ignore_links=True)


def open_the_till(pairing: frappe._dict) -> dict:
	"""Sign in the person a spent code was made for, and say where the till is. The rules are asked again, for the maker as he is now."""
	user, maker = pairing.staff_user, pairing.owner
	if not frappe.db.get_value("User", maker, "enabled") or why_not(user, maker, pairing.restaurant):
		devices.refuse_token()
	try:
		sign_in(user)
	except Exception:
		undo_sign_in(pairing)
		raise
	log_sign_in(user, maker)
	return {"redirect": TILL_ADDRESS, "user": user, "full_name": get_fullname(user)}


def sign_out_everywhere(user: str, by: str) -> int:
	"""End every session a person has open, on every device, and the tokens of his mobile application; the number of sessions ended."""
	frappe.db.delete("OAuth Bearer Token", {"user": user})
	return devices.end_sessions(user, _("Disconnected by {0}").format(get_fullname(by)))
