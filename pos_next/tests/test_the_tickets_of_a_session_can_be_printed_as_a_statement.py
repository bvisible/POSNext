# //// Neoffice — added file (no upstream equivalent).
"""The tickets of a closing are printed as a statement with a box per ticket (20.12.2026).

A till that is not wired to its card terminal gets a mode of payment wrong now and then (cash typed for card). The manager finds it by holding
the list of the tickets against the terminal's own slip and marking what matches, before the closing: the screen gives the list as it stands
(its filters, its order, what is ticked) and the server draws it on an A4 sheet. It never trusts the names it is given: the sessions are read
again with the access of the ticket list, and a name that is not in them is not printed.
"""

import json
from unittest.mock import patch

import frappe
from frappe import _
from frappe.tests.utils import FrappeTestCase

from pos_next.api import eod_report, tickets_statement
from pos_next.tests.test_the_closing_report_belongs_to_its_cashier import _open
from pos_next.tests.test_the_tickets_of_a_session_are_listed_for_searching import _card_mode, _sold
from pos_next.tests.test_till_closing_needs_the_till import (
	CASHIER_ROLE,
	DESK,
	MANAGER,
	MANAGER_ROLE,
	OTHER_TILL,
	PROFILE,
	TILL,
	_as,
	_till,
)
from pos_next.tests.test_till_writes_need_the_till import _user

PDF = b"%PDF-1.4 the statement"
# What the sheet draws for a ticket that was ticked (the tick inside the box)
TICK = "M2.2 5.3l2.1 2.1 3.6-4.4"


