# //// Neoffice — added file (no upstream equivalent).
"""The main till: a till manager sees every open shift of a till at once and closes them all in one go (14.12.2026).

A restaurant has several people working on one till, each on their own device and their own shift. Someone with the right of a
till manager (the « main till ») asked to close what was rung up on all of them and to get one recap with the amount per person.
Each shift closes under its own cashier's name, from the amount counted for that person; nothing is closed until every person
who holds money has been counted; a shift that cannot be closed stays open and is said, the others close anyway. A cashier sees
and closes their own shift only.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

from pos_next.api import open_shifts, shifts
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
	_draft,
	_till,
)
from pos_next.tests.test_till_writes_need_the_till import _user

CLOSING_MODULE = "pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift"


class TestTheMainTillClosesEveryUsersShift(FrappeTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		_user(TILL, [CASHIER_ROLE], "System User")
		_user(OTHER_TILL, [CASHIER_ROLE], "System User")
		_user(DESK, [CASHIER_ROLE], "System User")
		_user(MANAGER, [MANAGER_ROLE], "System User")
		self.till = _till()
		self.shift = _open(TILL, self.till)
		self.other_shift = _open(OTHER_TILL, self.till)
		self.cash = self.till.mode

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()

	def _counted(self, first=20, second=20):
		return {self.shift: {self.cash: first}, self.other_shift: {self.cash: second}}

	def _close_all(self, counted=None, user=MANAGER):
		return _as(user, open_shifts.close_open_shifts, PROFILE, json.dumps(counted or self._counted()))

	def _status(self, shift):
		return frappe.db.get_value("POS Opening Shift", shift, ["status", "pos_closing_shift"], as_dict=True)

	# ------------------------------------------------------------------------------------------------ the recap
	def test_the_recap_lists_every_open_shift_person_by_person(self):
		recap = _as(MANAGER, open_shifts.get_open_shifts_recap, PROFILE)

		self.assertEqual({row["user"] for row in recap["shifts"]}, {TILL, OTHER_TILL})
		for row in recap["shifts"]:
			with self.subTest(user=row["user"]):
				self.assertEqual(
					[(p["mode_of_payment"], p["expected_amount"]) for p in row["payments"]], [(self.cash, 20)]
				)
				self.assertTrue(row["full_name"])
		self.assertEqual(recap["totals"]["sessions"], 2)
		self.assertEqual(recap["totals"]["expected_by_mode"], {self.cash: 40})

	def test_a_shift_already_closed_leaves_the_recap(self):
		_as(TILL, shifts.submit_closing_shift, json.dumps(_closing(TILL, self.shift, self.till)))

		recap = _as(MANAGER, open_shifts.get_open_shifts_recap, PROFILE)

		self.assertEqual([row["user"] for row in recap["shifts"]], [OTHER_TILL])

	def test_the_recap_counts_the_drafts_left_open_per_person(self):
		_draft(self.shift, self.till)

		recap = _as(MANAGER, open_shifts.get_open_shifts_recap, PROFILE)

		by_user = {row["user"]: row["open_drafts"] for row in recap["shifts"]}
		self.assertEqual(by_user, {TILL: 1, OTHER_TILL: 0})

	def test_a_cashier_sees_and_closes_their_own_shift_only(self):
		for user in (TILL, DESK):
			with self.subTest(user=user):
				with self.assertRaises(frappe.PermissionError):
					_as(user, open_shifts.get_open_shifts_recap, PROFILE)
				with self.assertRaises(frappe.PermissionError):
					self._close_all(user=user)
		self.assertEqual(self._status(self.shift).status, "Open")
		self.assertEqual(self._status(self.other_shift).status, "Open")

	def test_a_till_that_does_not_exist_is_refused(self):
		with self.assertRaises(frappe.PermissionError):
			_as(MANAGER, open_shifts.get_open_shifts_recap, "No such till")

	# ------------------------------------------------------------------------------------------------ the closing of all
	def test_it_closes_every_shift_under_its_cashiers_name(self):
		result = self._close_all(self._counted(first=25, second=20))

		self.assertEqual(result["failed"], [])
		self.assertEqual({row["user"] for row in result["closed"]}, {TILL, OTHER_TILL})
		for row in result["closed"]:
			with self.subTest(user=row["user"]):
				closing = frappe.get_doc("POS Closing Shift", row["closing_shift"])
				self.assertEqual((closing.docstatus, closing.user), (1, row["user"]))
				opening = self._status(row["opening_shift"])
				self.assertEqual((opening.status, opening.pos_closing_shift), ("Closed", closing.name))
		# Five more than expected in the first person's drawer: said on their own closing, nowhere else
		differences = {row["user"]: row["difference"] for row in result["closed"]}
		self.assertEqual(differences, {TILL: 5, OTHER_TILL: 0})

	def test_it_counts_each_person_from_what_was_counted_for_them(self):
		result = self._close_all(self._counted(first=18, second=22))

		counted = {
			row["user"]: frappe.db.get_value(
				"POS Closing Shift Detail",
				{"parent": row["closing_shift"], "mode_of_payment": self.cash},
				"closing_amount",
			)
			for row in result["closed"]
		}
		self.assertEqual(counted, {TILL: 18, OTHER_TILL: 22})

	def test_nothing_is_closed_until_every_person_is_counted(self):
		closings = frappe.db.count("POS Closing Shift", {"pos_profile": PROFILE})

		with self.assertRaises(frappe.ValidationError) as refused:
			self._close_all({self.shift: {self.cash: 20}})

		self.assertIn(
			frappe.db.get_value("User", OTHER_TILL, "full_name") or OTHER_TILL, str(refused.exception)
		)
		self.assertEqual(frappe.db.count("POS Closing Shift", {"pos_profile": PROFILE}), closings)
		self.assertEqual(self._status(self.shift).status, "Open")
		self.assertEqual(self._status(self.other_shift).status, "Open")

	def test_a_shift_that_cannot_be_closed_stays_open_and_the_others_close(self):
		from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import submit_closing_shift as real

		def refuses_one(closing_shift):
			closing = real(closing_shift)
			# The closing is made and submitted, then something goes wrong: what it wrote must not stay
			if json.loads(closing_shift)["pos_opening_shift"] == self.other_shift:
				frappe.throw("The cash drawer moved")
			return closing

		with patch(f"{CLOSING_MODULE}.submit_closing_shift", refuses_one):
			result = self._close_all()

		self.assertEqual([row["user"] for row in result["closed"]], [TILL])
		self.assertEqual([row["user"] for row in result["failed"]], [OTHER_TILL])
		self.assertIn("The cash drawer moved", result["failed"][0]["error"])
		self.assertEqual(self._status(self.shift).status, "Closed")
		self.assertEqual(self._status(self.other_shift).status, "Open")
		self.assertEqual(frappe.db.count("POS Closing Shift", {"pos_opening_shift": self.other_shift}), 0)

	def test_a_second_call_has_nothing_left_to_close(self):
		self._close_all()

		again = self._close_all(counted={})

		self.assertEqual(again, {"closed": [], "failed": []})
