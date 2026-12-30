# //// Neoffice — added file (no upstream equivalent).
"""A dish costs the same wherever its price is read, whatever screen changed it (asked on 30.12.2026).

A price changed on the article in the ERP reached the price list and the item list, and neither the card of the restaurant, which the till sells
by, nor the rate of the article. Whoever changed it typed it a second time on the card, and one dish of three kept two prices.
The suite pins:

- a price written in the list a till sells by, by whatever screen, reaches the buttons that followed the old one, and the rate the article carries;
- a button with a price of its own keeps it; the price of a carton, of one customer, of another list or of a day to come moves nothing;
- the price changed on a card is the article's when the dish is sold on that card alone; on several cards it stays the card's;
- whoever may not write the prices changes the card, as before, and nothing of the article;
- the rate of the article is never made on an article held in stock, where ERPNext would read it as a cost;
- a dish with no price on its card is shown to a guest at the price of the list.

The suite builds everything it needs and rolls back.
"""

from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role
from frappe.utils import add_days, flt, today

from pos_next.api import public_menu
from pos_next.api import restaurant as till
from pos_next.authorization.tests.helpers import make_user
from pos_next.restaurant import item_prices
from pos_next.tests.test_the_menus_are_edited_at_the_till import MenuEditCase

LIST, OTHER_LIST = "_Test SP Till list", "_Test SP Other list"
RUNS_THE_ROOM = "essais+prix-salle@neoemail.ch"


class PriceCase(MenuEditCase):
	def setUp(self):
		super().setUp()
		# The panel's save commits, which no rollback takes back
		commit = patch.object(frappe.db, "commit")
		commit.start()
		self.addCleanup(commit.stop)
		currency = frappe.get_cached_value("Company", self.company, "default_currency")
		for name in (LIST, OTHER_LIST):
			frappe.get_doc(
				{
					"doctype": "Price List",
					"price_list_name": name,
					"selling": 1,
					"enabled": 1,
					"currency": currency,
				}
			).insert(ignore_permissions=True)
		frappe.db.set_single_value("Selling Settings", "selling_price_list", LIST)
		# The site's restaurant may have a till, which sells by its own list: these tests sell by the site's
		frappe.db.set_value("POS Settings", {"restaurant": self.restaurant}, "restaurant", None)

	def price(self, rate, item=None, price_list=LIST, **more):
		"""What somebody who sets the prices writes in the ERP."""
		with as_role("sales_manager"):
			return frappe.get_doc(
				{
					"doctype": "Item Price",
					"item_code": item or self.roast,
					"price_list": price_list,
					"price_list_rate": rate,
					"uom": frappe.db.get_value("Item", item or self.roast, "stock_uom"),
					**more,
				}
			).insert()

	def change(self, line, rate):
		with as_role("sales_manager"):
			doc = frappe.get_doc("Item Price", line.name)
			doc.price_list_rate = rate
			doc.save()

	def on_the_card(self, card, rate, item=None):
		frappe.db.set_value(
			"Restaurant Card Item", {"parent": card, "item": item or self.roast}, "price", rate
		)

	def button(self, card, item=None):
		return flt(
			frappe.db.get_value("Restaurant Card Item", {"parent": card, "item": item or self.roast}, "price")
		)

	def rate(self, item=None):
		return flt(frappe.db.get_value("Item", item or self.roast, "standard_rate"))

	def listed(self, item=None, price_list=LIST):
		"""The price of the list for anybody (a customer may have one of their own beside it)."""
		return flt(
			frappe.db.get_value(
				"Item Price",
				{"item_code": item or self.roast, "price_list": price_list, "customer": ["is", "not set"]},
				"price_list_rate",
			)
		)


class TestAPriceOfTheListReachesTheCard(PriceCase):
	def test_a_price_changed_in_the_erp_reaches_the_card_and_the_article(self):
		card, line = self.a_card(), self.price(23)
		self.on_the_card(card, 23)

		self.change(line, 22)

		self.assertEqual((self.button(card), self.rate()), (22, 22))

	def test_the_open_tills_are_told(self):
		card, line = self.a_card(), self.price(23)
		self.on_the_card(card, 23)

		with patch.object(frappe, "publish_realtime") as told:
			self.change(line, 22)

		self.assertIn("pos_card_updated", [call.args[0] for call in told.call_args_list if call.args])

	def test_a_button_with_a_price_of_its_own_keeps_it(self):
		noon, evening, line = self.a_card(), self.a_card(name="_Test ME Evening card"), self.price(23)
		self.on_the_card(noon, 23)
		self.on_the_card(evening, 27)

		self.change(line, 24)

		self.assertEqual((self.button(noon), self.button(evening)), (24, 27))

	def test_a_price_that_takes_over_from_today_replaces_the_old_one(self):
		card = self.a_card()
		self.price(20, valid_from=add_days(today(), -30))
		self.on_the_card(card, 20)

		self.price(21, valid_from=today())

		self.assertEqual((self.button(card), self.rate()), (21, 21))

	def test_a_price_to_come_moves_nothing_today(self):
		card = self.a_card()
		self.price(20, valid_from=add_days(today(), -30))
		self.on_the_card(card, 20)

		self.price(25, valid_from=add_days(today(), 10))

		self.assertEqual(self.button(card), 20)

	def test_the_price_of_another_list_or_of_one_customer_moves_nothing(self):
		card, line = self.a_card(), self.price(20)
		self.on_the_card(card, 20)
		other = self.price(20, price_list=OTHER_LIST)
		customer = frappe.db.get_value("Customer", {"disabled": 0}, "name")

		self.change(other, 30)
		if customer:
			self.price(12, customer=customer)

		self.assertEqual((self.button(card), self.listed(price_list=LIST)), (20, 20))
		self.assertEqual(line.price_list_rate, 20)

	def test_a_line_saved_again_at_the_same_price_moves_nothing(self):
		card, line = self.a_card(), self.price(20)
		self.on_the_card(card, 18)
		frappe.db.set_value("Item", self.roast, "standard_rate", 18)

		self.change(line, 20)

		self.assertEqual(self.button(card), 18)

	def test_an_article_on_no_card_is_left_to_the_erp(self):
		line = self.price(20, item=self.salad)
		self.change(line, 21)
		self.assertEqual(self.rate(self.salad), 0)

	def test_an_article_held_in_stock_is_given_no_rate_it_had_not(self):
		card, line = self.a_card(), self.price(20)
		self.on_the_card(card, 20)
		frappe.db.set_value("Item", self.roast, {"is_stock_item": 1, "standard_rate": 0})

		self.change(line, 21)
		self.assertEqual((self.button(card), self.rate()), (21, 0))

		# The one it has follows: it would tell an old price
		frappe.db.set_value("Item", self.roast, "standard_rate", 21)
		self.change(line, 22)
		self.assertEqual(self.rate(), 22)