class TestTheTicketsOfASessionCanBePrintedAsAStatement(FrappeTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		_user(TILL, [CASHIER_ROLE], "System User")
		_user(OTHER_TILL, [CASHIER_ROLE], "System User")
		_user(DESK, ["Blogger"], "System User")
		_user(MANAGER, [MANAGER_ROLE], "System User")
		self.till = _till()
		self.cash = self.till.mode
		self.card = _card_mode(self.till.company)
		self.shift = _open(TILL, self.till)
		self.other_shift = _open(OTHER_TILL, self.till)
		# Chrome is not what is tested: what it is given, and what is done with its file, is.
		self.rendered = []
		pdf = patch.object(
			eod_report,
			"chrome_pdf",
			side_effect=lambda html, options: self.rendered.append((html, options)) or PDF,
		)
		pdf.start()
		self.addCleanup(pdf.stop)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		frappe.local.response.pop("filecontent", None)

	def _statement(self, user, tickets, checked=(), filters=(), shifts_asked=None):
		_as(
			user,
			tickets_statement.get_statement_pdf,
			PROFILE,
			shifts_asked,
			json.dumps(list(tickets)),
			json.dumps(list(checked)),
			json.dumps(list(filters)),
		)
		return self.rendered[-1][0]

	# ------------------------------------------------------------------------------------------------ the sheet
	def test_a_cashier_prints_the_tickets_named_in_the_order_named_with_the_ticked_ones_marked(self):
		first = _sold(self.till, self.shift, 30, {self.cash: 30}, at="10:05:00")
		second = _sold(self.till, self.shift, 12.5, {self.card: 12.5}, at="11:40:00")

		html = self._statement(TILL, [first.name, second.name], checked=[second.name])

		self.assertLess(html.index(first.name), html.index(second.name))
		self.assertEqual(html.count(TICK), 1)
		self.assertEqual(frappe.local.response.type, "pdf")
		self.assertEqual(frappe.local.response.filecontent, PDF)
		self.assertEqual(frappe.local.response.filename, f"tickets-{frappe.scrub(PROFILE)}.pdf")

	def test_the_sheet_is_a4_with_its_own_margins_so_that_nothing_is_cut(self):
		sale = _sold(self.till, self.shift, 30, {self.cash: 30})

		self._statement(TILL, [sale.name])

		options = self.rendered[-1][1]
		self.assertEqual((options["page-width"], options["page-height"]), ("210mm", "297mm"))
		for side in ("top", "bottom", "left", "right"):
			self.assertEqual(options[f"margin-{side}"], "12mm")

	def test_the_sheet_says_what_narrows_the_list_and_what_each_mode_took(self):
		cash = _sold(self.till, self.shift, 30, {self.cash: 30}, at="10:05:00")
		card = _sold(self.till, self.shift, 12.5, {self.card: 12.5}, at="11:40:00")

		html = self._statement(TILL, [cash.name, card.name], checked=[card.name], filters=["Payment: Card"])

		self.assertIn("Payment: Card", html)
		self.assertIn(_("Ticked {0} of {1}").format(1, 2), html)
		# card: listed 12.50, ticked 12.50, left 0.00; cash: listed 30.00, ticked 0.00, left 30.00
		self.assertRegex(
			html,
			rf"{self.card}</td><td class=\"n\">12\.50</td><td class=\"n\">12\.50</td><td class=\"n\">0\.00</td>",
		)
		self.assertRegex(
			html,
			rf"{self.cash}</td><td class=\"n\">30\.00</td><td class=\"n\">0\.00</td><td class=\"n\">30\.00</td>",
		)
		self.assertRegex(
			html,
			rf"{_('Total')}</td><td class=\"n\">42\.50</td><td class=\"n\">12\.50</td><td class=\"n\">30\.00</td>",
		)

	def test_what_the_screen_says_is_written_as_text_never_as_html(self):
		sale = _sold(self.till, self.shift, 30, {self.cash: 30})

		html = self._statement(TILL, [sale.name], filters=["Search: <script>alert(1)</script>"])

		self.assertNotIn("<script>alert(1)</script>", html)
		self.assertIn("&lt;script&gt;alert(1)&lt;/script&gt;", html)

	# ------------------------------------------------------------------------------------------------ who may print what
	def test_a_name_that_is_not_in_the_sessions_is_not_printed(self):
		mine = _sold(self.till, self.shift, 30, {self.cash: 30})
		theirs = _sold(self.till, self.other_shift, 8, {self.cash: 8})

		html = self._statement(TILL, [mine.name, theirs.name, "SINV-NOT-THERE"])

		self.assertIn(mine.name, html)
		self.assertNotIn(theirs.name, html)
		self.assertNotIn("SINV-NOT-THERE", html)

	def test_nothing_is_printed_when_none_of_the_names_is_in_the_sessions(self):
		theirs = _sold(self.till, self.other_shift, 8, {self.cash: 8})

		with self.assertRaises(frappe.ValidationError):
			self._statement(TILL, [theirs.name])

		self.assertEqual(self.rendered, [])

	def test_a_till_manager_prints_the_tickets_of_every_session_with_the_cashier_of_each(self):
		one = _sold(self.till, self.shift, 30, {self.cash: 30}, at="10:05:00")
		two = _sold(self.till, self.other_shift, 8, {self.card: 8}, at="12:00:00")

		html = self._statement(MANAGER, [two.name, one.name], shifts_asked=[self.shift, self.other_shift])

		self.assertLess(html.index(two.name), html.index(one.name))
		self.assertIn(frappe.db.get_value("User", TILL, "full_name"), html)
		self.assertIn(frappe.db.get_value("User", OTHER_TILL, "full_name"), html)

	def test_a_single_cashier_gets_no_cashier_column(self):
		sale = _sold(self.till, self.shift, 30, {self.cash: 30})

		html = self._statement(TILL, [sale.name])

		self.assertNotIn(f"<th>{_('Cashier')}</th>", html)

	def test_someone_who_works_at_no_till_prints_nothing(self):
		sale = _sold(self.till, self.shift, 30, {self.cash: 30})

		with self.assertRaises(frappe.PermissionError):
			self._statement(DESK, [sale.name])

		self.assertEqual(self.rendered, [])

	def test_a_cashier_cannot_print_the_other_cashiers_session(self):
		theirs = _sold(self.till, self.other_shift, 8, {self.cash: 8})

		with self.assertRaises(frappe.PermissionError):
			self._statement(TILL, [theirs.name], shifts_asked=[self.other_shift])

		self.assertEqual(self.rendered, [])

	def test_a_till_that_hides_the_expected_amounts_gives_the_statement_to_a_till_manager_only(self):
		sale = _sold(self.till, self.shift, 30, {self.cash: 30})
		frappe.db.set_value(
			"POS Settings", {"pos_profile": PROFILE}, {"enabled": 1, "hide_expected_amount": 1}
		)

		with self.assertRaises(frappe.PermissionError):
			self._statement(TILL, [sale.name])
		self._statement(MANAGER, [sale.name], shifts_asked=[self.shift])

		self.assertEqual(len(self.rendered), 1)

	def test_names_that_are_not_a_list_of_texts_are_refused(self):
		with self.assertRaises(frappe.PermissionError):
			_as(TILL, tickets_statement.get_statement_pdf, PROFILE, None, json.dumps([1, 2]), "[]", "[]")
		self.assertEqual(self.rendered, [])
