# //// Neoffice — added file (no upstream equivalent). The tickets of a till, found by anything a person remembers of one (asked on 28.12.2026: the window searched the
# //// tickets it had loaded, by number and customer, and « carpaccio » found none). It answers the invoice history and the choice of the ticket to refund.
"""The tickets of a till, newest first, searched on the server over all of them, a page at a time.

A search is one or several words, and a ticket is found when it holds each of them somewhere: its number, its customer, their phone, its table, its date (« 22.12 ») or its time,
its total (« 80 », « 23.40 »), a way it was paid, or one of its lines (the name of the article, its code, its description). A word is read in every way it is written
(``pos_next/spellings.py``).

Two lists: the history of one till, and, with ``to_return``, the sales a customer may bring back to it. The second one follows the rule of upstream's return window
(``get_returnable_invoices``): the submitted sales of every till within the caller's reach, of the period the till allows, of which something is left to return.
"""

import re

import frappe
from frappe import _
from frappe.utils import add_days, cint, flt, today

from pos_next.api.gift_cards import what_a_gift_card_took
from pos_next.api.invoices import _filter_fully_returned, _within_the_reach_of_the_till, tell_of_the_page
from pos_next.permitted_search import restrict_to_permitted
from pos_next.spellings import condition, pattern

PAGE = 30
PAGE_MAX = 200
# A search is a few words; each one asks every line of the till's tickets
WORDS_MAX = 10

# « 80 », « 23.4 », « 1'250.50 », « 23,40 »
_AMOUNT = re.compile("^\\d[\\d'\u2019]*([.,]\\d{1,2})?$")

# « 079 555 12 34 », « +41 (0)79 555.12.34 », and a part of one: « 555 12 34 »
_PHONE = re.compile(r"^[\d\s+()./-]+$")
# A whole number, from its 0 or its +: nothing else is written so
_WHOLE_PHONE = re.compile(r"^(?:0|\+)(?:\D*\d){8,}\D*$")

# What a ticket comes to, as it was paid: rounded to the coin where the sale was
_TOTAL = "ROUND(ABS(COALESCE(NULLIF(si.rounded_total, 0), si.grand_total)), 2)"

_FIELDS = (
	"name",
	"pos_profile",
	"customer",
	"customer_name",
	"posting_date",
	"posting_time",
	"total",
	"discount_amount",
	"posa_gift_card_amount_used",
	"posa_coupon_code",
	"coupon_code",
	"grand_total",
	"rounded_total",
	"paid_amount",
	"outstanding_amount",
	"status",
	"change_amount",
	"docstatus",
	"is_return",
	"return_against",
)

# What was sold on a ticket, less what came back: something is left to return
_SOMETHING_LEFT = """
	(SELECT SUM(sold.qty) FROM `tabSales Invoice Item` sold WHERE sold.parent = si.name)
	> COALESCE((
		SELECT SUM(ABS(back.qty))
		FROM `tabSales Invoice` credit
		JOIN `tabSales Invoice Item` back ON back.parent = credit.name
		WHERE credit.return_against = si.name AND credit.docstatus = 1 AND credit.is_return = 1
	), 0)
"""


class _Values:
	"""The values of a query, each named as it is met: the pieces it is made of come with `%s` or with names of their own."""

	def __init__(self):
		self.held = {}

	def take(self, sql, values):
		for value in values:
			name = f"held{len(self.held)}"
			self.held[name] = value
			sql = sql.replace("%s", f"%({name})s", 1)
		return sql


def _own_text():
	"""What a ticket says of itself, in one text a word is looked for in."""
	parts = ["si.name", "si.customer", "si.customer_name", "si.contact_mobile"]
	if frappe.db.has_column("Sales Invoice", "restaurant_table"):
		parts.append(
			"(SELECT seat.table_name FROM `tabRestaurant Table` seat WHERE seat.name = si.restaurant_table)"
		)
	if frappe.db.has_column("Sales Invoice", "takeaway_number"):
		parts.append("si.takeaway_number")
	parts += ["DATE_FORMAT(si.posting_date, '%%d.%%m.%%Y')", "TIME_FORMAT(si.posting_time, '%%H:%%i')"]
	return f"CONCAT_WS(' ', {', '.join(parts)})"


