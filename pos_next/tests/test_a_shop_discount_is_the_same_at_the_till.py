# //// Neoffice — added file (no upstream equivalent). The till and the shop together, with no stand-in: a discount of the shop priced at the till
# //// (offers answer, then the sale saved, submitted, counted, cancelled) with the shop's own functions. Skipped where the shop is not installed
# //// and switched on, which is also the proof that such a site keeps its till as it was.

"""A discount of the shop gives at the till what it gives in the web cart, and the sale is counted in its uses."""

import json
import unittest

import frappe
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt

from pos_next import shop_discounts
from pos_next.api import invoices
from pos_next.test_promotions import (
	ITEM_A,
	ITEM_B,
	_cart_payload,
	_ctx,
	_line,
	_submit_invoice,
	_till_cashier,
)


class TestAShopDiscountIsTheSameAtTheTill(FrappeTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		if not shop_discounts.provider():
			raise unittest.SkipTest("the shop is not installed and switched on on this site")
		cls.ctx = _ctx()

	def setUp(self):
		super().setUp()
		from commera.tests import shop_discounts as shop_records

		self.shop_records = shop_records
		frappe.db.savepoint("shop_till_chain")
		# The shop sells for one company: its rules carry it and price only its documents. The till of the test is that company's.
		previous = frappe.db.get_single_value("Commera Settings", "company")
		frappe.db.set_single_value("Commera Settings", "company", self.ctx.company)
		frappe.clear_document_cache("Commera Settings", "Commera Settings")
		self.addCleanup(self.restore_company, previous)

	def tearDown(self):
		frappe.db.rollback(save_point="shop_till_chain")
		frappe.clear_document_cache("POS Profile", self.ctx.pos_profile)
		super().tearDown()

	def restore_company(self, company):
		frappe.db.set_single_value("Commera Settings", "company", company)
		frappe.clear_document_cache("Commera Settings", "Commera Settings")

	def make_code(self, percentage=10, item_code=ITEM_A, **fields):
		from commera.tests.test_discount_codes import add_code

		discount = self.shop_records.create(
			{
				"title": f"ZZ till {frappe.generate_hash(length=6)}",
				"discount_type": "Amount Off Products",
				"applies_to": "Specific Products",
				"value_type": "Percentage",
				"value": percentage,
				"currency": self.ctx.currency,
				"targets": [{"role": "Applies To", "target_type": "Item", "target": item_code}],
				**fields,
			}
		)
		return discount, add_code(discount, f"zz{frappe.generate_hash(length=8)}")

	def priced_cart(self, codes, *lines):
		"""What the till does: the offers' answer put on the lines, as the browser does (the shop's share is an amount off the line)."""
		payload = _cart_payload(self.ctx, [_line(self.ctx, code, qty=qty) for code, qty in lines])
		payload.update({"price_shop_discounts": 1, "shop_codes": list(codes)})
		with as_role(_till_cashier(self.ctx.pos_profile)):
			answer = invoices.apply_offers(invoice_data=json.dumps(payload))
		self.assertFalse(answer["shop"].get("error"), answer["shop"])

		taken = flt(answer["shop"]["order_discount"])
		for sent, row in zip(payload["items"], answer["items"], strict=False):
			unit = flt(row.get("shop_discount"))
			sent.update(
				{
					"rate": flt(sent["price_list_rate"]) - unit,
					"discount_amount": unit * flt(sent["qty"]),
					"custom_code_discount": unit,
					"custom_discount": row.get("shop_discount_rule") or "",
				}
			)
			taken += unit * flt(sent["qty"])
		payload.pop("price_shop_discounts")
		payload.update({"shop_priced": 1, "shop_expected_total": flt(taken, 2)})
		if answer["shop"]["order_discount"]:
			payload["discount_amount"] = flt(answer["shop"]["order_discount"])
			payload["apply_discount_on"] = answer["shop"]["apply_discount_on"]
		return payload, answer

	def test_the_amount_at_the_till_is_the_amount_of_the_web_cart(self):
		_, code = self.make_code(percentage=10)
		payload, answer = self.priced_cart([code], (ITEM_A, 2), (ITEM_B, 1))

		self.assertEqual(answer["items"][0]["shop_discount"], 5.0)
		self.assertNotIn("shop_discount", answer["items"][1])
		invoice = _submit_invoice(self.ctx, payload, 100 + 80 - 10)

		self.assertEqual(flt(invoice.grand_total), 170.0)
		self.assertEqual(flt(invoice.items[0].custom_code_discount), 5.0)
		self.assertEqual(flt(invoice.items[0].rate), 45.0)
		self.assertEqual(invoice.docstatus, 1)

	def test_the_sale_is_counted_in_the_uses_of_the_discount_and_the_code_returns_when_it_is_cancelled(self):
		discount, code = self.make_code(percentage=10, usage_limit=1)
		payload, _ = self.priced_cart([code], (ITEM_A, 2))
		invoice = _submit_invoice(self.ctx, payload, 90)

		uses = frappe.get_all(
			"Commera Discount Use",
			filters={"sales_invoice": invoice.name},
			fields=["discount", "code", "amount"],
		)
		self.assertEqual([(row.discount, row.code.upper()) for row in uses], [(discount, code.upper())])
		self.assertEqual(flt(uses[0].amount), 10.0)
		self.assertEqual(self.shop_records.get_uses(code), 1)

		with as_role("till_manager"):
			invoice.cancel()
		self.assertEqual(
			self.shop_records.get_uses(code), 0, "a single-use code is returned when the sale is cancelled"
		)
		self.assertEqual(frappe.db.count("Commera Discount Use", {"sales_invoice": invoice.name}), 0)

	def return_of(self, invoice, qty):
		"""The return the till's dialog sends for `qty` units of the first line of a sale: the same payload, the same entry point."""
		line = invoice.items[0]
		given_back = flt(line.rate) * qty
		returned = {
			"doctype": "Sales Invoice",
			"pos_profile": self.ctx.pos_profile,
			"customer": invoice.customer,
			"company": invoice.company,
			"is_return": 1,
			"return_against": invoice.name,
			"update_outstanding_for_self": 0,
			"is_pos": 1,
			"update_stock": 1,
			"items": [
				{
					"item_code": line.item_code,
					"item_name": line.item_name,
					"qty": -qty,
					"rate": line.rate,
					"warehouse": line.warehouse,
					"uom": line.uom,
					"conversion_factor": 1,
					"sales_invoice_item": line.name,
				}
			],
			"payments": [{"mode_of_payment": invoice.payments[0].mode_of_payment, "amount": -given_back}],
		}
		with as_role(_till_cashier(self.ctx.pos_profile)):
			done = invoices.submit_invoice(invoice=json.dumps(returned), data="{}")
		return frappe.get_doc("Sales Invoice", done["name"])

	def test_a_sale_returned_in_full_gives_a_single_use_code_back_and_a_part_of_it_does_not(self):
		_, code = self.make_code(percentage=10, usage_limit=1)
		payload, _ = self.priced_cart([code], (ITEM_A, 2))
		invoice = _submit_invoice(self.ctx, payload, 90)
		self.assertEqual(self.shop_records.get_uses(code), 1)

		self.return_of(invoice, qty=1)
		self.assertEqual(
			self.shop_records.get_uses(code),
			1,
			"the customer kept a part of the sale, and with it the discount",
		)

		self.return_of(invoice, qty=1)
		self.assertEqual(
			self.shop_records.get_uses(code), 0, "a sale returned in full gives its single-use code back"
		)

	def test_a_code_used_up_between_the_cart_and_the_payment_refuses_the_sale(self):
		discount, code = self.make_code(percentage=10, usage_limit=1)
		payload, _ = self.priced_cart([code], (ITEM_A, 2))
		self.shop_records.set_counters(discount, times_used=1)  # another till sold with it first

		with self.assertRaises(frappe.ValidationError):
			_submit_invoice(self.ctx, payload, 90)

	def test_a_sale_without_a_code_is_priced_as_before(self):
		payload = _cart_payload(self.ctx, [_line(self.ctx, ITEM_A, qty=2)])
		invoice = _submit_invoice(self.ctx, payload, 100)
		self.assertEqual(flt(invoice.grand_total), 100.0)
		self.assertEqual(frappe.db.count("Commera Discount Use", {"sales_invoice": invoice.name}), 0)

	def test_a_cashier_gets_the_discount_on_a_sale_taxed_by_the_profiles_template(self):
		company = self.ctx.company
		account = frappe.db.get_value(
			"Account", {"company": company, "account_type": "Tax", "is_group": 0}, "name"
		) or frappe.db.get_value(
			"Account", {"company": company, "root_type": "Liability", "is_group": 0}, "name"
		)
		with as_role("head_accountant"):
			template = frappe.get_doc(
				{
					"doctype": "Sales Taxes and Charges Template",
					"title": f"ZZ Till VAT {frappe.generate_hash(length=6)}",
					"company": company,
					"taxes": [
						{
							"charge_type": "On Net Total",
							"account_head": account,
							"description": "VAT",
							"rate": 10,
						}
					],
				}
			).insert()
		frappe.db.set_value("POS Profile", self.ctx.pos_profile, "taxes_and_charges", template.name)
		frappe.clear_document_cache("POS Profile", self.ctx.pos_profile)
		_, code = self.make_code(percentage=10)

		_, answer = self.priced_cart([code], (ITEM_A, 1))

		self.assertEqual(answer["items"][0]["shop_discount"], 5.0)
