# //// Neoffice — added file (no upstream equivalent).
"""A coupon entered before a cut is used up by the sale it was taken off, and that sale is never lost for it (29.12.2026).

The till kept a sale made without the network with the discount and without the code: the site booked the lower price, counted nothing, and a
coupon for a single use went on serving; a gift card kept all its money. The sale now leaves with its code. It has already happened, so the site
books it at the price the customer paid whatever became of the coupon meanwhile, counts it once however often it is sent, and says what the shop
has to know: the coupon had served elsewhere, the card held less. A sale taken back whole gives the coupon back.

The sales are the queue's (utils/offline/sync.js) and the till's own, in the cashier's session; the scenery is the takeaway tax suite's.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase
from frappe.utils import add_days, flt, nowdate

from pos_next.api import invoices
from pos_next.api.offers import validate_coupon
from pos_next.tests.test_takeaway_tax_category import TakeawayTill
from pos_next.tests.test_till_writes_need_the_till import TILL

CUT, CARE = 100.0, 50.0
KEY = "a-sale-made-in-a-cut"


class CouponsAtTheTill(TakeawayTill):
	"""The coupons and the gift cards of a till, its sales, online and in its queue, and what takes a sale back. Shared with test_a_gift_card_has_back_what_it_gave.py."""

	def coupon(self, maximum_use=1, covers=None, **more):
		"""10 % on the whole sale, for one use, unless told otherwise."""
		label = f"_Test coupon {frappe.generate_hash(length=8)}"
		rule = self._rule(label, covers, rate_or_discount="Discount Percentage", discount_percentage=10)
		return self._code({"coupon_name": label, "pricing_rule": rule, "maximum_use": maximum_use, **more})

	def _rule(self, label, covers=None, **values):
		rule = frappe.get_doc(
			{
				"doctype": "Pricing Rule",
				"title": label,
				"selling": 1,
				"company": self.fx.company,
				"currency": self.fx.currency,
				"price_or_product_discount": "Price",
				"coupon_code_based": 1,
				**(covers or {"apply_on": "Transaction", "apply_discount_on": "Grand Total"}),
				**values,
			}
		).insert(ignore_permissions=True)
		return rule.name

	def gift_card(self, amount):
		"""With a rule of its own, as the till makes one: ERPNext 15 takes no code without a rule."""
		label = f"_Test card {frappe.generate_hash(length=8)}"
		return self._code(
			{
				"coupon_name": label,
				"coupon_type": "Promotional",
				"pricing_rule": self._rule(label, rate_or_discount="Discount Amount", discount_amount=amount),
				"pos_next_gift_card": 1,
				"gift_card_amount": amount,
				"original_gift_card_amount": amount,
			}
		)

	def _code(self, values):
		return frappe.get_doc(
			{
				"doctype": "Coupon Code",
				"coupon_type": "Promotional",
				"coupon_code": frappe.generate_hash(length=10).upper(),
				"valid_from": add_days(nowdate(), -5),
				**values,
			}
		).insert(ignore_permissions=True)

	def lines(self, cut=CUT, **of_the_cut):
		return [
			{"item_code": self.food, "qty": 1, "price_list_rate": CUT, "rate": cut, "warehouse": self.warehouse, **of_the_cut},
			{"item_code": self.dessert, "qty": 1, "price_list_rate": CARE, "rate": CARE, "warehouse": self.warehouse},
		]  # fmt: skip

	def paid_with(self, coupon, off=15.0, **changes):
		"""A cut and a care, 150.00, less what the coupon or the card takes off: as the till says it, online and in its queue."""
		sale = self.sale(
			(),
			coupon_code=coupon.coupon_code,
			posa_coupon_code=coupon.coupon_code.upper(),
			posa_gift_card_amount_used=off,
			discount_amount=off,
			apply_discount_on="Grand Total",
			payments=[{"mode_of_payment": self.fx.mode, "amount": CUT + CARE - off}],
		)
		return {**sale, "items": self.lines(), **changes}

	def on_the_cut_alone(self, coupon):
		"""The same sale with a coupon made for the cut: 90.00 and 50.00."""
		took = {"discount_percentage": 10, "discount_amount": 10.0, "discount_source": "coupon", "pricing_rules": ""}
		paid = [{"mode_of_payment": self.fx.mode, "amount": 140.0}]
		return self.paid_with(coupon, 0, items=self.lines(90.0, **took), apply_discount_on=None, payments=paid)

	def as_the_cashier(self, method, **asked):
		frappe.set_user(TILL)
		try:
			return method(**asked)
		finally:
			frappe.set_user("Administrator")

	def replayed(self, sale, key=KEY):
		"""The network is back: the queue sends the sale."""
		sent = {"invoice": {**sale, "offline_id": key}, "data": {"sales_team": []}}
		return self.as_the_cashier(invoices.submit_invoice, data=json.dumps(sent))

	def sold(self, sale):
		"""The same sale with the network: its draft, then its payment."""
		draft = self.as_the_cashier(invoices.update_invoice, data=json.dumps(sale))["name"]
		return self.as_the_cashier(invoices.submit_invoice, invoice=json.dumps({**sale, "name": draft}), data="{}")

	def used(self, coupon):
		return frappe.db.get_value("Coupon Code", coupon.name, "used")

	def held(self, card):
		return flt(frappe.db.get_value("Coupon Code", card.name, "gift_card_amount"))

	def asked_again(self, coupon, till=None):
		with as_role("cashier"):
			return validate_coupon(
				coupon.coupon_code,
				customer=self.fx.customer,
				company=self.fx.company,
				items=json.dumps(self.lines()),
				pos_profile=till or self.till,
			)

	def assertBooked(self, answer, total):
		row = frappe.db.get_value(
			"Sales Invoice", answer["name"], ["docstatus", "grand_total", "paid_amount", "outstanding_amount"], as_dict=True
		)
		self.assertEqual((row.docstatus, flt(row.grand_total), flt(row.paid_amount), flt(row.outstanding_amount)), (1, total, total, 0))

	def credit_note_of(self, sale, rate=1.0):
		"""The credit note the accountant makes of the whole sale, its prices lowered to `rate` of what they were."""
		from erpnext.accounts.doctype.sales_invoice.sales_invoice import make_sales_return

		with as_role("accountant"):
			back = make_sales_return(sale["name"])
			for row in back.items if rate != 1 else []:
				row.discount_percentage = row.discount_amount = 0
				row.price_list_rate = row.rate = flt(row.rate * rate, 2)
			if rate != 1:  # and the customer is given that much, not the whole price
				back.payments[0].amount = sum(flt(row.rate * row.qty) for row in back.items)
			back.insert()
			back.submit()
		return back

	def returned(self, sale, *rows):
		"""The return the till's window makes of these lines: each refunded at its price, less its part of what was taken off the whole sale."""
		sold = frappe.get_doc("Sales Invoice", sale["name"])
		rows = rows or range(len(sold.items))
		prepared = self.as_the_cashier(invoices.prepare_return_invoice, invoice_name=sold.name)["items"]
		back, refund = [], 0.0
		for row in (sold.items[place] for place in rows):
			line = next(line for line in prepared if line["item_code"] == row.item_code)
			back.append(
				{
					"item_code": row.item_code, "item_name": row.item_name, "qty": -1, "rate": line["rate"], "uom": row.uom,
					"warehouse": row.warehouse, "conversion_factor": 1, "sales_invoice_item": row.name,
				}
			)  # fmt: skip
			refund += flt(line["rate"]) - flt(line.get("invoice_discount_per_unit"))
		return self.as_the_cashier(
			invoices.submit_invoice,
			invoice=json.dumps(
				{
					"doctype": "Sales Invoice", "pos_profile": self.till, "customer": sold.customer, "company": sold.company, "is_return": 1,
					"return_against": sold.name, "update_outstanding_for_self": 0, "is_pos": 1, "update_stock": 1, "items": back,
					"payments": [{"mode_of_payment": self.fx.mode, "amount": -flt(refund, 2)}],
				}
			),
			data="{}",
		)  # fmt: skip


