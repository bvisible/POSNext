# //// Neoffice — added file (no upstream equivalent).
"""Once a session is closed, its screen stays on it and says it (validated on 28.12.2026).

The till opened the window of the next session half a second after the closing, and a pad closed from the main till learned it at the next payment only.
``closed_session.get_closed_session`` says who closed the session and when, the figures of its Z, the people closed with it, and the cash a person without a float hands in; the
screens of that person are told as soon as the closing is made. The sessions are opened and closed by the cashiers and the till manager, through the till's own paths. Rolled back.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import get_fullname

from pos_next.api import closed_session, open_shifts, shifts
from pos_next.cash_float import FIELD
from pos_next.tests.test_the_closing_report_belongs_to_its_cashier import _open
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


class TestAClosedSessionSaysItsEnd(FrappeTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		for user in (TILL, OTHER_TILL, DESK):
			_user(user, [CASHIER_ROLE], "System User")
		_user(MANAGER, [MANAGER_ROLE], "System User")
		self.till = _till()
		self.shift = _open(TILL, self.till)
		self.other_shift = _open(OTHER_TILL, self.till)
		self.cash = self.till.mode

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()

	def _asked_by(self, user, shift=None):
		return _as(user, closed_session.get_closed_session, shift or self.shift)

	def _close_own(self):
		return _as(
			TILL, shifts.submit_closing_shift, json.dumps(_closing(TILL, self.shift, self.till), default=str)
		)

	def _close_all(self):
		counted = {self.shift: {self.cash: 20}, self.other_shift: {self.cash: 15}}
		return _as(MANAGER, open_shifts.close_open_shifts, PROFILE, json.dumps(counted))

	def test_an_open_session_has_no_end(self):
		self.assertIsNone(self._asked_by(TILL))

	def test_a_session_its_person_closed_says_the_figures_of_its_z(self):
		self._close_own()

		end = self._asked_by(TILL)
		self.assertEqual(end["pos_profile"], PROFILE)
		self.assertEqual(
			end["closing_shift"], frappe.db.get_value("POS Opening Shift", self.shift, "pos_closing_shift")
		)
		self.assertEqual((end["person"], end["closed_by"]), (get_fullname(TILL), ""))
		self.assertEqual(end["people"], [])
		doc = frappe.get_doc("POS Closing Shift", end["closing_shift"])
		self.assertEqual(
			end["tiles"], open_shifts.build_recap_report([doc], False, PROFILE)["sheet"]["tiles"]
		)
		self.assertEqual(len(end["tiles"]), 5)

	def test_a_session_closed_from_the_main_till_says_by_whom_and_its_own_figures_only(self):
		self._close_all()

		end = self._asked_by(OTHER_TILL, self.other_shift)
		self.assertEqual((end["person"], end["closed_by"]), (get_fullname(OTHER_TILL), get_fullname(MANAGER)))
		self.assertEqual(end["people"], [])

	def test_the_manager_reads_everybody_closed_together(self):
		self._close_all()

		people = self._asked_by(MANAGER)["people"]
		self.assertEqual(
			{person["name"]: [gap["amount"] for gap in person["differences"]] for person in people},
			{get_fullname(TILL): [0], get_fullname(OTHER_TILL): [-5]},
		)

	def test_a_person_without_a_float_is_told_what_to_hand_in(self):
		self._close_all()
		self.assertFalse(self._asked_by(OTHER_TILL, self.other_shift)["without_float"])

		frappe.db.set_value("POS Profile User", {"parent": PROFILE, "user": OTHER_TILL}, FIELD, 1)
		end = self._asked_by(OTHER_TILL, self.other_shift)
		self.assertTrue(end["without_float"])
		self.assertEqual(end["in_hand"], [{"symbol": "", "amount": 15}])

	def test_each_money_is_said_by_itself(self):
		"""Seen on osiris on 28.12.2026: five euros missing were « -4.75 », their worth in francs added to the francs."""
		self._close_own()
		doc = frappe.get_doc("POS Closing Shift", {"pos_opening_shift": self.shift, "docstatus": 1})
		francs = closed_session._in_hand(doc)
		doc.append(
			"payment_reconciliation",
			{
				"mode_of_payment": "Euros",
				"currency": "EUR",
				"closing_amount": 19,
				"closing_in_currency": 20,
				"difference": -4.75,
				"difference_in_currency": -5,
			},
		)
		euro = frappe.db.get_value("Currency", "EUR", "symbol")

		own, euros = closed_session._said_of(doc)["differences"]
		self.assertEqual((own["symbol"], own["amount"]), ("", 0))
		self.assertEqual((euros["symbol"], euros["amount"]), (euro, -5))
		self.assertEqual(closed_session._in_hand(doc), [*francs, {"symbol": euro, "amount": 20}])

	def test_the_screens_of_the_person_are_told_when_the_closing_is_made(self):
		told = []
		with patch.object(
			frappe, "publish_realtime", side_effect=lambda *args, **kwargs: told.append((args, kwargs))
		):
			self._close_all()

		ends = {kwargs["user"]: args[1] for args, kwargs in told if args and args[0] == closed_session.EVENT}
		self.assertEqual(
			ends, {TILL: {"opening_shift": self.shift}, OTHER_TILL: {"opening_shift": self.other_shift}}
		)

	def test_the_day_is_opened_again_by_a_till_manager_only(self):
		self._close_own()

		self.assertFalse(self._asked_by(TILL)["can_reopen"])
		self.assertTrue(self._asked_by(MANAGER)["can_reopen"])

	def test_a_day_opened_again_has_no_end_any_more(self):
		self._close_own()
		closing = frappe.get_doc("POS Closing Shift", {"pos_opening_shift": self.shift, "docstatus": 1})
		from pos_next import reopening

		_as(MANAGER, reopening.reopen_the_day, closing.name, "Closed too early", None)

		self.assertIsNone(self._asked_by(TILL))

	def test_somebody_elses_session_is_not_told(self):
		self._close_all()
		for user, shift in ((TILL, self.other_shift), (DESK, self.shift)):
			with self.subTest(user=user), self.assertRaises(frappe.PermissionError):
				self._asked_by(user, shift)
