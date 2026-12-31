# //// Neoffice — added file (no upstream equivalent).
"""Another application collects on its own screen (a car's invoice in Auto) and asks two things of the till (31.12.2026,
pos_next.counter_payments): which till is this person's (`own_till`), before any money is taken, and whether a session still counts a
payment written minutes after it was asked for, by a provider's answer (`count_if_still_open`), which is refused for no reason: the money
is already there.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import add_days, nowdate

from pos_next import counter_payments
from pos_next.api import shifts
from pos_next.tests.test_the_closing_report_belongs_to_its_cashier import _open
from pos_next.tests.test_the_shops_money_at_the_counter_is_in_the_tills_day import _the_field
from pos_next.tests.test_till_closing_needs_the_till import (
	CASHIER_ROLE,
	DESK,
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


class TestAnotherApplicationAsksForThePersonsTill(FrappeTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		_the_field()

	def setUp(self):
		frappe.set_user("Administrator")
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		self.addCleanup(frappe.db.rollback)
		self.addCleanup(frappe.set_user, "Administrator")
		for user in (TILL, OTHER_TILL, DESK):
			_user(user, [CASHIER_ROLE], "System User")
		_user(MANAGER, [MANAGER_ROLE], "System User")
		self.till = _till()
		self.currency = frappe.get_cached_value("Company", self.till.company, "default_currency")
		self.shift = _open(TILL, self.till)

	def own(self, user, **changes):
		asked = {"company": self.till.company, "currency": self.currency, **changes}
		return _as(user, lambda: counter_payments.own_till(**asked))

	def still_open(self, **changes):
		asked = {
			"session": self.shift,
			"company": self.till.company,
			"mode_of_payment": self.till.mode,
			**changes,
		}
		# a provider's answer comes in nobody's name
		return _as("Guest", lambda: counter_payments.count_if_still_open(**asked))

	# ------------------------------------------------------------------------------------------- whose till, before the money
	def test_the_session_a_cashier_opened_is_her_till(self):
		own = self.own(TILL)

		self.assertEqual(own["session"]["name"], self.shift)
		self.assertEqual(own["session"]["till"], PROFILE)
		self.assertIn(self.till.mode, [mode["name"] for mode in own["session"]["modes"]])

	def test_a_cashier_who_has_not_opened_is_told_which_till_is_hers(self):
		own = self.own(OTHER_TILL)

		self.assertIsNone(own["session"])
		self.assertEqual(own["tills"], [PROFILE])

	def test_a_person_of_no_till_has_none_even_beside_an_open_one(self):
		self.assertEqual(self.own(DESK), {"session": None, "tills": []})

	def test_a_till_manager_does_not_collect_in_somebody_elses_session(self):
		"""`open_sessions` offers him everybody's: the money he takes would be counted in the name of another."""
		self.assertEqual(self.own(MANAGER), {"session": None, "tills": []})

	def test_a_till_switched_off_is_nobodys(self):
		frappe.db.set_value("POS Profile", PROFILE, "disabled", 1)

		self.assertEqual(self.own(OTHER_TILL)["tills"], [])

	def test_the_till_of_another_company_does_not_count_here(self):
		self.assertEqual(self.own(TILL, company="_PNXT no such company"), {"session": None, "tills": []})

	def test_a_site_not_migrated_yet_asks_nobody_to_open_a_till(self):
		"""No session could count the money there: the application collects as it did before."""
		with patch.object(counter_payments, "_has_the_field", return_value=False):
			self.assertEqual(self.own(OTHER_TILL), {"session": None, "tills": []})

	def test_the_session_a_person_had_open_that_day_is_found_for_what_is_written_later(self):
		"""Cash noted on a draft by one person, written when another validates the invoice."""
		company = self.till.company

		self.assertEqual(counter_payments.session_opened_by(TILL, company, nowdate()), self.shift)
		self.assertIsNone(counter_payments.session_opened_by(TILL, company, add_days(nowdate(), -1)))
		self.assertIsNone(counter_payments.session_opened_by(OTHER_TILL, company, nowdate()))

	# -------------------------------------------------------------------------------- the money is there, minutes after it was asked
	def test_a_session_still_open_counts_it_and_says_that_its_money_moved(self):
		"""The stamp a closing under way reads under its lock (`refuse_a_payment_not_counted`): without it, the closing would miss this payment."""
		seen = frappe.db.get_value("POS Opening Shift", self.shift, "modified")

		self.assertEqual(self.still_open(), {counter_payments.SESSION_FIELD: self.shift})

		self.assertNotEqual(frappe.db.get_value("POS Opening Shift", self.shift, "modified"), seen)

	def test_a_session_closed_meanwhile_counts_nothing_and_refuses_nothing(self):
		_as(TILL, shifts.submit_closing_shift, json.dumps(_closing(TILL, self.shift, self.till)))

		self.assertEqual(self.still_open(), {})

	def test_a_session_that_does_not_concern_this_money_counts_nothing(self):
		self.assertEqual(self.still_open(company="_PNXT no such company"), {})
		self.assertEqual(self.still_open(mode_of_payment="_PNXT no such mode"), {})
		self.assertEqual(self.still_open(session="_PNXT no such session"), {})
