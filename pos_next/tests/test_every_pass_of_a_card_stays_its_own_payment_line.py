# //// Neoffice — added file (no upstream equivalent).
"""A customer who passes the card three times for one ticket leaves three payment lines on it (20.12.2026).

The till used to add the passes into one amount: with the card terminal not wired to the till, the manager holding the tickets against the
terminal's own slips found one ticket with 30 for three slips (10, 12 and 8). The till now sends one payment line per pass; this proves that what
sits behind it keeps them as they came: the submitted ticket, the list of the tickets, the sheet that is printed and the closing figure (which is
still the sum of the passes).
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

from pos_next.api import eod_report, shift_tickets, shifts, tickets_statement
from pos_next.tests.test_the_closing_report_belongs_to_its_cashier import _open
from pos_next.tests.test_the_tickets_of_a_session_are_listed_for_searching import _card_mode, _sold
from pos_next.tests.test_till_closing_needs_the_till import (
	CASHIER_ROLE,
	MANAGER,
	MANAGER_ROLE,
	OTHER_TILL,
	PROFILE,
	TILL,
	_as,
	_till,
)
from pos_next.tests.test_till_writes_need_the_till import _user

PASSES = (10, 12, 8)


class TestEveryPassOfACardStaysItsOwnPaymentLine(FrappeTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		_user(TILL, [CASHIER_ROLE], "System User")
		# The helper that builds the till assigns both cashiers to it: a site where no other test left the second one behind has none
		_user(OTHER_TILL, [CASHIER_ROLE], "System User")
		_user(MANAGER, [MANAGER_ROLE], "System User")
		self.till = _till()
		self.cash = self.till.mode
		self.card = _card_mode(self.till.company)
		self.shift = _open(TILL, self.till)
		# One ticket of 30 paid by three passes of the card, in that order, then one of 20 paid in cash
		self.ticket = _sold(
			self.till,
			self.shift,
			sum(PASSES),
			{},
			at="10:00:00",
			payments=[{"mode_of_payment": self.card, "amount": amount} for amount in PASSES],
		)
		self.cash_ticket = _sold(self.till, self.shift, 20, {self.cash: 20}, at="11:00:00")

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		frappe.local.response.pop("filecontent", None)

	def test_the_submitted_ticket_keeps_one_line_per_pass_in_the_order_they_were_made(self):
		lines = frappe.get_all(
			"Sales Invoice Payment",
			filters={"parent": self.ticket.name},
			fields=["mode_of_payment", "amount"],
			order_by="idx",
		)

		self.assertEqual(self.ticket.docstatus, 1)
		self.assertEqual(
			[(line.mode_of_payment, line.amount) for line in lines], [(self.card, a) for a in PASSES]
		)
		self.assertEqual(self.ticket.paid_amount, sum(PASSES))

	def test_the_list_of_the_tickets_gives_each_pass_so_it_can_be_held_against_a_slip(self):
		listed = _as(TILL, shift_tickets.get_shift_tickets, PROFILE, None)

		ticket = next(row for row in listed["tickets"] if row["name"] == self.ticket.name)
		self.assertEqual(
			[(p["mode_of_payment"], p["amount"]) for p in ticket["payments"]],
			[(self.card, a) for a in PASSES],
		)

	def test_the_closing_expects_the_three_passes_as_one_card_amount(self):
		data = _as(TILL, shifts.get_closing_shift_data, self.shift)

		card = next(row for row in data["payment_reconciliation"] if row["mode_of_payment"] == self.card)
		self.assertEqual(card["expected_amount"], sum(PASSES))

	def test_the_statement_prints_each_pass_on_its_own_line(self):
		sent = []
		with patch.object(
			eod_report, "chrome_pdf", side_effect=lambda html, options: sent.append(html) or b"%PDF"
		):
			_as(
				MANAGER,
				tickets_statement.get_statement_pdf,
				PROFILE,
				# A till manager names the session: with none named the list is the caller's own open session, and the manager has none
				json.dumps([self.shift]),
				json.dumps([self.ticket.name]),
				json.dumps([]),
				json.dumps([]),
			)

		html = sent[-1]
		for amount in PASSES:
			self.assertIn(f"{self.card} {amount:.2f}", html)
