# //// Neoffice — added file (no upstream equivalent).
"""« Max Discount Percentage Allowed » of a till holds the discount a cashier types on a line (product owner, 27.12.2026).

It held a price lowered by hand and the discount on the whole sale; 50 % typed on a line went through a till limited to 10 %. The screen refuses it in the window of
the line (utils/manualDiscount.js) and the server refuses it here, with the words of upstream's `_manual_discount_problem`. 0 is no limit, as ever.

What the limit is not about, each with its own test: a discount nobody typed (an offer, a coupon, an offered line, a package, the shop's share), a return, a sale taken
without the network and already paid, an order that held the discount before the limit was set, and the discount of the whole sale.

The suite builds its own restaurant, till, menu and orders and rolls everything back. Whoever sells is the cashier of the till (neoffice-maintenance#2125).
"""

import json

import frappe
from frappe.tests.roles import as_role
from frappe.utils import flt, nowdate

from pos_next import line_discount_limit
from pos_next.api import invoices
from pos_next.restaurant import settlement
from pos_next.tests.test_a_table_is_paid_without_the_network import SoldInACut
from pos_next.tests.test_till_writes_need_the_till import TILL, _sale

LIST_PRICE = 10
KEPT = "Unexplained discount"


class LimitedTill(SoldInACut):
	def limit(self, percentage, **settings):
		frappe.db.set_value(
			"POS Settings",
			{"pos_profile": self.fx.profile},
			{"max_discount_allowed": percentage, **settings},
		)

	def typed(self, percentage, item=None, **more):
		"""A line with the discount the cashier typed on it, as the payment sends it: at its discounted price."""
		return self.line(
			item or self.soup,
			**{
				"rate": flt(LIST_PRICE * (1 - percentage / 100), 2),
				"discount_percentage": percentage,
				"discount_amount": flt(LIST_PRICE * percentage / 100, 2),
				"discount_source": "manual_discount",
				**more,
			},
		)

	def validated(self, percentage, item=None, **more):
		"""The same line as « Validate » sends it: at its list price, the percentage beside."""
		return self.typed(percentage, item, **{"rate": LIST_PRICE, **more})

	def at_the_counter(self, *lines, **changes):
		"""The draft of a sale of the counter: no table."""
		return self.save(list(lines), restaurant_table=None, **changes)

	def refused(self, *lines, **changes):
		with self.assertRaises(frappe.ValidationError) as refusal:
			self.at_the_counter(*lines, **changes)
		return str(refusal.exception)

	def rates(self, order):
		return frappe.get_all("Sales Invoice Item", filters={"parent": order}, pluck="rate", order_by="idx asc")

	def kept_notes(self):
		return frappe.db.count("Error Log", {"method": KEPT})


class TestTheDiscountOfALine(LimitedTill):
	def test_up_to_the_limit_it_is_taken(self):
		self.limit(10)

		self.assertEqual(self.rates(self.at_the_counter(self.typed(10))), [9])
		self.assertEqual(self.rates(self.save([self.validated(10)])), [9])

	def test_beyond_the_limit_it_is_refused(self):
		self.limit(10)

		for percentage in (11, 50, 100):
			with self.subTest(percentage=percentage):
				self.refused(self.typed(percentage))
			with self.subTest(percentage=percentage, way="Validate"), self.assertRaises(frappe.ValidationError):
				self.save([self.validated(percentage)])

	def test_the_refusal_says_which_line_from_what_to_what_and_the_limit(self):
		self.limit(10)

		said = self.refused(self.line(self.cola), self.typed(50))

		for word in ("2", self.soup, "10.00", "5.00", "50", "10"):
			self.assertIn(word, said)

	def test_an_amount_typed_is_measured_as_the_percentage_it_makes(self):
		self.limit(10)
		one_off = {"rate": 9, "discount_percentage": 10, "discount_amount": 1}
		more_off = {"rate": 8.8, "discount_percentage": 12, "discount_amount": 1.2}

		self.assertEqual(self.rates(self.at_the_counter(self.typed(0, **one_off))), [9])
		self.refused(self.typed(0, **more_off))

	def test_the_limit_typed_exactly_and_rounded_to_the_cent_is_the_limit(self):
		"""50 % of 20.01 is 10.00: 50.02 % once rounded, and nothing the cashier did."""
		self.limit(50)

		order = self.at_the_counter(
			self.line(self.soup, rate=10, price_list_rate=20.01, discount_percentage=50, discount_source="manual_discount")
		)

		self.assertEqual(self.rates(order), [10])

	def test_with_no_limit_everything_is_taken_as_ever(self):
		self.limit(0)

		self.assertEqual(self.rates(self.at_the_counter(self.typed(50))), [5])
		self.assertEqual(self.rates(self.save([self.validated(100)])), [0])

	def test_a_till_that_does_not_say_who_gave_it_is_held_too(self):
		"""A page opened before the update, or a client that is not the till."""
		self.limit(10)
		line = self.typed(50)
		del line["discount_source"]

		self.refused(line)

	def test_a_price_lowered_by_hand_and_a_discount_are_measured_together(self):
		self.limit(15, allow_user_to_edit_rate=1)
		lowered = {"is_rate_manually_edited": 1, "original_rate": LIST_PRICE}

		# 10.00 to 9.00 by hand, then 10 % off: 19 % off the list price
		self.refused(self.typed(10, rate=8.1, **lowered))
		self.assertEqual(self.rates(self.at_the_counter(self.line(self.soup, rate=9, **lowered))), [9])
		self.refused(self.line(self.soup, rate=8, **lowered))

	def test_the_discount_of_the_whole_sale_is_not_this_check(self):
		self.limit(10)

		order = self.at_the_counter(self.typed(10), discount_amount=4, apply_discount_on="Grand Total")

		self.assertEqual(frappe.db.get_value("Sales Invoice", order, "discount_amount"), 4)


