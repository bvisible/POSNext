# //// Neoffice — added file (no upstream equivalent).
"""The manager of a restaurant makes an article and says what it costs (asked on 30.12.2026).

He was shown « Create item » and refused at the save: his roles let him make the article, and no rule let him write its price. The ERP's own window
refused him as well, for the same reason. What he needs is given where the site runs NeoResto, like the orders (`permissions.MANAGER_ORDERS`).
The suite pins:

- he makes an article with its price from the till, and from the ERP's window, and changes both;
- he deletes neither an article nor a price; a cashier makes and changes nothing;
- a shop that runs no restaurant gives him nothing, a restaurant switched off takes it back, and a rule the site wrote for him is left alone.
"""

import json
from unittest.mock import patch

import frappe
from frappe.permissions import setup_custom_perms
from frappe.tests.utils import FrappeTestCase

from pos_next.api import product_management
from pos_next.restaurant import permissions
from pos_next.tests.test_till_writes_need_the_till import OTHER_TILL, TILL, _till_fixture, _user

MANAGER = TILL
ROLE = permissions.MANAGER_ROLE
# The « Retail » space at its Manager level (neoffice_theme.access_model), without « Retail », which only our sites have
LEVEL = (ROLE, "POSNext Manager", "POSNext Cashier")
NAME = "_Test MA Sirop du jardin"


class TestTheManagerOfARestaurantMakesTheArticles(FrappeTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		self.addCleanup(
			lambda: [frappe.clear_cache(doctype=doctype) for doctype in permissions.MANAGER_ARTICLES]
		)
		self.addCleanup(lambda: frappe.clear_cache(user=MANAGER))
		self.addCleanup(frappe.db.rollback)
		self.addCleanup(frappe.set_user, "Administrator")
		flag = patch.dict(frappe.conf, {"neoresto_active": 1})
		flag.start()
		self.addCleanup(flag.stop)
		# The site may have given them already, at its migrate; the till manager's own role may hold a rule of the site
		for doctype in permissions.MANAGER_ARTICLES:
			setup_custom_perms(doctype)
			frappe.db.delete("Custom DocPerm", {"parent": doctype, "role": ["in", LEVEL]})
			frappe.clear_cache(doctype=doctype)
		_user(OTHER_TILL, ["Blogger"], "System User")
		_user(MANAGER, LEVEL, "System User")
		self.till = _till_fixture()
		self.group = frappe.db.get_value("Item Group", {"is_group": 0}, "name")
		self.uom = frappe.db.get_single_value("Stock Settings", "stock_uom") or "Nos"

	def as_the_manager(self, act):
		frappe.set_user(MANAGER)
		try:
			return act()
		finally:
			frappe.set_user("Administrator")

	def save(self, **data):
		article = {
			"item_name": NAME,
			"item_group": self.group,
			"stock_uom": self.uom,
			"is_stock_item": 0,
			**data,
		}
		return self.as_the_manager(
			lambda: product_management.save_product(self.till.profile, json.dumps(article))
		)["item_code"]

	def price_of(self, item):
		return frappe.db.get_value(
			"Item Price", {"item_code": item, "price_list": self.till.price_list}, "price_list_rate"
		)

	def test_without_the_rules_he_is_refused(self):
		with self.assertRaises(frappe.ValidationError):
			self.save(price=2.5)

	def test_he_makes_an_article_with_its_price_at_the_till_and_changes_it(self):
		permissions.open_the_articles_to_the_manager()
		self.assertTrue(
			self.as_the_manager(product_management.get_product_management_permissions)["can_access"]
		)

		item = self.save(price=2.5)
		self.assertEqual(self.price_of(item), 2.5)

		self.save(item_code=item, price=3)
		self.assertEqual(self.price_of(item), 3)

	def test_he_makes_an_article_with_its_price_in_the_window_of_the_erp(self):
		permissions.open_the_articles_to_the_manager()
		frappe.db.set_single_value("Selling Settings", "selling_price_list", self.till.price_list)

		def insert():
			return frappe.get_doc(
				{
					"doctype": "Item",
					"item_code": NAME,
					"item_name": NAME,
					"item_group": self.group,
					"stock_uom": self.uom,
					"is_stock_item": 0,
					"is_sales_item": 1,
					"standard_rate": 2.5,
				}
			).insert()

		# ERPNext changes the price typed, in the money of the site, into the one of the list: here they are the same
		with patch("erpnext.get_default_currency", return_value=self.till.currency):
			item = self.as_the_manager(insert).name
		self.assertEqual(self.price_of(item), 2.5)
		# What the window looks up to be filled
		for doctype in ("Item Group", "UOM", "Price List"):
			with self.subTest(doctype=doctype):
				permissions.open_the_orders_to_the_manager()
				self.assertTrue(self.as_the_manager(lambda: frappe.has_permission(doctype, "select")))

	def test_he_deletes_neither_an_article_nor_a_price(self):
		permissions.open_the_articles_to_the_manager()
		for doctype in ("Item", "Item Price", "Item Group", "Price List"):
			with self.subTest(doctype=doctype):
				self.assertFalse(self.as_the_manager(lambda: frappe.has_permission(doctype, "delete")))
		for doctype in ("Item Group", "Price List"):
			with self.subTest(doctype=doctype):
				self.assertFalse(self.as_the_manager(lambda: frappe.has_permission(doctype, "write")))

	def test_a_cashier_makes_and_changes_nothing(self):
		permissions.open_the_articles_to_the_manager()
		_user(MANAGER, ("POSNext Cashier",), "System User")
		frappe.clear_cache(user=MANAGER)
		for doctype in ("Item", "Item Price"):
			for right in ("create", "write"):
				with self.subTest(doctype=doctype, right=right):
					self.assertFalse(self.as_the_manager(lambda: frappe.has_permission(doctype, right)))

	def test_it_is_given_where_a_restaurant_runs_and_taken_back_where_it_no_longer_does(self):
		with patch.dict(frappe.conf, {"neoresto_active": 0}):
			self.assertEqual(permissions.open_the_articles_to_the_manager(), [])
		given = permissions.open_the_articles_to_the_manager()
		self.assertEqual(sorted(given), sorted(permissions.MANAGER_ARTICLES))
		self.assertEqual(
			permissions.open_the_articles_to_the_manager(), [], "played again, it changes nothing"
		)
		with patch.dict(frappe.conf, {"neoresto_active": 0}):
			self.assertEqual(
				sorted(permissions.open_the_articles_to_the_manager()), sorted(permissions.MANAGER_ARTICLES)
			)
		self.assertFalse(frappe.db.exists("Custom DocPerm", {"parent": "Item Price", "role": ROLE}))

	def test_a_rule_the_site_wrote_for_him_is_left_alone(self):
		frappe.get_doc(
			{
				"doctype": "Custom DocPerm",
				"parent": "Item Price",
				"parenttype": "DocType",
				"parentfield": "permissions",
				"role": ROLE,
				"permlevel": 0,
				"read": 1,
			}
		).insert(ignore_permissions=True)
		self.assertNotIn("Item Price", permissions.open_the_articles_to_the_manager())
		frappe.clear_cache(doctype="Item Price")
		self.assertFalse(self.as_the_manager(lambda: frappe.has_permission("Item Price", "write")))
