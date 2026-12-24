# //// Neoffice — added file (no upstream equivalent).
"""An offer at a fixed price (« 30.00 instead of 50.00 », a Pricing Rule « Rate ») as `apply_offers` answers it (24.12.2026).

Upstream put the fixed price in the line's `price_list_rate`, with no discount: whoever reads the discount of a line (the till's cart, a shop's cart scanned on a phone) listed the offer as
applied and asked the full price; and a box of ten got the price of one piece.
"""

import json
from types import SimpleNamespace

import frappe
from frappe.utils import flt

from pos_next.api import invoices
from pos_next.shop_scan.pricing import price_the_cart
from pos_next.test_promotions import ITEM_A, ITEM_D, _line, _make_rule
from pos_next.tests.test_apply_offers import _OffersBase, _percent_off


class TestAnOfferAtAFixedPriceIsAnsweredAsItsDiscount(_OffersBase):
	def _at(self, rate, item=ITEM_A, **extra):
		return _make_rule(
			f"_PNXT_TEST_FixedPrice {rate}",
			apply_on="Item Code",
			items=[{"item_code": item}],
			rate_or_discount="Rate",
			price_or_product_discount="Price",
			rate=rate,
			**extra,
		)

	def _answer(self, item=ITEM_A, **line):
		payload = self._cart()
		payload["items"] = [{**_line(self.ctx, item), **line}]
		row = self._offers(payload)["items"][0]
		qty = flt(row.get("qty"))
		return SimpleNamespace(
			list_rate=flt(row["price_list_rate"]),
			percentage=flt(row["discount_percentage"], 6),
			# what a reader of the discount asks for a unit
			unit=flt(flt(row["price_list_rate"]) - flt(row["discount_amount"]) / qty, 6),
			fixed_rate=flt(row.get("fixed_rate"), 6),
		)

	def test_the_list_price_stays_and_the_offer_is_a_discount(self):
		self._at(30)
		for qty in (1, 3):
			answer = self._answer(qty=qty)
			self.assertEqual((answer.list_rate, answer.percentage), (50, 40), f"for {qty}")
			self.assertEqual((answer.unit, answer.fixed_rate), (30, 30), f"for {qty}")

	def test_a_price_that_makes_no_round_percentage_is_said_to_the_cent(self):
		self._at(60, item=ITEM_D)
		answer = self._answer(item=ITEM_D, qty=2)
		self.assertEqual((answer.list_rate, answer.unit, answer.fixed_rate), (999, 60, 60))

	def test_it_never_makes_a_line_dearer_than_its_list_price(self):
		self._at(70)
		answer = self._answer()
		self.assertEqual((answer.list_rate, answer.percentage, answer.unit), (50, 0, 50))
		self.assertEqual(answer.fixed_rate, 0)

	def test_it_is_the_price_of_the_stock_unit(self):
		for validated_only in (0, 1):  # a rule ERPNext only validates is worked out by the till itself
			self._at(4, validate_applied_rule=validated_only)
			answer = self._answer(uom="Box", conversion_factor=10, price_list_rate=50, rate=50)
			self.assertEqual((answer.list_rate, answer.unit, answer.fixed_rate), (50, 40, 40))

	def test_a_percentage_alone_is_answered_as_before(self):
		_percent_off("_PNXT_TEST_FixedPrice percent", ITEM_A, 10)
		answer = self._answer(qty=2)
		self.assertEqual(
			(answer.list_rate, answer.percentage, answer.unit, answer.fixed_rate), (50, 10, 45, 0)
		)

	def test_with_another_discount_on_the_fixed_price_and_without_a_list_price(self):
		answer = invoices._answer_a_fixed_price
		line = {"price_list_rate": 100}
		self.assertEqual(answer(line, 60, discount_percentage=10), (100, 46, 54))
		self.assertEqual(answer(line, 60, per_unit_discount=5), (100, 45, 55))
		self.assertEqual(answer({"price_list_rate": 0}, 60), (60, 0, 0))

	def test_a_cart_scanned_on_a_phone_takes_it_too(self):
		self._at(30)
		draft = frappe.get_doc(
			{
				"doctype": "Sales Invoice",
				"company": self.ctx.company,
				"customer": self.ctx.customer,
				"currency": self.ctx.currency,
				"pos_profile": self.ctx.pos_profile,
				"items": [{"item_code": ITEM_A, "qty": 2, "uom": "Nos", "price_list_rate": 50, "rate": 50}],
			}
		)
		price_the_cart(draft)
		self.assertEqual((draft.items[0].price_list_rate, draft.items[0].rate), (50, 30))
