# //// Neoffice — added file (no upstream equivalent). The correction of a ticket (14.12.2026): a card terminal that is not wired to the till
# //// takes its amount from the person, who then chose the wrong mode of payment in the till; the X ticket shows the difference and the list of
# //// the tickets finds the sale. The correction is the accounting one, not an edit: the sale is cancelled and sold again, identical, in the
# //// same session at the same time, with the right modes, and both tickets keep who did it and why.
"""Cancel a ticket and sell it again with the right modes of payment.

A till manager corrects a ticket, whoever sold it, and nobody else (asked on 27.12.2026: the cashier asks the manager; from 20.12 the cashier
of the session could): the correction moves money from one mode to another, and the person who counts a drawer must not be the one who can
make it match. Only a ticket of a session still open (the closing of a closed session has been counted), and only what nothing outside the
till knows about. Who did it and why stay on both tickets. A sale paid through a payment provider (a card or TWINT payment that the provider debited) is never
corrected here: cancelling it would leave the customer debited with no ticket, so it goes back as a return, which refunds the customer
through the provider, and is sold again. The same goes for what a cancel and a new submit would not give back as it was: a coupon, a gift
card, loyalty points (redeemed, or turned into wallet balance), a customer balance, a tip already handed out, a sale not paid in full, a
table another order now sits at, stock taken from several batches on one line or through a bundle of items.

The sale made again is copied **before** the cancel: ERPNext forgets a line's batch when it cancels.

One rule decides it, ``_refusals``: the list of the tickets asks it for every ticket to show the button or its reason, the invoice history
for the page it shows (``corrections_of_the_history``), the ticket's form in the desk for itself (``before_correcting``), and the correction
asks it again for the one ticket before it touches anything.
"""

import json

import frappe
from frappe import _
from frappe.utils import cint, cstr, flt

from pos_next.authorization.gate import SOLD_AGAIN_FLAG
from pos_next.currency_drawers import accepted
from pos_next.paid_online import guest_settled_references, is_paid_online

# What a cancel and a new submit do not give back as they were: the sale carries them.
_CARRIED = (
	"coupon_code",
	"posa_coupon_code",
	"posa_gift_card_amount_used",
	"redeem_loyalty_points",
	"loyalty_amount",
)
REASON_LIMIT = 140


def _refusal_texts() -> dict[str, str]:
	return {
		"closed": _(
			"The session of this ticket is closed: only the tickets of an open session can be corrected."
		),
		"cancelled": _("This ticket is cancelled: it cannot be corrected."),
		"return": _("This ticket is a return: a return is not corrected."),
		"returned": _("A return was made against this ticket: it cannot be corrected."),
		"provider": _(
			"This ticket was paid through a payment provider: refund it with a return, then sell it again."
		),
		"special": _(
			"This ticket used a coupon, a gift card, loyalty points or a customer balance: it cannot be corrected."
		),
		"unpaid": _("This ticket is not paid in full."),
		"stock": _(
			"The batches or serial numbers of this ticket cannot be sold again as they were: refund it with a return, then sell it again."
		),
		"tips": _("A tip of this ticket was already handed out."),
		"currency": _(
			"This ticket was paid in another currency: refund it with a return, then sell it again."
		),
		"table": _("Another order is open at the table of this ticket."),
	}


def _provider_modes(pos_profile) -> set[str]:
	"""The modes of payment the till sends through a payment provider: an enabled mapping of the till (a card terminal wired to it, TWINT)."""
	return set(
		frappe.get_all(
			"POS Payment Driver Mapping",
			filters={"pos_profile": pos_profile, "enabled": 1},
			pluck="mode_of_payment",
		)
	)


def _wallet_modes() -> set[str]:
	if not frappe.db.has_column("Mode of Payment", "is_wallet_payment"):
		return set()
	return set(frappe.get_all("Mode of Payment", filters={"is_wallet_payment": 1}, pluck="name"))