class TestACouponUsedWithoutTheNetworkIsCounted(CouponsAtTheTill, FrappeTestCase):
	# The coupon is used up

	def test_a_coupon_for_one_use_does_not_serve_again_on_this_till_nor_on_another(self):
		coupon = self.coupon()
		self.assertTrue(self.asked_again(coupon)["valid"])

		booked = self.replayed(self.paid_with(coupon))

		self.assertBooked(booked, 135.0)
		self.assertEqual(frappe.db.get_value("Sales Invoice", booked["name"], "coupon_code"), coupon.name)
		self.assertEqual(self.used(coupon), 1)
		self.assertNotIn("about_its_coupon", booked)
		for till in (self.till, self.fx.other_profile):
			with self.subTest(till=till):
				self.assertFalse(self.asked_again(coupon, till)["valid"])
		with self.assertRaises(frappe.ValidationError):
			self.sold(self.paid_with(coupon))

	def test_the_sale_sent_twice_counts_once(self):
		coupon = self.coupon(maximum_use=5)

		first = self.replayed(self.paid_with(coupon))
		second = self.replayed(self.paid_with(coupon))

		self.assertEqual(second["name"], first["name"])
		self.assertEqual(self.used(coupon), 1)

	def test_a_coupon_made_for_one_article_too(self):
		coupon = self.coupon(covers={"apply_on": "Item Code", "items": [{"item_code": self.food}]})

		self.assertBooked(self.replayed(self.on_the_cut_alone(coupon)), 140.0)

		self.assertEqual(self.used(coupon), 1)

	# It had a life of its own during the cut

	def test_it_served_elsewhere_meanwhile_and_the_sale_is_booked_at_its_price_and_says_so(self):
		coupon = self.coupon()
		elsewhere = self.sold(self.paid_with(coupon))

		booked = self.replayed(self.paid_with(coupon))

		self.assertBooked(booked, 135.0)
		why = booked["about_its_coupon"]
		self.assertIn(elsewhere["name"], why)
		self.assertEqual(self.used(coupon), 2, "two sales have it: what gives one back leaves the other")
		# The till that never had the answer is told, whichever way it asks; the office reads it on the invoice, once
		self.assertEqual(self.replayed(self.paid_with(coupon))["about_its_coupon"], why)
		asked = self.as_the_cashier(invoices.check_offline_invoice_synced, offline_id=KEY)
		self.assertEqual(asked["invoice"]["about_its_coupon"], why)
		notes = frappe.get_all(
			"Comment", {"reference_doctype": "Sales Invoice", "reference_name": booked["name"], "subject": "about_its_coupon"}
		)
		self.assertEqual(len(notes), 1)

		with as_role("head_accountant"):
			frappe.get_doc("Sales Invoice", booked["name"]).cancel()
		self.assertEqual(self.used(coupon), 1)
		self.assertFalse(self.asked_again(coupon)["valid"])

	def test_it_ended_during_the_cut_and_the_sale_is_booked_without_a_word(self):
		coupon = self.coupon()
		frappe.db.set_value("Coupon Code", coupon.name, "valid_upto", add_days(nowdate(), -1))
		frappe.db.set_value("Pricing Rule", coupon.pricing_rule, "valid_upto", add_days(nowdate(), -1))

		booked = self.replayed(self.paid_with(coupon))

		self.assertBooked(booked, 135.0)
		self.assertEqual(self.used(coupon), 1)
		self.assertNotIn("about_its_coupon", booked)

	def test_it_was_deleted_during_the_cut_and_the_sale_is_booked_and_says_so(self):
		coupon = self.coupon()
		frappe.delete_doc("Coupon Code", coupon.name, force=True)

		booked = self.replayed(self.paid_with(coupon))

		self.assertBooked(booked, 135.0)
		self.assertFalse(frappe.db.get_value("Sales Invoice", booked["name"], "coupon_code"))
		self.assertTrue(booked["about_its_coupon"])

	def test_it_was_kept_for_another_customer_and_the_sale_is_booked_and_says_so(self):
		other = frappe.copy_doc(frappe.get_doc("Customer", self.fx.customer))
		other.update({"customer_name": "_Test Coupon Friend", "customer_primary_contact": None})
		other.insert(ignore_permissions=True)
		coupon = self.coupon(customer=other.name)

		booked = self.replayed(self.paid_with(coupon))

		self.assertBooked(booked, 135.0)
		self.assertEqual(self.used(coupon), 1)
		self.assertTrue(booked["about_its_coupon"])

	# A gift card goes the same way

	def test_a_gift_card_pays_what_it_paid_once(self):
		card = self.gift_card(60)

		booked = self.replayed(self.paid_with(card, off=40.0))
		self.replayed(self.paid_with(card, off=40.0))

		self.assertBooked(booked, 110.0)
		self.assertEqual(self.held(card), 20.0)
		self.assertNotIn("about_its_coupon", booked)

	def test_a_gift_card_spent_elsewhere_meanwhile_ends_empty_and_the_sale_says_what_is_missing(self):
		card = self.gift_card(60)
		self.sold(self.paid_with(card, off=50.0))

		booked = self.replayed(self.paid_with(card, off=40.0))

		self.assertBooked(booked, 110.0)
		self.assertEqual(self.held(card), 0)
		self.assertIn("30.00", booked["about_its_coupon"])
		self.assertNotIn(card.coupon_code, booked["about_its_coupon"], "the code of a card is money")

		again = self.replayed(self.paid_with(card, off=40.0), key="another-sale-of-the-cut")
		self.assertBooked(again, 110.0)
		self.assertIn("40.00", again["about_its_coupon"])

	# The sale taken back gives it back

	def test_a_gesture_on_the_price_leaves_the_coupon_with_the_sale(self):
		"""Every article is on the credit note, at a tenth of its price: the sale stands."""
		coupon = self.coupon(covers={"apply_on": "Item Code", "items": [{"item_code": self.food}]})
		booked = self.replayed(self.on_the_cut_alone(coupon))

		self.credit_note_of(booked, rate=0.1)

		self.assertEqual(self.used(coupon), 1)

	def test_a_part_taken_back_at_another_till_at_the_same_moment_counts(self):
		"""The second return waited for the first, and still reads the site as it was before the wait."""
		coupon = self.coupon(covers={"apply_on": "Item Code", "items": [{"item_code": self.food}]})
		booked = self.replayed(self.on_the_cut_alone(coupon))
		cut = frappe.get_doc("Sales Invoice", booked["name"]).items[0]
		elsewhere = frappe._dict(
			name="a-row-of-the-other-till", parent="the-other-return", item_code=cut.item_code, sales_invoice_item=cut.name,
			stock_qty=-cut.stock_qty, net_amount=-cut.net_amount, returned_qty=cut.qty,
		)  # fmt: skip

		with patch("pos_next.api.invoices._read_committed", return_value=[elsewhere]):
			self.returned(booked, 1)

		self.assertEqual(self.used(coupon), 0)

	def test_a_tip_the_customer_leaves_does_not_keep_the_coupon(self):
		coupon = self.coupon(covers={"apply_on": "Item Code", "items": [{"item_code": self.food}]})
		booked = self.replayed(self.on_the_cut_alone(coupon))
		tip = frappe.get_doc("Sales Invoice", booked["name"]).items[1].item_code

		with patch("pos_next.api.invoices._tip_settings_of", return_value=frappe._dict(tip_item=tip)):
			self.returned(booked, 0)

		self.assertEqual(self.used(coupon), 0)

	def test_a_card_has_back_what_it_gave_and_no_more(self):
		"""It held less than the sale took from it: the return, or the cancel, does not make money."""
		card = self.gift_card(60)
		self.sold(self.paid_with(card, off=50.0))
		first = self.replayed(self.paid_with(card, off=40.0))
		second = self.replayed(self.paid_with(card, off=40.0), key="another-sale-of-the-cut")
		self.assertEqual(self.held(card), 0)

		self.credit_note_of(first)
		self.assertEqual(self.held(card), 10.0)

		with as_role("head_accountant"):
			frappe.get_doc("Sales Invoice", second["name"]).cancel()
		self.assertEqual(self.held(card), 10.0, "it had nothing left to give")

	def test_the_return_of_the_whole_sale_gives_the_coupon_back_and_a_part_of_it_does_not(self):
		coupon = self.coupon(covers={"apply_on": "Item Code", "items": [{"item_code": self.food}]})
		for sell in (self.replayed, self.sold):
			with self.subTest(sell=sell.__name__):
				booked = sell(self.on_the_cut_alone(coupon))
				self.assertEqual(self.used(coupon), 1)

				self.returned(booked, 1)
				self.assertEqual(self.used(coupon), 1, "the care came back, the cut has kept its coupon")
				last = self.returned(booked, 0)
				self.assertEqual(self.used(coupon), 0)
				self.assertTrue(self.asked_again(coupon)["valid"])

				with as_role("head_accountant"):
					frappe.get_doc("Sales Invoice", last["name"]).cancel()
				self.assertEqual(self.used(coupon), 1, "a return that is cancelled gives nothing back")
				self.returned(booked, 0)

	def test_a_credit_note_of_the_desk_gives_it_back_too(self):
		coupon = self.coupon()
		booked = self.replayed(self.paid_with(coupon))

		self.credit_note_of(booked)

		self.assertEqual(self.used(coupon), 0)
		self.assertEqual(self.replayed(self.paid_with(coupon))["name"], booked["name"])
		self.assertEqual(self.used(coupon), 0, "sent once more, the sale does not take it again")
