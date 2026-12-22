# //// Neoffice — added file (no upstream equivalent). The till lets a cashier type the price of an item that has none
# //// (a gift card, a generic « Boisson » or « Cuisine » key, a dish of the day) even when the profile forbids editing prices;
# //// the server refused that amount with « Rate editing is not allowed for this POS Profile » (asked on 19.12.2026).
"""An item with no price in the till's price list is sold at the amount typed on the numpad, whatever the profile says
about editing prices; an item that has a price is not, and a client cannot say otherwise.

The rule is tested where it lives, ``validate_manual_rate_edit``, on the profile and the price list the site has."""

import frappe
from frappe.tests.utils import FrappeTestCase

from pos_next.api import invoices
from pos_next.tests.test_till_writes_need_the_till import CASHIER_ROLE, OTHER_TILL, TILL, _till_fixture, _user

FORBIDS = {"allow_user_to_edit_rate": 0, "max_discount_allowed": 0}
ALLOWS = {"allow_user_to_edit_rate": 1, "max_discount_allowed": 0}


class TestAnOpenPriceItemIsSoldAtTheAmountTyped(FrappeTestCase):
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
		group = frappe.db.get_value("Item Group", {"is_group": 0}, "name")
		cls.open_item = cls._item("_PNXT OpenPrice Boisson", group)
		cls.priced_item = cls._item("_PNXT OpenPrice Cafe", group)
		cls._price(cls.priced_item, 10)

	@staticmethod
	def _item(code, group):
		return (
			frappe.get_doc(
				{
					"doctype": "Item",
					"item_code": code,
					"item_name": code,
					"item_group": group,
					"stock_uom": "Nos",
					"is_stock_item": 0,
					"is_sales_item": 1,
				}
			)
			.insert(ignore_permissions=True)
			.name
		)

	@classmethod
	def _price(cls, item, rate):
		frappe.get_doc(
			{
				"doctype": "Item Price",
				"item_code": item,
				"price_list": cls.price_list,
				"price_list_rate": rate,
				"currency": cls.currency,
			}
		).insert(ignore_permissions=True)

	def _typed(self, item, rate, original_rate=None):
		"""The line the till sends after the numpad: the amount typed is the rate and the list price, and no original
		price is known (POSSale.handlePriceConfirmed sets original_rate 0, the payload sends null)."""
		return {
			"item_code": item,
			"rate": rate,
			"price_list_rate": rate,
			"original_rate": original_rate,
			"is_rate_manually_edited": 1,
		}

	def _check(self, line, settings):
		return invoices.validate_manual_rate_edit(line, self.profile, settings)

	def test_the_amount_typed_for_an_item_with_no_price_is_taken(self):
		self.assertEqual(self._check(self._typed(self.open_item, 3.5), FORBIDS), {"valid": True})

	def test_the_amount_typed_for_an_item_priced_at_zero_is_taken(self):
		zero = self._item("_PNXT OpenPrice Cuisine", frappe.db.get_value("Item", self.open_item, "item_group"))
		self._price(zero, 0)

		self.assertEqual(self._check(self._typed(zero, 3.5), FORBIDS), {"valid": True})

	def test_an_amount_of_zero_is_still_refused(self):
		answer = self._check(self._typed(self.open_item, 0), FORBIDS)

		self.assertFalse(answer["valid"])
		self.assertIn("greater than zero", answer["message"])

	def test_an_item_that_has_a_price_is_not_open_whatever_the_client_says(self):
		answer = self._check(self._typed(self.priced_item, 1), FORBIDS)

		self.assertFalse(answer["valid"])
		self.assertIn("Rate editing is not allowed", answer["message"])

	def test_an_edit_of_a_priced_item_is_still_refused(self):
		answer = self._check(self._typed(self.priced_item, 5, original_rate=10), FORBIDS)

		self.assertFalse(answer["valid"])

	def test_an_edit_the_client_says_started_from_a_price_is_refused_even_for_an_item_with_none(self):
		answer = self._check(self._typed(self.open_item, 3.5, original_rate=4), FORBIDS)

		self.assertFalse(answer["valid"])

	def test_a_profile_that_allows_edits_takes_the_amount_as_before(self):
		self.assertEqual(self._check(self._typed(self.priced_item, 5, original_rate=10), ALLOWS), {"valid": True})
		self.assertEqual(self._check(self._typed(self.open_item, 3.5), ALLOWS), {"valid": True})