class TestADiscountNobodyTyped(LimitedTill):
	def test_the_marks_of_what_gave_it_are_enough(self):
		self.limit(10)

		for given in (
			{"pricing_rules": "_Test Rule Of A Happy Hour"},
			{"posnext_coupon_code": "_TEST-COUPON"},
			{"posa_is_offered": 1, "rate": 0, "discount_percentage": 100},
			{"custom_code_discount": 5, "discount_percentage": 0},
			{"discount_source": "friends_and_family"},
			# held at what was announced when she booked (POS/src/utils/announcedPrice.js)
			{"discount_source": "announced_price"},
		):
			with self.subTest(given=given):
				self.at_the_counter(self.typed(50, **{"discount_source": "", **given}))

	def test_a_session_of_a_package_is_no_discount(self):
		"""Asked of the check alone: the draft would want a package that exists."""
		line = frappe._dict(self.typed(100, discount_source=""))

		self.assertFalse(line_discount_limit.is_given_by_the_house(line))
		self.assertTrue(line_discount_limit.is_given_by_the_house(frappe._dict(line, customer_package="_Test Package")))

	def test_a_free_line_is_no_discount(self):
		self.limit(10)

		# As the till sends it: no list price either
		order = self.at_the_counter(self.line(self.cola), self.line(self.soup, rate=0, price_list_rate=0, is_free_item=1))

		self.assertEqual(self.rates(order), [10, 0])

	def test_an_offer_of_the_house_goes_beyond_the_limit(self):
		"""The offer as the till asks for it (`apply_offers`) and pays it: 50 % on the soup, at a till limited to 10 %."""
		self.limit(10)
		company = frappe.db.get_value("POS Profile", self.fx.profile, "company")
		rule = frappe.get_doc(
			{
				"doctype": "Pricing Rule",
				"title": "_Test Happy Hour Beyond The Limit",
				"apply_on": "Item Code",
				"items": [{"item_code": self.soup}],
				"price_or_product_discount": "Price",
				"rate_or_discount": "Discount Percentage",
				"discount_percentage": 50,
				"selling": 1,
				"company": company,
				"currency": frappe.get_cached_value("Company", company, "default_currency"),
				"valid_from": nowdate(),
			}
		).insert(ignore_permissions=True)

		with as_role("cashier", email=TILL):
			answer = invoices.apply_offers(json.dumps(_sale(self.fx, items=[self.line(self.soup)])))
		(priced,) = [row for row in answer["items"] if row["item_code"] == self.soup]
		self.assertEqual(flt(priced["discount_percentage"]), 50)
		names = priced["pricing_rules"]
		names = names if isinstance(names, str) else ",".join(names)
		self.assertIn(rule.name, names)

		order = self.at_the_counter(self.typed(50, discount_source="", pricing_rules=names))

		self.assertEqual(self.rates(order), [5])

	def test_a_price_of_her_own_is_her_list_price(self):
		"""What the till shows as the price of the line for this customer is what a discount is measured from."""
		self.limit(10)
		hers = {"price_list_rate": 6}

		self.assertEqual(self.rates(self.at_the_counter(self.line(self.soup, rate=6, **hers))), [6])
		self.refused(self.line(self.soup, rate=3, discount_percentage=50, discount_source="manual_discount", **hers))


