# //// Neoffice — added file (no upstream equivalent).
"""« 10 % off the whole sale » counts too where an order is paid without being opened at the till (26.12.2026, neoffice-maintenance#4306).

What the house takes off the whole sale is worked out by the cart of the till, each time it opens a table; the order that is kept does not say it. A guest who paid on his phone, a
takeaway order paid on the web and an order settled at the closing of the service were charged without it: 61.30 where the till takes 51.57 for the same table.

They now ask the till's own calculation when the money is asked for. The guest acts as `Guest`, the orders of a closing service are settled by the cashier of the till; the test
administrator lays the table and the offers. The suite rolls back.
"""

import frappe
from frappe.utils import flt, nowdate

from pos_next.api import guest_ordering
from pos_next.tests.test_a_guest_payment_is_booked_by_the_provider import PaymentCase
from pos_next.tests.test_a_guest_pays_what_the_till_takes_rounded import RoundingCase
from pos_next.tests.test_a_takeaway_order_goes_to_the_end import TakeawayCase
from pos_next.tests.test_settling_the_open_orders_of_a_closing_service import SettleCase


class WholeSaleCase:
	"""The house takes 10 % off the whole sale, and has no other offer."""

	def setUp(self):
		super().setUp()
		frappe.db.sql("update `tabPricing Rule` set disable = 1 where selling = 1")
		self.sale = self.an_offer(apply_on="Transaction")

	def an_offer(self, percentage=10, **fields):
		company = frappe.db.get_value("POS Profile", self.fx.profile, "company")
		return frappe.get_doc(
			{
				"doctype": "Pricing Rule",
				"title": "_Test Whole Sale Offer",
				"price_or_product_discount": "Price",
				"rate_or_discount": "Discount Percentage",
				"discount_percentage": percentage,
				"selling": 1,
				"company": company,
				"currency": frappe.get_cached_value("Company", company, "default_currency"),
				"valid_from": nowdate(),
				**fields,
			}
		).insert(ignore_permissions=True)

	def booked(self, invoice):
		sale = frappe.get_doc("Sales Invoice", invoice)
		return sale.docstatus, flt(sale.discount_amount), flt(sale.grand_total), flt(sale.outstanding_amount)


class TestAGuestPaysItOnHisPhone(WholeSaleCase, RoundingCase, PaymentCase):
	"""A cola and a soup, 5.00 each on the card."""

	def says(self):
		"""What the page says: what is taken off the order, what it costs, and what the phone pays."""
		page = self.as_guest(guest_ordering.get_order_status, self.token.token)
		return tuple(flt(page.get(key)) for key in ("discount_amount", "grand_total", "amount_due"))

	def test_the_page_says_what_is_taken_off_and_what_there_is_to_pay(self):
		self.assertEqual(self.says(), (1, 9, 9))

	def test_the_phone_pays_that_and_cannot_pay_more(self):
		self.assertEqual(self.ask_the_provider(self.token.token, 9), 900)
		with self.assertRaisesRegex(frappe.ValidationError, "more than the order still owes"):
			self.ask_the_provider(self.token.token, 10)

	def test_the_order_paid_so_is_booked_with_the_offer_and_owes_nothing(self):
		self.the_provider(9)

		self.assertTrue(self.confirm(9)["submitted"])

		self.assertEqual(self.booked(self.invoice), (1, 1, 9, 0))

	def test_it_is_taken_off_what_the_lines_cost_with_their_own_offers(self):
		self.an_offer(apply_on="Item Code", items=[{"item_code": self.cola}])

		self.assertEqual(self.says(), (0.95, 8.55, 8.55))

	def test_a_discount_of_her_own_and_the_houses_are_never_added_up(self):
		self.an_offer(
			20,
			apply_on="Item Code",
			items=[{"item_code": self.cola}],
			applicable_for="Customer",
			customer=frappe.db.get_value("Sales Invoice", self.invoice, "customer"),
		)

		# Hers on the cola, 4.00; the house's on the soup alone, 4.50
		self.assertEqual(self.says(), (0.5, 8.5, 8.5))

	def test_the_lines_of_the_page_add_up_to_its_total(self):
		cola = frappe.db.get_value("Sales Invoice Item", {"parent": self.invoice, "item_code": self.cola}, "name")
		frappe.db.set_value("Sales Invoice Item", cola, {"rate": 4.25, "price_list_rate": 4.25, "amount": 4.25})

		page = self.as_guest(guest_ordering.get_order_status, self.token.token)

		# 10 % of 9.25 is 0.925: half a centime
		self.assertAlmostEqual(sum(line["amount"] for line in page["items"]), 9.25)
		self.assertAlmostEqual(page["grand_total"] + page["discount_amount"], 9.25)

	def test_a_tip_is_not_lowered(self):
		self.the_provider(7, tip=2)
		self.confirm(7, 2)
		self.assertEqual(self.says(), (1, 9, 9))
		self.assertEqual(self.ask_the_provider(self.token.token, 4), 400)

		self.the_provider(4)
		self.assertTrue(self.confirm(4)["submitted"])
		self.assertEqual(self.booked(self.invoice), (1, 1, 11, 0))

	def test_an_amount_never_takes_more_than_the_order_costs(self):
		self.sale.db_set("disable", 1)
		self.an_offer(0, apply_on="Transaction", rate_or_discount="Discount Amount", discount_amount=40)

		self.assertEqual(self.says(), (10, 0, 0))

	def test_a_discount_the_till_gave_on_the_order_counts_where_the_house_takes_nothing(self):
		frappe.db.set_value(
			"Sales Invoice", self.invoice, {"discount_amount": 2, "apply_discount_on": "Grand Total"}
		)
		# As at the till: the house's takes its place, and it is back when the house takes nothing
		self.assertEqual(self.says(), (1, 9, 9))

		self.sale.db_set("disable", 1)
		self.assertEqual(self.says(), (2, 8, 8))


