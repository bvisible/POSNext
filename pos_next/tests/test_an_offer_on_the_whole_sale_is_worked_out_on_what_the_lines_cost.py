# //// Neoffice — added file (no upstream equivalent).
"""« 10 % off the whole sale » is taken off, and earned by, what the lines cost once their own offers are taken off (24.12.2026), as ERPNext's invoice does it.

`apply_offers` added up the rates the till had sent, those of before the very answer that lowers them: a cut brought to 60.00 beside a care at 40.00 had 10 % of 125.00, 87.50 to pay. The till
asked again a moment later and got 90.00; the day that second question was lost, 87.50 stayed.
"""

from frappe.utils import flt

from pos_next.test_promotions import ITEM_A, ITEM_B, _line, _make_rule
from pos_next.tests.test_apply_offers import _OffersBase, _percent_off


class TestAnOfferOnTheWholeSaleIsWorkedOutOnWhatTheLinesCost(_OffersBase):
	"""ITEM_A costs 50.00 and ITEM_B 80.00."""

	def sale(self, name="Sale", **fields):
		how = {"rate_or_discount": "Discount Percentage", "discount_percentage": 10}
		return _make_rule(
			f"_PNXT_TEST {name}",
			apply_on="Transaction",
			price_or_product_discount="Price",
			**{**how, **fields},
		)

	def at_30(self):
		return _make_rule(
			"_PNXT_TEST At 30",
			apply_on="Item Code",
			items=[{"item_code": ITEM_A}],
			rate_or_discount="Rate",
			price_or_product_discount="Price",
			rate=30,
		)

	def answer(self, *lines, rules):
		payload = self._cart()
		payload["items"] = list(lines) or [_line(self.ctx, ITEM_A), _line(self.ctx, ITEM_B)]
		return self._offers(payload, selected=rules)

	def off(self, *lines, rules):
		return flt(self.answer(*lines, rules=rules)["discount_amount"], 6)

	def test_the_first_answer_is_the_right_one(self):
		cut, sale = self.at_30(), self.sale()
		first = self.answer(rules=[cut, sale])
		self.assertEqual(flt(first["discount_amount"], 6), 11)  # 10 % of 30 + 80, not of 50 + 80
		self.assertEqual(first["applied_pricing_rules"], sorted([cut, sale]))
		# and the next one, asked with the price the first gave, says the same
		again = {**_line(self.ctx, ITEM_A), "price_list_rate": 50, "rate": 30, "pricing_rules": [cut]}
		self.assertEqual(self.off(again, _line(self.ctx, ITEM_B), rules=[cut, sale]), 11)

	def test_a_price_typed_by_hand_takes_the_place_of_a_fixed_one(self):
		rules = [self.at_30(), self.sale()]
		typed = {**_line(self.ctx, ITEM_A), "price_list_rate": 50, "rate": 45}
		self.assertEqual(self.off(typed, _line(self.ctx, ITEM_B), rules=rules), 12.5)

	def test_a_percentage_on_a_line_counts_as_the_invoice_counts_it(self):
		rules = [_percent_off("_PNXT_TEST Seven", ITEM_A, 7), self.sale()]
		thirty = {**_line(self.ctx, ITEM_A, qty=30), "price_list_rate": 10.81, "rate": 10.81}
		self.assertEqual(self.off(thirty, rules=rules), 30.15)  # 30 x 10.05, the rate the invoice holds

	def test_it_is_earned_by_what_the_lines_cost(self):
		cut = self.at_30()
		for name, asks, given in (
			("From 120", {"min_amt": 120}, 0),
			("From 110", {"min_amt": 110}, 11),
			("Up to 110", {"max_amt": 110}, 11),
		):
			sale = self.sale(name, **asks)
			answer = self.answer(rules=[cut, sale])
			self.assertEqual(flt(answer["discount_amount"], 6), given, name)
			self.assertEqual(sale in answer["applied_pricing_rules"], bool(given), name)

	def test_what_the_cashier_gave_by_hand_counts_too(self):
		sale = self.sale()
		a, b = _line(self.ctx, ITEM_A), _line(self.ctx, ITEM_B)
		by_hand = {"discount_percentage": 25, "discount_source": "manual_discount"}
		self.assertEqual(self.off(a, {**b, **by_hand}, rules=[sale]), 11)  # 80 less 25 %
		self.assertEqual(self.off(a, {**b, "rate": 70, "price_list_rate": 80}, rules=[sale]), 12)  # 70 typed
		typed_then_less = {"rate": 60, "price_list_rate": 80, **by_hand}
		self.assertEqual(self.off(a, {**b, **typed_then_less}, rules=[sale]), 9.5)

	def off_told(self, told, rules):
		"""What the whole sale takes off, once ITEM_B was announced at `told`."""
		return self.off(_line(self.ctx, ITEM_A), {**_line(self.ctx, ITEM_B), "announced_price": told}, rules=rules)

	def test_a_line_costs_no_more_than_what_was_announced_at_booking(self):
		"""The till holds a line there (POS/src/utils/announcedPrice.js, 28.12.2026) and says it: 10 % of 65.00 told for ITEM_B, not of the 80.00 it costs today."""
		sale = self.sale()
		self.assertEqual([self.off_told(told, [sale]) for told in (65, 0, None)], [11.5, 5, 13])
		seven = _percent_off("_PNXT_TEST Seven B", ITEM_B, 7)  # 74.40 today: dearer than 65.00, cheaper than 78.00
		self.assertEqual([self.off_told(told, [seven, sale]) for told in (65, 78)], [11.5, 12.44])

	def test_nor_more_than_that_beside_an_offer_at_a_fixed_price(self):
		sale = self.sale()
		at_75 = _make_rule(
			"_PNXT_TEST At 75",
			apply_on="Item Code",
			items=[{"item_code": ITEM_B}],
			rate_or_discount="Rate",
			price_or_product_discount="Price",
			rate=75,
		)
		self.assertEqual([self.off_told(told, [at_75, sale]) for told in (65, 78)], [11.5, 12.5])

	def test_a_line_that_an_offer_gives_counts_for_nothing(self):
		"""ERPNext filled the rate of 0.00 in from the list price again: « 10 % off the whole sale » was 13.00, on 80.00 nobody pays."""
		given, sale = _percent_off("_PNXT_TEST Given B", ITEM_B, 100), self.sale()
		self.assertEqual(self.off(rules=[given, sale]), 5)

	def test_an_offer_that_is_gone_takes_its_price_with_it(self):
		cut, sale = self.at_30(), self.sale()
		b = _line(self.ctx, ITEM_B)
		for had in ({"rate": 30}, {"rate": 50, "discount_percentage": 40}):
			a = {**_line(self.ctx, ITEM_A), "price_list_rate": 50, "pricing_rules": [cut], **had}
			self.assertEqual(self.off(a, b, rules=[sale]), 13, had)

	def test_one_alone_is_off_the_sale_as_the_till_reads_it(self):
		"""The till without the network makes the same choice (offerOfTheLine.js, theOneOffTheSale): the last percentage by its name, and a percentage before an amount. ERPNext reads every rule on
		the whole sale the customer may have, not only those it was asked about: they are made one after the other."""
		amount = self.sale(
			"Amount", rate_or_discount="Discount Amount", discount_percentage=0, discount_amount=40
		)
		self.assertEqual(self.off(rules=[amount]), 40)
		weak = self.sale("Weak")
		self.assertEqual(self.off(rules=[weak, amount]), 13)
		strong = self.sale("Strong", discount_percentage=30)
		last = {weak: 13, strong: 39}[max(weak, strong)]
		self.assertEqual(self.off(rules=[weak, strong, amount]), last)