def ordinary_modes(pos_profile) -> list[str]:
	"""The modes of the till that money can be moved to: enabled, neither a provider's nor a wallet, in the order the till shows them."""
	# //// Neoffice — nor a drawer in another currency: a correction does not say how many notes went in or out (asked on 2026-12-21)
	kept = _provider_modes(pos_profile) | _wallet_modes() | set(accepted(pos_profile))
	rows = frappe.get_all(
		"POS Payment Method",
		filters={"parent": pos_profile, "parenttype": "POS Profile"},
		fields=["mode_of_payment"],
		order_by="idx",
		limit_page_length=0,
	)
	modes = [row.mode_of_payment for row in rows if row.mode_of_payment not in kept]
	enabled = (
		set(frappe.get_all("Mode of Payment", filters={"name": ["in", modes], "enabled": 1}, pluck="name"))
		if modes
		else set()
	)
	return [mode for mode in dict.fromkeys(modes) if mode in enabled]


def _invoices_with_an_intent(names) -> set[str]:
	"""The sales a payment of the payments app is attached to."""
	if not names or not frappe.db.table_exists("Payment Intent"):
		return set()
	return set(
		frappe.get_all(
			"Payment Intent",
			filters={"reference_doctype": "Sales Invoice", "reference_name": ["in", names]},
			pluck="reference_name",
		)
	)


def _points_turned_into_balance(names) -> set[str]:
	"""The sales whose loyalty points went to the customer's wallet when they were submitted (wallet.process_loyalty_to_wallet):
	cancelling does not take the credit back, and Frappe refuses the cancel while the credit points to the sale."""
	return set(
		frappe.get_all(
			"Wallet Transaction",
			filters={"reference_doctype": "Sales Invoice", "reference_name": ["in", names], "docstatus": 1},
			pluck="reference_name",
		)
	)


def _stock_that_cannot_be_taken_again(names) -> set[str]:
	"""The sales whose stock the correction cannot take again as it was: a line taken from several batches (a line states one), and
	the parts of a bundle of items, which are made again from the bundle without the numbers they were taken with."""
	bundles = {
		row.serial_and_batch_bundle: row.parent
		for row in frappe.get_all(
			"Sales Invoice Item",
			filters={
				"parenttype": "Sales Invoice",
				"parent": ["in", names],
				"serial_and_batch_bundle": ["is", "set"],
			},
			fields=["parent", "serial_and_batch_bundle"],
			limit_page_length=0,
		)
	}
	batches: dict[str, set] = {}
	if bundles:
		for entry in frappe.get_all(
			"Serial and Batch Entry",
			filters={"parent": ["in", list(bundles)], "batch_no": ["is", "set"]},
			fields=["parent", "batch_no"],
			limit_page_length=0,
		):
			batches.setdefault(entry.parent, set()).add(entry.batch_no)
	found = {bundles[bundle] for bundle, numbers in batches.items() if len(numbers) > 1}
	parts = frappe.get_all(
		"Packed Item",
		filters={"parenttype": "Sales Invoice", "parent": ["in", names]},
		fields=["parent", "batch_no", "serial_no", "serial_and_batch_bundle"],
		limit_page_length=0,
	)
	return found | {
		row.parent for row in parts if row.batch_no or row.serial_no or row.serial_and_batch_bundle
	}


def _numbers_taken(invoice) -> dict[int, tuple]:
	"""{line number: (serial numbers, batch)} of the lines that took their stock through a bundle: read before the cancel, which
	cancels the bundle."""
	taken = {}
	for row in invoice.items:
		if not row.get("serial_and_batch_bundle"):
			continue
		entries = frappe.get_all(
			"Serial and Batch Entry",
			filters={"parent": row.serial_and_batch_bundle},
			fields=["serial_no", "batch_no"],
			order_by="idx",
			limit_page_length=0,
		)
		serials = "\n".join(entry.serial_no for entry in entries if entry.serial_no) or None
		taken[row.idx] = (serials, next((entry.batch_no for entry in entries if entry.batch_no), None))
	return taken


