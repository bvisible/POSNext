# //// Neoffice — added file (no upstream equivalent).
"""The heading of a card has a colour, and may start from an item group of the ERP (asked on 20.12.2026).

A heading of a card (a category or a sub-category) is a text of the card with no link to the ERP's item groups. The manager gives it a colour, which the dishes
under it that have no colour of their own take, and may make it from an item group: its name, its colour and its articles. The suite pins:

- the colour is written on the heading row and read back by the till, and a card copied keeps it;
- a colour that is not a strict `#RRGGBB` is refused, and only a heading holds one;
- the groups offered are those with articles for sale (their own and those of the groups under them), the root left out, the disabled and internal articles not counted;
- the articles of a group come with their price: its own, and each sub-group's with whatever lies deeper folded into it;
- a cashier, who may not manage the cards, is offered nothing.

The suite builds everything it needs and rolls back.
"""

import frappe
from frappe.tests.roles import as_role

from pos_next.api import restaurant as till
from pos_next.restaurant import service_families
from pos_next.tests.test_service_families import a_group, an_item
from pos_next.tests.test_the_menus_are_edited_at_the_till import MenuEditCase

PINK = "#EC4899"
BLUE = "#3B82F6"


class TestACardHeadingHasAColour(MenuEditCase):
	def setUp(self):
		super().setUp()
		if not frappe.db.has_column("Restaurant Card Item", "color"):
			self.skipTest("The site has no colour on the rows of a card yet")

	def a_card_with(self, rows, name="_Test CH Card"):
		return (
			frappe.get_doc(
				{"doctype": "Restaurant Card", "restaurant": self.restaurant, "card_name": name, "is_active": 1, "items": rows}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def rows_of(self, card):
		return till._cards_with_items([frappe._dict(name=card)])[0]["items"]

	def test_the_colour_is_written_on_the_heading_and_read_back_by_the_till(self):
		card = self.a_card_with(
			[
				{"item_type": "Category", "label": "Mains", "color": PINK},
				{"item_type": "Item", "item": self.roast},
				{"item_type": "Category", "label": "Sweet", "is_subcategory": 1},
			]
		)

		rows = self.rows_of(card)
		self.assertEqual([(row["label"], row.get("color")) for row in rows if row["item_type"] == "Category"], [("Mains", PINK), ("Sweet", None)])

	def test_an_empty_colour_is_stored_as_none(self):
		card = self.a_card_with([{"item_type": "Category", "label": "Mains", "color": ""}])

		self.assertIsNone(frappe.db.get_value("Restaurant Card Item", {"parent": card}, "color"))

	def test_a_colour_that_is_not_a_strict_hex_is_refused(self):
		for wrong in ("pink", "#FFF", "#EC4899\n", "#GG0000", "red; background: url(x)"):
			with self.assertRaises(frappe.ValidationError, msg=wrong):
				self.a_card_with([{"item_type": "Category", "label": "Mains", "color": wrong}], name="_Test CH Wrong")

	def test_only_a_heading_holds_a_colour(self):
		with self.assertRaises(frappe.ValidationError):
			self.a_card_with([{"item_type": "Item", "item": self.roast, "color": PINK}])

	def test_a_card_copied_keeps_the_colours_of_its_headings(self):
		card = self.a_card_with([{"item_type": "Category", "label": "Mains", "color": BLUE}])

		with as_role("client_admin"):
			copy = till.duplicate_card(card)

		name = copy["name"] if isinstance(copy, dict) else copy
		self.assertEqual(frappe.db.get_value("Restaurant Card Item", {"parent": name}, "color"), BLUE)


class TestTheGroupsOfTheErpAHeadingStartsFrom(MenuEditCase):
	def setUp(self):
		super().setUp()
		self.plats = a_group("_Test CH Plats", self.root, is_group=1)
		self.meat = a_group("_Test CH Viandes", self.plats, is_group=1)
		self.grill = a_group("_Test CH Grill", self.meat)
		self.fish = a_group("_Test CH Poissons", self.plats)
		self.empty = a_group("_Test CH Vide", self.plats)
		self.bread = an_item("_Test CH Pain", self.plats, self.company)
		self.steak = an_item("_Test CH Steak", self.meat, self.company)
		self.ribeye = an_item("_Test CH Entrecote", self.grill, self.company)
		self.trout = an_item("_Test CH Truite", self.fish, self.company)

	def families(self):
		with as_role("client_admin"):
			return {row["name"]: row for row in till.get_card_families()}

	def items_of(self, group):
		with as_role("client_admin"):
			return till.get_family_items(group)

	def test_the_groups_with_articles_are_offered_with_their_counts(self):
		families = self.families()

		self.assertEqual((families[self.plats]["own"], families[self.plats]["total"]), (1, 4))
		self.assertEqual((families[self.meat]["own"], families[self.meat]["total"]), (1, 2))
		self.assertEqual((families[self.grill]["own"], families[self.grill]["total"]), (1, 1))
		self.assertEqual(families[self.fish]["parent"], self.plats)
		# a group with nothing under it, and the root of the site's tree (the one group without a parent), are not offered
		self.assertNotIn(self.empty, families)
		site_roots = [group.name for group in frappe.get_all("Item Group", fields=["name", "parent_item_group"]) if not group.parent_item_group]
		self.assertTrue(site_roots)
		for site_root in site_roots:
			self.assertNotIn(site_root, families)

	def test_a_disabled_or_internal_article_is_not_counted(self):
		frappe.db.set_value("Item", self.trout, "disabled", 1)
		frappe.db.set_value("Item", self.bread, "is_sales_item", 0)

		families = self.families()

		self.assertNotIn(self.fish, families)
		self.assertEqual(families[self.plats]["total"], 2)

	def test_the_colour_a_group_gives_is_offered_with_it(self):
		if not frappe.db.has_column("Item Group", service_families.COLOR_FIELD):
			self.skipTest("The site has no colour on its item groups yet")
		frappe.db.set_value("Item Group", self.plats, service_families.COLOR_FIELD, PINK)

		families = self.families()

		self.assertEqual(families[self.plats]["color"], PINK)
		# a sub-group takes the colour of the group above it, as its dishes do
		self.assertEqual(families[self.fish]["color"], PINK)

	def test_the_articles_of_a_group_come_with_its_sub_groups_and_what_lies_deeper_folded_in(self):
		answer = self.items_of(self.plats)

		self.assertEqual([row["name"] for row in answer["own"]], [self.bread])
		children = {child["name"]: sorted(row["name"] for row in child["items"]) for child in answer["children"]}
		self.assertEqual(children, {self.fish: [self.trout], self.meat: sorted([self.steak, self.ribeye])})

	def test_an_article_comes_with_the_price_the_till_sells_it_at(self):
		frappe.db.set_value("Item", self.trout, "standard_rate", 31.5)

		answer = self.items_of(self.fish)

		self.assertEqual([(row["name"], row["standard_rate"]) for row in answer["own"]], [(self.trout, 31.5)])

	def test_a_group_that_does_not_exist_brings_nothing(self):
		self.assertEqual(self.items_of("_Test CH No Such Group"), {"own": [], "children": []})

	def test_a_cashier_is_offered_nothing(self):
		with as_role("cashier"):
			with self.assertRaises(frappe.PermissionError):
				till.get_card_families()
			with self.assertRaises(frappe.PermissionError):
				till.get_family_items(self.plats)
