# //// Neoffice — added file (no upstream equivalent).
"""The group a restaurant card opens on, as the till reads it (asked on 18.12.2026: « un groupe par défaut d'entrée »).

The card editor keeps the group's name on the card (`default_category`) and the till's list of cards carries it, so that
a table opened shows that group first. A database the migration has not reached yet has no such column: the till's list
must still be served, without the field, until it does.

The cards are a restaurant of its own: the test neither reads nor changes the cards of a real restaurant.
"""

from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

from pos_next.api import restaurant

RESTAURANT = "_Test Restaurant Opening Group"
CARD = "_Test Card Opening Group"
ANOTHER = "_Test Card Without An Opening Group"


class TestACardOpensOnItsOpeningGroup(FrappeTestCase):
	def setUp(self):
		self.restaurant = (
			frappe.get_doc(
				{
					"doctype": "Restaurant",
					"restaurant_name": RESTAURANT,
					"company": frappe.get_all("Company", limit=1, pluck="name")[0],
				}
			)
			.insert(ignore_permissions=True)
			.name
		)
		frappe.get_doc(
			{
				"doctype": "Restaurant Card",
				"restaurant": self.restaurant,
				"card_name": CARD,
				"is_active": 1,
				"default_category": "Drinks",
				"items": [
					{"item_type": "Category", "label": "Starters", "sort_order": 0},
					{"item_type": "Category", "label": "Drinks", "sort_order": 1},
				],
			}
		).insert(ignore_permissions=True)
		frappe.get_doc(
			{
				"doctype": "Restaurant Card",
				"restaurant": self.restaurant,
				"card_name": ANOTHER,
				"is_active": 1,
			}
		).insert(ignore_permissions=True)

	def tearDown(self):
		for name in (CARD, ANOTHER):
			frappe.delete_doc("Restaurant Card", name, ignore_permissions=True, force=True)
		frappe.delete_doc("Restaurant", self.restaurant, ignore_permissions=True, force=True)

	def cards(self) -> dict:
		return {card["name"]: card for card in restaurant.get_active_cards(self.restaurant)}

	def test_the_list_of_the_till_carries_the_group_a_card_opens_on(self):
		self.assertEqual(self.cards()[CARD]["default_category"], "Drinks")

	def test_a_card_that_names_none_carries_an_empty_group(self):
		self.assertFalse(self.cards()[ANOTHER].get("default_category"))

	def test_a_copy_of_a_card_opens_on_the_same_group(self):
		copy = restaurant.duplicate_card(CARD)
		try:
			self.assertEqual(
				frappe.db.get_value("Restaurant Card", copy["name"], "default_category"), "Drinks"
			)
		finally:
			frappe.delete_doc("Restaurant Card", copy["name"], ignore_permissions=True, force=True)

	def test_the_list_is_still_served_before_the_migration_has_made_the_column(self):
		real = frappe.db.has_column
		with patch.object(
			frappe.db,
			"has_column",
			side_effect=lambda doctype, column: False
			if column == "default_category"
			else real(doctype, column),
		):
			cards = self.cards()
		self.assertIn(CARD, cards)
		self.assertNotIn("default_category", cards[CARD])