def _lines_are_read():
	"""The SQL that says of which tickets the caller may read the lines, as the page shows them (`_readable_invoice_names`); None when of none."""
	if not frappe.has_permission("Sales Invoice", "read"):
		return None
	return restrict_to_permitted("Sales Invoice", "si", for_parameters=True) or "1 = 1"


def _finds(text, word):
	"""As a search does everywhere (`spellings.condition`), but a « % » typed is a « % »: it found every ticket there is."""
	return (f"{text} REGEXP %s", [pattern(word)]) if "%" in word else condition(text, word)


def _the_phone(search, values):
	"""The SQL that keeps the tickets of the customer whose phone is typed, however it is written: « 079 555 12 34 » is kept as « +41 79 555 12 34 ». None when it is no phone.

	Its last nine digits say it, without the 0 or the code of the country before them."""
	digits = re.sub(r"\D", "", search)
	if len(digits) < 6 or not _PHONE.match(search):
		return None
	return values.take(
		"REGEXP_REPLACE(COALESCE(si.contact_mobile, ''), '[^0-9]', '') LIKE %s", [f"%{digits.lstrip('0')[-9:]}%"]
	)


def _holds(word, own_text, lines_read, values):
	"""The SQL that keeps the tickets that hold a word."""
	ways = [values.take(*_finds(own_text, word))]
	paid_by, held = _finds("paid.mode_of_payment", word)
	ways.append(
		values.take(
			f"EXISTS (SELECT 1 FROM `tabSales Invoice Payment` paid WHERE paid.parent = si.name AND paid.amount <> 0 AND {paid_by})",
			held,
		)
	)
	if _AMOUNT.match(word):
		number = re.sub("['\u2019]", "", word).replace(",", ".")
		# « 80 » is 80.00 or 80.50, not 180.00 nor 805.00
		ways.append(
			values.take(f"CAST({_TOTAL} AS CHAR) LIKE %s", [number + ("%" if "." in number else ".%")])
		)
	if lines_read:
		line, held = _finds("CONCAT_WS(' ', line.item_code, line.item_name, line.description)", word)
		ways.append(
			values.take(
				f"(EXISTS (SELECT 1 FROM `tabSales Invoice Item` line WHERE line.parent = si.name AND {line}) AND {lines_read})",
				held,
			)
		)
	return f"({' OR '.join(ways)})"


def _to_return(pos_profile, values):
	"""The SQL of the sales a customer may bring back to this till."""
	si = frappe.qb.DocType("Sales Invoice")
	reach, held = _within_the_reach_of_the_till(frappe.qb.from_(si).select(si.name), si, pos_profile).walk()
	for name, value in held.items():
		values.held[f"reach_{name}"] = value
		reach = reach.replace(f"%({name})s", f"%(reach_{name})s")
	kept = ["si.docstatus = 1", "si.is_return = 0", f"si.name IN ({reach})", _SOMETHING_LEFT]
	days = cint(frappe.db.get_value("POS Settings", {"pos_profile": pos_profile}, "return_validity_days"))
	if days > 0:
		kept.append(values.take("si.posting_date >= %s", [add_days(today(), -days)]))
	return kept


def _say_what_came_back(tickets):
	"""Write on each ticket whether something of it can be returned, and what earlier returns gave back."""
	sold = [ticket.name for ticket in tickets if ticket.docstatus == 1 and not ticket.is_return]
	left = {row["name"] for row in _filter_fully_returned([{"name": name} for name in sold])}
	returned = (
		dict(
			frappe.db.sql(
				"""SELECT return_against, SUM(ABS(COALESCE(NULLIF(rounded_total, 0), grand_total)))
				FROM `tabSales Invoice` WHERE docstatus = 1 AND is_return = 1 AND return_against IN %(sold)s
				GROUP BY return_against""",
				{"sold": sold},
			)
		)
		if sold
		else {}
	)
	for ticket in tickets:
		ticket.can_return = ticket.name in left
		ticket.returned = flt(returned.get(ticket.name), 2)


