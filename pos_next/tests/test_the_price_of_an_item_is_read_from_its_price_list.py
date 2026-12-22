# //// Neoffice — added file (no upstream equivalent). A dish made with a price in the selling price list only (the card step, an import) has a standard rate of 0:
# //// the card editor's lists showed « 0 » beside a dish that has a price (asked on 20.12.2026).
"""The price of an item is read from its price in the till's selling price list, else from its standard rate; a dish the card step makes gets both."""

import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import add_days, today

from pos_next.restaurant import item_prices
from pos_next.tests.test_till_writes_need_the_till import CASHIER_ROLE, OTHER_TILL, TILL, _till_fixture, _user


class TestThePriceOfAnItemIsReadFromItsPriceList(FrappeTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		frappe.set_user("Administrator")
		if not frappe.db.exists("POS Profile", {"selling_price_list": ["is", "set"]}):
			# A bare site has no till, unless a module that ran before left one: this one lays its own
			_user(TILL, [CASHIER_ROLE], "System User")
			_user(OTHER_TILL, ["Blogger"], "System User")
			_till_fixture()
		cls.profile, cls.price_list = frappe.db.get_value(
			"POS Profile", {"selling_price_list": ["is", "set"]}, ["name", "selling_price_list"]
		)
		cls.currency = frappe.db.get_value("Price List", cls.price_list, "currency")
		cls.other_list = frappe.db.get_value(
			"Price List", {"selling": 1, "name": ["!=", cls.price_list], "currency": cls.currency}, "name"
		)
		cls.group = frappe.db.get_value("Item Group", {"is_group": 0}, "name")
		cls.items = []

	def _item(self, name, standard_rate=0):
		code = f"_PNXT Rate {name}"
		doc = frappe.get_doc(
			{
				"doctype": "Item",
				"item_code": code,
				"item_name": code,
				"item_group": self.group,
				"stock_uom": "Nos",
				"is_stock_item": 0,
				"is_sales_item": 1,
			}
		).insert(ignore_permissions=True)
		if standard_rate:
			frappe.db.set_value("Item", doc.name, "standard_rate", standard_rate)
		self.items.append(doc.name)
		return doc.name

	def _price(self, code, rate, price_list=None, **extra):
		frappe.get_doc(
			{
				"doctype": "Item Price",
				"item_code": code,
				"price_list": price_list or self.price_list,
				"price_list_rate": rate,
				"currency": self.currency,
				"selling": 1,
				**extra,
			}
		).insert(ignore_permissions=True)

	def tearDown(self):
		for code in self.items:
			for price in frappe.get_all("Item Price", filters={"item_code": code}, pluck="name"):
				frappe.delete_doc("Item Price", price, ignore_permissions=True, force=True)
			frappe.delete_doc("Item", code, ignore_permissions=True, force=True)
		self.items = []

	def test_a_price_in_the_list_is_the_price_when_the_standard_rate_is_zero(self):
		code = self._item("List only")
		self._price(code, 5.5)
		self.assertEqual(item_prices.selling_rates([code], self.profile), {code: 5.5})

	def test_the_standard_rate_is_the_price_when_the_list_has_none(self):
		code = self._item("Sheet only", standard_rate=7)
		self.assertEqual(item_prices.selling_rates([code], self.profile), {code: 7.0})

	def test_the_list_wins_over_the_standard_rate(self):
		code = self._item("Both", standard_rate=4)
		self._price(code, 4.5)
		self.assertEqual(item_prices.selling_rates([code], self.profile), {code: 4.5})

	def test_a_price_of_zero_in_the_list_is_no_price(self):
		code = self._item("Zero in list", standard_rate=3)
		self._price(code, 0)
		self.assertEqual(item_prices.selling_rates([code], self.profile), {code: 3.0})

	def test_a_price_of_another_list_is_not_the_price_of_the_till(self):
		if not self.other_list:
			self.skipTest("the site has no second selling price list")
		code = self._item("Other list")
		self._price(code, 9, price_list=self.other_list)
		self.assertEqual(item_prices.selling_rates([code], self.profile), {code: 0.0})

	def test_a_price_that_is_over_or_not_yet_valid_is_no_price(self):
		code = self._item("Dated", standard_rate=2)
		self._price(code, 8, valid_from=add_days(today(), -10), valid_upto=add_days(today(), -1))
		self._price(code, 9, valid_from=add_days(today(), 1))
		self.assertEqual(item_prices.selling_rates([code], self.profile), {code: 2.0})

	def test_every_code_asked_is_answered_and_an_unknown_one_is_zero(self):
		code = self._item("Known")
		self.assertEqual(
			item_prices.selling_rates([code, "_PNXT Rate nothing", None], self.profile),
			{code: 0.0, "_PNXT Rate nothing": 0.0},
		)
		self.assertEqual(item_prices.selling_rates([], self.profile), {})

	def test_an_item_made_with_a_price_in_the_list_gets_it_as_standard_rate_unless_it_has_one(self):
		bare, priced = self._item("Bare"), self._item("Priced", standard_rate=6)
		item_prices.keep_standard_rate(bare, 5.5)
		item_prices.keep_standard_rate(priced, 5.5)
		self.assertEqual(frappe.db.get_value("Item", bare, "standard_rate"), 5.5)
		self.assertEqual(frappe.db.get_value("Item", priced, "standard_rate"), 6)
		item_prices.keep_standard_rate(bare, 0)
		self.assertEqual(frappe.db.get_value("Item", bare, "standard_rate"), 5.5)
