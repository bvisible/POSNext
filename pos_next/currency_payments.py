# //// Neoffice — added file (no upstream equivalent). A sale paid in another currency than the company's (asked on 2026-12-21): what its
# //// payment row says, and where such a payment is not taken. The drawers are pos_next.currency_drawers, the setting is
# //// pos_next.till_settings.currencies.
"""What a customer hands over in another currency.

The sale, its prices and its accounts stay in the COMPANY's currency; only the payment is in another one. Its row is worth, in the
company's currency, everything that was handed over (20 € at 0.93 is 18.60 for a sale of 12.50), and the change (6.10) leaves the
drawer of the company's money as for any sale. Beside that amount the row keeps the notes themselves: the currency, how much of it,
and the rate, so that the closing counts the drawer with what really entered it, whatever the rate became since.

A till may give the change in that currency instead (2026-12-24): 13.45 € are asked for a sale of 12.50, 20 € are handed over and 6.55 € go
back. The row is then worth what is owed (12.50), and keeps what STAYS in the drawer (13.45) beside what went back (6.55): nothing leaves
the drawer of the company's money, and everything that reads the row counts what is really there.

A refund (2026-12-24) goes back in the company's money or in that currency: the till has its setting, the cashier may take the other money.
In that currency it gives back at the rate of the TICKET, never more than the sale left in the drawer. The row of the credit note then
says it with the sign of a return (-13.45 for -12.50), and everything that reads a payment takes it off.

The till says how much was handed over and at which rate; the server believes neither. The rate is one the session had, and the
amount is what the notes are worth at it, to the 5 centimes the change is given in.
"""

import frappe
from frappe import _
from frappe.utils import cint, flt, fmt_money

from pos_next.currency_drawers import CENTS, accepted, session_rates, symbol_of
from pos_next.pos_next.doctype.pos_till_currency.pos_till_currency import RATE_DECIMALS
from pos_next.till_settings import currencies

# The fields of a payment row (Custom Field). Never named « currency »: Frappe fills such a field with the site's default one
CURRENCY, AMOUNT, CHANGE, RATE = "drawer_currency", "drawer_amount", "drawer_change", "drawer_rate"
FIELDS = (CURRENCY, AMOUNT, CHANGE, RATE)
# The entry that moved these notes to their drawer once the session was closed (pos_next.currency_conversion): never what the till says
ENTRY = "drawer_entry"
# The change is given to the 5 centimes: what the notes are worth and the amount of the row differ by less than that
GRID = 0.05


def carried(row):
	"""What a payment row says of the notes, to keep when a row is rebuilt from another one; {} for the company's own money."""
	return {field: row.get(field) for field in FIELDS if row.get(field)}


def taken_in_currency(row):
	"""How much of its own currency a payment row left in its drawer; None for the company's money, or for a row that does not say."""
	return flt(row.get(AMOUNT), CENTS) if row.get(CURRENCY) else None


# ------------------------------------------------------------------------------------------------ what the till is told
def tell_the_methods(methods, pos_profile):
	"""Each payment method kept in another currency says it, how it is written, and the rate the caller's open session takes it at; no
	rate when that session was opened before the till took the currency: it has no drawer for it."""
	drawers = accepted(pos_profile)
	if not drawers:
		return methods
	session = frappe.db.get_value(
		"POS Opening Shift",
		{"user": frappe.session.user, "pos_profile": pos_profile, "docstatus": 1, "status": "Open"},
		order_by="period_start_date desc",
	)
	rates = session_rates(frappe.get_doc("POS Opening Shift", session)) if session else {}
	for method in methods:
		drawer = drawers.get(method.get("mode_of_payment"))
		if drawer:
			said = rates.get(drawer.currency)
			method.update(
				{
					"currency": drawer.currency,
					"symbol": symbol_of(drawer.currency),
					"rate": said[-1]["rate"] if said else 0,
					currencies.CHANGE: cint(drawer.get(currencies.CHANGE)),
				}
			)
	return methods


# ------------------------------------------------------------------------------------------------ the sale
def write_the_payments(invoice, method=None):
	"""Before a sale is saved: a payment in another currency is checked against the session it is taken in, and any other row says no
	currency at all."""
	rows = invoice.get("payments") or []
	if not rows or not cint(invoice.get("is_pos")):
		return
	drawers = accepted(invoice.get("pos_profile"))
	opening = None
	for row in rows:
		drawer = drawers.get(row.mode_of_payment)
		if not drawer and not row.get(CURRENCY):
			continue
		if opening is None:
			opening = _opening_of(invoice)
		detail = _drawer_of(opening, row.mode_of_payment)
		if not drawer and not detail:
			# The company's own money, whatever was sent beside it
			row.update(dict.fromkeys(FIELDS))
			continue
		if not flt(row.amount):
			row.update({CURRENCY: None, AMOUNT: 0, CHANGE: 0, RATE: 0})
			continue
		_check_a_payment(invoice, row, opening, detail, drawer)