def _say_what_a_card_paid(tickets):
	"""Write on each ticket what a gift card paid of it, and take its code off: whoever reads it can spend the card."""
	for ticket in tickets:
		ticket.paid_by_gift_card = what_a_gift_card_took(ticket)
		for field in ("coupon_code", "posa_coupon_code", "posa_gift_card_amount_used"):
			ticket.pop(field)


def _modes_of(pos_profile):
	return frappe.get_all(
		"POS Payment Method",
		{"parent": pos_profile, "parenttype": "POS Profile"},
		pluck="mode_of_payment",
		order_by="idx",
		limit_page_length=0,
	)


@frappe.whitelist()
def get_tickets(
	pos_profile: str,
	search: str | None = None,
	mode_of_payment: str | None = None,
	from_date: str | None = None,
	to_date: str | None = None,
	to_return: int = 0,
	limit: int = PAGE,
	offset: int = 0,
):
	"""A page of the tickets that hold every word of ``search``: ``{tickets, found, modes}``.

	``found`` is how many there are in all, ``modes`` the ways the till is paid, for the filter. Each ticket is a row of ``get_invoices`` with ``can_return`` (something of it
	is left to return) and ``returned`` (what earlier returns gave back) beside it. With ``to_return``, only the sales a customer may bring back to this till.
	"""
	from pos_next.api.cash_entry import require_till_access

	if not pos_profile:
		frappe.throw(_("POS Profile is required"))
	require_till_access(pos_profile)

	values = _Values()
	kept = ["si.is_pos = 1"]
	if cint(to_return):
		kept += _to_return(pos_profile, values)
	else:
		kept += ["si.docstatus < 2", values.take("si.pos_profile = %s", [pos_profile])]
	if from_date:
		kept.append(values.take("si.posting_date >= %s", [from_date]))
	if to_date:
		kept.append(values.take("si.posting_date <= %s", [to_date]))
	if mode_of_payment:
		kept.append(
			values.take(
				"EXISTS (SELECT 1 FROM `tabSales Invoice Payment` chosen WHERE chosen.parent = si.name AND chosen.amount <> 0 AND chosen.mode_of_payment = %s)",
				[mode_of_payment],
			)
		)
	words = (search or "").split()[:WORDS_MAX]
	if words:
		own_text, lines_read = _own_text(), _lines_are_read()
		phone = _the_phone(search.strip(), values)
		# A phone that is somebody's is looked for alone: word by word, « 079 555 12 34 » is also a ticket of 12:34 of another customer
		if phone and (
			_WHOLE_PHONE.match(search.strip())
			or frappe.db.sql(
				f"SELECT 1 FROM `tabSales Invoice` si WHERE {' AND '.join([*kept, phone])} LIMIT 1", values.held
			)
		):
			kept.append(phone)
		else:
			kept += [_holds(word, own_text, lines_read, values) for word in words]

	where = " AND ".join(kept)
	page = {"at": max(0, cint(offset)), "size": max(1, min(cint(limit) or PAGE, PAGE_MAX))}
	tickets = frappe.db.sql(
		f"""SELECT {", ".join("si." + field for field in _FIELDS)} FROM `tabSales Invoice` si WHERE {where}
		ORDER BY si.posting_date DESC, si.posting_time DESC, si.name DESC LIMIT %(size)s OFFSET %(at)s""",
		{**values.held, **page},
		as_dict=True,
	)
	# A first page that is not full is the whole answer: nothing to count
	found = page["at"] + len(tickets)
	if len(tickets) == page["size"] or (page["at"] and not tickets):
		found = frappe.db.sql(f"SELECT COUNT(*) FROM `tabSales Invoice` si WHERE {where}", values.held)[0][0]
	tell_of_the_page(tickets, pos_profile)
	_say_what_came_back(tickets)
	_say_what_a_card_paid(tickets)
	return {"tickets": tickets, "found": found, "modes": _modes_of(pos_profile)}
