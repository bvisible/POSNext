# //// Neoffice — added file (no upstream equivalent).
"""Money another application takes or gives back at the counter: the shop's order collected in store, paid when its buyer comes for it.

One payment is written, on the shop's own order, and it names the open session in `posa_pos_opening_shift`: the closing counts it
(`pos_closing_shift.session_payments`), so the money is in the till's day and in the order at once, never in a second document. Its
`reference_no` stays the application's: it is how a refund finds the payment it gives back, and it may leave another day's drawer.

The application writes that payment. What belongs to the till is said here:

- `open_sessions` : which sessions the person may put money in, and which modes of payment their till takes.
- `take_session` : called in the payment's own transaction, it locks the session as a drawer movement does (`cash_entry._lock_shift`): a
  closing being saved waits for the payment, or the payment finds the session closed. It gives back the field to write.
- `own_till` : for an application that collects on its own screen, in the till of whoever collects (31.12.2026, the garage's invoices): his
  open session, or the tills he should open first, asked before any money is taken.
- `count_if_still_open` : the same field for money that is already there, a card its provider accepted minutes later. It refuses nothing.
- `session_opened_by` : the session a person had open that day, for cash noted by one person and written by another.
- `payments_of` : what the closing counts.
- `refuse_a_payment_not_counted` : a payment written while the closing's window was open is not in the cash that window asks to count.
"""

import frappe
from frappe import _
from frappe.utils import add_days, flt, get_fullname, now

SESSION_FIELD = "posa_pos_opening_shift"
OPEN = {"docstatus": 1, "status": "Open", "pos_closing_shift": ["is", "not set"]}
FIELDS = ["name", "pos_profile", "user", "company", "period_start_date"]


def open_sessions(company: str, currency: str | None = None) -> dict:
	"""{"sessions": those the caller may put money in, his own first then the latest opened; "others": how many more are open in
	this company, which are not his to use}. With a `currency`, the tills that count in it alone."""
	from pos_next.api.cash_entry import of_the_bound_companies

	if not _has_the_field():
		return {"sessions": [], "others": 0}
	rows = frappe.get_all(
		"POS Opening Shift",
		filters={**OPEN, "company": company},
		fields=FIELDS,
		order_by="period_start_date desc",
	)
	if currency:
		rows = [row for row in rows if _currency_of(row.pos_profile) == currency]
	usable = [row for row in of_the_bound_companies(rows) if _may_work_on(row)]
	usable.sort(key=lambda row: row.user != frappe.session.user)
	return {"sessions": [_describe(row) for row in usable], "others": len(rows) - len(usable)}


def own_till(company: str, currency: str | None = None) -> dict:
	"""{"session": the caller's own open session of this company, as `open_sessions` describes it, or None; "tills": the tills in use he is
	registered at}. Registered and no session: his till has to be opened before he collects. Neither: there is no till behind him, and the
	money is not a till's. Somebody else's session is never his, even for a till manager: a closing counts under one person's name."""
	if not _has_the_field():
		return {"session": None, "tills": []}
	mine = [session for session in open_sessions(company, currency)["sessions"] if session["is_mine"]]
	registered = frappe.get_all(
		"POS Profile User", filters={"user": frappe.session.user, "parenttype": "POS Profile"}, pluck="parent"
	)
	in_use = {"name": ["in", registered or [""]], "company": company, "disabled": 0}
	if currency:
		in_use["currency"] = currency
	return {
		"session": mine[0] if mine else None,
		"tills": frappe.get_all("POS Profile", filters=in_use, pluck="name", order_by="name"),
	}


def take_session(session: str, company: str, mode_of_payment: str, currency: str | None = None) -> dict:
	"""What to write on the payment so that this session counts it, the session locked until the payment is committed. Refused when it was closed meanwhile, when it is another
	company's or another currency's, when the person may not work on it, or when its till does not take this mode of payment."""
	from pos_next.api.cash_entry import _lock_shift, _shift_is_open, require_bound_company
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import require_shift_access

	opening = frappe._dict(require_shift_access(session), name=session)
	require_bound_company(opening.company)
	if opening.company != company or (currency and _currency_of(opening.pos_profile) != currency):
		frappe.throw(_("The till {0} does not count the money of this order.").format(opening.pos_profile))
	if not _shift_is_open(_lock_shift(opening)):
		frappe.throw(
			_(
				"The till {0} was closed meanwhile. Open the window again to choose where this money goes."
			).format(opening.pos_profile),
			title=_("Till Closed Meanwhile"),
		)
	if mode_of_payment not in [mode["name"] for mode in _modes_of(opening.pos_profile)]:
		frappe.throw(_("The till {0} does not take {1}.").format(opening.pos_profile, _(mode_of_payment)))
	money_moved(session)
	return {SESSION_FIELD: session}


def count_if_still_open(session: str, company: str, mode_of_payment: str) -> dict:
	"""What to write on a payment whose money is already there: the session counts it if it is still open, at a till of this company that takes
	this mode; otherwise nothing, and the payment is booked without a till. It never refuses, and asks no right of the caller: a card is booked
	by its provider's answer, which comes in nobody's name; who may use the session was asked when the payment was started (`own_till`)."""
	from pos_next.api.cash_entry import _lock_shift, _shift_is_open

	opening = _has_the_field() and frappe.db.get_value(
		"POS Opening Shift", session, ["name", "company", "pos_profile"], as_dict=True
	)
	if not opening or opening.company != company:
		return {}
	if mode_of_payment not in [mode["name"] for mode in _modes_of(opening.pos_profile)]:
		return {}
	if not _shift_is_open(_lock_shift(opening)):
		return {}
	money_moved(session)
	return {SESSION_FIELD: session}