def _refusals(pos_profile, names, open_shifts) -> dict[str, str]:
	"""{ticket: the reason it cannot be corrected} for the tickets among ``names`` that cannot; a ticket that can is not in the answer.

	``open_shifts`` are the sessions still open: a ticket of another session is of a closed one."""
	if not names:
		return {}
	texts = _refusal_texts()
	columns = [column for column in _CARRIED if frappe.db.has_column("Sales Invoice", column)]
	if frappe.db.has_column("Sales Invoice", "restaurant_table"):
		columns.append("restaurant_table")
	invoices = frappe.get_all(
		"Sales Invoice",
		filters={"name": ["in", names]},
		fields=["name", "docstatus", "is_return", "outstanding_amount", "posa_pos_opening_shift", *columns],
		limit_page_length=0,
	)
	payments: dict[str, list] = {}
	for row in frappe.get_all(
		"Sales Invoice Payment",
		filters={"parenttype": "Sales Invoice", "parent": ["in", names]},
		fields=["parent", "mode_of_payment", "amount", "reference_no"],
		limit_page_length=0,
	):
		payments.setdefault(row.parent, []).append(row)

	returned = set(
		frappe.get_all(
			"Sales Invoice",
			filters={"return_against": ["in", names], "docstatus": 1},
			pluck="return_against",
		)
	)
	provider_modes = _provider_modes(pos_profile)
	wallet_modes = _wallet_modes()
	# //// Neoffice — see « currency » below
	other_currencies = set(accepted(pos_profile))
	intents = _invoices_with_an_intent(names)
	settled = guest_settled_references(names)
	# A gift card sold on the ticket: it would be sold a second time
	issued = set()
	if frappe.db.has_column("Coupon Code", "source_invoice"):
		issued = set(
			frappe.get_all("Coupon Code", filters={"source_invoice": ["in", names]}, pluck="source_invoice")
		)
	settled_apart = set(
		frappe.get_all(
			"Payment Ledger Entry",
			filters={
				"against_voucher_type": "Sales Invoice",
				"against_voucher_no": ["in", names],
				"voucher_no": ["not in", names],
				"delinked": 0,
			},
			pluck="against_voucher_no",
		)
	)
	credited = _points_turned_into_balance(names)
	unrepeatable = _stock_that_cannot_be_taken_again(names)
	handed_out = set(
		frappe.get_all(
			"Restaurant Tip",
			filters={"sales_invoice": ["in", names], "status": "Distributed"},
			pluck="sales_invoice",
		)
	)

	refused: dict[str, str] = {}
	for invoice in invoices:
		rows = payments.get(invoice.name, [])
		modes = {row.mode_of_payment for row in rows}
		reason = None
		if invoice.docstatus == 2:
			# Cancelled by a correction made a moment ago (a stale window) or by hand: not the session that is closed
			reason = "cancelled"
		elif invoice.docstatus == 0:
			reason = "unpaid"
		elif invoice.posa_pos_opening_shift not in open_shifts:
			reason = "closed"
		elif cint(invoice.is_return):
			reason = "return"
		elif invoice.name in returned:
			reason = "returned"
		elif (
			modes & provider_modes
			or invoice.name in intents
			or any(is_paid_online(row, settled.get(invoice.name)) for row in rows)
		):
			reason = "provider"
		# //// Neoffice — paid in another currency: its notes are in their drawer and its change left the other one (asked on 2026-12-21)
		elif modes & other_currencies:
			reason = "currency"
		elif (
			modes & wallet_modes
			or invoice.name in issued
			or invoice.name in settled_apart
			or invoice.name in credited
			or any(invoice.get(column) for column in _CARRIED if column in invoice)
		):
			reason = "special"
		elif invoice.name in unrepeatable:
			reason = "stock"
		elif flt(invoice.outstanding_amount):
			reason = "unpaid"
		elif invoice.name in handed_out:
			reason = "tips"
		elif invoice.get("restaurant_table") and frappe.db.exists(
			"Sales Invoice",
			{"restaurant_table": invoice.restaurant_table, "docstatus": 0, "name": ["!=", invoice.name]},
		):
			reason = "table"
		if reason:
			refused[invoice.name] = texts[reason]
	return refused


def refusals_for_the_list(pos_profile, names, open_shifts) -> dict[str, str]:
	"""What the list of the tickets shows next to each ticket: the same rule the correction applies."""
	return _refusals(pos_profile, names, set(open_shifts))


