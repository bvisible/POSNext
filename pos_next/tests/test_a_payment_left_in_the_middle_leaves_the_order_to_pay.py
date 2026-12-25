# //// Neoffice — added file (no upstream equivalent).
"""A payment that is not booked leaves the order of the table to pay (NeoResto, 25.12.2026).

The till pays in two steps: the draft is saved with its payment (`update_invoice`), then booked by its name (`submit_invoice`). The order of a table IS that draft, and it outlives a payment that
fails: refused by the site, or left between the two steps by the network, its money stayed on it. Opened again, the table said « already paid », its Pay button was off, and the order could be
neither cancelled nor settled when the service closes; paid again by another mode, the sale held both.

The till now says the payment again with the booking, and the money goes on the order in the one transaction that books it. The money a card terminal has already taken is the exception: it is on
the order from the first step, so that nobody asks for it twice.

The suite builds its own restaurant, till, menu and orders and rolls everything back. Whoever acts is the waiter of the till (neoffice-maintenance#2125).
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role
from frappe.utils import flt

from pos_next.api import invoices
from pos_next.api import restaurant as restaurant_api
from pos_next.restaurant import settlement
from pos_next.tests.test_a_table_is_paid_without_the_network import SoldInACut
from pos_next.tests.test_settling_the_open_orders_of_a_closing_service import SettleCase
from pos_next.tests.test_the_notes_of_a_table import TENDERED
from pos_next.tests.test_till_writes_need_the_till import TILL

CARD = "_Test LM Card"


class ARequestTheSiteRefuses:
	def refused(self, act):
		"""What a request the site refuses leaves behind: everything it wrote since its last commit is taken back at its end (frappe/app.py). The suite commits nothing: a commit is a mark here."""

		def mark(*_args, **_kwargs):
			frappe.db.savepoint("the_last_commit")

		mark()
		with patch.object(frappe.db, "commit", side_effect=mark):
			with self.assertRaises(frappe.ValidationError) as refusal:
				act()
		frappe.db.rollback(save_point="the_last_commit")
		return str(refusal.exception)


class APaymentInTwoSteps(ARequestTheSiteRefuses, SoldInACut):
	def setUp(self):
		super().setUp()
		self.order = self.validate(self.a_new_party(self.soup))["name"]

	def owed(self, order=None):
		total = frappe.db.get_value("Sales Invoice", order or self.order, ["rounded_total", "grand_total"], as_dict=True)
		return flt(total.rounded_total) or flt(total.grand_total)

	def in_cash(self, amount=TENDERED):
		return [{"mode_of_payment": self.fx.mode, "amount": amount, "type": "Cash"}]

	def by_card(self, amount):
		if not frappe.db.exists("Mode of Payment", CARD):
			accounts = frappe.get_all(
				"Mode of Payment Account", filters={"parent": self.fx.mode}, fields=["company", "default_account"], order_by="idx asc"
			)
			frappe.get_doc(
				{"doctype": "Mode of Payment", "mode_of_payment": CARD, "type": "Bank", "enabled": 1, "accounts": accounts}
			).insert(ignore_permissions=True)
		return [{"mode_of_payment": CARD, "amount": amount, "type": "Bank"}]

	def the_draft_step(self, payments, charged=False):
		"""The first step of the till: the cart it pays, and the word that the money comes with the booking unless a terminal has taken it already."""
		payload = self.payment_of(self.cart(), payments=payments, **({} if charged else {"payments_at_the_booking": 1}))
		if charged:
			payload["read_order"] = {**payload["read_order"], "charged": 1}
		with as_role("cashier", email=TILL):
			return invoices.update_invoice(json.dumps(payload))

	def the_booking(self, draft, payments):
		"""The second step: the draft by its name, and the money."""
		paid = {"doctype": "Sales Invoice", "name": draft["name"], "restaurant_table": self.table_a}
		with as_role("cashier", email=TILL):
			return invoices.submit_invoice(
				invoice=json.dumps(paid), data=json.dumps({"payments": payments, "draft_total": draft["grand_total"]})
			)

	def money_of(self, order=None):
		return [
			(row.mode_of_payment, flt(row.amount))
			for row in frappe.get_doc("Sales Invoice", order or self.order).payments
			if flt(row.amount)
		]


class TestThePaymentOfATable(APaymentInTwoSteps):
	def test_it_is_booked_with_its_money(self):
		draft = self.the_draft_step(self.in_cash())

		sold = self.the_booking(draft, self.in_cash())

		self.assertEqual((sold["name"], self.status_of(self.order)), (self.order, 1))
		self.assertEqual(self.money_of(), [(self.fx.mode, TENDERED)])
		self.assertEqual(flt(sold["outstanding_amount"]), 0)
		self.assertEqual(flt(sold["change_amount"]), TENDERED - self.owed())

	def test_left_after_its_first_step_the_table_is_to_be_paid(self):
		self.the_draft_step(self.in_cash())

		self.assertEqual(self.opened()["paid_amount"], 0)

	def test_and_its_order_may_be_cancelled(self):
		self.the_draft_step(self.in_cash())

		with as_role("cashier", email=TILL):
			restaurant_api.cancel_table_order(self.order)

		self.assertEqual(self.open_drafts(), [])

	def test_refused_by_the_site_the_table_is_to_be_paid(self):
		"""Less than the bill, at a till that gives no credit."""
		draft = self.the_draft_step(self.in_cash(1))

		self.refused(lambda: self.the_booking(draft, self.in_cash(1)))

		self.assertEqual((self.status_of(self.order), self.opened()["paid_amount"]), (0, 0))

	def test_paid_again_by_another_mode_the_sale_holds_that_one_alone(self):
		draft = self.the_draft_step(self.in_cash(1))
		self.refused(lambda: self.the_booking(draft, self.in_cash(1)))
		card = self.by_card(self.owed())

		self.the_booking(self.the_draft_step(card), card)

		self.assertEqual((self.status_of(self.order), self.money_of()), (1, [(CARD, self.owed())]))

	def test_the_second_step_sent_again_alone_books_it(self):
		"""The same Pay pressed again after a refusal: the till remembers its draft and sends the booking only."""
		draft = self.the_draft_step(self.in_cash())
		with patch.object(invoices, "_require_a_paid_sale", side_effect=frappe.ValidationError("refused")):
			self.refused(lambda: self.the_booking(draft, self.in_cash()))

		self.the_booking(draft, self.in_cash())

		self.assertEqual((self.status_of(self.order), self.money_of()), (1, [(self.fx.mode, TENDERED)]))

	def test_a_party_that_pays_with_its_first_order_leaves_it_to_pay(self):
		with as_role("cashier", email=TILL):
			restaurant_api.cancel_table_order(self.order)
		payload = self.payment_of(self.a_new_party(self.soup), payments=self.in_cash(1), payments_at_the_booking=1)
		with as_role("cashier", email=TILL):
			draft = invoices.update_invoice(json.dumps(payload))

		self.refused(lambda: self.the_booking(draft, self.in_cash(1)))

		self.assertEqual(self.open_drafts(), [draft["name"]])
		self.assertEqual(self.opened()["paid_amount"], 0)

	def test_what_a_terminal_has_taken_is_on_the_order_from_the_first_step(self):
		card = self.by_card(self.owed())

		self.the_draft_step(card, charged=True)

		self.assertEqual(self.opened()["paid_amount"], self.owed())

	def test_and_it_is_booked_once(self):
		card = self.by_card(self.owed())
		draft = self.the_draft_step(card, charged=True)

		self.the_booking(draft, card)

		self.assertEqual((self.status_of(self.order), self.money_of()), (1, [(CARD, self.owed())]))

	def test_what_a_guest_paid_on_the_phone_stays_beside_what_the_till_takes(self):
		order = frappe.get_doc("Sales Invoice", self.order)
		order.append("payments", {**self.by_card(4)[0], "reference_no": "tr_of_a_guest"})
		order.flags.ignore_permissions = True
		order.save()
		rest = self.in_cash(self.owed() - 4)

		draft = self.the_draft_step(rest)
		self.assertEqual(self.opened()["paid_amount"], 4)
		self.the_booking(draft, rest)

		self.assertCountEqual(self.money_of(), [(CARD, 4), (self.fx.mode, self.owed() - 4)])

	def test_a_payment_that_is_no_list_of_payments_is_refused(self):
		draft = self.the_draft_step(self.in_cash())

		for said in ("all of it", {"mode_of_payment": self.fx.mode, "amount": TENDERED}, [TENDERED]):
			with self.subTest(said=said):
				self.refused(lambda said=said: self.the_booking(draft, said))
		self.assertEqual(self.opened()["paid_amount"], 0)


class TestABillThatIsPaidAlready(APaymentInTwoSteps):
	"""The till's Pay button was greyed on it, and an order that holds money can be neither cancelled nor settled when the service closes: it had no way out."""

	def test_the_one_a_terminal_took_and_the_site_refused_to_book_is_finished_with_nothing_more_to_collect(self):
		self.the_draft_step(self.by_card(self.owed()), charged=True)

		self.the_booking(self.the_draft_step([]), [])

		self.assertEqual((self.status_of(self.order), self.money_of()), (1, [(CARD, self.owed())]))

	def paid_beyond_the_bill(self):
		"""Its guests paid 15 from a phone, and a dish they had paid was taken off since: the bill is 10."""
		order = frappe.get_doc("Sales Invoice", self.order)
		order.append("payments", {**self.by_card(15)[0], "reference_no": "tr_of_a_guest"})
		order.flags.ignore_permissions = True
		order.save()
		return self.the_draft_step([])

	def test_the_one_a_dish_taken_off_brought_down_is_finished_as_it_is(self):
		self.the_booking(self.paid_beyond_the_bill(), [])

		self.assertEqual((self.status_of(self.order), self.money_of()), (1, [(CARD, 15)]))

	def test_what_the_till_gives_back_of_it_leaves_its_drawer(self):
		"""ERPNext books a change only on a sale that has a cash payment: with none, the difference stayed as a credit of the customer and the drawer was short of it at the closing."""
		sold = self.the_booking(self.paid_beyond_the_bill(), [])

		self.assertEqual((flt(sold["change_amount"]), flt(sold["outstanding_amount"])), (15 - self.owed(), 0))

	def test_nothing_is_given_back_of_one_paid_to_the_centime(self):
		self.the_draft_step(self.by_card(self.owed()), charged=True)

		self.the_booking(self.the_draft_step([]), [])

		self.assertEqual([row.mode_of_payment for row in frappe.get_doc("Sales Invoice", self.order).payments], [CARD])