def _opening_of(invoice):
	session = invoice.get("posa_pos_opening_shift")
	return frappe.get_doc("POS Opening Shift", session) if session else frappe._dict()


def _drawer_of(opening, mode):
	return next(
		(
			row
			for row in opening.get("balance_details") or []
			if row.mode_of_payment == mode and row.get("currency")
		),
		None,
	)


def _check_a_payment(invoice, row, opening, detail, drawer):
	currency = detail.currency if detail else drawer.currency
	given_back = _given_back_by_the_ticket(invoice, row, currency) if cint(invoice.get("is_return")) else None
	if not detail:
		frappe.throw(
			_(
				"This session was opened without a drawer in {0}. Close it and open a new one to take {0}."
			).format(currency)
		)
	if given_back:
		_check_a_refund(invoice, row, currency, given_back)
		return
	handed = flt(row.get(AMOUNT), CENTS)
	if handed <= 0:
		frappe.throw(_("Say how much was received in {0}.").format(currency))
	rate = flt(row.get(RATE), RATE_DECIMALS)
	if rate not in [one["rate"] for one in session_rates(opening)[currency]]:
		frappe.throw(
			_("The rate of the {0} changed. Close the payment window and open it again.").format(currency)
		)
	back = flt(row.get(CHANGE), CENTS)
	# How the till gives its change is not asked again: the till manager may have changed it since a sale made offline
	if back < 0:
		frappe.throw(_("What is given back in {0} cannot be less than zero.").format(currency))
	_check_the_worth(invoice, flt(row.amount), handed, rate, currency)
	row.update({CURRENCY: currency, AMOUNT: handed, CHANGE: back, RATE: rate, ENTRY: None})


def _check_the_worth(invoice, amount, notes, rate, currency):
	# What is asked is rounded up to 5 cents of the currency, which are worth more than 5 centimes when it is the dearer one
	if abs(amount - notes * rate) >= GRID * max(1, rate):
		frappe.throw(
			_("{0} {1} are worth {2} {3}, not {4}.").format(
				f"{notes:.2f}", currency, f"{notes * rate:.2f}", _home(invoice), f"{amount:.2f}"
			)
		)


# ------------------------------------------------------------------------------------------------ the refund
def _of_the_ticket(ticket, but=None):
	"""What a sale left of each currency it was paid in, less what its refunds gave back (`but` one, being written): {currency: how much is
	`left`, the `rates` it was paid at, what that was worth (`paid`), the change gone in the company's money taken off}; {} for a sale paid
	in the company's money."""
	rows = frappe.db.sql(
		f"""select sale.is_return, sale.change_amount, payment.{CURRENCY} as currency, payment.{AMOUNT} as notes,
			payment.{RATE} as rate, payment.base_amount as worth
		from `tabSales Invoice Payment` payment
		join `tabSales Invoice` sale on sale.name = payment.parent and payment.parenttype = 'Sales Invoice'
		where payment.{CURRENCY} > '' and sale.docstatus = 1 and sale.name != %(but)s
			and (sale.name = %(ticket)s or (sale.is_return = 1 and sale.return_against = %(ticket)s))
		order by sale.is_return asc, payment.idx asc""",
		{"ticket": ticket, "but": but or ""},
		as_dict=True,
	)
	change = next((flt(row.change_amount) for row in rows if not row.is_return), 0)
	left = {}
	for row in rows:
		one = left.setdefault(row.currency, frappe._dict(left=0, paid=0, rates=[]))
		# What a refund gave back is already below zero
		one.left = flt(one.left + flt(row.notes), CENTS)
		one.paid = flt(one.paid + flt(row.worth), CENTS)
		if not row.is_return:
			taken_off = min(change, flt(row.worth))
			one.paid, change = flt(one.paid - taken_off, CENTS), flt(change - taken_off, CENTS)
			one.rates.append(flt(row.rate, RATE_DECIMALS))
	return left


