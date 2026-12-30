# //// Neoffice — added file (no upstream equivalent).
"""What a customer adds up on her ticket is its total (31.12.2026, neoffice-maintenance#4340).

A sale of 130.00 with 10.00 off and a card of 40.00 read 74.01, 5.99, -10.00, -40.00 and 80.00, and its return took off once more what does
not go back to her. The paper is read here as she reads it: the amounts of its lines, then those under them, down to the total."""

import json
import re
from pathlib import Path

import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt, strip_html

from pos_next.tests.test_a_coupon_used_without_the_network_is_counted import CARE, CUT, CouponsAtTheTill
from pos_next.ticket_sums import up_to_the_total

FORMAT = Path(__file__).resolve().parents[1] / "fixtures" / "print_format.json"
ROW = re.compile(
	r'<div class="row([^"]*)"[^>]*>\s*<span[^>]*>(.*?)</span>\s*<span>(.*?)</span>\s*</div>', re.DOTALL
)


class TestTheLinesOfATicketAddUpToItsTotal(CouponsAtTheTill, FrappeTestCase):
	def read(self, doc):
		"""The paper of a sale: what its lines say, what stands under them, and its total."""
		html = next(
			row["html"]
			for row in json.loads(FORMAT.read_text(encoding="utf-8"))
			if row["name"] == "Neopos Receipt"
		)
		printed = frappe.render_template(html, {"doc": doc}).split("<!-- Items -->")[1]
		lines, under = printed.split("<!-- Totals -->")

		def rows(part):
			found = [
				(kind, strip_html(label).strip(), strip_html(amount).split())
				for kind, label, amount in ROW.findall(part)
			]
			return [(kind, label, amount[-1]) for kind, label, amount in found if amount]

		under = rows(under)
		total = next(place for place, row in enumerate(under) if "total-row" in row[0])
		return frappe._dict(
			lines=[(label, amount) for _kind, label, amount in rows(lines)],
			between={label.rstrip(":"): amount for _kind, label, amount in under[:total]},
			total=under[total][2],
			below={label.rstrip(":"): amount for _kind, label, amount in under[total + 1 :]},
		)

	def assertAddsUp(self, doc, total=None):
		said = self.read(doc)
		lines = flt(sum(flt(amount) for _label, amount in said.lines), 2)
		between = {label: flt(amount) for label, amount in said.between.items()}
		self.assertEqual(lines, between.pop("Subtotal", flt(said.total)), said)
		self.assertEqual(flt(lines + sum(between.values()), 2), flt(said.total), said)
		self.assertNotIn("-0.00", json.dumps(said), said)
		if total is not None:
			self.assertEqual(said.total, total, said)
		return said

	def booked(self, answer):
		return frappe.get_doc("Sales Invoice", answer["name"])

	# At the till

	def test_an_offer_and_a_card_then_their_return(self):
		card = self.gift_card(60)
		sale = self.sold(self.paid_with(card, off=50, posa_gift_card_amount_used=40))

		said = self.assertAddsUp(self.booked(sale), "100.00")
		self.assertEqual(
			said.between, {"Subtotal": "150.00", "Additional Discount": "-10.00", "Gift Card": "-40.00"}
		)

		said = self.assertAddsUp(self.booked(self.returned(sale)), "-100.00")
		self.assertEqual(
			said.between, {"Subtotal": "-150.00", "Additional Discount": "10.00", "Gift Card": "40.00"}
		)

	def test_a_return_in_two_times(self):
		sale = self.sold(self.paid_with(self.gift_card(60), off=50, posa_gift_card_amount_used=40))

		for line in (1, 0):
			said = self.assertAddsUp(self.booked(self.returned(sale, line)))
			self.assertGreater(flt(said.between["Gift Card"]), 0)
			self.assertLess(flt(said.total), 0)

	def test_two_pieces_with_a_discount_on_each(self):
		"""The paper took 10.00 off two cuts of 100.00 sold 90.00 each."""
		took = {"qty": 2, "discount_percentage": 10, "discount_amount": 10.0, "discount_source": "manual"}
		paid = [{"mode_of_payment": self.fx.mode, "amount": 2 * 90.0 + CARE}]
		sale = {**self.sale(()), "items": self.lines(90.0, **took), "payments": paid}

		said = self.assertAddsUp(self.booked(self.sold(sale)), "230.00")

		self.assertEqual([amount for _label, amount in said.lines], ["200.00", "-20.00", "50.00"])
		self.assertEqual(said.between, {})

	# What the till's own tax and coins do not show

	def sale_of(self, *lines, tax_within=0, **values):
		"""A sale as ERPNext works it out, with a tax of 8.1 %."""
		doc = frappe.new_doc("Sales Invoice")
		tax = {
			"charge_type": "On Net Total",
			"rate": 8.1,
			"description": "TVA",
			"included_in_print_rate": tax_within,
		}
		doc.update(
			{
				"name": "ACC-SINV-TEST",
				"company": self.fx.company,
				"currency": self.fx.currency,
				"conversion_rate": 1,
			}
		)
		doc.update({"disable_rounded_total": 1, "apply_discount_on": "Grand Total", **values})
		for qty, price, rate in lines:
			doc.append(
				"items",
				{
					"item_name": "Cut",
					"qty": qty,
					"price_list_rate": price,
					"rate": rate,
					"conversion_factor": 1,
				},
			)
		doc.append("taxes", {**tax, "cost_center": self.fx.cost_center if "cost_center" in self.fx else None})
		doc.calculate_taxes_and_totals()
		return doc

	def test_a_tax_the_prices_do_not_hold(self):
		said = self.assertAddsUp(self.sale_of((1, CUT, CUT)), "108.10")
		self.assertEqual((said.between["Tax"], said.below), ("8.10", {}))

		said = self.assertAddsUp(self.sale_of((1, CUT, CUT), discount_amount=8.1), "100.00")
		self.assertEqual((said.between["Tax"], said.between["Additional Discount"]), ("8.10", "-8.10"))
		self.assertEqual(said.below, {"Tax included": "7.49"})

	def test_a_tax_the_prices_hold_is_no_part_of_the_addition(self):
		said = self.assertAddsUp(self.sale_of((1, CUT, CUT), tax_within=1), "100.00")

		self.assertEqual((said.between, said.below), ({}, {"Tax included": "7.49"}))

	def test_a_weighed_quantity(self):
		"""2.35 kg at 12.40 read « 2 » and the price of 2.35."""
		said = self.assertAddsUp(self.sale_of((2.35, 12.4, 12.4), tax_within=1), "29.14")

		self.assertTrue(said.lines[0][0].startswith("2.35 "), said.lines)

	def test_a_total_rounded_to_the_coin(self):
		doc = self.sale_of((-1, 50.0, 50.0), tax_within=1, discount_amount=-19.23, is_return=1)
		doc.rounded_total, doc.rounding_adjustment = -30.75, 0.02

		said = self.assertAddsUp(doc, "-30.75")

		self.assertEqual(said.between["Rounding"], "0.02")

	def test_what_the_papers_are_told(self):
		"""A sale without anything between its lines and its total says so, and nothing is ever -0.00."""
		sums = up_to_the_total(self.sale_of((1, CUT, CUT), tax_within=1))

		self.assertFalse(sums["something_between"])
		self.assertEqual({name: str(amount) for name, amount in sums.items() if amount == 0 and name != "something_between"}, {
			"on_top": "0.0", "discount": "0.0", "gift_card": "0.0", "rounding": "0.0",
		})  # fmt: skip
