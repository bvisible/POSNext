# //// Neoffice — added file (no upstream equivalent).
"""An article is created and changed in ONE place, the product page, and the card only shows it (asked on 23.12.2026).

« On n'a qu'un seul endroit où on modifie […] on fait que réafficher les champs qui sont dans l'article »: the card editor had a window of its own to make an article and a
panel that changed it, with other fields in other places. The page opens on one article now, or on a new one. The suite pins:

- the page reads ONE article as its list reads it, with what it is bought for, and inside the same limits: the till's item groups, the user's right on items;
- a new article takes the unit of the site, and its description fills itself with its name when nothing is written;
- the purchase price goes in the site's purchase price list, and only when it is sent;
- a dish is shown under the name of its article on the guest's page and on the printed card: a name copied on the card's row is never read, and never stored again;
- the card editor is told what a row holds before the card is saved, for whoever may read items.

The suite builds everything it needs and rolls back.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role
from frappe.utils import add_days, flt, today

from pos_next.api import guest_ordering, product_management
from pos_next.api import restaurant as till
from pos_next.restaurant import item_references
from pos_next.restaurant.text import plain_text
from pos_next.tests.test_the_menus_are_edited_at_the_till import SOUP, MenuEditCase
from pos_next.tests.test_till_writes_need_the_till import CASHIER_ROLE, OTHER_TILL, TILL, _till_fixture, _user

OLD_NAME = "_Test ME A name the card kept"


class ArticleCase(MenuEditCase):
	def setUp(self):
		super().setUp()
		commit = patch.object(frappe.db, "commit")
		commit.start()
		self.addCleanup(commit.stop)
		for user in (TILL, OTHER_TILL):
			_user(user, [CASHIER_ROLE], "System User")
		self.fx = _till_fixture()
		self.buying_list = self.a_price_list("_Test ME Buying", buying=1)
		self.set_single("Buying Settings", "buying_price_list", self.buying_list)

	def a_price_list(self, name, **kind):
		if not frappe.db.exists("Price List", name):
			frappe.get_doc(
				{
					"doctype": "Price List",
					"price_list_name": name,
					"currency": self.fx.currency,
					"enabled": 1,
					**kind,
				}
			).insert(ignore_permissions=True)
		return name

	def set_single(self, doctype, field, value):
		frappe.db.set_single_value(doctype, field, value)
		frappe.clear_document_cache(doctype, doctype)

	def save_article(self, **data):
		with as_role("client_admin"):
			return product_management.save_product(self.fx.profile, json.dumps(data))["item_code"]

	def a_new_article(self, **more):
		return self.save_article(
			**{
				"item_name": "_Test ME Beer 3 dl",
				"item_group": self.mains,
				"stock_uom": "Nos",
				"price": 5,
				**more,
			}
		)

	def buying_price_of(self, item):
		return flt(
			frappe.db.get_value(
				"Item Price", {"item_code": item, "price_list": self.buying_list}, "price_list_rate"
			)
		)


class TestTheArticlePageOnOneArticle(ArticleCase):
	def test_it_reads_the_article_as_the_list_does_with_what_it_is_bought_for(self):
		item = self.a_new_article(buying_price=1.8, is_stock_item=0)

		with as_role("client_admin"):
			article = product_management.get_product(self.fx.profile, item)
			listed = next(
				row
				for row in product_management.get_products(self.fx.profile, "_Test ME Beer")
				if row["name"] == item
			)

		self.assertEqual(
			(article["name"], article["item_name"], article["item_group"], article["stock_uom"]),
			(item, "_Test ME Beer 3 dl", self.mains, "Nos"),
		)
		self.assertEqual((flt(article["price"]), flt(article["buying_price"])), (5, 1.8))
		self.assertEqual({key: article[key] for key in listed}, dict(listed))

	def test_it_refuses_an_article_that_does_not_exist_and_one_outside_the_groups_of_the_till(self):
		with as_role("client_admin"):
			with self.assertRaises(frappe.DoesNotExistError):
				product_management.get_product(self.fx.profile, "_Test ME No such article")
			with patch.object(
				product_management, "_get_pos_profile_allowed_item_groups", return_value=[self.root]
			):
				with self.assertRaises(frappe.ValidationError):
					product_management.get_product(self.fx.profile, self.soup)

	def test_it_is_refused_to_a_visitor(self):
		with as_role("Guest"), self.assertRaises(frappe.PermissionError):
			product_management.get_product(self.fx.profile, self.soup)

	def test_a_new_article_takes_the_unit_of_the_site(self):
		self.set_single("Stock Settings", "stock_uom", "Nos")
		self.set_single("Stock Settings", "item_group", self.mains)
		with as_role("client_admin"), patch.dict(frappe.conf, {"pexels_api_key": None}):
			self.assertEqual(
				product_management.get_product_defaults(),
				{"stock_uom": "Nos", "item_group": self.mains, "buying_prices": True, "image_search": False},
			)
		self.set_single("Buying Settings", "buying_price_list", "")
		with as_role("client_admin"):
			self.assertFalse(product_management.get_product_defaults()["buying_prices"])


class TestTheTextsOfANewArticle(ArticleCase):
	def test_its_description_fills_itself_with_its_name(self):
		item = self.a_new_article()

		self.assertEqual(plain_text(frappe.db.get_value("Item", item, "description")), "_Test ME Beer 3 dl")

	def test_a_description_that_was_written_is_kept(self):
		item = self.a_new_article(description="Brewed here")

		self.assertEqual(plain_text(frappe.db.get_value("Item", item, "description")), "Brewed here")


class TestThePurchasePrice(ArticleCase):
	def test_it_is_written_once_and_then_changed(self):
		item = self.a_new_article(buying_price=1.8)
		self.assertEqual(self.buying_price_of(item), 1.8)

		self.save_article(
			item_code=item,
			item_name="_Test ME Beer 3 dl",
			item_group=self.mains,
			stock_uom="Nos",
			buying_price=2,
		)

		self.assertEqual(self.buying_price_of(item), 2)
		self.assertEqual(
			frappe.db.count("Item Price", {"item_code": item, "price_list": self.buying_list}), 1
		)

	def test_a_save_that_does_not_send_it_leaves_it(self):
		item = self.a_new_article(buying_price=1.8)

		self.save_article(
			item_code=item, item_name="_Test ME Beer 3 dl", item_group=self.mains, stock_uom="Nos"
		)

		self.assertEqual(self.buying_price_of(item), 1.8)

	def test_an_article_made_with_none_has_no_line_in_the_list(self):
		item = self.a_new_article(buying_price=0)

		self.assertFalse(frappe.db.exists("Item Price", {"item_code": item, "price_list": self.buying_list}))


class TestAPriceOfTheListThatIsNotTheArticles(ArticleCase):
	"""A list may hold, for the same article, the price of a carton, of one supplier or of one customer. The page shows and changes the price of one unit, for anybody."""

	CARTON = "_Test ME Carton"

	def setUp(self):
		super().setUp()
		self.selling_list = frappe.db.get_value("POS Profile", self.fx.profile, "selling_price_list")
		if not frappe.db.exists("UOM", self.CARTON):
			frappe.get_doc({"doctype": "UOM", "uom_name": self.CARTON}).insert(ignore_permissions=True)
		self.item = self.a_new_article(buying_price=1.8)
		doc = frappe.get_doc("Item", self.item)
		doc.append("uoms", {"uom": self.CARTON, "conversion_factor": 24})
		doc.save(ignore_permissions=True)

	def a_line(self, price_list, rate, **more):
		doc = frappe.get_doc(
			{
				"doctype": "Item Price",
				"item_code": self.item,
				"price_list": price_list,
				"price_list_rate": rate,
				**more,
			}
		)
		return doc.insert(ignore_permissions=True).name

	def the_article(self):
		with as_role("client_admin"):
			return product_management.get_product(self.fx.profile, self.item)

	def change(self, **data):
		self.save_article(
			item_code=self.item,
			item_name="_Test ME Beer 3 dl",
			item_group=self.mains,
			stock_uom="Nos",
			uom_conversions=[{"uom": self.CARTON, "conversion_factor": 24}],
			**data,
		)

	def rate(self, line):
		return flt(frappe.db.get_value("Item Price", line, "price_list_rate"))

	def test_the_price_of_a_carton_is_neither_shown_nor_changed(self):
		bought = self.a_line(self.buying_list, 40, uom=self.CARTON)
		sold = self.a_line(self.selling_list, 110, uom=self.CARTON)

		article = self.the_article()
		self.assertEqual((flt(article["price"]), flt(article["buying_price"])), (5, 1.8))

		self.change(price=6, buying_price=2)

		self.assertEqual((self.rate(sold), self.rate(bought)), (110, 40))
		article = self.the_article()
		self.assertEqual((flt(article["price"]), flt(article["buying_price"])), (6, 2))

	def test_the_price_agreed_with_one_supplier_is_neither_shown_nor_changed(self):
		supplier = frappe.get_doc(
			{
				"doctype": "Supplier",
				"supplier_name": "_Test ME Brewery",
				"supplier_group": frappe.db.get_value("Supplier Group", {"is_group": 0}),
			}
		).insert(ignore_permissions=True)
		agreed = self.a_line(self.buying_list, 1.2, supplier=supplier.name)

		self.assertEqual(flt(self.the_article()["buying_price"]), 1.8)

		self.change(price=5, buying_price=2)

		self.assertEqual(self.rate(agreed), 1.2)
		self.assertEqual(flt(self.the_article()["buying_price"]), 2)

	def test_the_price_in_force_today_goes_before_the_one_to_come(self):
		to_come = self.a_line(self.selling_list, 9, valid_from=add_days(today(), 30))

		self.assertEqual(flt(self.the_article()["price"]), 5)

		self.change(price=6)

		self.assertEqual(self.rate(to_come), 9)
		self.assertEqual(flt(self.the_article()["price"]), 6)

	def test_the_list_of_the_products_shows_the_same_price_as_the_page(self):
		self.a_line(self.selling_list, 110, uom=self.CARTON)

		with as_role("client_admin"):
			row = next(
				row
				for row in product_management.get_products(self.fx.profile, self.item)
				if row["name"] == self.item
			)

		self.assertEqual(flt(row["price"]), 5)


class TestTheNameOfADishIsItsArticles(ArticleCase):
	def setUp(self):
		super().setUp()
		self.card = self.a_card()
		self.row = frappe.db.get_value(
			"Restaurant Card Item", {"parent": self.card, "item": self.roast}, "name"
		)
		self.name = frappe.db.get_value("Item", self.roast, "item_name")

	def names_on(self, menu):
		return [dish["item_name"] for category in menu["categories"] for dish in category["menu_items"]]

	def test_the_guest_and_the_printed_card_read_it_from_the_article(self):
		frappe.db.set_value("Restaurant Card Item", self.row, "label", OLD_NAME)

		self.assertEqual(self.names_on(guest_ordering._build_menu_from_card(self.card)), [self.name])
		self.assertEqual(self.names_on(till.get_card_items_with_badges(self.card)), [self.name])

	def test_a_card_saved_keeps_no_copy_of_it(self):
		card = frappe.get_doc("Restaurant Card", self.card)
		for row in card.items:
			if row.item_type == "Item":
				row.label = OLD_NAME
		card.save(ignore_permissions=True)

		self.assertFalse(frappe.db.get_value("Restaurant Card Item", self.row, "label"))
		self.assertEqual(
			frappe.db.get_value(
				"Restaurant Card Item", {"parent": self.card, "item_type": "Category"}, "label"
			),
			"Mains",
		)


class TestADescriptionThatOnlyRepeatsTheName(ArticleCase):
	"""The ERP fills the description with the name: under the dish's name, it would print the same words twice."""

	def described(self, description):
		frappe.db.set_value("Item", self.roast, "description", description)
		frappe.clear_document_cache("Item", self.roast)
		card = self.a_card()
		return [
			dish["description"]
			for menu in (guest_ordering._build_menu_from_card(card), till.get_card_items_with_badges(card))
			for category in menu["categories"]
			for dish in category["menu_items"]
		]

	def test_it_is_not_printed_under_the_name(self):
		name = frappe.db.get_value("Item", self.roast, "item_name")

		self.assertEqual(self.described(f"<div><p>{name.upper()} </p></div>"), ["", ""])

	def test_a_description_that_says_more_is(self):
		self.assertEqual(self.described("Slowly cooked"), ["Slowly cooked", "Slowly cooked"])