# The invoice history asks for the page it shows: never more names than a page of `get_invoices` holds
HISTORY_PAGE = 100


def _page_of_names(invoices) -> list[str]:
	"""The tickets asked for: a list of names, or its JSON text."""
	if isinstance(invoices, str):
		try:
			invoices = json.loads(invoices)
		except ValueError:
			invoices = None
	if (
		not isinstance(invoices, list)
		or len(invoices) > HISTORY_PAGE
		or not all(isinstance(name, str) for name in invoices)
	):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	return list(dict.fromkeys(invoices))


@frappe.whitelist()
def corrections_of_the_history(pos_profile: str, invoices: list | str):
	"""Which tickets of a page of the invoice history can be corrected, and why not the others: a till manager's question (asked on 27.12.2026).

	The mistake seen right after the sale is corrected from the history, without waiting for the closing. The rule is the correction's own
	(``_refusals``). The history also lists what has nothing to correct: a draft, a return and a sale of no session are left out of the
	answer. A cashier is offered nothing: they ask the manager. Reads only."""
	from pos_next.api.cash_entry import is_till_manager, require_system_user, require_till_access

	require_system_user()
	require_till_access(pos_profile)
	names = _page_of_names(invoices)
	if not is_till_manager():
		return {"can_correct": False, "modes": [], "tickets": {}}
	return {
		"can_correct": True,
		"modes": ordinary_modes(pos_profile),
		"tickets": _offered(pos_profile, names),
	}


@frappe.whitelist()
def before_correcting(invoice: str):
	"""The same for the ticket on screen in the desk, so that the manager corrects it without opening a session (asked on 27.12.2026).

	None when there is nothing to offer: to who is not a till manager, for an invoice the till did not sell, and for a ticket of a closed
	day, unless that day can still be reopened: its closing is then named, since that is the way to the correction."""
	from pos_next.api.cash_entry import is_till_manager
	from pos_next.reopening import CLOSING, refusal

	ticket = frappe.get_doc("Sales Invoice", invoice)
	ticket.check_permission("read")
	if not is_till_manager() or not ticket.pos_profile:
		return None
	offered = _offered(ticket.pos_profile, [ticket.name]).get(ticket.name)
	if not offered:
		return None
	closing = frappe.db.get_value(
		CLOSING,
		{"pos_opening_shift": ticket.posa_pos_opening_shift, "docstatus": 1},
		["name", "user", "pos_opening_shift", "pos_profile", "creation"],
		as_dict=True,
	)
	if closing and refusal(closing):
		return None
	return {
		**offered,
		"closing": closing.name if closing else "",
		"modes": ordinary_modes(ticket.pos_profile),
	}


def _offered(pos_profile, names) -> dict[str, dict]:
	"""{ticket: its hour, what was paid, and whether it can be corrected or why not} for the sales of the till's sessions among ``names``."""
	from pos_next.api.shift_tickets import _hhmm

	if not names:
		return {}
	sales = frappe.get_all(
		"Sales Invoice",
		filters={
			"name": ["in", names],
			"pos_profile": pos_profile,
			"docstatus": 1,
			"is_return": 0,
			"posa_pos_opening_shift": ["is", "set"],
		},
		fields=["name", "pos_profile", "posa_pos_opening_shift", "posting_time", "change_amount"],
		limit_page_length=0,
	)
	if not sales:
		return {}
	sold = [sale.name for sale in sales]
	open_shifts = set(
		frappe.get_all(
			"POS Opening Shift",
			filters={
				"name": ["in", list({sale.posa_pos_opening_shift for sale in sales})],
				"status": "Open",
				"pos_closing_shift": ["is", "not set"],
			},
			pluck="name",
		)
	)
	refused = _refusals(pos_profile, sold, open_shifts)
	payments: dict[str, list] = {}
	for row in frappe.get_all(
		"Sales Invoice Payment",
		filters={"parenttype": "Sales Invoice", "parent": ["in", sold]},
		fields=["parent", "mode_of_payment", "amount"],
		order_by="parent, idx",
		limit_page_length=0,
	):
		payments.setdefault(row.parent, []).append(row)
	offered = {}
	for sale in sales:
		sale.payments = payments.get(sale.name, [])
		offered[sale.name] = {
			"name": sale.name,
			"time": _hhmm(sale.posting_time),
			"correctable": sale.name not in refused,
			"why_not": refused.get(sale.name, ""),
			"payments": [
				{"mode_of_payment": mode, "amount": amount} for mode, amount in _net_rows(sale).items()
			],
		}
	return offered


