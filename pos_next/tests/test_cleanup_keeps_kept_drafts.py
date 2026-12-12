# //// Neoffice — added file (no upstream equivalent).
"""A shift's closing, on a profile that deletes the shift's unprinted drafts, leaves the drafts kept on purpose (a table's order, a takeaway order) and deletes the abandoned one."""

import json
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import add_to_date, now_datetime

from pos_next.api import invoices, shifts
from pos_next.tests.test_till_closing_needs_the_till import _closing
from pos_next.tests.test_till_writes_need_the_till import (
	CASHIER_ROLE,
	OTHER_TILL,
	TILL,
	_sale,
	_till_fixture,
	_user,
)

COLLEAGUE = "cleanup-colleague@yopmail.com"
AREA = "_PNXT cleanup area"
TABLE = "_PNXT cleanup table"


class TestCleanupKeepsKeptDrafts(FrappeTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		self.account_flag = frappe.flags.ignore_account_permission
		# update_invoice commits (restaurant fields): a no-op here keeps the test inside the
		# transaction tearDown rolls back. Stopped by addCleanup, which runs even when setUp fails.
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		_user(TILL, [CASHIER_ROLE], "System User")
		_user(OTHER_TILL, ["Blogger"], "System User")
		_user(COLLEAGUE, [CASHIER_ROLE], "System User")
		self.fx = _till_fixture()
		# A second cashier works at the same till.
		profile = frappe.get_doc("POS Profile", self.fx.profile)
		profile.append("applicable_for_users", {"user": COLLEAGUE})
		profile.save(ignore_permissions=True)
		self.shifts = {user: self._open_shift(user) for user in (TILL, COLLEAGUE)}
		# A room and a table are named by a hash now, their label is not their name: the drafts link to the name
		area = frappe.get_doc({"doctype": "Restaurant Area", "area_name": AREA}).insert(ignore_permissions=True)
		self.table = (
			frappe.get_doc({"doctype": "Restaurant Table", "table_name": TABLE, "area": area.name})
			.insert(ignore_permissions=True)
			.name
		)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		# update_invoice sets it for the rest of the request and never resets it.
		frappe.flags.ignore_account_permission = self.account_flag

	def _open_shift(self, user):
		frappe.set_user(user)
		opened = shifts.create_opening_shift(
			self.fx.profile,
			self.fx.company,
			json.dumps([{"mode_of_payment": self.fx.mode, "opening_amount": 0}]),
		)
		frappe.set_user("Administrator")
		return opened["pos_opening_shift"]["name"]

	def _draft(self, user=TILL, hours_old=3, at_shift=True, **changes):
		"""A draft saved the way the till saves one (update_invoice, in the cashier's session, at the
		cashier's open shift), last modified ``hours_old`` hours ago on the site's clock."""
		if at_shift:
			changes["posa_pos_opening_shift"] = self.shifts[user]
		frappe.set_user(user)
		name = invoices.update_invoice(json.dumps(_sale(self.fx, **changes)))["name"]
		frappe.set_user("Administrator")
		if hours_old:
			frappe.db.set_value(
				"Sales Invoice",
				name,
				"modified",
				add_to_date(now_datetime(), hours=-hours_old),
				update_modified=False,
			)
		return name

	def _assert_kept(self, name):
		self.assertTrue(frappe.db.exists("Sales Invoice", name), f"{name} was deleted")

	# //// Neoffice — the tests of cleanup_old_drafts are gone with the endpoint: upstream v3.0.0 deleted it and our till did not call it (it lists the drafts it leaves, never purges them).

	def test_closing_the_shift_deletes_the_abandoned_draft_and_keeps_table_and_takeaway_orders(self):
		# The profile asks for the shift's unprinted drafts to go at closing; an open table's order and a
		# takeaway order are not abandoned carts, whatever their age.
		if not frappe.get_meta("POS Profile").has_field("posa_allow_delete"):
			self.skipTest("No posa_allow_delete on POS Profile")
		frappe.db.set_value("POS Profile", self.fx.profile, "posa_allow_delete", 1)
		abandoned = self._draft(hours_old=0)
		table_order = self._draft(hours_old=0, restaurant_table=self.table)
		takeaway_order = self._draft(hours_old=0, is_takeaway=1, takeaway_number="T-902")
		closing = _closing(TILL, self.shifts[TILL], self.fx)
		frappe.set_user(TILL)
		done = shifts.submit_closing_shift(json.dumps(closing))
		frappe.set_user("Administrator")
		self.assertEqual(frappe.db.get_value("POS Closing Shift", done["name"], "docstatus"), 1)
		self.assertFalse(frappe.db.exists("Sales Invoice", abandoned))
		self._assert_kept(table_order)
		self._assert_kept(takeaway_order)
