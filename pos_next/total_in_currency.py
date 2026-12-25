# //// Neoffice — added file (no upstream equivalent). The invoices a till reads again say their total in the other currency it takes (asked on
# //// 2026-12-25). The payments are pos_next.currency_payments, the rates of a session pos_next.currency_drawers.
"""What an invoice comes to in the other currency of its till, for the windows that list it and for its ticket.

Said only at a till that takes another currency: the setting is the one that accepts it (pos_next.till_settings.currencies), there is no
other. The rate is the one the sale was paid at in that currency, else the one its session took at the moment of the sale: an invoice reads
the same figure whatever the rate became since. An invoice with no session of such a till (the desk's, or one from before the currency) has
no rate, and says nothing.

A payment made in that currency says its notes whatever the setting is now: they were handed over.
"""

import math

import frappe
from frappe.utils import flt, get_datetime, get_time

from pos_next.currency_drawers import CENTS, accepted, rates_of_sessions, symbol_of
from pos_next.currency_payments import CURRENCY, FIELDS, GRID, RATE

ROW = "Sales Invoice Payment"


def fields_of_the_notes():
	"""The fields a list reads of its payments to say their notes; none on a site whose code is updated and that is not migrated yet."""
	return list(FIELDS) if frappe.db.has_column(ROW, CURRENCY) else []


def asked_in(total, rate):
	"""What a total comes to in another currency, as the till asks it: rounded UP to 5 cents, so that it covers it (dueInCurrency of the
	till says the same). A refund is below zero."""
	if flt(rate) <= 0:
		return 0.0
	steps = math.ceil(flt(abs(flt(total)) / flt(rate) / GRID, 6))
	return flt(math.copysign(steps * GRID, flt(total)), CENTS) if steps else 0.0


def rate_at(rates, moment):
	"""Of the rates of a session, the first one first, the one in force at this moment."""
	so_far = [one["rate"] for one in rates if get_datetime(one["since"]) <= moment]
	return so_far[-1] if so_far else rates[0]["rate"]


def say(sales, pos_profile):
	"""Write on each of these invoices, listed at this till, `in_currencies`: its total in each other currency the till takes, `[]` when it
	takes none; and on each payment made in another currency, how that currency is written. The invoices are dicts with their `name` and
	their `payments`. Returns them."""
	for sale in sales:
		sale["in_currencies"] = []
		for row in sale.get("payments") or []:
			currency = row.get(CURRENCY)
			if currency:
				row["symbol"] = symbol_of(currency)
	drawers = accepted(pos_profile).values()
	if not sales or not drawers:
		return sales

	facts = {
		row.name: row
		for row in frappe.get_all(
			"Sales Invoice",
			filters={"name": ["in", [sale["name"] for sale in sales]]},
			fields=[
				"name",
				"posa_pos_opening_shift",
				"posting_date",
				"posting_time",
				"grand_total",
				"rounded_total",
			],
			limit_page_length=0,
		)
	}
	sessions = rates_of_sessions({row.posa_pos_opening_shift for row in facts.values()} - {None, ""})
	for sale in sales:
		if fact := facts.get(sale["name"]):
			sale["in_currencies"] = _in_each(drawers, fact, sale.get("payments"), sessions)
	return sales


def of_the_sale(invoice):
	"""The same for one invoice at hand, as its ticket says it; [] at a till that takes no other currency."""
	drawers = accepted(invoice.get("pos_profile")).values()
	if not drawers:
		return []
	sessions = rates_of_sessions({invoice.get("posa_pos_opening_shift")} - {None, ""})
	return _in_each(drawers, invoice, invoice.get("payments"), sessions)


def _in_each(drawers, fact, payments, sessions):
	"""The total of the invoice whose fields are in `fact`, in the currency of each of these drawers it has a rate for."""
	total = flt(fact.get("rounded_total")) or flt(fact.get("grand_total"))
	said = []
	for drawer in drawers:
		rates = sessions.get(fact.get("posa_pos_opening_shift"), {}).get(drawer.currency)
		rate = _paid_at(payments, drawer.currency) or (rates and rate_at(rates, _moment(fact)))
		if rate:
			said.append(
				{
					"currency": drawer.currency,
					"symbol": symbol_of(drawer.currency),
					"amount": asked_in(total, rate),
					"rate": rate,
				}
			)
	return said


def _paid_at(payments, currency):
	return next((flt(row.get(RATE)) for row in payments or [] if row.get(CURRENCY) == currency), 0)


def _moment(fact):
	return get_datetime(f"{fact.get('posting_date')} {get_time(fact.get('posting_time') or '00:00:00')}")
