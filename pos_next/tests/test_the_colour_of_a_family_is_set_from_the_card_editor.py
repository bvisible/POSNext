# //// Neoffice — added file (no upstream equivalent).
"""The colour of a family of dishes is set from the card editor (asked on 20.12.2026: « on ne peut pas choisir la couleur de la catégorie depuis là »).

A family is an Item Group. Its colour is the one its dishes take on the card and on the tickets while they have none of their own, and the one a
new dish put in it takes. The suite pins:

- the colour is written on the group, and the panel of a dish of that group reads it as the colour the dish takes;
- an empty colour gives it up, and the dish then takes the colour of the nearest group up the tree;
- a value that is not a strict `#RRGGBB` is refused and writes nothing;
- a cashier, who may not write an Item Group, is refused and writes nothing.

The suite builds everything it needs and rolls back.
"""

import frappe
from frappe.tests.roles import as_role

from pos_next.api import restaurant as till
from pos_next.restaurant import service_families
from pos_next.tests.test_the_menus_are_edited_at_the_till import MenuEditCase

PINK = "#EC4899"
BLUE = "#3B82F6"


class TestTheColourOfAFamily(MenuEditCase):
	def setUp(self):
		super().setUp()
		if not frappe.db.has_column("Item Group", service_families.COLOR_FIELD):
			self.skipTest("The site has no colour on its item groups yet")

	def own_color(self, group):
		return frappe.db.get_value("Item Group", group, service_families.COLOR_FIELD) or ""

	def seen_by_a_dish(self, item):
		with as_role("client_admin"):
			return till.get_item_edit_data(item)["service_color"]

	def test_the_colour_is_written_on_the_group_and_a_dish_of_it_takes_it(self):
		with as_role("client_admin"):
			answer = till.set_family_color(self.mains, PINK)

		self.assertEqual(answer, {"item_group": self.mains, "service_color": PINK})
		self.assertEqual(self.own_color(self.mains), PINK)
		self.assertEqual(self.seen_by_a_dish(self.soup), PINK)

	def test_an_empty_colour_gives_it_up_and_the_dish_takes_the_one_up_the_tree(self):
		frappe.db.set_value("Item Group", self.root, service_families.COLOR_FIELD, BLUE)
		with as_role("client_admin"):
			till.set_family_color(self.mains, PINK)
			answer = till.set_family_color(self.mains, "")

		self.assertEqual(self.own_color(self.mains), "")
		self.assertEqual(answer["service_color"], BLUE)
		self.assertEqual(self.seen_by_a_dish(self.soup), BLUE)

	def test_a_colour_that_is_not_a_strict_hex_is_refused_and_writes_nothing(self):
		with as_role("client_admin"):
			till.set_family_color(self.mains, PINK)
			for wrong in ("pink", "#FFF", "#EC4899\n", "#GG0000", "red; background: url(x)"):
				with self.assertRaises(frappe.ValidationError, msg=wrong):
					till.set_family_color(self.mains, wrong)

		self.assertEqual(self.own_color(self.mains), PINK)

	def test_a_group_that_does_not_exist_is_refused(self):
		with as_role("client_admin"), self.assertRaises(frappe.DoesNotExistError):
			till.set_family_color("_Test CF No Such Group", PINK)

	def test_a_cashier_may_not_write_an_item_group_and_writes_nothing(self):
		with as_role("cashier"), self.assertRaises(frappe.PermissionError):
			till.set_family_color(self.mains, PINK)

		self.assertEqual(self.own_color(self.mains), "")

	def test_the_window_that_creates_a_dish_is_told_the_colour_each_family_gives_it(self):
		frappe.db.set_value("Item Group", self.root, service_families.COLOR_FIELD, BLUE)
		with as_role("client_admin"):
			till.set_family_color(self.mains, PINK)
			colours = till.get_item_creation_defaults()["item_group_colors"]

		self.assertEqual(colours[self.mains], PINK)
		# a group with no colour of its own takes the one up its tree
		self.assertEqual(colours[self.root], BLUE)