class TestWhatWasAlreadySold(LimitedTill):
	def paid(self, order, *lines):
		with as_role("cashier", email=TILL):
			sale = _sale(
				self.fx, name=order, items=list(lines), payments=[{"mode_of_payment": self.fx.mode, "amount": 100}]
			)
			invoices.update_invoice(json.dumps(sale))
			return invoices.submit_invoice(invoice=json.dumps(sale), data="{}")["name"]

	def test_a_return_takes_the_discount_of_its_sale_back(self):
		self.limit(0)
		sold = frappe.get_doc("Sales Invoice", self.paid(self.at_the_counter(self.typed(50)), self.typed(50)))
		self.limit(10)

		returned = _sale(
			self.fx,
			customer=sold.customer,
			is_return=1,
			return_against=sold.name,
			items=[self.typed(50, qty=-1, sales_invoice_item=sold.items[0].name)],
			payments=[{"mode_of_payment": self.fx.mode, "amount": -flt(sold.rounded_total or sold.grand_total)}],
		)
		with as_role("cashier", email=TILL):
			credit = invoices.submit_invoice(invoice=json.dumps(returned), data="{}")["name"]

		self.assertEqual(self.rates(credit), [5])
		self.assertEqual(frappe.db.get_value("Sales Invoice", credit, "grand_total"), -sold.grand_total)

	def test_a_sale_taken_without_the_network_is_booked_as_it_was_paid_and_said(self):
		self.limit(10)
		before = self.kept_notes()

		booked = self.sync(self.sale_of({"items": [self.typed(50)]}))["name"]

		self.assertEqual(frappe.db.get_value("Sales Invoice", booked, "docstatus"), 1)
		self.assertEqual(self.rates(booked), [5])
		self.assertEqual(self.kept_notes(), before + 1, "the manager can find it")

	def test_a_table_that_held_the_discount_before_the_limit_is_still_paid(self):
		self.limit(0)
		order = self.save([self.validated(50)])
		self.limit(10)

		# Read again and validated with a dish more, then paid
		self.save([self.typed(50, discount_source=""), self.line(self.penne)], name=order)
		self.assertEqual(self.rates(order), [5, 10])
		paid = self.paid(order, self.typed(50), self.line(self.penne))

		self.assertEqual(paid, order)
		self.assertEqual(self.rates(paid), [5, 10])

	def test_an_order_the_server_settles_by_itself_keeps_its_discount(self):
		"""An open order settled from the list, or put on a room: the server sends the order as it is stored, which says nothing of who gave its discount."""
		self.limit(0)
		order = self.save([self.validated(50)])
		self.limit(10)
		before = self.kept_notes()

		stored = frappe.get_doc("Sales Invoice", order)
		payload = settlement._sale_payload(stored, self.fx.profile, stored.get("posa_pos_opening_shift"))
		with as_role("cashier", email=TILL):
			saved = invoices.update_invoice(json.dumps(payload, default=str))["name"]

		self.assertEqual(saved, order)
		self.assertEqual(self.rates(order), [5])
		self.assertEqual(self.kept_notes(), before, "nothing new to look up")

	def test_that_table_gets_no_discount_more(self):
		self.limit(0)
		order = self.save([self.validated(50)])
		self.limit(10)

		for lines in ([self.typed(60)], [self.typed(50), self.typed(50, self.penne)]):
			with self.subTest(lines=lines), self.assertRaises(frappe.ValidationError):
				self.save(lines, name=order)

	def test_what_the_till_kept_of_an_ended_offer_is_booked_and_said(self):
		"""A sale of the queue taken up again to be corrected: its line comes back at the price of an offer that has ended, which no cashier typed."""
		self.limit(10)
		before = self.kept_notes()

		order = self.at_the_counter(self.typed(50, discount_source=""))

		self.assertEqual(self.rates(order), [5])
		self.assertEqual(self.kept_notes(), before + 1)
