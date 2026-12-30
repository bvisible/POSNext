# //// Neoffice — added file (no upstream equivalent).
"""An offer on the whole ticket and a gift card add up (decided on 29.12.2026, neoffice-maintenance#4340): of 150.00 with 10.00 off and a card of
40.00 the customer pays 100.00, and the card loses 40.00. The offer took the place of the card before: she paid 140.00.

An invoice has one discount: `discount_amount` is 50.00, `posa_gift_card_amount_used` says that 40.00 of it are the card's, and what is left is the
house's. Everything that reads the two apart is here: the balance, a return, a cancel, an offer made once, the receipt and the till's own screens.
"""

import json
from pathlib import Path

import frappe
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt

from pos_next.api import gift_cards, invoices
from pos_next.api.return_card import get_what_goes_back_on_the_card
from pos_next.api.ticket_history import get_tickets
from pos_next.pos_next.report.cashier_performance_report.cashier_performance_report import get_data as discounts_of_the_cashiers
from pos_next.pos_next.report.sales_vs_shifts_report import sales_vs_shifts_report
from pos_next.tests.test_a_coupon_used_without_the_network_is_counted import CARE, CUT, CouponsAtTheTill
from pos_next.tests.test_till_writes_need_the_till import TILL

OFFER, CARD = 10.0, 40.0
CUT_LINE, CARE_LINE = 0, 1
FORMAT = Path(__file__).resolve().parents[1] / "fixtures" / "print_format.json"


