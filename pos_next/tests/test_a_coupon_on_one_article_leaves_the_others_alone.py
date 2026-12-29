# //// Neoffice — added file (no upstream equivalent).
"""A coupon made for some articles takes its discount off those articles, never off the whole sale (neoffice-maintenance#4038, 29.12.2026).

The rule of a coupon says what it is for: an article, a group, a brand, or the whole sale. `validate_coupon` told the till everything but
that, so « 10 % on the haircut » took 10 % of the haircut, the shampoo and all the rest. The till now sends the lines of its cart, ERPNext's own
engine says which of them the rule covers, and each covered line has the stronger of the coupon and of what it already had, never both.

The till's own server path makes the sale and its return, in the cashier's session; the scenery (the till, its VAT) is the takeaway tax suite's.
"""

import json

import frappe
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase
from frappe.utils import add_days, flt, nowdate

from pos_next.api import invoices
from pos_next.api.offers import get_offers, validate_coupon
from pos_next.tests.test_takeaway_tax_category import TakeawayTill
from pos_next.tests.test_till_writes_need_the_till import TILL

CUT, CARE = 100.0, 50.0


class TestACouponOnOneArticleLeavesTheOthersAlone(TakeawayTill, FrappeTestCase):
	def coupon(self, covers=None, customer=None, **rule):
		"""A coupon and its rule: 10 % on the cut unless told otherwise."""
		label = f"_Test coupon {frappe.generate_hash(length=8)}"
		covers = covers or {"apply_on": "Item Code", "items": [{"item_code": self.food}]}
		made = frappe.get_doc(
			{
				"doctype": "Pricing Rule",
				"title": label,
				"selling": 1,
				"company": self.fx.company,
				"currency": self.fx.currency,
				"price_or_product_discount": "Price",
				"rate_or_discount": "Discount Percentage",
				"discount_percentage": 10,
				"coupon_code_based": 1,
				**covers,
				**rule,
			}
		).insert(ignore_permissions=True)
		return frappe.get_doc(
			{
				"doctype": "Coupon Code",
				"coupon_name": label,
				"coupon_code": frappe.generate_hash(length=10).upper(),
				"coupon_type": "Promotional",
				"pricing_rule": made.name,
				"customer": customer,
				"valid_from": add_days(nowdate(), -1),
			}
		).insert(ignore_permissions=True)

	@staticmethod
	def line(code, price, **more):
		"""A line of the cart as the till says it (posCart.js, buildCouponItemsPayload)."""
		return {
			"item_code": code, "qty": 1, "conversion_factor": 1, "price_list_rate": price, "rate": price, "sold_at": price, **more,
		}  # fmt: skip

	def cart(self, **cut):
		return [self.line(self.food, CUT, **cut), self.line(self.dessert, CARE)]

	def asked(self, coupon, lines, **more):
		with as_role("cashier"):
			return validate_coupon(
				coupon.coupon_code,
				customer=self.fx.customer,
				company=self.fx.company,
				items=json.dumps(lines),
				pos_profile=self.till,
				**more,
			)

	def takes(self, answer):
		"""What the coupon leaves each line it takes at, by the place of the line."""
		self.assertTrue(answer["valid"], answer)
		return {update["line_key"]: flt(update["rate"], 2) for update in answer["line_updates"]}

	def test_ten_per_cent_on_the_cut_leaves_the_care_at_its_price(self):
		answer = self.asked(self.coupon(), self.cart())

		self.assertEqual(self.takes(answer), {0: 90.0})
		self.assertEqual(answer["line_updates"][0]["discount_percentage"], 10)
		self.assertEqual(answer["line_updates"][0]["item_code"], self.food)
		self.assertEqual(answer["total_discount"], 10.0)

	def test_the_place_of_the_article_in_the_cart_does_not_matter(self):
		answer = self.asked(
			self.coupon(), [self.line(self.dessert, CARE), *self.cart(), self.line(self.food, 40.0, qty=2)]
		)

		self.assertEqual(self.takes(answer), {1: 90.0, 3: 36.0})
		self.assertEqual(answer["total_discount"], 18.0)

	def test_a_coupon_on_the_whole_sale_stays_on_the_whole_sale(self):
		coupon = self.coupon({"apply_on": "Transaction", "apply_discount_on": "Grand Total"})

		answer = self.asked(coupon, self.cart())

		self.assertTrue(answer["valid"], answer)
		self.assertNotIn("line_updates", answer)
		self.assertEqual(answer["coupon"]["discount_percentage"], 10)

	def test_a_group_and_the_groups_under_it(self):
		frappe.db.set_value("Item Group", self.dishes, "is_group", 1)
		under = frappe.get_doc(
			{
				"doctype": "Item Group",
				"item_group_name": "_Test Coupon Under",
				"parent_item_group": self.dishes,
			}
		).insert(ignore_permissions=True)
		frappe.db.set_value("Item", self.food, "item_group", under.name)
		frappe.clear_document_cache("Item", self.food)
		coupon = self.coupon({"apply_on": "Item Group", "item_groups": [{"item_group": self.dishes}]})

		# The group is read on the article, whatever the browser says of it
		self.assertEqual(self.takes(self.asked(coupon, self.cart(item_group=self.desserts))), {0: 90.0})

	def test_a_brand(self):
		brand = frappe.get_doc({"doctype": "Brand", "brand": "_Test Coupon Brand"}).insert(
			ignore_permissions=True
		)
		frappe.db.set_value("Item", self.dessert, "brand", brand.name)
		frappe.clear_document_cache("Item", self.dessert)
		coupon = self.coupon({"apply_on": "Brand", "brands": [{"brand": brand.name}]})

		self.assertEqual(self.takes(self.asked(coupon, self.cart())), {1: 45.0})

	def test_an_amount_is_taken_off_each_piece_and_a_fixed_price_is_the_price_of_each(self):
		amount = self.coupon(rate_or_discount="Discount Amount", discount_amount=15, discount_percentage=0)
		fixed = self.coupon(rate_or_discount="Rate", rate=80, discount_percentage=0)

		self.assertEqual(self.takes(self.asked(amount, self.cart(qty=2))), {0: 85.0})
		self.assertEqual(self.asked(amount, self.cart(qty=2))["total_discount"], 30.0)
		self.assertEqual(self.takes(self.asked(fixed, self.cart(qty=2))), {0: 80.0})

	def test_an_article_bought_for_another_one_at_a_reduced_price(self):
		coupon = self.coupon(
			apply_rule_on_other="Item Code", other_item_code=self.dessert, discount_percentage=50
		)

		self.assertEqual(self.takes(self.asked(coupon, self.cart())), {1: 25.0})
		self.assertFalse(self.asked(coupon, [self.line(self.dessert, CARE)])["valid"])
		self.assertFalse(self.asked(coupon, [self.line(self.food, CUT)])["valid"])

		# The list the till keeps for a cut names the article bought alone, which it would have lowered: the site alone weighs that rule
		ordinary = self.coupon()
		with as_role("cashier"):
			told = {offer["name"]: offer["only_online"] for offer in get_offers(self.till)}
		self.assertEqual((told[coupon.pricing_rule], told[ordinary.pricing_rule]), (1, 0))

	def test_the_stronger_of_the_coupon_and_the_offer_never_both(self):
		coupon = self.coupon()

		# An offer of 5 % on the cut: the coupon takes its place (90.00, not 85.50)
		self.assertEqual(self.takes(self.asked(coupon, self.cart(sold_at=95.0))), {0: 90.0})
		# An offer of 20 %: it stays, and the coupon is not used up for nothing
		better = self.asked(coupon, self.cart(sold_at=80.0))
		self.assertFalse(better["valid"], better)
		self.assertEqual(better["reason"], "better_discount_exists")
		self.assertTrue(better["message"])

	def test_the_offer_that_is_better_on_one_article_stays_there_while_the_coupon_takes_the_other(self):
		coupon = self.coupon(
			{"apply_on": "Item Code", "items": [{"item_code": self.food}, {"item_code": self.dessert}]}
		)

		answer = self.asked(coupon, [self.line(self.food, CUT, sold_at=80.0), self.line(self.dessert, CARE)])

		self.assertEqual(self.takes(answer), {1: 45.0})
		self.assertEqual(answer["kept_promotion_items"], [self.food])

	def test_a_line_that_is_offered_paid_by_a_package_free_or_priced_by_the_shop_is_left_alone(self):
		coupon = self.coupon()
		for spoken_for in ({"is_fixed": 1}, {"is_free_item": 1}, {"shop_discount": 3.0}, {"earns_a_gift": 1}):
			with self.subTest(**spoken_for):
				answer = self.asked(coupon, [*self.cart(**spoken_for), self.line(self.food, 40.0)])
				self.assertEqual(self.takes(answer), {2: 36.0})

	def test_a_price_typed_by_the_cashier_is_the_price_of_the_line(self):
		answer = self.asked(self.coupon(), self.cart(rate=80.0, sold_at=80.0, is_rate_manually_edited=1))

		self.assertEqual(self.takes(answer), {0: 72.0})

	def test_a_sale_without_the_article_refuses_the_coupon_and_says_what_it_is_for(self):
		answer = self.asked(self.coupon(), [self.line(self.dessert, CARE)])

		self.assertFalse(answer["valid"], answer)
		self.assertIn(self.food, answer["message"])

	def test_a_quantity_or_an_amount_not_reached_refuses_it(self):
		two, dear = self.coupon(min_qty=2), self.coupon(min_amt=150)

		self.assertFalse(self.asked(two, self.cart())["valid"])
		self.assertEqual(self.takes(self.asked(two, self.cart(qty=2))), {0: 90.0})
		# The amount of the article, not of the sale
		self.assertFalse(self.asked(dear, self.cart())["valid"])
		self.assertEqual(self.takes(self.asked(dear, self.cart(qty=2))), {0: 90.0})

	def test_a_till_page_opened_before_the_update_does_not_take_it_off_everything(self):
		with as_role("cashier"):
			answer = validate_coupon(
				self.coupon().coupon_code, customer=self.fx.customer, company=self.fx.company
			)

		self.assertFalse(answer["valid"], answer)
		self.assertTrue(answer["message"])

	def test_another_coupon_on_the_same_article_changes_nothing(self):
		self.coupon(discount_percentage=50)

		self.assertEqual(self.takes(self.asked(self.coupon(), self.cart())), {0: 90.0})

	def sold(self, coupon):
		"""The sale as the till sends it (useInvoice.js, formatItemsForSubmission): the coupon on its line, and its code."""
		rows = [
			{
				"item_code": self.food, "qty": 1, "price_list_rate": CUT, "rate": 90.0, "discount_percentage": 10,
				"discount_amount": 10.0, "discount_source": "coupon", "posnext_coupon_code": coupon.coupon_code,
				"posnext_coupon_discount": 10.0, "pricing_rules": "", "warehouse": self.warehouse,
			},
			{"item_code": self.dessert, "qty": 1, "price_list_rate": CARE, "rate": CARE, "warehouse": self.warehouse},
		]  # fmt: skip
		sale = self.sale(
			(), coupon_code=coupon.coupon_code, payments=[{"mode_of_payment": self.fx.mode, "amount": 140.0}]
		)
		sale["items"] = rows
		frappe.set_user(TILL)
		try:
			draft = invoices.update_invoice(json.dumps(sale))
			invoices.submit_invoice(invoice=json.dumps({**sale, "name": draft["name"]}), data="{}")
		finally:
			frappe.set_user("Administrator")
		return frappe.get_doc("Sales Invoice", draft["name"])

	def given_back(self, sold, row, refund):
		"""The return of one line, as the till's window builds it from what the server prepares."""
		frappe.set_user(TILL)
		try:
			prepared = invoices.prepare_return_invoice(sold.name)
			line = next(line for line in prepared["items"] if line["item_code"] == row.item_code)
			done = invoices.submit_invoice(
				invoice=json.dumps(
					{
						"doctype": "Sales Invoice", "pos_profile": self.till, "customer": sold.customer, "company": sold.company,
						"is_return": 1, "return_against": sold.name, "update_outstanding_for_self": 0, "is_pos": 1, "update_stock": 1,
						"items": [
							{
								"item_code": row.item_code, "item_name": row.item_name, "qty": -1, "rate": line["rate"],
								"warehouse": row.warehouse, "uom": row.uom, "conversion_factor": 1, "sales_invoice_item": row.name,
							}
						],
						"payments": [{"mode_of_payment": self.fx.mode, "amount": -refund}],
					}
				),
				data="{}",
			)  # fmt: skip
		finally:
			frappe.set_user("Administrator")
		return frappe.get_doc("Sales Invoice", done["name"])

	def test_the_sale_costs_140_and_its_return_gives_each_article_back_at_what_it_cost(self):
		coupon = self.coupon()

		sold = self.sold(coupon)

		self.assertEqual([flt(row.rate) for row in sold.items], [90.0, 50.0])
		self.assertEqual(flt(sold.grand_total), 140.0)
		self.assertEqual(flt(sold.discount_amount), 0)
		self.assertEqual(sold.coupon_code, coupon.name)
		self.assertEqual(frappe.db.get_value("Coupon Code", coupon.name, "used"), 1)

		care = self.given_back(sold, sold.items[1], refund=50.0)
		cut = self.given_back(sold, sold.items[0], refund=90.0)

		self.assertEqual(flt(care.grand_total), -50.0)
		self.assertEqual(flt(cut.grand_total), -90.0)