def session_opened_by(user: str, company: str, on: str) -> str | None:
	"""The session still open that this person opened that day or before: the drawer the cash went in."""
	return frappe.db.get_value(
		"POS Opening Shift",
		{**OPEN, "user": user, "company": company, "period_start_date": ["<", add_days(on, 1)]},
		"name",
		order_by="period_start_date desc",
	)


def money_moved(session: str) -> None:
	"""Says on the session, locked by the caller, that its money has moved. Read back by `refuse_a_payment_not_counted`: a closing that
	began before this request was committed does not see it otherwise. An expense says it too (`api/expenses.py`, 26.12.2026)."""
	frappe.db.set_value("POS Opening Shift", session, "modified", now(), update_modified=False)


def payments_of(session: str, fields: list[str]) -> list:
	"""The payments another application wrote on this session. What was given back leaves the drawer: below zero."""
	if not _has_the_field():
		return []
	rows = frappe.get_all(
		"Payment Entry",
		filters={"docstatus": 1, SESSION_FIELD: session, "payment_type": ["in", ["Receive", "Pay"]]},
		fields=[*fields, "payment_type"],
	)
	for row in rows:
		if row.pop("payment_type", None) == "Pay":
			row.paid_amount = -flt(row.paid_amount)
			row.base_paid_amount = -flt(row.base_paid_amount)
	return rows


def _has_the_field() -> bool:
	"""It comes with the fixture: between a pull and the migrate that creates it, a till closes as it did before."""
	return frappe.db.has_column("Payment Entry", SESSION_FIELD)


def refuse_a_payment_not_counted(session: str, figured: list | None, locked_state, listed=()) -> None:
	"""Refuses a closing whose expected amounts miss a payment, or count one cancelled since. Read once the closing holds the
	session's row (`locked_state`, a locking read):

	- `figured`: the payments the till's closing window listed when it opened. None for a closing made at the desk, whose form lists them on the
	  closing itself (`listed`): one another application wrote and that it misses was recorded while the form was open;
	- a payment committed after this request began is not in its snapshot, but `money_moved` marked the session: it may be an expense as well.
	"""
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import session_payments

	written = {row.name for row in session_payments(session)}
	stamp = frappe.db.get_value("POS Opening Shift", session, "modified")
	if figured is not None:
		is_counted = written == set(figured)
	else:
		is_counted = {row.name for row in payments_of(session, ["name"])} <= set(listed) <= written
	if not is_counted:
		refuse_the_figures()
	if stamp != locked_state.modified:
		refuse_the_figures(
			_(
				"A payment or an expense was recorded or cancelled while this shift was being closed. Open the closing again: it will count it."
			)
		)


def refuse_a_payment_cancelled_since(figured: list) -> None:
	"""The same for a payment cancelled since the closing's window opened, said before the closing is saved: Frappe refuses the link to
	a cancelled document first, in words no cashier can act on."""
	if frappe.db.exists("Payment Entry", {"name": ["in", figured or [""]], "docstatus": 2}):
		refuse_the_figures()


def refuse_the_figures(why: str | None = None):
	"""As for a drawer movement: the till's closing window knows this refusal, reads its figures again and keeps what was counted."""
	from pos_next.cash_movement import CashMovementsChanged

	frappe.throw(
		why
		or _(
			"A payment was recorded or cancelled while this shift was being closed. Open the closing again: it will count it."
		),
		exc=CashMovementsChanged,
		title=_("The Figures Have Changed") if why else _("Payment Recorded Meanwhile"),
	)


def _may_work_on(row) -> bool:
	"""`require_shift_access`, said without refusing (the company is asked before, `of_the_bound_companies`): a cashier her own
	session, a till manager anybody's, at a till they may use."""
	from pos_next.api.cash_entry import is_desk_account, is_till_manager, user_permissions_leave_till
	from pos_next.api.partial_payments import _has_pos_profile_access

	if not is_desk_account():
		return False
	manager = is_till_manager()
	if manager and user_permissions_leave_till(row.pos_profile):
		return True
	return (manager or row.user == frappe.session.user) and bool(_has_pos_profile_access(row.pos_profile))


def _describe(row) -> dict:
	return {
		"name": row.name,
		"till": row.pos_profile,
		"cashier": get_fullname(row.user),
		"is_mine": row.user == frappe.session.user,
		"opened_at": str(row.period_start_date),
		"modes": _modes_of(row.pos_profile),
	}


def _currency_of(pos_profile: str) -> str | None:
	return frappe.get_cached_value("POS Profile", pos_profile, "currency")


def _modes_of(pos_profile: str) -> list[dict]:
	"""What the till takes, in its own order, `is_cash` on the drawer of the company's money. Left out: a wallet, which is the
	customer's own balance, and a drawer in another currency, whose notes this payment does not count."""
	from pos_next.api.ticket_correction import _wallet_modes
	from pos_next.currency_drawers import accepted
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import _get_cash_mode_of_payment

	left_out = _wallet_modes() | set(accepted(pos_profile))
	names = [
		name
		for name in dict.fromkeys(
			frappe.get_all(
				"POS Payment Method",
				filters={"parent": pos_profile, "parenttype": "POS Profile"},
				pluck="mode_of_payment",
				order_by="idx",
			)
		)
		if name not in left_out
	]
	types = dict(
		frappe.get_all(
			"Mode of Payment",
			filters={"name": ["in", names or [""]], "enabled": 1},
			fields=["name", "type"],
			as_list=True,
		)
	)
	cash = _get_cash_mode_of_payment(pos_profile)
	return [
		{"name": name, "type": types[name], "is_cash": name == cash}
		for name in names
		if name in types and (types[name] != "Cash" or name == cash)
	]