class TestAnOfferAndAGiftCardAddUp(CouponsAtTheTill, FrappeTestCase):
	def ticket(self, card, by_card=CARD, offer=OFFER, **changes):
		"""A cut and a care, 150.00, with an offer on the whole and a gift card: as the till says it."""
		return self.paid_with(card, off=offer + by_card, posa_gift_card_amount_used=by_card, **changes)

	def cash_of(self, *booked):
		return flt(sum(flt(frappe.db.get_value("Sales Invoice", one["name"], "paid_amount")) for one in booked), 2)

	def goes_back(self, sale, *lines):
		names = frappe.get_all("Sales Invoice Item", {"parent": sale["name"]}, pluck="name", order_by="idx asc", limit=0)
		chosen = [{"sales_invoice_item": names[line], "qty": 1} for line in lines]
		return self.as_the_cashier(get_what_goes_back_on_the_card, invoice_name=sale["name"], items=json.dumps(chosen))

	# The sale

	def test_both_are_taken_off_and_the_card_loses_its_part_alone(self):
		for sell in (self.sold, self.replayed):
			with self.subTest(sell=sell.__name__):
				card = self.gift_card(60)

				booked = sell(self.ticket(card))

				self.assertBooked(booked, 100.0)
				self.assertEqual(self.held(card), 20.0)
				sale = frappe.get_doc("Sales Invoice", booked["name"])
				self.assertEqual((sale.discount_amount, gift_cards.what_a_gift_card_took(sale)), (50.0, 40.0))

	def test_a_card_that_pays_all_the_rest(self):
		card = self.gift_card(200)

		booked = self.sold(self.ticket(card, by_card=140))

		self.assertBooked(booked, 0.0)
		self.assertEqual(self.held(card), 60.0)

	def test_a_draft_the_server_wrote_with_an_offer_in_per_cent(self):
		"""An appointment's: ERPNext wrote its 10 % on it before the till added the card, or took the offer away."""
		card = self.gift_card(60)
		plain = dict(coupon_code=None, posa_coupon_code=None, posa_gift_card_amount_used=0)
		for what, sale, total in (
			("a card beside it", self.ticket(card, offer=15.0), 95.0),
			("no offer any more", self.paid_with(card, off=0.0, **plain), 150.0),
		):
			with self.subTest(what):
				draft = self.as_the_cashier(invoices.update_invoice, data=json.dumps(self.paid_with(card, off=0.0, **plain)))["name"]
				written = frappe.get_doc("Sales Invoice", draft)
				written.additional_discount_percentage = 10
				written.flags.ignore_permissions = True  # as the server does, in her session
				self.as_the_cashier(written.save)
				self.assertEqual((written.discount_amount, written.grand_total), (15.0, 135.0))

				self.assertBooked(self.sold({**sale, "name": draft}), total)

		self.assertEqual(self.held(card), 20.0)

	def test_the_sale_is_cancelled(self):
		card = self.gift_card(60)
		booked = self.sold(self.ticket(card))

		with as_role("head_accountant"):
			frappe.get_doc("Sales Invoice", booked["name"]).cancel()

		self.assertEqual(self.held(card), 60.0)

	def test_a_promotional_coupon_is_no_gift_card(self):
		"""A till page opened before the update says of a coupon too what it took off."""
		booked = self.sold(self.paid_with(self.coupon()))

		sale = frappe.get_doc("Sales Invoice", booked["name"])
		self.assertEqual((sale.posa_gift_card_amount_used, gift_cards.what_a_gift_card_took(sale)), (15.0, 0.0))

	# Its return: the card has its part, she has the money she gave, and nobody has the offer

	def test_a_return_of_the_whole(self):
		card = self.gift_card(60)
		sale = self.sold(self.ticket(card))
		self.assertEqual(self.goes_back(sale, CUT_LINE, CARE_LINE), {"amount": 40.0, "holds": 60.0})

		note = self.returned(sale)

		self.assertEqual(self.held(card), 60.0)
		self.assertEqual(self.cash_of(note), -100.0)
		self.assertEqual(gift_cards.what_a_gift_card_took(frappe.get_doc("Sales Invoice", note["name"])), 40.0)

	def test_a_return_in_two_times(self):
		card = self.gift_card(60)
		sale = self.sold(self.ticket(card))
		self.assertEqual(self.goes_back(sale, CARE_LINE), {"amount": 13.34, "holds": 33.34})

		first = self.returned(sale, CARE_LINE)
		self.assertEqual((self.held(card), self.cash_of(first)), (33.34, -33.33))

		self.assertEqual(self.goes_back(sale, CUT_LINE), {"amount": 26.66, "holds": 60.0})
		second = self.returned(sale, CUT_LINE)
		self.assertEqual((self.held(card), self.cash_of(first, second)), (60.0, -100.0))

	def test_a_return_of_a_part_the_card_paid_all_the_rest_of(self):
		card = self.gift_card(200)
		sale = self.sold(self.ticket(card, by_card=140))

		first = self.returned(sale, CARE_LINE)
		self.assertEqual((self.held(card), self.cash_of(first)), (106.67, 0.0))

		second = self.returned(sale, CUT_LINE)
		self.assertEqual((self.held(card), self.cash_of(first, second)), (200.0, 0.0))

	# An offer made once

	def test_an_offer_made_once_is_known_beside_a_card(self):
		"""The invoice does not name its offer: it is recognised by what it takes off, which the card was added to."""
		once = self._rule(
			"_Test once", coupon_code_based=0, rate_or_discount="Discount Amount", discount_amount=OFFER, one_time_per_customer=1
		)
		for name in frappe.get_all("Pricing Rule", {"apply_on": "Transaction", "disable": 0, "name": ["!=", once]}, pluck="name"):
			frappe.db.set_value("Pricing Rule", name, "disable", 1)
		# The customer of the till, « anybody », is never made such an offer
		like_her = frappe.db.get_value("Customer", self.fx.customer, ["customer_group", "territory"], as_dict=True)
		regular = frappe.get_doc(
			{"doctype": "Customer", "customer_name": "_Test regular", "customer_type": "Individual", **like_her}
		).insert(ignore_permissions=True)
		card = self.gift_card(60)
		alone = self.paid_with(card, off=OFFER, coupon_code=None, posa_coupon_code=None, posa_gift_card_amount_used=0)

		for what, sale in (("alone", alone), ("beside a card", self.ticket(card))):
			with self.subTest(offer=what):
				sale["customer"] = regular.name
				draft = self.as_the_cashier(invoices.update_invoice, data=json.dumps(sale))["name"]
				self.assertEqual(
					json.loads(frappe.db.get_value("Sales Invoice", draft, "pos_applied_one_time_rules") or "[]"), [once]
				)

	# What is read of it

	def receipt(self, name):
		html = next(row["html"] for row in json.loads(FORMAT.read_text(encoding="utf-8")) if row["name"] == "Neopos Receipt")
		text = frappe.utils.strip_html(frappe.render_template(html, {"doc": frappe.get_doc("Sales Invoice", name)}))
		return [" ".join(line.split()) for line in text.splitlines() if line.strip()]

	def after(self, label, said):
		return said[said.index(label + ":") + 1].split()[-1] if label + ":" in said else None

	def test_the_receipt_says_them_on_two_lines(self):
		card = self.gift_card(60)
		sale = self.sold(self.ticket(card))
		said = self.receipt(sale["name"])
		self.assertEqual((self.after("Additional Discount", said), self.after("Gift Card", said)), ("-10.00", "-40.00"))

		# On a return they go the other way: less money back, and the card has its part
		said = self.receipt(self.returned(sale)["name"])
		self.assertEqual((self.after("Additional Discount", said), self.after("Gift Card", said)), ("10.00", "40.00"))

	def test_the_receipt_says_a_card_or_a_discount_alone(self):
		said = self.receipt(self.sold(self.paid_with(self.gift_card(60), off=40))["name"])
		self.assertEqual((self.after("Additional Discount", said), self.after("Gift Card", said)), (None, "-40.00"))

		said = self.receipt(self.sold(self.paid_with(self.coupon()))["name"])
		self.assertEqual((self.after("Additional Discount", said), self.after("Gift Card", said)), ("-15.00", None))

	def test_the_till_reads_the_part_of_the_card_and_not_its_code(self):
		card = self.gift_card(60)
		sale = self.sold(self.ticket(card))

		self.assertEqual(self.as_the_cashier(invoices.get_invoice, invoice_name=sale["name"])["paid_by_gift_card"], 40.0)
		row = self.as_the_cashier(get_tickets, pos_profile=self.till, search=sale["name"])["tickets"][0]
		self.assertEqual((row["discount_amount"], row["paid_by_gift_card"]), (50.0, 40.0))
		self.assertNotIn(card.coupon_code, json.dumps(row, default=str))
		self.assertNotIn(card.name, json.dumps(row, default=str))

	def test_the_reports_count_what_the_house_gave_and_not_the_cards(self):
		"""An offer of 10.00 with a card of 40.00, a card alone, a coupon of 15.00: 25.00 of discounts."""

		def given():
			rows = discounts_of_the_cashiers({"cashier": TILL, "pos_profile": self.till})
			return flt(sum(flt(row.total_discounts) for row in rows), 2)

		before = given()
		sold = [
			self.sold(self.ticket(self.gift_card(60))),
			self.sold(self.paid_with(self.gift_card(60), off=40)),
			self.sold(self.paid_with(self.coupon())),
		]
		self.assertEqual(flt(given() - before, 2), 25.0)

		each = f"SELECT {gift_cards.off_by_the_house_in_sql('si')} FROM `tabSales Invoice` si WHERE si.name = %s"
		self.assertEqual([flt(frappe.db.sql(each, one["name"])[0][0]) for one in sold], [10.0, 0.0, 15.0])
		self.assertIsInstance(sales_vs_shifts_report.fetch_shifts_with_invoices({"pos_profile": self.till}), list)
