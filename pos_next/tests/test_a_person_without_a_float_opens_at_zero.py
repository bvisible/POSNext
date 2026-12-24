# //// Neoffice — added file (no upstream equivalent).
"""A person the till lists without a cash float opens at zero (asked on 24.12.2026).

The takings of a waiter's phone go to the till: a float typed there was counted a second time at the closing. The tick is per person,
on the till's list of users (`posa_no_cash_float`), so that a waiter with a float of their own and one without work at the same till.
The opening document writes zero whatever the window sent, nothing is proposed from the last closing, and the dialog data says it to
the window. The field is shipped by the fixtures.
"""

import json
from unittest.mock import patch

import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt, now_datetime, nowdate

from pos_next import hooks
from pos_next.api import shifts
from pos_next.tests.test_till_writes_need_the_till import CASHIER_ROLE, OTHER_TILL, TILL, _till_fixture, _user

FIELD = "posa_no_cash_float"
NAME = f"POS Profile User-{FIELD}"
CLOSING = "_PNXT float closing"


def _shipped():
	"""The field as the fixtures ship it; None when they do not."""
	with open(frappe.get_app_path("pos_next", "fixtures", "custom_field.json")) as file:
		return next((row for row in json.load(file) if row["name"] == NAME), None)


class TestAPersonWithoutAFloatOpensAtZero(FrappeTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		# A site that has not migrated since the field was added: made once, as the fixtures ship it
		row = _shipped()
		if row and not frappe.get_meta("POS Profile User").has_field(FIELD):
			keys = ("fieldname", "fieldtype", "label", "insert_after", "default")
			create_custom_fields({"POS Profile User": [{key: row[key] for key in keys}]})

	def setUp(self):
		frappe.set_user("Administrator")
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		_user(TILL, [CASHIER_ROLE], "System User")
		# the fixture assigns its second till to this person
		_user(OTHER_TILL, ["Blogger"], "System User")
		self.fx = _till_fixture()

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()

	def _tick(self, till=None):
		frappe.set_user("Administrator")
		frappe.db.set_value("POS Profile User", {"parent": till or self.fx.profile, "user": TILL}, FIELD, 1)

	def _open(self, amount):
		frappe.set_user(TILL)
		sent = [{"mode_of_payment": self.fx.mode, "opening_amount": amount}]
		opened = shifts.create_opening_shift(self.fx.profile, self.fx.company, json.dumps(sent))
		return frappe.get_doc("POS Opening Shift", opened["pos_opening_shift"]["name"])

	def test_the_field_is_shipped_by_the_fixtures(self):
		self.assertIsNotNone(_shipped())
		self.assertIn(NAME, hooks._custom_field_names)

	def test_a_person_without_a_float_opens_at_zero_whatever_is_sent(self):
		self._tick()
		shift = self._open(500)
		self.assertEqual([flt(row.amount) for row in shift.balance_details], [0])

	def test_a_person_with_a_float_opens_with_it(self):
		shift = self._open(500)
		self.assertEqual([flt(row.amount) for row in shift.balance_details], [500])

	def test_nothing_is_proposed_to_a_person_without_a_float(self):
		closing = frappe.new_doc("POS Closing Shift")
		closing.update(
			{
				"name": CLOSING,
				"user": TILL,
				"pos_profile": self.fx.profile,
				"company": self.fx.company,
				"posting_date": nowdate(),
				"period_end_date": now_datetime(),
				"cash_remaining_balance": 500,
				"docstatus": 1,
			}
		)
		closing.db_insert()
		frappe.set_user(TILL)
		self.assertEqual(shifts.get_suggested_opening_balance(self.fx.profile)["suggested_amount"], 500)
		self._tick()
		frappe.set_user(TILL)
		self.assertIsNone(shifts.get_suggested_opening_balance(self.fx.profile))

	def test_the_window_is_told_at_which_till_no_float_is_held(self):
		# the same person on a second till, where they hold a float
		frappe.get_doc(
			{
				"doctype": "POS Profile User",
				"parent": self.fx.other_profile,
				"parenttype": "POS Profile",
				"parentfield": "applicable_for_users",
				"idx": 2,
				"user": TILL,
			}
		).db_insert()
		self._tick()
		frappe.set_user(TILL)
		told = {
			till.name: till.no_cash_float for till in shifts.get_opening_dialog_data()["pos_profiles_data"]
		}
		self.assertEqual(told[self.fx.profile], 1)
		self.assertEqual(told[self.fx.other_profile], 0)
