# //// Neoffice — added file (no upstream equivalent).
"""A customer with a discount of her own, the day the house takes something off the whole sale: the stronger of the two counts, never both, and she never pays more than everybody (25.12.2026).

`apply_offers` took « 10 % off the whole sale » off lines her own 10 % had already lowered: a care at 40.00 was 32.40 with the network, and 36.00 without it, where the till chooses by itself
(POS/src/stores/posCart.js, applyTheOfferOfTheSale). The same cases are played there by its __tests__/herDiscountOrTheOfferOfTheHouseOffline.spec.js.
"""

import frappe
from frappe.utils import flt

from pos_next.test_promotions import CUSTOMER, ITEM_A, ITEM_B, _line, _make_rule
from pos_next.tests.test_apply_offers import _OffersBase, _percent_off


class TestADiscountOfOnesOwnAndAnOfferOnTheWholeSaleAreNeverAddedUp(_OffersBase):
	"""ITEM_A costs 50.00 and ITEM_B 80.00."""

	def setUp(self):
		super().setUp()
		# ERPNext reads every rule on the whole sale the customer may have, those of the site included
		others = frappe.get_all("Pricing Rule", {"apply_on": "Transaction", "disable": 0}, pluck="name")
		for name in others:
			frappe.db.set_value("Pricing Rule", name, "disable", 1)

	def hers(self, percentage=10, item=ITEM_A, **extra):
		return _percent_off(
			f"_PNXT_TEST Hers {item}",
			item,
			percentage,
			**{"applicable_for": "Customer", "customer": CUSTOMER, **extra},
		)

	def sale(self, percentage=10, **fields):
		how = {"rate_or_discount": "Discount Percentage", "discount_percentage": percentage}
		return _make_rule(
			"_PNXT_TEST Sale",
			apply_on="Transaction",
			price_or_product_discount="Price",
			**{**how, **fields},
		)

	def amount(self, off, **fields):
		how = {"rate_or_discount": "Discount Amount", "discount_amount": off, "discount_percentage": 0}
		return self.sale(**{**how, **fields})

	def answer(self, *lines, rules, customer=CUSTOMER):
		payload = self._cart(customer=customer)
		payload["items"] = [_line(self.ctx, line) if isinstance(line, str) else line for line in lines]
		return self._offers(payload, selected=rules)

	def assertPays(self, answer, total, lines, off, applied):
		"""What there is to pay, the percentage of each line, what is off the whole sale, and the offers named."""
		sold = [
			flt(row["price_list_rate"]) * flt(row["qty"]) * (1 - flt(row["discount_percentage"]) / 100)
			for row in answer["items"]
		]
		self.assertEqual(self._discounts(answer), lines)
		self.assertEqual(flt(answer["discount_amount"], 6), off)
		self.assertEqual(flt(sum(sold) - answer["discount_amount"], 6), total)
		self.assertEqual(answer["applied_pricing_rules"], sorted(applied))

	def test_of_the_two_the_stronger_counts(self):
		hers = self.hers(10)
		for percentage, total, line, off in ((10, 45, 10, 0), (5, 45, 10, 0), (20, 40, 0, 10)):
			sale = self.sale(percentage)
			answer = self.answer(ITEM_A, rules=[hers, sale])
			self.assertPays(answer, total, [line], off, [hers] if line else [sale])

	def test_everybody_else_has_the_offer_as_before(self):
		hers, sale = self.hers(10), self.sale(10)
		somebody_else = frappe.copy_doc(frappe.get_doc("Customer", CUSTOMER))
		somebody_else.customer_name = "_PNXT Somebody Else"
		somebody_else.insert(ignore_permissions=True)
		answer = self.answer(ITEM_A, ITEM_B, rules=[hers, sale], customer=somebody_else.name)
		self.assertPays(answer, 117, [0, 0], 13, [sale])
		self.assertEqual(answer["additional_discount_percentage"], 10)

	def test_the_lines_without_a_discount_of_hers_have_the_offer(self):
		hers, sale = self.hers(10), self.sale(10)
		answer = self.answer(ITEM_A, ITEM_B, rules=[hers, sale])
		self.assertPays(answer, 117, [10, 0], 8, [hers, sale])
		# 8.00 is no percentage of the whole: whoever writes the sale takes the amount (shop_scan/pricing.py)
		self.assertEqual([answer["additional_discount_percentage"], answer["discount_percentage"]], [0, 0])

	def test_the_choice_is_made_line_by_line(self):
		"""Her 15 % on one line is stronger than the house's 10 %, her 5 % on the other is not."""
		more, less, sale = self.hers(15), self.hers(5, ITEM_B), self.sale(10)
		answer = self.answer(ITEM_A, ITEM_B, rules=[more, less, sale])
		self.assertPays(answer, 114.5, [15, 0], 8, [more, sale])

	def test_what_the_house_takes_off_the_line_counts_with_it(self):
		# (the theme chooses between the offers of a line; ERPNext alone does it by their rank)
		hers, sale = self.hers(10, priority="2"), self.sale(6)
		line = _percent_off("_PNXT_TEST The day's", ITEM_A, 5)
		# 50.00 less 5 %, then less 6 %: 44.65 is less than her 45.00
		answer = self.answer(ITEM_A, rules=[hers, line, sale])
		self.assertPays(answer, 44.65, [5], 2.85, [line, sale])

	def test_she_never_pays_more_than_everybody(self):
		"""« 20 % from 50.00 »: her own 10 % brings the care under the 50.00 that earn it, and everybody pays 40.00."""
		hers, sale = self.hers(10), self.sale(20, min_amt=50)
		answer = self.answer(ITEM_A, rules=[hers, sale])
		self.assertPays(answer, 40, [0], 10, [sale])
		# and when her line alone keeps the sale from it: 122.50 with her 15 %, 117.00 for everybody
		hers, sale = self.hers(15), self.sale(10, min_amt=130)
		answer = self.answer(ITEM_A, ITEM_B, rules=[hers, sale])
		self.assertPays(answer, 117, [0, 0], 13, [sale])

	def test_an_amount_off_the_whole_sale_is_not_added_either(self):
		hers = self.hers(10)
		for off, total, line in ((3, 45, 10), (8, 42, 0)):
			sale = self.amount(off)
			answer = self.answer(ITEM_A, rules=[hers, sale])
			self.assertPays(answer, total, [line], 0 if line else off, [hers] if line else [sale])

	def test_a_cart_sent_again_with_its_own_answer_costs_the_same(self):
		hers, sale = self.hers(10), self.sale(20)
		line = {**_line(self.ctx, ITEM_A), "price_list_rate": 50, "rate": 50}
		with_hers = {**line, "discount_percentage": 10, "discount_amount": 5, "pricing_rules": [hers]}
		for sent in (line, with_hers):
			self.assertPays(self.answer(sent, rules=[hers, sale]), 40, [0], 10, [sale])
		sale = self.sale(5)
		for sent in (line, with_hers):
			self.assertPays(self.answer(sent, rules=[hers, sale]), 45, [10], 0, [hers])

	def test_an_offer_the_cashier_took_off_is_not_weighed(self):
		hers, sale = self.hers(10), self.sale(5)
		self.assertPays(self.answer(ITEM_A, rules=[sale]), 47.5, [0], 2.5, [sale])
		self.assertEqual(self.answer(ITEM_A, rules=[hers])["applied_pricing_rules"], [hers])

	def test_an_article_offered_with_the_sale_stays(self):
		hers, sale = self.hers(10), self.sale(5)
		gift = _make_rule(
			"_PNXT_TEST Gift",
			apply_on="Transaction",
			price_or_product_discount="Product",
			free_item=ITEM_B,
			free_qty=1,
		)
		answer = self.answer(ITEM_A, rules=[hers, sale, gift])
		self.assertEqual([row["item_code"] for row in answer["free_items"]], [ITEM_B])
		self.assertPays(answer, 45, [10], 0, [hers, gift])