def of_the_refund(ticket, pos_opening_shift):
	"""What the refund window is told of a sale paid in another currency; None when it is refunded in the company's money whatever the till
	wishes: it was paid in it, all of it went back already, or this session has no drawer in that currency.

	- `mode_of_payment`, `currency`, `symbol`: the drawer of the session it leaves from (the sale may come from another till);
	- `rate`: the one of the ticket; `left`: how much of the currency may still go back; `paid`: what that was worth, change taken off;
	- `home_mode`: the row of the payments this money is in while the refund is in the company's money;
	- `by_default`: the setting of the till; `with_coins`: it has coins of it (it gives its change in them), else notes only."""
	opening = frappe.get_doc("POS Opening Shift", pos_opening_shift) if pos_opening_shift else None
	drawers = {one.currency: one for one in accepted(opening.pos_profile).values()} if opening else {}
	if not drawers:
		return None
	for currency, one in _of_the_ticket(ticket).items():
		drawer = drawers.get(currency)
		if not drawer or one.left <= 0 or not _drawer_of(opening, drawer.mode_of_payment):
			continue
		return {
			"mode_of_payment": drawer.mode_of_payment,
			"currency": currency,
			"symbol": symbol_of(currency),
			"rate": one.rates[-1],
			"left": one.left,
			"paid": max(one.paid, 0),
			"home_mode": _cash_of(opening.pos_profile),
			"by_default": cint(drawer.get(currencies.REFUND)),
			"with_coins": cint(drawer.get(currencies.CHANGE)),
		}
	return None


def _given_back_by_the_ticket(invoice, row, currency):
	"""What the ticket of a refund left of this currency, refused when there is none of it to give back."""
	ticket = invoice.get("return_against")
	if not ticket:
		frappe.throw(
			_("{0} is not used for a refund without its ticket: give the money back in {1}.").format(
				row.mode_of_payment, _home(invoice)
			)
		)
	one = _of_the_ticket(ticket, but=invoice.name).get(currency)
	if not one:
		frappe.throw(
			_("The ticket {0} was not paid in {1}: give the money back in {2}.").format(
				ticket, currency, _home(invoice)
			)
		)
	return one


def _check_a_refund(invoice, row, currency, given_back):
	"""What leaves the drawer for a refund: at a rate of the ticket, worth the amount of the row, and no more than the sale left."""
	notes = abs(flt(row.get(AMOUNT), CENTS))
	if not notes:
		frappe.throw(
			_("Say how much is given back in {0}, or give the money back in {1}.").format(
				currency, _home(invoice)
			)
		)
	rate = flt(row.get(RATE), RATE_DECIMALS)
	if rate not in given_back.rates:
		frappe.throw(_("The ticket {0} was not paid at this rate.").format(invoice.return_against))
	_check_the_worth(invoice, abs(flt(row.amount)), notes, rate, currency)
	if notes > given_back.left:
		frappe.throw(
			_("{0} {1} of the ticket {2} can still be given back, not {3}.").format(
				f"{max(given_back.left, 0):.2f}", currency, invoice.return_against, f"{notes:.2f}"
			)
		)
	row.update({CURRENCY: currency, AMOUNT: -notes, CHANGE: 0, RATE: rate, ENTRY: None})


def _home(invoice):
	return frappe.get_cached_value("Company", invoice.company, "default_currency")


def change_has_no_row(invoice):
	"""Whether the change of a sale leaves an account none of its payments entered: euros in, francs out. ERPNext, on a site that does
	not post the change apart, takes it off the payment of that same account; without one it was booked nowhere."""
	return bool(
		flt(invoice.get("change_amount"))
		and any(row.get(CURRENCY) for row in invoice.payments)
		and not any(row.account == invoice.account_for_change_amount for row in invoice.payments)
	)


# ------------------------------------------------------------------------------------------------ where it is not taken
def in_the_company_s_money(payments, pos_profile, change=0):
	"""The payments of a sale as its refund starts from them: what was paid in another currency goes back from the cash of the till, in
	the company's money, less the `change` that left it. Rows of one mode become one. Refunded in that currency (`of_the_refund`), the
	window takes it out of that same row."""
	drawers = accepted(pos_profile)
	if not any(row.get("mode_of_payment") in drawers for row in payments):
		return payments
	cash = _cash_of(pos_profile)
	company = frappe.get_cached_value("POS Profile", pos_profile, "company")
	account = frappe.db.get_value(
		"Mode of Payment Account", {"parent": cash, "company": company}, "default_account"
	)
	kept = {}
	for row in payments:
		taken = row.get("mode_of_payment") in drawers
		mode = cash if taken else row.get("mode_of_payment")
		if mode not in kept:
			kept[mode] = frappe._dict(row, mode_of_payment=mode, **({"account": account} if taken else {}))
			continue
		for field in ("amount", "base_amount"):
			kept[mode][field] = flt(flt(kept[mode].get(field)) + flt(row.get(field)), CENTS)
	for field in ("amount", "base_amount"):
		kept[cash][field] = flt(flt(kept[cash].get(field)) - flt(change), CENTS)
	return list(kept.values())


