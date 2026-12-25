# //// Neoffice — added file (no upstream equivalent).
"""The name of an option group is corrected in the window that sets its options (asked on 25.12.2026: a name misspelt there was corrected, « Options saved » was said, and the old
name came back).

The record of an option group is named by it (`autoname: field:group_name`), and at every save Frappe puts a record's name back in that field without a word. What the suite pins:

- a name corrected by a manager is the group's from then on, with its options and its dishes, be it by one accent;
- a name another group has is refused in words, and nothing of that save is kept; a blank one is refused too;
- a save that says no name, or the same one, leaves the record as it is;
- the ERP's own form may rename it too, and the open tills hear it;
- the till is told the dishes of a group by the name they have now: a dish keeps its first name as its code when it is renamed.

The suite builds everything it needs and rolls back.
"""

from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase

from pos_next.api import restaurant as till
from pos_next.tests.test_service_families import a_group, an_item, the_root

GROUP = "Product Option Group"
MISSPELT, SPELT, OTHER = "_Test Sausse", "_Test Sauces", "_Test Oeuf"
DISH, CATEGORY = "_Test Hot dog", "_Test Snacks"


class TestAnOptionGroupIsGivenAnotherName(FrappeTestCase):
	def setUp(self):
		super().setUp()
		self.addCleanup(frappe.db.rollback)
		category = a_group(CATEGORY, the_root())
		an_item(DISH, category, frappe.db.get_value("Company", {}, "name"))
		for name, options in ((MISSPELT, ("Ketchup", "Mustard")), (OTHER, ("1 egg",))):
			frappe.get_doc(
				{
					"doctype": GROUP,
					"group_name": name,
					"selection_type": "Multiple",
					"options": [{"option_name": option} for option in options],
					"applicable_items": [{"item": DISH}],
					"applicable_item_groups": [{"item_group": category}],
				}
			).insert(ignore_permissions=True)

	def save(self, name, **said):
		with as_role("till_manager"):
			return till.save_product_option_group(name=name, **said)

	def told(self, name):
		"""What the till is told of a group: its options, its dishes, their groups; None for a group there is not."""
		row = next((row for row in till.get_all_product_option_groups() if row["group_name"] == name), None)
		return row and ([o["option_name"] for o in row["options"]], row["applicable_items"], row["applicable_item_groups"])

	def test_a_name_corrected_is_the_groups_with_all_that_is_in_it(self):
		whole = self.told(MISSPELT)
		self.assertEqual(whole, (["Ketchup", "Mustard"], [DISH], [CATEGORY]))

		answer = self.save(MISSPELT, group_name=f"  {SPELT} ")

		self.assertEqual(answer["name"], SPELT)
		self.assertEqual(self.told(SPELT), whole)
		self.assertIsNone(self.told(MISSPELT))

	def test_the_rest_of_the_form_is_saved_with_the_name(self):
		self.save(MISSPELT, group_name=SPELT, required=1, options=[{"option_name": "Mayonnaise"}])
		self.assertEqual(self.told(SPELT)[0], ["Mayonnaise"])
		self.assertEqual(frappe.db.get_value(GROUP, SPELT, "required"), 1)

	def test_one_accent_or_one_capital_is_enough(self):
		# The database reads the two alike
		for corrected in ("_Test Œuf", "_test œuf"):
			with self.subTest(corrected):
				before = next(name for name in frappe.get_all(GROUP, pluck="name") if name.lower().endswith("uf"))
				self.save(before, group_name=corrected)
				self.assertEqual(self.told(corrected)[0], ["1 egg"])

	def test_the_name_of_another_group_is_refused_and_nothing_of_the_save_is_kept(self):
		frappe.db.savepoint("before_the_save")
		with self.assertRaisesRegex(frappe.ValidationError, "already called _Test Oeuf"):
			self.save(MISSPELT, group_name="_test oeuf", options=[{"option_name": "Mayonnaise"}])
		# As the end of a refused request does
		frappe.db.rollback(save_point="before_the_save")
		self.assertEqual(self.told(MISSPELT)[0], ["Ketchup", "Mustard"])
		self.assertEqual(self.told(OTHER)[0], ["1 egg"])

	def test_a_new_group_does_not_take_the_name_of_another(self):
		with as_role("till_manager"), self.assertRaisesRegex(frappe.ValidationError, "already called _Test Oeuf"):
			till.create_product_option_group("_test oeuf")

	def test_a_blank_name_is_refused(self):
		for blank in ("", "   "):
			with self.subTest(repr(blank)):
				with self.assertRaisesRegex(frappe.ValidationError, "needs a name"):
					self.save(MISSPELT, group_name=blank)
				with as_role("till_manager"), self.assertRaisesRegex(frappe.ValidationError, "needs a name"):
					till.create_product_option_group(blank)

	def test_a_save_that_changes_no_name_leaves_it(self):
		for said in ({}, {"group_name": MISSPELT}):
			with self.subTest(said):
				self.assertEqual(self.save(MISSPELT, required=0, **said)["name"], MISSPELT)
				self.assertEqual(self.told(MISSPELT)[1], [DISH])

	def test_a_cashier_corrects_no_name(self):
		with as_role("cashier"), self.assertRaises(frappe.PermissionError):
			till.save_product_option_group(name=MISSPELT, group_name=SPELT)

	def test_the_form_of_the_erp_renames_it_and_the_tills_hear_it(self):
		heard = []
		with as_role("till_manager"), patch.object(frappe, "publish_realtime", side_effect=lambda event, *said, **more: heard.append(event)):
			frappe.rename_doc(GROUP, MISSPELT, SPELT, show_alert=False)
		self.assertIn("pos_card_updated", heard)
		self.assertEqual(self.told(SPELT)[1], [DISH])

	def test_the_dishes_are_told_by_the_name_they_have_now(self):
		frappe.db.set_value("Item", DISH, "item_name", "_Test Hot dog maison")
		row = next(row for row in till.get_all_product_option_groups() if row["group_name"] == MISSPELT)
		self.assertEqual(row["applicable_items"], [DISH])
		self.assertEqual(row["applicable_item_names"], {DISH: "_Test Hot dog maison"})