def _net_rows(invoice) -> dict[str, float]:
	"""What each mode took, the change given back taken off the cash row, as the list of the tickets and the closing count it."""
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import _get_cash_mode_of_payment

	rows: dict[str, float] = {}
	for payment in invoice.payments:
		rows[payment.mode_of_payment] = flt(rows.get(payment.mode_of_payment, 0) + flt(payment.amount), 2)
	change = flt(invoice.change_amount)
	cash = _get_cash_mode_of_payment(invoice.pos_profile)
	if change and cash in rows:
		rows[cash] = flt(rows[cash] - change, 2)
	return rows


def _target_rows(invoice, payments) -> dict[str, float]:
	"""The modes asked for, checked: ordinary modes of the till, merged by mode, adding up to what was paid, and not the same as before."""
	if isinstance(payments, str):
		try:
			payments = json.loads(payments)
		except ValueError:
			payments = None
	if not isinstance(payments, list) or not payments:
		frappe.throw(_("Say how the ticket was paid."))
	allowed = ordinary_modes(invoice.pos_profile)
	wanted: dict[str, float] = {}
	for row in payments:
		if not isinstance(row, dict) or not isinstance(row.get("mode_of_payment"), str):
			frappe.throw(_("Say how the ticket was paid."))
		mode = row["mode_of_payment"]
		amount = flt(row.get("amount"), 2)
		if mode not in allowed:
			frappe.throw(_("{0} cannot be chosen to correct a ticket.").format(mode))
		if amount <= 0:
			frappe.throw(_("The amount of a payment must be above zero."))
		wanted[mode] = flt(wanted.get(mode, 0) + amount, 2)
	before = _net_rows(invoice)
	paid = flt(sum(before.values()), 2)
	if abs(flt(sum(wanted.values()), 2) - paid) > 0.005:
		frappe.throw(
			_("The payments add up to {0}, and the ticket was paid {1}.").format(
				f"{flt(sum(wanted.values()), 2):.2f}", f"{paid:.2f}"
			)
		)
	if wanted == before:
		frappe.throw(_("Nothing to correct: the payments are the ones of the ticket."))
	return wanted


def _largest_mode(rows: dict[str, float]) -> str:
	return max(rows.items(), key=lambda item: item[1])[0]