def _cash_of(pos_profile):
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import _get_cash_mode_of_payment

	return _get_cash_mode_of_payment(pos_profile)


def refuse_another_currency(mode_of_payment, pos_profile):
	"""A payment taken outside a sale (the rest of an old one, an expense) is in the company's money: it does not say what was handed over."""
	drawer = accepted(pos_profile).get(mode_of_payment)
	if drawer:
		frappe.throw(_("{0} is taken when a sale is paid, not here.").format(mode_of_payment))


# ------------------------------------------------------------------------------------------------ what the customer's ticket says
def on_the_ticket(invoice):
	"""What the customer's ticket says of the other currency of the till (asked on 2026-12-24 and 2026-12-25); None for a sale paid in the
	company's money at a till that takes no other one: its ticket stays as it is.

	- `under_the_total` are the lines just under the total, whatever the sale was paid with: what it comes to in each other currency the
	  till takes. The company's money stays the main amount, this one is there for who would pay in it: none on a refund;
	- `rows` follows the payments of the sale one by one: None for one in the company's money, else its lines: what was handed over, what
	  went back in that currency, and what it is worth when that is not the whole sale;
	- `change` is what went back in the company's money, with its code, to print beside such a payment; None when nothing did;
	- `rates` are the last lines, « 1 EUR = 0.93 CHF ».

	Each line is a `label` and a `value` with the code of its currency: the font of a receipt printer may have no sign for it.
	"""
	from pos_next import total_in_currency  # it reads this module

	asked = (
		{}
		if invoice.get("is_return")
		else {one["currency"]: one for one in total_in_currency.of_the_sale(invoice)}
	)
	payments = invoice.get("payments") or []
	abroad = [bool(row.get(CURRENCY) and flt(row.get("amount"))) for row in payments]
	if not asked and not any(abroad):
		return None
	home = _home(invoice)
	total = flt(invoice.get("rounded_total")) or flt(invoice.get("grand_total"))
	under = {currency: one["amount"] for currency, one in asked.items()}
	rows, rates = [], []
	for row, in_another in zip(payments, abroad, strict=True):
		if not in_another:
			rows.append(None)
			continue
		whole = abs(flt(row.get("amount")) - total) < 0.005
		if whole and flt(row.get(CHANGE)):
			# What the notes less the change add up to; said even by a till that stopped taking the currency since
			under[row.get(CURRENCY)] = flt(row.get(AMOUNT), CENTS)
		rows.append(_lines_of_the_ticket(row, home, whole))
		rates.append((row.get(CURRENCY), row.get(RATE)))
	rates += [(currency, one["rate"]) for currency, one in asked.items()]
	change = flt(invoice.get("change_amount"))
	return frappe._dict(
		under_the_total=[_line(that_is_in(currency), amount, currency) for currency, amount in under.items()],
		rows=rows,
		change=_with_its_code(change, home) if change else None,
		# Each one once
		rates=list(dict.fromkeys(f"1 {currency} = {rate_as_read(rate)} {home}" for currency, rate in rates)),
	)


def _lines_of_the_ticket(row, home, whole):
	"""The lines of one payment; one that is worth another amount than the total ends with that worth."""
	currency, stays, back = row.get(CURRENCY), flt(row.get(AMOUNT), CENTS), flt(row.get(CHANGE), CENTS)
	lines = [_line(row.get("mode_of_payment"), flt(stays + back, CENTS), currency)]
	if back:
		lines.append(_line(_("Change given back"), back, currency))
	if not whole:
		lines.append(_line(that_is_in(home), row.get("amount"), home))
	return lines


def _line(label, amount, currency):
	return frappe._dict(label=label, value=_with_its_code(amount, currency))


def _with_its_code(amount, code):
	"""« 13.45 EUR », in the site's number format; never with a symbol, which some sites print too."""
	return f"{fmt_money(flt(amount), precision=CENTS)} {code}"


def that_is_in(currency):
	if currency == "EUR":
		return _("That is in euros")
	if currency == "CHF":
		return _("That is in francs")
	return _("That is in {0}").format(currency)


def rate_as_read(rate):
	"""« 0.93 », « 0.9312 »: two decimals at least, and no zero for nothing after them."""
	whole, decimals = f"{flt(rate):.{RATE_DECIMALS}f}".split(".")
	return f"{whole}.{decimals.rstrip('0').ljust(2, '0')}"
