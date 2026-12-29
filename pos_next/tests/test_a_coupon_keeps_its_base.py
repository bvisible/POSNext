# //// Neoffice — added file (no upstream equivalent)
"""A coupon is priced on its own base, and only once (neoffice-maintenance#4038), within its own limits (#4040).

The validation did not say whether a coupon is read with or without the VAT, so the till took the net every time; and the
offers engine applied the coupon of the cart a second time, as if a Pricing Rule had given the discount.
"""

import json

import frappe
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase
from frappe.utils import add_days, nowdate

from pos_next.api.invoices import _evaluate_transaction_offers
from pos_next.api.offers import validate_coupon
from pos_next.api.promotions import create_coupon, get_coupon_details, update_coupon


class TestACouponKeepsItsBase(FrappeTestCase):
	def setUp(self):
		self.company = (
			frappe.db.get_single_value("Global Defaults", "default_company")
			or frappe.get_all("Company", pluck="name", limit=1)[0]
		)
		self.made = []

	def tearDown(self):
		for coupon in self.made:
			rule = frappe.db.get_value("Coupon Code", coupon, "pricing_rule")
			frappe.delete_doc("Coupon Code", coupon, force=True, ignore_permissions=True)
			if rule:
				frappe.delete_doc("Pricing Rule", rule, force=True, ignore_permissions=True)
		frappe.db.commit()

	def _coupon(self, apply_on, **extra):
		label = f"Base test {frappe.generate_hash(length=8)}"
		with as_role("sales_manager"):
			made = create_coupon(
				json.dumps(
					{
						"coupon_name": label,
						"coupon_code": frappe.generate_hash(length=10).upper(),
						"coupon_type": "Promotional",
						"discount_type": "Percentage",
						"discount_percentage": 10,
						"apply_on": apply_on,
						"company": self.company,
						"valid_from": add_days(nowdate(), -1),
						**extra,
					}
				)
			)
		self.made.append(made["name"])
		return frappe.db.get_value("Coupon Code", made["name"], ["name", "coupon_code"], as_dict=True)

	def _own(self, doctype, **values):
		"""A record of this test alone: a new site, as the CI's, has no article and no customer until another suite makes them."""
		made = frappe.get_doc({"doctype": doctype, **values}).insert(ignore_permissions=True)

		def forget():
			# After tearDown, which commits
			frappe.delete_doc(doctype, made.name, force=True, ignore_permissions=True)
			frappe.db.commit()

		self.addCleanup(forget)
		return made

	def test_the_till_is_told_the_base_of_the_coupon(self):
		for apply_on in ("Grand Total", "Net Total"):
			coupon = self._coupon(apply_on)
			with as_role("cashier"):
				answer = validate_coupon(coupon.coupon_code, company=self.company)
			self.assertTrue(answer["valid"], answer)
			self.assertEqual(answer["coupon"]["apply_on"], apply_on)
			with as_role("sales_manager"):
				self.assertEqual(get_coupon_details(coupon.name)["apply_on"], apply_on)

	def test_the_offers_do_not_price_the_coupon_of_the_cart(self):
		coupon = self._coupon("Grand Total")
		label = f"_Test base {frappe.generate_hash(length=8)}"
		leaf = {"is_group": 0}
		item = self._own(
			"Item",
			item_code=label,
			item_group=frappe.db.get_value("Item Group", leaf, "name"),
			stock_uom="Nos" if frappe.db.exists("UOM", "Nos") else frappe.db.get_value("UOM", {}, "name"),
			is_stock_item=0,
			is_sales_item=1,
		)
		row = frappe._dict(
			item_code=item.name, item_name=item.item_name, item_group=item.item_group, brand=item.brand, qty=1,
			stock_qty=1, conversion_factor=1, uom=item.stock_uom, stock_uom=item.stock_uom, rate=100,
			price_list_rate=100, base_rate=100, base_price_list_rate=100, warehouse=None,
		)  # fmt: skip
		customer = self._own(
			"Customer",
			customer_name=label,
			customer_type="Individual",
			customer_group=frappe.db.get_value("Customer Group", leaf, "name"),
			territory=frappe.db.get_value("Territory", leaf, "name"),
		).name
		result = _evaluate_transaction_offers(
			{"coupon_code": coupon.name},
			frappe._dict(company=self.company),
			[row],
			customer,
			frappe.db.get_value("Customer", customer, "customer_group"),
			frappe.db.get_value("Customer", customer, "territory"),
			nowdate(),
			frappe.db.get_value("Company", self.company, "default_currency"),
			frappe.db.get_value("Price List", {"selling": 1, "enabled": 1}, "name"),
			{},
			None,
		)
		self.assertEqual(result.get("discount_amount") or 0, 0, result)
		self.assertEqual(result.get("discount_percentage") or 0, 0, result)

	def test_the_till_is_told_the_minimum_and_the_cap_of_the_coupon(self):
		coupon = self._coupon("Grand Total", min_amount=10, max_amount=20)
		with as_role("cashier"):
			answer = validate_coupon(coupon.coupon_code, company=self.company)
		self.assertEqual(answer["coupon"]["min_amount"], 10)
		self.assertEqual(answer["coupon"]["max_amount"], 20)

	def test_the_till_form_updates_a_coupon_it_names_beside_the_data(self):
		coupon = self._coupon("Grand Total")
		with as_role("sales_manager"):
			update_coupon(data=json.dumps({"apply_on": "Net Total", "max_amount": 7}), coupon_name=coupon.name)
			details = get_coupon_details(coupon.name)
		self.assertEqual(details["apply_on"], "Net Total")
		self.assertEqual(details["max_amount"], 7)

	def test_a_refused_coupon_says_why_in_clear_words(self):
		taken = self._coupon("Grand Total")
		base = {
			"coupon_name": "Refused",
			"coupon_type": "Promotional",
			"discount_type": "Percentage",
			"discount_percentage": 10,
			"company": self.company,
		}
		with as_role("sales_manager"):
			with self.assertRaises(frappe.ValidationError) as same_code:
				create_coupon(json.dumps({**base, "coupon_code": taken.coupon_code}))
			with self.assertRaises(frappe.ValidationError) as inverted:
				create_coupon(json.dumps({**base, "min_amount": 100, "max_amount": 20}))
			with self.assertRaises(frappe.ValidationError) as updated:
				update_coupon(json.dumps({"name": taken.name, "min_amount": 100, "max_amount": 20}))
		self.assertIn("already exists", str(same_code.exception))
		self.assertNotIn("IntegrityError", str(same_code.exception))
		for refusal in (inverted, updated):
			self.assertIn("cannot be lower than the minimum purchase", str(refusal.exception))
			self.assertNotIn("Min Amt", str(refusal.exception))

