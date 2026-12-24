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
	if cint(invoice.get("is_return")):
		frappe.throw(
			_("{0} is not used for a refund: give the money back in {1}.").format(
				row.mode_of_payment, _home(invoice)
			)
		)
	if not detail:
		frappe.throw(
			_(
				"This session was opened without a drawer in {0}. Close it and open a new one to take {0}."
			).format(currency)
		)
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
	# What is asked is rounded up to 5 cents of the currency, which are worth more than 5 centimes when it is the dearer one
	if abs(flt(row.amount) - handed * rate) >= GRID * max(1, rate):
		frappe.throw(
			_("{0} {1} are worth {2} {3}, not {4}.").format(
				f"{handed:.2f}", currency, f"{handed * rate:.2f}", _home(invoice), f"{flt(row.amount):.2f}"
			)
		)
	row.update({CURRENCY: currency, AMOUNT: handed, CHANGE: back, RATE: rate, ENTRY: None})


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
def in_the_company_s_money(payments, pos_profile):
	"""The payments of a sale as its refund starts from them: what was paid in another currency goes back from the cash of the till, in
	the company's money. Rows of one mode become one."""
	drawers = accepted(pos_profile)
	if not any(row.get("mode_of_payment") in drawers for row in payments):
		return payments
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import _get_cash_mode_of_payment

	cash = _get_cash_mode_of_payment(pos_profile)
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
	return list(kept.values())


def refuse_another_currency(mode_of_payment, pos_profile):
	"""A payment taken outside a sale (the rest of an old one, an expense) is in the company's money: it does not say what was handed over."""
	drawer = accepted(pos_profile).get(mode_of_payment)
	if drawer:
		frappe.throw(_("{0} is taken when a sale is paid, not here.").format(mode_of_payment))


# ------------------------------------------------------------------------------------------------ what the customer's ticket says
def on_the_ticket(invoice):
	"""What the customer's ticket says of a sale paid in another currency (asked on 2026-12-24); None when it was all paid in the company's
	money, and its ticket stays as it is.

	- `rows` follows the payments of the sale one by one: None for one in the company's money, else its lines, each a `label` and a `value`
	  with the code of its currency (the font of a receipt printer may have no sign for it): what was handed over, what went back in that
	  currency, and what it is worth;
	- `change` is what went back in the company's money, with its code; None when nothing did;
	- `rates` are the last lines, « 1 EUR = 0.93 CHF ».
	"""
	payments = invoice.get("payments") or []
	if not any(row.get(CURRENCY) and flt(row.get("amount")) for row in payments):
		return None
	home = _home(invoice)
	total = flt(invoice.get("rounded_total")) or flt(invoice.get("grand_total"))
	rows, rates = [], []
	for row in payments:
		if not row.get(CURRENCY) or not flt(row.get("amount")):
			rows.append(None)
			continue
		rows.append(_lines_of_the_ticket(row, home, whole=abs(flt(row.amount) - total) < 0.005))
		rate = f"1 {row.get(CURRENCY)} = {_rate_as_read(row.get(RATE))} {home}"
		if rate not in rates:
			rates.append(rate)
	change = flt(invoice.get("change_amount"))
	return frappe._dict(rows=rows, change=_with_its_code(change, home) if change else None, rates=rates)


def _lines_of_the_ticket(row, home, whole):
	"""The lines of one payment. One that pays the `whole` sale with its change in the same currency begins with what was asked in it, just
	under the total; one that is worth another amount than the total ends with that worth."""
	currency, stays, back = row.get(CURRENCY), flt(row.get(AMOUNT), CENTS), flt(row.get(CHANGE), CENTS)
	lines = [(row.get("mode_of_payment"), flt(stays + back, CENTS), currency)]
	if back:
		lines.append((_("Change given back"), back, currency))
		if whole:
			lines.insert(0, (_that_is_in(currency), stays, currency))
	if not whole:
		lines.append((_that_is_in(home), row.get("amount"), home))
	return [frappe._dict(label=label, value=_with_its_code(amount, code)) for label, amount, code in lines]


def _with_its_code(amount, code):
	"""« 13.45 EUR », in the site's number format; never with a symbol, which some sites print too."""
	return f"{fmt_money(flt(amount), precision=CENTS)} {code}"


def _that_is_in(currency):
	if currency == "EUR":
		return _("That is in euros")
	if currency == "CHF":
		return _("That is in francs")
	return _("That is in {0}").format(currency)


def _rate_as_read(rate):
	"""« 0.93 », « 0.9312 »: two decimals at least, and no zero for nothing after them."""
	whole, decimals = f"{flt(rate):.{RATE_DECIMALS}f}".split(".")
	return f"{whole}.{decimals.rstrip('0').ljust(2, '0')}"
