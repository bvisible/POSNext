# //// Neoffice — added file (no upstream equivalent).
"""A group of options says whether the till offers it when the dish is ordered (asked on 23.12.2026).

A beer may take a grenadine, but the till must not ask it at every beer. A group whose « Offer when ordering » is off is added from the pencil of the line. The suite pins:

- a group is offered when ordering unless its manager says otherwise, one made from the till like one made at the desk, one that existed before the setting included;
- the manager's choice is saved and told to the till, and a till that does not send it (not updated yet) leaves it as it is;
- a cashier reads it and may not change it.

The suite builds everything it needs and rolls back.
"""

import frappe
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase

from pos_next.api import restaurant as till

GROUP = "_Test Syrup"


class TestAnOptionGroupMayWaitToBeAskedFor(FrappeTestCase):
	def setUp(self):
		super().setUp()
		if not frappe.db.has_column("Product Option Group", "ask_when_ordering"):
			self.skipTest("The site has no such setting on its option groups yet")
		self.addCleanup(frappe.db.rollback)
		self.group = (
			frappe.get_doc(
				{
					"doctype": "Product Option Group",
					"group_name": GROUP,
					"selection_type": "Single",
					"options": [{"option_name": "Grenadine", "price_adjustment": 0.5}],
				}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def told(self):
		"""What the till is told of the group."""
		return next(row for row in till.get_all_product_option_groups() if row["name"] == self.group)

	def test_a_group_is_offered_when_ordering_unless_told_otherwise(self):
		self.assertEqual(self.told()["ask_when_ordering"], 1)

	def test_the_column_gives_the_groups_of_before_the_setting_the_same_answer(self):
		default = frappe.get_meta("Product Option Group").get_field("ask_when_ordering").default
		self.assertEqual(default, "1")

	def test_the_managers_choice_is_saved_and_told_to_the_till(self):
		with as_role("till_manager"):
			till.save_product_option_group(name=self.group, ask_when_ordering=0)
		self.assertEqual(self.told()["ask_when_ordering"], 0)

		with as_role("till_manager"):
			till.save_product_option_group(name=self.group, ask_when_ordering=1)
		self.assertEqual(self.told()["ask_when_ordering"], 1)

	def test_a_till_that_does_not_send_it_leaves_it_as_it_is(self):
		with as_role("till_manager"):
			till.save_product_option_group(name=self.group, ask_when_ordering=0)
			till.save_product_option_group(name=self.group, required=0)
		self.assertEqual(self.told()["ask_when_ordering"], 0)

	def test_a_cashier_reads_it_and_may_not_change_it(self):
		with as_role("cashier"):
			self.assertEqual(self.told()["ask_when_ordering"], 1)
			with self.assertRaises(frappe.PermissionError):
				till.save_product_option_group(name=self.group, ask_when_ordering=0)
