# //// Neoffice — added file (no upstream equivalent).
"""Two offers of the house of the same rank on one article: ERPNext refused the sale and the till could not cash it. The stronger counts, never both (27.12.2026). The ERP
chooses with the network (the theme's equal_offers.py, by ERPNext's hook `choose_pricing_rules`); the till is told what it needs to make the same choice without it.
"""

import frappe

from pos_next.api import offers
from pos_next.test_promotions import ITEM_A, ITEM_B, _cart_payload, _line
from pos_next.tests.test_apply_offers import _OffersBase, _percent_off


class TestTheTillIsToldTheRankOfAnOffer(_OffersBase):
	def told(self):
		return {row["name"]: row for row in offers.get_offers(self.ctx.pos_profile)}

	def test_the_priority_somebody_wrote(self):
		first = _percent_off("_PNXT_TEST Rank 12", ITEM_A, 10, priority="12")
		none = _percent_off("_PNXT_TEST No rank", ITEM_B, 10, priority="")
		told = self.told()
		self.assertEqual((told[first]["priority"], told[none]["priority"]), (12, 0))

	def test_what_an_article_given_is_worth(self):
		"""Its price on the till's list, less what the offer still asks for it; the article bought is the cart's to count."""
		price = frappe.get_all(
			"Item Price",
			filters={"item_code": ITEM_B, "price_list": self.ctx.price_list, "selling": 1},
			pluck="price_list_rate",
		)[0]
		for slab, worth in (
			({"free_item": ITEM_B}, price),
			({"free_item": ITEM_B, "free_item_rate": 5}, price - 5),
			({"same_item": 1}, 0),
		):
			with self.subTest(slab):
				scheme = frappe.get_doc(
					{
						"doctype": "Promotional Scheme",
						"__newname": f"_PNXT_TEST {frappe.generate_hash(length=8)}",
						"apply_on": "Item Code",
						"items": [{"item_code": ITEM_A}],
						"selling": 1,
						"company": self.ctx.company,
						"currency": self.ctx.currency,
						"product_discount_slabs": [{"rule_description": "gift", "free_qty": 1, **slab}],
					}
				).insert(ignore_permissions=True)
				rule = frappe.db.get_value("Pricing Rule", {"promotional_scheme": scheme.name}, "name")
				self.assertEqual(self.told()[rule]["free_item_price"], worth)


class TestTheTillCashesTheStronger(_OffersBase):
	def setUp(self):
		super().setUp()
		if "neoffice_theme" not in frappe.get_installed_apps():
			self.skipTest("the theme chooses between two offers of the same rank")
		self.stronger = _percent_off("_PNXT_TEST Thirty", ITEM_A, 30, priority="")
		self.weaker = _percent_off("_PNXT_TEST Twenty", ITEM_A, 20, priority="")

	def sold(self, selected=None, customer=None):
		cart = _cart_payload(self.ctx, [_line(self.ctx, ITEM_A)])
		cart["customer"] = customer or self.ctx.customer
		answer = self._offers(cart, selected=selected)
		return self._discounts(answer), answer.get("applied_pricing_rules")

	def test_the_stronger_one_and_never_both(self):
		both = [self.stronger, self.weaker]
		for selected in (None, both, both[::-1]):
			self.assertEqual(self.sold(selected), ([30], [self.stronger]))

	def test_the_one_the_cashier_took_off_leaves_the_other(self):
		self.assertEqual(self.sold([self.weaker]), ([20], [self.weaker]))

	def test_one_given_once_to_each_customer_leaves_the_other_to_a_sale_that_names_nobody(self):
		"""The till drops it after the choice: the sale had neither of the two."""
		frappe.db.set_value("Pricing Rule", self.stronger, "one_time_per_customer", 1)
		nobody = frappe.db.get_value("POS Profile", self.ctx.pos_profile, "customer")
		if nobody:
			self.assertEqual(self.sold(customer=nobody), ([20], [self.weaker]))
		named = frappe.db.get_value("Customer", {"disabled": 0, "name": ["!=", nobody or ""]}, "name")
		self.assertEqual(self.sold(customer=named), ([30], [self.stronger]))