@frappe.whitelist(methods=["POST"])
def correct_ticket(invoice: str, payments: list | str, reason: str | None):
	"""Cancel the ticket ``invoice`` and sell it again, the same, paid with ``payments`` ([{mode_of_payment, amount}]).

	Everything or nothing: a failure at any step leaves the ticket as it was. Returns the cancelled and the corrected ticket."""
	from pos_next.api.cash_entry import is_till_manager, require_system_user, require_till_access
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import require_shift_access

	require_system_user()
	if not isinstance(invoice, str) or not invoice:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	found = frappe.db.get_value(
		"Sales Invoice", invoice, ["pos_profile", "posa_pos_opening_shift"], as_dict=True
	)
	if not found or not found.pos_profile or not found.posa_pos_opening_shift:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	require_till_access(found.pos_profile)
	if not is_till_manager():
		frappe.throw(_("Only a till manager corrects a ticket: ask them."), frappe.PermissionError)
	opening = require_shift_access(found.posa_pos_opening_shift)

	reason = cstr(reason).strip()
	if not reason:
		frappe.throw(_("Say why the ticket is corrected."))
	if len(reason) > REASON_LIMIT:
		frappe.throw(_("The reason is too long: {0} characters at most.").format(REASON_LIMIT))

	open_shifts = (
		{found.posa_pos_opening_shift}
		if opening.status == "Open" and not opening.pos_closing_shift
		else set()
	)
	refused = _refusals(found.pos_profile, [invoice], open_shifts).get(invoice)
	if refused:
		frappe.throw(refused)

	old = frappe.get_doc("Sales Invoice", invoice)
	wanted = _target_rows(old, payments)
	table = old.get("restaurant_table")
	table_status = (
		frappe.db.get_value("Restaurant Table", table, "status")
		if table and frappe.db.exists("Restaurant Table", table)
		else None
	)

	frappe.db.savepoint("ticket_correction")
	try:
		# Copied before the cancel, which makes ERPNext forget the batch of a line
		taken = _numbers_taken(old)
		new = frappe.copy_doc(old)
		# The rights were asked above, of a till manager: the sale is the till's to cancel and to sell again
		old.flags.ignore_permissions = True
		old.cancel()

		# Named: the copy keeps the cancelled state of its source where the site is under test
		new.docstatus = 0
		new.amended_from = old.name
		for row in new.items:
			# The bundle of the cancelled sale is cancelled with it: the numbers are stated on the line, and ERPNext makes a new one
			row.serial_and_batch_bundle = None
			if row.idx in taken:
				row.use_serial_batch_fields = 1
				row.serial_no, row.batch_no = taken[row.idx]
		new.set_posting_time = 1
		new.posting_date = old.posting_date
		new.posting_time = old.posting_time
		new.set("payments", [])
		for mode, amount in wanted.items():
			new.append("payments", {"mode_of_payment": mode, "amount": amount})
		new.paid_amount = flt(sum(wanted.values()), 2)
		new.change_amount = 0
		new.base_change_amount = 0
		new.flags.ignore_permissions = True
		new.insert()
		# The sale made again is the same sale: what the customer owes, and the tax rows as they were. Else nothing is touched.
		if abs(flt(new.grand_total) - flt(old.grand_total)) > 0.005 or (
			old.taxes and abs(flt(new.net_total) - flt(old.net_total)) > 0.005
		):
			frappe.throw(_("The ticket could not be sold again as it was: nothing was changed."))
		new.flags[SOLD_AGAIN_FLAG] = True
		new.submit()

		# The sale is the cashier's, made at its own time: only the payments changed
		frappe.db.set_value(
			"Sales Invoice",
			new.name,
			{"owner": old.owner, "creation": old.creation},
			update_modified=False,
		)
		_move_the_tips(old, new, wanted)
		who = frappe.session.user
		old.add_comment(
			"Info",
			_("Cancelled by {0} to correct its payments: {1}. Sold again as {2}.").format(
				who, reason, new.name
			),
		)
		new.add_comment(
			"Info",
			_("Sold again by {0} in place of {1}, paid with {2}: {3}.").format(
				who, old.name, ", ".join(f"{mode} {amount:.2f}" for mode, amount in wanted.items()), reason
			),
		)
		if table_status:
			# Cancelling and submitting move the table; the table is as it was, nobody sits at it that the correction could have disturbed
			frappe.db.set_value("Restaurant Table", table, "status", table_status)
	except Exception:
		frappe.db.rollback(save_point="ticket_correction")
		raise

	return {
		"cancelled": old.name,
		"corrected": new.name,
		"payments": [{"mode_of_payment": mode, "amount": amount} for mode, amount in wanted.items()],
	}


def _move_the_tips(old, new, wanted) -> None:
	"""The tips of the cancelled ticket are cancelled, and each is given to the ticket sold again, in the mode that took the most."""
	mode = _largest_mode(wanted)
	for name in frappe.get_all(
		"Restaurant Tip", filters={"sales_invoice": old.name, "status": ["!=", "Cancelled"]}, pluck="name"
	):
		tip = frappe.get_doc("Restaurant Tip", name)
		moved = frappe.copy_doc(tip)
		moved.sales_invoice = new.name
		moved.payment_method = mode
		moved.status = tip.status
		moved.payment_intent = None
		moved.flags.ignore_permissions = True
		moved.insert()
		frappe.db.set_value("Restaurant Tip", name, "status", "Cancelled", update_modified=False)