class TestAPriceOfTheCardReachesTheArticle(PriceCase):
	def on_this_card(self, card, price, role="client_admin"):
		with as_role(role):
			return till.update_item_price(self.roast, price, scope="local", card_name=card)

	def test_a_dish_sold_on_one_card_has_one_price(self):
		card = self.a_card()
		self.price(20)
		self.on_the_card(card, 20)

		answer = self.on_this_card(card, 21.5)

		self.assertEqual((self.button(card), self.listed(), self.rate()), (21.5, 21.5, 21.5))
		self.assertTrue(answer["article"])

	def test_an_article_that_had_no_price_is_given_the_cards(self):
		card = self.a_card()
		self.on_this_card(card, 4)
		self.assertEqual((self.button(card), self.listed()), (4, 4))

	def test_a_dish_sold_on_several_cards_keeps_a_price_for_each(self):
		noon, evening = self.a_card(), self.a_card(name="_Test ME Evening card")
		self.price(20)
		self.on_the_card(noon, 20)
		self.on_the_card(evening, 20)

		answer = self.on_this_card(evening, 24)

		self.assertEqual((self.button(noon), self.button(evening), self.listed()), (20, 24, 20))
		self.assertFalse(answer["article"])

	def test_a_card_that_is_off_does_not_count(self):
		card, old = self.a_card(), self.a_card(name="_Test ME Last winter")
		frappe.db.set_value("Restaurant Card", old, "is_active", 0)
		self.price(20)
		self.on_the_card(card, 20)
		self.on_the_card(old, 20)

		self.on_this_card(card, 21)

		self.assertEqual((self.button(card), self.button(old), self.listed()), (21, 21, 21))

	def test_whoever_may_not_write_the_prices_changes_the_card_alone(self):
		card = self.a_card()
		self.price(20)
		self.on_the_card(card, 20)
		make_user(RUNS_THE_ROOM, ["POSNext Manager"])
		self.cached_users.append(RUNS_THE_ROOM)
		frappe.db.delete("Custom DocPerm", {"parent": "Item Price", "role": "POSNext Manager"})
		frappe.clear_cache(doctype="Item Price")

		frappe.set_user(RUNS_THE_ROOM)
		try:
			answer = till.update_item_price(self.roast, 21, scope="local", card_name=card)
		finally:
			frappe.set_user("Administrator")

		self.assertEqual((self.button(card), self.listed()), (21, 20))
		self.assertFalse(answer["article"])

	def test_a_price_of_zero_on_the_card_is_not_the_articles(self):
		card = self.a_card()
		self.price(20)
		self.on_this_card(card, 0)
		self.assertEqual(self.listed(), 20)

	def test_the_panel_knows_whose_price_it_changes(self):
		card = self.a_card()
		self.price(20)
		with as_role("client_admin"):
			self.assertTrue(till.get_item_edit_data(self.roast, card_name=card)["price_is_the_articles"])
			self.a_card(name="_Test ME Evening card")
			self.assertFalse(till.get_item_edit_data(self.roast, card_name=card)["price_is_the_articles"])


class TestThePriceReadIsTheDishs(PriceCase):
	def test_the_price_of_a_carton_or_of_one_customer_is_not_the_dishs(self):
		self.price(20, valid_from=add_days(today(), -5))
		customer = frappe.db.get_value("Customer", {"disabled": 0}, "name")
		if customer:
			self.price(12, customer=customer, valid_from=add_days(today(), -1))
		item = frappe.get_doc("Item", self.roast)
		carton = frappe.db.get_value("UOM", {"name": ["!=", item.stock_uom], "enabled": 1}, "name")
		item.append("uoms", {"uom": carton, "conversion_factor": 6})
		item.save(ignore_permissions=True)
		self.price(110, uom=carton, valid_from=today())

		self.assertEqual(item_prices.selling_rates([self.roast]), {self.roast: 20})

	def test_a_guest_reads_the_price_of_the_list_when_the_card_says_none(self):
		self.price(20)
		self.assertEqual(flt(public_menu._items([self.roast])[self.roast].standard_rate), 20)
