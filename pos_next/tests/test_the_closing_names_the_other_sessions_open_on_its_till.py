# //// Neoffice — added file (no upstream equivalent).
"""The closing dialog tells, at its top, which other sessions are open on the till (18.12.2026).

A till manager who closes only their own session leaves the others open, and the dialog offered the closing of every
session only in its footer, where nobody looks before the counting is done. The dialog now asks the server for the
people whose session is open on the till, a light read with no figures: who, and which session. A cashier does not
read it (the whole till's money is a till manager's). The suite rolls back.
"""

import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import nowdate, now_datetime

from pos_next.api import open_shifts
from pos_next.tests.test_till_writes_need_the_till import (
	CASHIER_ROLE,
	OTHER_TILL,
	TILL,
	_till_fixture,
	_user,
)


class TestTheClosingNamesTheOtherSessionsOpenOnItsTill(FrappeTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		_user(TILL, [CASHIER_ROLE], "System User")
		_user(OTHER_TILL, ["Blogger"], "System User")
		self.fx = _till_fixture()

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		super().tearDown()

	def a_shift(self, user, status="Open"):
		name = f"_Test-ROSTER-{frappe.generate_hash(length=8)}"
		frappe.get_doc(
			{
				"doctype": "POS Opening Shift",
				"name": name,
				"docstatus": 1,
				"status": status,
				"user": user,
				"pos_profile": self.fx.profile,
				"company": self.fx.company,
				"period_start_date": now_datetime(),
				"posting_date": nowdate(),
				"idx": 0,
			}
		).db_insert()
		return name

	def test_it_lists_who_has_a_session_open_and_which(self):
		first = self.a_shift("Administrator")
		second = self.a_shift(TILL)

		roster = open_shifts.get_open_shifts_roster(self.fx.profile)

		self.assertEqual([row["opening_shift"] for row in roster], [first, second])
		self.assertEqual(roster[1]["user"], TILL)
		self.assertTrue(roster[1]["full_name"])

	def test_it_leaves_out_a_closed_session(self):
		open_one = self.a_shift("Administrator")
		self.a_shift(TILL, status="Closed")

		roster = open_shifts.get_open_shifts_roster(self.fx.profile)

		self.assertEqual([row["opening_shift"] for row in roster], [open_one])

	def test_it_carries_no_figures(self):
		self.a_shift("Administrator")

		row = open_shifts.get_open_shifts_roster(self.fx.profile)[0]

		self.assertEqual(sorted(row), ["full_name", "opening_shift", "user"])

	def test_a_cashier_may_not_read_it(self):
		self.a_shift("Administrator")
		frappe.set_user(TILL)

		with self.assertRaises(frappe.PermissionError):
			open_shifts.get_open_shifts_roster(self.fx.profile)
