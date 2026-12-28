# //// Neoffice — added file (no upstream equivalent).
"""The till's tickets are searched on the server, over all of them (asked on 28.12.2026).

The invoice history searched the tickets it had loaded, by number and by customer: « carpaccio » found nothing, and a ticket of the week before was not found before the
list was scrolled to it. ``get_tickets`` finds a ticket by anything it says: its number, customer, table, date, amount, way of paying and lines. It also says what can still be
returned: a ticket of which one dish came back offered no second return, since ERPNext calls it « Credit Note Issued » from the first one on.

The tickets are sold and returned by the till's own server path, in the cashier's session. Rolled back.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import add_days, flt, formatdate, nowdate

from pos_next.api import invoices, ticket_history
from pos_next.tests.test_till_writes_need_the_till import (
	CASHIER_ROLE,
	OTHER_TILL,
	TILL,
	_sale,
	_till_fixture,
	_user,
)

# A desk account assigned to the till, whose roles read no invoice
NO_INVOICE_RIGHT = "essais+ticket-search-kitchen@neoemail.ch"


class TestATicketIsFoundByAnythingItSays(FrappeTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		self.account_flag = frappe.flags.ignore_account_permission
		# The till's own path commits: a no-op keeps the test inside the transaction tearDown rolls back
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		_user(TILL, [CASHIER_ROLE], "System User")
		_user(OTHER_TILL, [CASHIER_ROLE], "System User")
		_user(NO_INVOICE_RIGHT, ["Blogger"], "System User")
		self.fx = _till_fixture()
		profile = frappe.get_doc("POS Profile", self.fx.profile)
		profile.append("applicable_for_users", {"user": NO_INVOICE_RIGHT})
		profile.save(ignore_permissions=True)
		self.old = self._sold(
			[("Carpaccio de bœuf", 2), ("Espresso", 1), ("Eau plate", 1), ("Rœsti maison", 1)], days_ago=9
		)
		self.lunch = self._sold([("Tartare de saumon", 8)], days_ago=1)
		self.last = self._sold([("Espresso", 18)])

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		frappe.flags.ignore_account_permission = self.account_flag

	# ---- scenery ----

	def _sold(self, lines, days_ago=0, user=TILL, profile=None):
		"""A ticket of these dishes at 10.00 each, sold and paid at the till. The fixture has one item: the names are written on the lines."""
		total = 10 * sum(qty for _name, qty in lines)
		sale = _sale(
			self.fx,
			pos_profile=profile or self.fx.profile,
			items=[
				{"item_code": self.fx.item, "qty": qty, "rate": 10, "price_list_rate": 10}
				for _name, qty in lines
			],
			payments=[{"mode_of_payment": self.fx.mode, "amount": total}],
		)
		frappe.set_user(user)
		try:
			name = invoices.update_invoice(json.dumps(sale))["name"]
			invoices.submit_invoice(invoice=json.dumps({**sale, "name": name}), data="{}")
		finally:
			frappe.set_user("Administrator")
		rows = frappe.get_all("Sales Invoice Item", {"parent": name}, pluck="name", order_by="idx asc")
		for row, (dish, _qty) in zip(rows, lines, strict=True):
			frappe.db.set_value("Sales Invoice Item", row, "item_name", dish)
		frappe.db.set_value(
			"Sales Invoice",
			name,
			{"posting_date": add_days(nowdate(), -days_ago), "posting_time": "12:34:00"},
		)
		return name

	def _brought_back(self, ticket, qty, line=0):
		"""So many of a line of a ticket, returned at the till as its window sends them."""
		sold = frappe.get_doc("Sales Invoice", ticket)
		row = sold.items[line]
		credit = {
			"doctype": "Sales Invoice",
			"pos_profile": sold.pos_profile,
			"customer": sold.customer,
			"company": sold.company,
			"is_return": 1,
			"return_against": ticket,
			"update_outstanding_for_self": 0,
			"is_pos": 1,
			"update_stock": 1,
			"items": [
				{
					"item_code": row.item_code,
					"qty": -qty,
					"rate": row.rate,
					"warehouse": row.warehouse,
					"uom": row.uom,
					"conversion_factor": 1,
					"sales_invoice_item": row.name,
				}
			],
			"payments": [{"mode_of_payment": self.fx.mode, "amount": -10 * qty}],
		}
		frappe.set_user(TILL)
		try:
			return invoices.submit_invoice(invoice=json.dumps(credit), data="{}")["name"]
		finally:
			frappe.set_user("Administrator")

	def _asked(self, search=None, user=TILL, **kwargs):
		frappe.set_user(user)
		try:
			return ticket_history.get_tickets(self.fx.profile, search=search, **kwargs)
		finally:
			frappe.set_user("Administrator")

	def _found(self, search=None, **kwargs):
		return [ticket.name for ticket in self._asked(search, **kwargs)["tickets"]]

	# ---- what finds a ticket ----

	def test_without_a_word_every_ticket_of_the_till_the_newest_first(self):
		self.assertEqual(self._found(), [self.last, self.lunch, self.old])

	def test_an_article_finds_it_wherever_it_stands_on_the_ticket_and_however_it_is_written(self):
		for typed in ("carpaccio", "CARPACCIO", "boeuf", "bœuf", "rosti", "roesti", "carp"):
			self.assertEqual(self._found(typed), [self.old], typed)
		self.assertEqual(self._found("espresso"), [self.last, self.old])

	def test_the_description_and_the_code_of_an_article_find_it(self):
		line = frappe.db.get_value("Sales Invoice Item", {"parent": self.lunch}, "name")
		frappe.db.set_value("Sales Invoice Item", line, "description", "<p>Coupé au couteau, câpres</p>")

		self.assertEqual(self._found("couteau"), [self.lunch])
		self.assertEqual(self._found(self.fx.item), [self.last, self.lunch, self.old])

	def test_its_number_finds_it(self):
		self.assertEqual(self._found(self.lunch), [self.lunch])

	def test_its_customer_and_its_phone_find_it(self):
		frappe.db.set_value(
			"Sales Invoice",
			self.old,
			{"customer_name": "Marguerite Aebischer", "contact_mobile": "+41 79 555 01 02"},
		)

		self.assertEqual(self._found("aebischer"), [self.old])
		self.assertEqual(self._found("555"), [self.old])

	def test_its_total_finds_it_and_no_other_total_that_holds_the_same_figures(self):
		for typed in ("80", "80.00", "80,00", "80.0"):
			found = self._asked(typed)["tickets"]
			by_total = [ticket.name for ticket in found if flt(ticket.grand_total) == 80]
			self.assertEqual(by_total, [self.lunch], typed)
		# 180.00 is not found by « 80.00 »
		self.assertNotIn(self.last, self._found("80.00"))

	def test_its_day_and_its_time_find_it(self):
		day = formatdate(add_days(nowdate(), -9), "dd.MM.yyyy")

		self.assertEqual(self._found(day), [self.old])
		self.assertEqual(self._found(f"{day} 12:34"), [self.old])

	def test_every_word_must_be_on_the_ticket_wherever_it_is(self):
		frappe.db.set_value("Sales Invoice", self.last, "customer_name", "Marguerite Aebischer")

		self.assertEqual(self._found("aebischer espresso"), [self.last])
		self.assertEqual(self._found("aebischer carpaccio"), [])
		self.assertEqual(self._found("espresso carpaccio"), [self.old])

	def test_an_underscore_is_a_letter_like_another(self):
		self.assertEqual(self._found("c_rpaccio"), [])

	def test_a_percent_is_one_too(self):
		self.assertEqual(self._found("%"), [])
		self.assertEqual(self._found("c%paccio"), [])
		row = frappe.db.get_value("Sales Invoice Item", {"parent": self.last}, "name")
		frappe.db.set_value("Sales Invoice Item", row, "item_name", "Sirop 50% fruit")
		self.assertEqual(self._found("50%"), [self.last])

	def test_a_phone_is_found_however_it_is_dialled(self):
		"""Seen on osiris on 28.12.2026: kept « +41 79 555 12 34 », it was found by none of the ways a person here says it."""
		frappe.db.set_value("Sales Invoice", self.last, "contact_mobile", "+41 79 555 12 34")
		frappe.db.set_value("Sales Invoice", self.old, "contact_mobile", "0795559876")
		for dialled in ("079 555 12 34", "0795551234", "41795551234", "+41 79 555 12 34", "0041 79 555 12 34", "+41 (0)79 555.12.34", "555 12 34", "079 555 12"):
			with self.subTest(dialled):
				self.assertEqual(self._found(dialled), [self.last])
		self.assertEqual(self._found("+41 79 555 98 76"), [self.old])
		self.assertEqual(self._found("079 555 00 00"), [])
		# Figures that are nobody's phone are words like others: here the number of a ticket
		digits = [part for part in self.lunch.split("-") if part.isdigit()]
		if len("".join(digits)) >= 6:
			self.assertEqual(self._found(" ".join(digits)), [self.lunch])

	# ---- the filters, the pages ----

	def test_the_way_it_was_paid_and_the_days_narrow_the_list(self):
		self.assertEqual(self._found(mode_of_payment=self.fx.mode), [self.last, self.lunch, self.old])
		self.assertEqual(self._found(mode_of_payment="No such mode"), [])
		self.assertEqual(self._found("espresso", from_date=add_days(nowdate(), -1)), [self.last])
		self.assertEqual(self._found(to_date=add_days(nowdate(), -2)), [self.old])

	def test_the_pages_follow_each_other_and_say_how_many_there_are_in_all(self):
		first, second = self._asked(limit=2), self._asked(limit=2, offset=2)

		self.assertEqual([ticket.name for ticket in first["tickets"]], [self.last, self.lunch])
		self.assertEqual([ticket.name for ticket in second["tickets"]], [self.old])
		self.assertEqual((first["found"], second["found"]), (3, 3))
		self.assertEqual(self._asked("espresso", limit=1)["found"], 2)
		self.assertEqual(first["modes"], [self.fx.mode])

	def test_a_row_is_the_one_of_the_history(self):
		history = {row.name: row for row in self._as_cashier(lambda: invoices.get_invoices(self.fx.profile))}
		ticket = self._asked("carpaccio")["tickets"][0]

		for said in (
			"items",
			"items_preview",
			"items_count",
			"payments",
			"grand_total",
			"status",
			"customer_name",
		):
			self.assertEqual(ticket[said], history[self.old][said], said)
		# How it was paid is said with its amounts, the change taken off the cash (28.12.2026): the row says which one is cash, and what went back
		self.assertEqual(ticket["payments"][0]["type"], frappe.db.get_value("Mode of Payment", self.fx.mode, "type"))
		self.assertEqual(ticket["change_amount"], 0)

	def _as_cashier(self, read):
		frappe.set_user(TILL)
		try:
			return read()
		finally:
			frappe.set_user("Administrator")

	# ---- what can still be returned ----

	def test_a_ticket_returned_in_part_can_be_returned_again_and_says_what_came_back(self):
		self._brought_back(self.old, 1)

		ticket = self._asked("carpaccio", limit=10)["tickets"][-1]
		self.assertEqual((ticket.name, ticket.can_return, ticket.returned), (self.old, True, 10))

	def test_a_ticket_returned_whole_cannot_be(self):
		credit = self._brought_back(self.lunch, 8)

		rows = {ticket.name: ticket for ticket in self._asked()["tickets"]}
		self.assertEqual((rows[self.lunch].can_return, rows[self.lunch].returned), (False, 80))
		self.assertFalse(rows[credit].can_return)
		self.assertTrue(rows[self.last].can_return)

	def test_the_list_to_return_holds_the_sales_of_every_till_of_which_something_is_left(self):
		credit = self._brought_back(self.lunch, 8)
		self._brought_back(self.old, 1)
		elsewhere = self._sold([("Carpaccio de bœuf", 1)], user=OTHER_TILL, profile=self.fx.other_profile)

		listed = self._found(to_return=1, limit=200)
		self.assertIn(elsewhere, listed)
		self.assertIn(self.old, listed)
		self.assertNotIn(self.lunch, listed)
		self.assertNotIn(credit, listed)
		# The history stays the one of the till
		self.assertNotIn(elsewhere, self._found())
		self.assertIn(elsewhere, self._found("carpaccio", to_return=1))

	def test_the_list_to_return_stops_where_the_till_stops_taking_returns(self):
		with patch.object(frappe.db, "get_value", side_effect=self._seven_days(frappe.db.get_value)):
			listed = self._found(to_return=1, limit=200)

		self.assertIn(self.lunch, listed)
		self.assertNotIn(self.old, listed)

	@staticmethod
	def _seven_days(real):
		def get_value(doctype, filters=None, fieldname="name", *args, **kwargs):
			return (
				7
				if fieldname == "return_validity_days"
				else real(doctype, filters, fieldname, *args, **kwargs)
			)

		return get_value

	def test_the_refund_window_is_told_what_the_ticket_came_to_and_what_came_back(self):
		self._brought_back(self.old, 1)

		told = self._as_cashier(lambda: invoices.prepare_return_invoice(self.old))["_original_invoice"]
		self.assertEqual(flt(told["rounded_total"]) or flt(told["grand_total"]), 50)
		self.assertEqual(told["already_refunded"], 10)

	# ---- who may ask ----

	def test_an_account_that_reads_no_invoice_finds_no_ticket_by_its_lines(self):
		self.assertEqual(self._found("carpaccio", user=NO_INVOICE_RIGHT), [])
		self.assertEqual(self._found(self.old, user=NO_INVOICE_RIGHT), [self.old])

	def test_somebody_of_another_till_is_refused(self):
		_user(OTHER_TILL, ["Blogger"], "System User")

		with self.assertRaises(frappe.PermissionError):
			self._asked(user=OTHER_TILL)
