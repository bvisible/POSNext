# //// Neoffice — added file (no upstream equivalent).
"""A quantity with decimals comes back: accepted, and to the centime (29.12.2026, with upstream's own opening of the refund window to decimals).

A machine does not write 0.43 exactly: 1.02 + 0.43 - 1.02 is 0.4299999999999999. The server compared these bare sums, so the whole return of two pieces of
the same cheese was refused (« more quantity than was sold ») about one time in four, and the window was offered 0.7989999999999999 of 2.885 once 2.086
had come back.

The cashier of the till sells and gives back, by the paths the till calls. What is given back is worked out here as the window works it out
(ReturnInvoiceDialog.vue: the price of each line with its tax, less its part of the discount of the sale), then the credit note is read: the same money,
nothing owed on either side, and the returns that take everything back are the sale, its discount included, its VAT to the rounding of each.
"""

import json

import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt

from pos_next.api import invoices
from pos_next.tests.test_a_return_carries_the_discount_of_its_sale import _due
from pos_next.tests.test_takeaway_tax_category import TakeawayTill
from pos_next.tests.test_till_writes_need_the_till import TILL

KILO = 23.40


class TestWhatIsWeighedComesBackToTheCentime(TakeawayTill, FrappeTestCase):
	def setUp(self):
		super().setUp()
		unit = frappe.db.get_value("Item", self.food, "stock_uom")
		frappe.db.set_value("UOM", unit, "must_be_whole_number", 0)
		frappe.clear_document_cache("UOM", unit)
		self.addCleanup(frappe.clear_document_cache, "UOM", unit)

	def as_the_cashier(self, call, *args, **kwargs):
		frappe.set_user(TILL)
		try:
			return call(*args, **kwargs)
		finally:
			frappe.set_user("Administrator")

	def sold(self, *weights, typed=0, **changes):
		"""A ticket of one article weighed several times, `typed` % off each line, paid."""
		sale = self.sale([self.food for _weight in weights], **changes)
		for row, weight in zip(sale["items"], weights, strict=True):
			row.update(qty=weight, rate=KILO, price_list_rate=KILO)
			if typed:
				off = flt(KILO * typed / 100, 2)
				row.update(rate=flt(KILO - off, 2), discount_percentage=typed, discount_amount=off, discount_source="manual_discount")
		draft = self.as_the_cashier(invoices.update_invoice, json.dumps(sale))
		total = _due(frappe.get_doc("Sales Invoice", draft["name"]))
		paid = {**sale, "name": draft["name"], "payments": [{"mode_of_payment": self.fx.mode, "amount": total}]}
		# the payment books the draft with the payments the draft carries: the till writes them on it first
		self.as_the_cashier(invoices.update_invoice, json.dumps(paid))
		self.as_the_cashier(invoices.submit_invoice, invoice=json.dumps(paid), data="{}")
		return frappe.get_doc("Sales Invoice", draft["name"])

	def offered(self, sale):
		return self.as_the_cashier(invoices.prepare_return_invoice, sale.name)["items"]

	def money_of(self, sale, chosen):
		"""What the window says is given back for `chosen` ({line: quantity})."""
		rows = [row for row in self.offered(sale) if row["sales_invoice_item"] in chosen]
		goods = sum(flt(chosen[row["sales_invoice_item"]] * flt(row["rate_with_tax"]), 2) for row in rows)
		discount = sum(chosen[row["sales_invoice_item"]] * flt(row["invoice_discount_per_unit"]) for row in rows)
		total = flt(flt(goods, 2) - flt(discount, 2), 2)
		return flt(round(total * 20) / 20, 2) if flt(sale.rounded_total) else total

	def give_back(self, sale, chosen):
		lines = {row.name: row for row in sale.items}
		returned = {
			"doctype": "Sales Invoice",
			"pos_profile": self.till,
			"customer": sale.customer,
			"company": sale.company,
			"is_return": 1,
			"return_against": sale.name,
			"update_outstanding_for_self": 0,
			"is_pos": 1,
			"update_stock": 1,
			"items": [
				{
					"item_code": lines[name].item_code,
					"item_name": lines[name].item_name,
					"qty": -quantity,
					"rate": lines[name].rate,
					"warehouse": lines[name].warehouse,
					"uom": lines[name].uom,
					"conversion_factor": 1,
					"sales_invoice_item": name,
				}
				for name, quantity in chosen.items()
			],
			"payments": [{"mode_of_payment": self.fx.mode, "amount": -self.money_of(sale, chosen)}],
		}
		done = self.as_the_cashier(invoices.submit_invoice, invoice=json.dumps(returned), data="{}")
		return frappe.get_doc("Sales Invoice", done["name"])

	def assert_settled(self, credit, money):
		self.assertEqual(flt(credit.paid_amount, 2), -money)
		self.assertEqual(_due(credit), -money)
		self.assertEqual(flt(credit.outstanding_amount, 2), 0)

	def assert_together_they_are(self, sale, *credits):
		def back(field):
			return flt(sum(flt(credit.get(field)) for credit in credits), 2)

		for field in ("grand_total", "discount_amount"):
			self.assertEqual(back(field), -flt(sale.get(field), 2), field)
		# each credit note rounds its own VAT, as any two of ERPNext's: 0.50 and 1.26 of a sale's 1.75. One note that takes all of it back is exact
		for field in ("total_taxes_and_charges", "net_total"):
			self.assertAlmostEqual(
				back(field), -flt(sale.get(field), 2), delta=0.0101 * (len(credits) - 1) + 0.0001, msg=field
			)

	def test_two_pieces_of_one_article_come_back_together(self):
		for weights in ((1.02, 0.43), (2.43, 0.651, 1.528)):
			with self.subTest(weights=weights):
				sale = self.sold(*weights)
				everything = {row.name: flt(row.qty) for row in sale.items}
				money = self.money_of(sale, everything)

				credit = self.give_back(sale, everything)

				self.assert_settled(credit, money)
				self.assertEqual(money, _due(sale))
				self.assert_together_they_are(sale, credit)

	def test_a_part_comes_back_then_the_rest_and_the_window_is_offered_a_weight(self):
		sale = self.sold(2.885)
		line = sale.items[0].name
		first_money = self.money_of(sale, {line: 2.086})
		first = self.give_back(sale, {line: 2.086})
		self.assert_settled(first, first_money)

		left = self.offered(sale)[0]
		self.assertEqual((left["already_returned"], left["remaining_qty"], left["qty"]), (2.086, 0.799, -0.799))

		rest_money = self.money_of(sale, {line: 0.799})
		rest = self.give_back(sale, {line: 0.799})
		self.assert_settled(rest, rest_money)
		self.assert_together_they_are(sale, first, rest)

	def test_a_window_opened_before_sends_the_rest_as_a_machine_writes_it(self):
		sale = self.sold(1.1)
		line = sale.items[0].name
		self.give_back(sale, {line: 0.2})

		rest = self.give_back(sale, {line: 1.1 - 0.2})  # 0.9000000000000001

		self.assertEqual(flt(rest.items[0].qty), -0.9)

	def test_the_discount_of_the_line_and_the_one_of_the_sale_come_back_with_the_weight(self):
		"""10 % typed on the line, the till's limit, then 10 % on what the lines still cost."""
		frappe.db.set_value("POS Settings", {"pos_profile": self.till}, "max_discount_allowed", 10)
		goods = flt(flt(KILO * 0.9, 2) * 1.235, 2)
		sale = self.sold(1.235, typed=10, discount_amount=flt(goods * 0.1, 2), apply_discount_on="Grand Total")
		self.assertEqual(flt(sale.grand_total, 2), flt(goods - flt(goods * 0.1, 2), 2))
		line = sale.items[0].name

		some = self.money_of(sale, {line: 0.35})
		first = self.give_back(sale, {line: 0.35})
		self.assert_settled(first, some)
		self.assertGreater(abs(flt(first.discount_amount)), 0)
		self.assertGreater(abs(flt(first.total_taxes_and_charges)), 0)

		others = self.money_of(sale, {line: 0.885})
		rest = self.give_back(sale, {line: 0.885})
		self.assert_settled(rest, others)
		self.assert_together_they_are(sale, first, rest)

	def test_a_gram_more_than_what_is_left_is_still_refused(self):
		sale = self.sold(1.02, 0.43)
		first, second = (row.name for row in sale.items)
		self.give_back(sale, {first: 1.02})

		for quantity in (0.431, 1.02):
			with self.assertRaises(frappe.ValidationError):
				self.give_back(sale, {second: quantity})
		self.assertEqual(frappe.db.count("Sales Invoice", {"return_against": sale.name, "docstatus": 1}), 1)
