# //// Neoffice — added file (no upstream equivalent).
"""The names of the people whose session is open on a till are a till manager's (18.12.2026).

The closing dialog asks `get_open_shifts_roster` to tell a till manager who else is open on the till. The same call
must refuse everybody else: a plain cashier, a customer of the portal and a visitor, each played by its real role
(a first test file already holds the cashier through a hand-made user). The suite rolls back.
"""

import frappe
from frappe.tests.roles import as_role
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


class TestTheOpenSessionsRosterIsReadByATillManagerOnly(FrappeTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		_user(TILL, [CASHIER_ROLE], "System User")
		_user(OTHER_TILL, ["Blogger"], "System User")
		self.fx = _till_fixture()
		self.shift = f"_Test-ROSTER-{frappe.generate_hash(length=8)}"
		frappe.get_doc(
			{
				"doctype": "POS Opening Shift",
				"name": self.shift,
				"docstatus": 1,
				"status": "Open",
				"user": TILL,
				"pos_profile": self.fx.profile,
				"company": self.fx.company,
				"period_start_date": now_datetime(),
				"posting_date": nowdate(),
				"idx": 0,
			}
		).db_insert()

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		super().tearDown()

	def test_a_till_manager_reads_who_is_open_on_the_till(self):
		with as_role("till_manager"):
			roster = open_shifts.get_open_shifts_roster(self.fx.profile)

		self.assertEqual([row["opening_shift"] for row in roster], [self.shift])
		self.assertEqual(roster[0]["user"], TILL)

	def test_a_manager_of_another_company_reads_neither_the_names_nor_the_figures(self):
		"""Bound to a company by a User Permission, he runs its tills alone (26.12.2026)."""
		with as_role("till_manager") as manager:
			pass
		frappe.get_doc(
			{
				"doctype": "User Permission",
				"name": frappe.generate_hash(length=10),
				"user": manager,
				"allow": "Company",
				"for_value": "_Test Other Company 2838",
				"apply_to_all_doctypes": 1,
			}
		).db_insert()
		frappe.cache.hdel("user_permissions", manager)
		self.addCleanup(frappe.cache.hdel, "user_permissions", manager)
		with as_role(manager):
			for read in (open_shifts.get_open_shifts_roster, open_shifts.get_open_shifts_recap):
				with self.subTest(read.__name__), self.assertRaises(frappe.PermissionError):
					read(self.fx.profile)

	def test_a_cashier_is_refused(self):
		with as_role("cashier"):
			with self.assertRaises(frappe.PermissionError):
				open_shifts.get_open_shifts_roster(self.fx.profile)

	def test_a_customer_of_the_portal_is_refused(self):
		with as_role("portal_customer", customer=self.fx.customer):
			with self.assertRaises(frappe.PermissionError):
				open_shifts.get_open_shifts_roster(self.fx.profile)

	def test_a_visitor_is_refused(self):
		with as_role("Guest"):
			with self.assertRaises(frappe.PermissionError):
				open_shifts.get_open_shifts_roster(self.fx.profile)

	def test_a_closed_session_of_the_till_is_not_listed_to_the_manager(self):
		frappe.db.set_value("POS Opening Shift", self.shift, "status", "Closed")

		with as_role("till_manager"):
			roster = open_shifts.get_open_shifts_roster(self.fx.profile)

		self.assertEqual(roster, [])