class TestASaleOfACutTheSiteRefuses(APaymentInTwoSteps):
	def test_its_order_is_still_to_be_paid(self):
		"""Its draft is committed for the kitchen before the sale is booked."""
		sale = self.sale_of(self.cart(), self.order)
		with patch.object(invoices, "_require_a_paid_sale", side_effect=frappe.ValidationError("refused")):
			self.refused(lambda: self.sync(sale))

		self.assertEqual((self.status_of(self.order), self.opened()["paid_amount"]), (0, 0))

	def test_and_the_device_that_sends_it_again_has_it_booked_with_its_money(self):
		sale = self.sale_of(self.cart(), self.order)
		with patch.object(invoices, "_require_a_paid_sale", side_effect=frappe.ValidationError("refused")):
			self.refused(lambda: self.sync(sale))

		self.sync(sale)

		self.assertEqual((self.status_of(self.order), self.money_of()), (1, [(self.fx.mode, TENDERED)]))


class TestAnOrderTheClosingCouldNotSettle(ARequestTheSiteRefuses, SettleCase):
	def test_it_is_still_to_be_settled(self):
		order = self.clean_order()
		with patch.object(invoices, "_require_a_paid_sale", side_effect=frappe.ValidationError("refused")):
			self.refused(lambda: self.settle(order, settlement.CASHED))

		self.assertEqual((self.docstatus(order), flt(frappe.db.get_value("Sales Invoice", order, "paid_amount"))), (0, 0))
		self.settle(order, settlement.CASHED)
		self.assertEqual(self.docstatus(order), 1)