class TestATakeawayOrderIsPaidWithIt(WholeSaleCase, RoundingCase, TakeawayCase):
	def test_the_whole_order_is_asked_and_booked_with_the_offer(self):
		self.register("essais+tests-whole-sale-offer@neoemail.ch")
		invoice = self.order((self.cola, 1), (self.soup, 1))["invoice"]

		self.assertEqual(self.ask_the_provider(self.token.token, 1), 900)
		self.the_provider_confirms(invoice, minor=900)

		self.assertEqual(self.confirm(9)["status"], "success")
		self.assertEqual(self.booked(invoice), (1, 1, 9, 0))


class TestAnOrderIsSettledWithItAtTheClosing(WholeSaleCase, SettleCase):
	"""A soup, 10.00 at the till, and whatever tax the site puts on top."""

	def an_order_served(self):
		"""The order, and what the till takes for it."""
		order = self.clean_order(served=True)
		return order, flt(frappe.db.get_value("Sales Invoice", order, "grand_total") - 1, 2)

	def test_cashed_late_it_costs_what_the_till_would_have_taken(self):
		order, owed = self.an_order_served()

		answer = self.settle(order, "cashed")

		self.assertEqual(self.booked(answer["invoice"]), (1, 1, owed, 0))
		self.assertEqual(flt(self.journal_of(order).total), owed)

	def test_put_on_a_tab_the_customer_owes_that(self):
		order, owed = self.an_order_served()

		answer = self.settle(order, "tab", customer=self.a_customer())

		self.assertEqual(self.booked(answer["invoice"])[:3], (1, 1, owed))

	def test_offered_it_costs_nothing(self):
		order, _owed = self.an_order_served()

		answer = self.settle(order, "offered", reason="The kitchen was late")

		self.assertEqual(self.booked(answer["invoice"]), (1, 0, 0, 0))

	def test_an_offer_on_a_dish_that_no_till_priced_yet_counts_too(self):
		"""An order a guest made himself, that nobody opened at the till before the closing."""
		self.sale.db_set("disable", 1)
		self.an_offer(apply_on="Item Code", items=[{"item_code": self.soup}])
		order, owed = self.an_order_served()

		answer = self.settle(order, "cashed")

		self.assertEqual(self.booked(answer["invoice"]), (1, 0, owed, 0))

	def test_the_list_of_the_closing_says_what_will_be_cashed_and_writes_nothing(self):
		order, owed = self.an_order_served()
		kept = frappe.db.get_value("Sales Invoice", order, ["grand_total", "discount_amount", "modified"])

		self.assertEqual(flt(self.row_of(order)["grand_total"]), owed)

		self.assertEqual(
			frappe.db.get_value("Sales Invoice", order, ["grand_total", "discount_amount", "modified"]), kept
		)
