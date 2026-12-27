# //// Neoffice — added file (no upstream equivalent).
"""The invoice history of the till offers the correction of how a ticket was paid (asked on 27.12.2026).

The correction (`ticket_correction.correct_ticket`) was reached from the closing only: the person who sees the mistake right after the sale
had to wait for the end of the day. The history lists every ticket of the till, of every session: for the page it shows, it asks which of
them the caller may correct, and why the others are not. The answer is the correction's own rule, and it gives nothing to the cashier of a
till that hides the expected amounts.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt

from pos_next.api import shifts, ticket_correction
from pos_next.offered import ensure_offered_field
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
	_closing,
	_till,
)
from pos_next.tests.test_till_writes_need_the_till import _user


class TestTheInvoiceHistoryOffersTheCorrectionOfATicket(FrappeTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		# A column is made outside the test's transaction: a fresh CI site has neither patches nor after_migrate
		ensure_offered_field()

	def setUp(self):
		frappe.set_user("Administrator")
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		_user(TILL, [CASHIER_ROLE], "System User")
		_user(OTHER_TILL, [CASHIER_ROLE], "System User")
		_user(MANAGER, [MANAGER_ROLE, CASHIER_ROLE, "Retail"], "System User")
		self.till = _till()
		self.cash = self.till.mode
		self.card = _card_mode(self.till.company)
		profile = frappe.get_doc("POS Profile", PROFILE)
		profile.append("payments", {"mode_of_payment": self.card})
		profile.save(ignore_permissions=True)
		self.shift = _open(TILL, self.till)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()

	def _ask(self, names, user=TILL, profile=PROFILE):
		return _as(user, ticket_correction.corrections_of_the_history, profile, json.dumps(names))

	def test_a_ticket_of_the_open_session_is_offered_with_what_the_correction_window_needs(self):
		# 40 handed over for 30: the correction starts from the 30 that stayed in the drawer, as the list of the closing does
		sold = _sold(self.till, self.shift, 30, {self.cash: 40}, at="12:05:00", change_amount=10)

		answer = self._ask([sold.name])

		self.assertTrue(answer["can_correct"])
		self.assertIn(self.card, answer["modes"])
		ticket = answer["tickets"][sold.name]
		self.assertTrue(ticket["correctable"], ticket)
		self.assertEqual((ticket["name"], ticket["time"]), (sold.name, "12:05"))
		self.assertEqual(
			[(row["mode_of_payment"], flt(row["amount"])) for row in ticket["payments"]], [(self.cash, 30)]
		)

	def test_what_the_history_offers_is_what_the_correction_does(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30}, at="12:05:00")
		self.assertTrue(self._ask([sold.name])["tickets"][sold.name]["correctable"])

		done = _as(
			TILL,
			ticket_correction.correct_ticket,
			sold.name,
			json.dumps([{"mode_of_payment": self.card, "amount": 30}]),
			"Chosen by mistake",
		)

		# The ticket sold again is offered in its turn, with its new payment, and the cancelled one is not
		after = self._ask([sold.name, done["corrected"]])["tickets"]
		self.assertNotIn(sold.name, after)
		self.assertTrue(after[done["corrected"]]["correctable"])
		self.assertEqual(
			[(row["mode_of_payment"], flt(row["amount"])) for row in after[done["corrected"]]["payments"]],
			[(self.card, 30)],
		)

	def test_a_ticket_of_a_closed_session_says_why_not(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30})
		_as(TILL, shifts.submit_closing_shift, json.dumps(_closing(TILL, self.shift, self.till)))

		for user in (TILL, MANAGER):
			ticket = self._ask([sold.name], user=user)["tickets"][sold.name]
			self.assertFalse(ticket["correctable"])
			self.assertIn("closed", ticket["why_not"])

	def test_a_colleague_s_ticket_is_the_colleague_s_or_the_manager_s_to_correct(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30})

		ticket = self._ask([sold.name], user=OTHER_TILL)["tickets"][sold.name]
		self.assertFalse(ticket["correctable"])
		self.assertIn("till manager", ticket["why_not"])
		# What the drawer of a colleague took is not handed over with the refusal
		self.assertEqual(ticket["payments"], [])

		self.assertTrue(self._ask([sold.name], user=MANAGER)["tickets"][sold.name]["correctable"])

	def test_the_reason_is_the_correction_s_own(self):
		sold = _sold(self.till, self.shift, 30, {self.card: 30})

		with patch.object(ticket_correction, "_provider_modes", return_value={self.card}):
			ticket = self._ask([sold.name])["tickets"][sold.name]

		self.assertFalse(ticket["correctable"])
		self.assertIn("payment provider", ticket["why_not"])

	def test_a_draft_a_return_and_a_sale_of_no_session_have_nothing_to_offer(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30})
		back = _sold(
			self.till,
			self.shift,
			-30,
			{self.cash: -30},
			at="10:30:00",
			is_return=1,
			return_against=sold.name,
			items=[{"item_code": sold.items[0].item_code, "qty": -1, "rate": 30, "price_list_rate": 30}],
		)
		alone = _sold(self.till, self.shift, 12, {self.cash: 12}, at="11:00:00")
		frappe.db.set_value("Sales Invoice", alone.name, "posa_pos_opening_shift", None)

		answer = self._ask([back.name, alone.name, "no-such-ticket"])

		self.assertEqual(answer["tickets"], {})

	def test_a_ticket_of_another_till_is_not_answered(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30})
		frappe.db.set_value("Sales Invoice", sold.name, "pos_profile", None)

		self.assertEqual(self._ask([sold.name], user=MANAGER)["tickets"], {})

	def test_a_till_that_hides_the_expected_amounts_offers_it_to_its_manager_only(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30})
		frappe.db.set_value(
			"POS Settings", {"pos_profile": PROFILE}, {"enabled": 1, "hide_expected_amount": 1}
		)

		self.assertEqual(self._ask([sold.name]), {"can_correct": False, "modes": [], "tickets": {}})
		self.assertTrue(self._ask([sold.name], user=MANAGER)["tickets"][sold.name]["correctable"])

	def test_a_visitor_is_refused(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30})
		with self.assertRaises(frappe.PermissionError):
			self._ask([sold.name], user="Guest")

	def test_only_a_page_of_names_is_read(self):
		for names in ({"name": ["like", "%"]}, [["like", "%"]], "FA-1", [f"T-{i}" for i in range(101)]):
			with self.assertRaises(frappe.PermissionError):
				self._ask(names)