class TestTheCardEditorBeforeTheCardIsSaved(ArticleCase):
	def test_it_is_told_what_a_row_added_on_screen_holds(self):
		card = self.a_card()
		with as_role("client_admin"):
			extra = till.get_card_items_extra(card, items=json.dumps([self.soup]))

		self.assertEqual(extra[self.soup]["item_name"], SOUP)
		self.assertEqual(extra[self.soup]["item_group"], self.mains)
		self.assertIn(self.roast, extra)

	def test_it_reads_only_names_and_leaves_out_what_does_not_exist(self):
		card = self.a_card()
		with as_role("client_admin"):
			extra = till.get_card_items_extra(card, items=["_Test ME No such article", ["like", "%"], None])

		self.assertEqual(set(extra), {self.roast})


class TestTheReferenceOfANewArticle(ArticleCase):
	"""Made from the card, a dish had its name for a reference; the one page gave it the shop's numbers (23.12.2026)."""

	def on_a_restaurant_till(self):
		conf = patch.dict(frappe.conf, {"neoresto_active": 1})
		conf.start()
		self.addCleanup(conf.stop)
		settings = frappe.db.get_value("POS Settings", {"pos_profile": self.fx.profile})
		frappe.db.set_value(
			"POS Settings",
			settings,
			{"enabled": 1, "enable_restaurant_mode": 1, "restaurant": self.restaurant},
		)

	def test_it_is_its_name_on_a_restaurant_till(self):
		self.on_a_restaurant_till()

		self.assertEqual(self.a_new_article(), "_Test ME Beer 3 dl")

	def test_a_name_another_article_has_is_refused_and_says_where_it_is(self):
		"""Asked on 24.12.2026: the second « Menu du jour » was made under a number of the series, « un peu bizarre comme nom »."""
		self.on_a_restaurant_till()
		self.a_new_article()

		with self.assertRaisesRegex(frappe.ValidationError, self.mains):
			self.a_new_article(item_name="_Test ME beer 3 DL")

		self.assertEqual(frappe.db.count("Item", {"item_name": "_Test ME Beer 3 dl"}), 1)

	def test_the_name_an_article_gave_up_is_free_and_the_reference_follows_later(self):
		"""An article renamed while a till is open keeps its reference until the last one closes: its old name is already another's to take."""
		self.on_a_restaurant_till()
		first = self.a_new_article()
		frappe.db.set_value("Item", first, {"item_name": "_Test ME Lager 3 dl", item_references.WAITING: 1})

		second = self.a_new_article()

		self.assertEqual(second, "_Test ME Beer 3 dl-1")
		with patch.object(item_references, "a_till_is_open", lambda: False):
			item_references.rename_waiting()
		self.assertEqual(
			frappe.db.get_value("Item", "_Test ME Lager 3 dl", "item_name"), "_Test ME Lager 3 dl"
		)
		self.assertEqual(
			frappe.db.get_value("Item", "_Test ME Beer 3 dl", "item_name"), "_Test ME Beer 3 dl"
		)
		self.assertFalse(frappe.db.exists("Item", second))

	def test_a_sign_a_reference_cannot_hold_is_left_out_of_it(self):
		self.on_a_restaurant_till()

		self.assertEqual(self.a_new_article(item_name="_Test ME Wine <1 dl>"), "_Test ME Wine 1 dl")

	def test_it_stays_a_number_in_a_shop(self):
		self.assertTrue(self.a_new_article().startswith("POS-ITEM-"))
