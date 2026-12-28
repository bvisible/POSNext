# //// Neoffice — added file (no upstream equivalent).
"""A sale prepared before its payment is collected once (28.12.2026).

The appointment of a salon and the cart of a customer's phone are drafts before anybody pays them, and two tills may hold one. The second till was refused by the document itself, in technical
words and after a card had been charged; when its draft was saved before the first one's payment, it was answered « booked » with the first one's sale, and her customer had paid twice. The
cashiers act here, each at the till; the administrator only lays the decor. The site also says whether the article of a line has a stock: a service has none.
"""

import json
from unittest.mock import patch

import frappe
from frappe.utils import flt

from pos_next.api import invoices, shop_scan
from pos_next.collected_elsewhere import SaleAlreadyCollectedError
from pos_next.restaurant.shared_orders import OrderNoLongerOpenError
from pos_next.tests.shop_scan_paid_case import PaidCase
from pos_next.tests.test_till_writes_need_the_till import CASHIER_ROLE, DESK, TILL, _user

COLLEAGUE = "essais+till-colleague@neoemail.ch"


class TestASaleCollectedAtAnotherTillIsNotCollectedAgain(PaidCase):
	def setUp(self):
		super().setUp()
		_user(COLLEAGUE, [CASHIER_ROLE], "System User")
		profile = frappe.get_doc("POS Profile", self.fx.profile)
		if profile.applicable_for_users and COLLEAGUE not in [
			row.user for row in profile.applicable_for_users
		]:
			profile.append("applicable_for_users", {"user": COLLEAGUE})
			profile.flags.ignore_mandatory = True
			profile.save(ignore_permissions=True)

	# What the till sends

	def the_sale(self, name, amount, qty=2, **more):
		return {
			"doctype": "Sales Invoice",
			"pos_profile": self.fx.profile,
			"posa_pos_opening_shift": self.opening,
			"customer": frappe.db.get_value("Sales Invoice", name, "customer") if name else self.fx.customer,
			"items": [{"item_code": self.fx.item, "qty": qty, "rate": 10, "price_list_rate": 10}],
			"payments": [{"mode_of_payment": self.fx.mode, "amount": amount}],
			"is_pos": 1,
			"update_stock": 1,
			**({"name": name} if name else {}),
			**more,
		}

	def saves(self, sale, user=TILL):
		if user != TILL:
			# A cashier rings up in her own session, never in a colleague's
			sale = {key: value for key, value in sale.items() if key != "posa_pos_opening_shift"}
		return self.as_cashier(invoices.update_invoice, json.dumps(sale), user=user)

	def books(self, name, amount, user=TILL, **data):
		return self.as_cashier(
			invoices.submit_invoice,
			json.dumps({"doctype": "Sales Invoice", "name": name}),
			json.dumps({"payments": [{"mode_of_payment": self.fx.mode, "amount": amount}], **data}),
			user=user,
		)

	def asks(self, name, user=TILL):
		return self.as_cashier(invoices.sale_to_collect, name, self.fx.profile, user=user)

	def collected(self):
		"""A phone's cart the cashier of the till has collected: 20.00."""
		token, _phone = self.a_cart()
		name = self.the_draft(token).name
		self.saves(self.the_sale(name, 20))
		self.books(name, 20)
		self.assertEqual(frappe.db.get_value("Sales Invoice", name, "docstatus"), 1)
		return name

	# The second till

	def test_a_colleague_who_saves_it_again_is_told_who_collected_it(self):
		name = self.collected()

		with self.assertRaises(SaleAlreadyCollectedError) as refused:
			self.saves(self.the_sale(name, 20), user=COLLEAGUE)

		said = str(refused.exception)
		self.assertIn(name, said)
		self.assertIn(frappe.utils.get_fullname(TILL), said)
		self.assertEqual(flt(frappe.db.get_value("Sales Invoice", name, "paid_amount")), 20)

	def test_a_colleague_whose_payment_comes_second_is_not_answered_as_if_it_was_hers(self):
		token, _phone = self.a_cart()
		name = self.the_draft(token).name
		self.saves(self.the_sale(name, 20))
		self.books(name, 20)

		with self.assertRaises(SaleAlreadyCollectedError):
			self.books(name, 20, user=COLLEAGUE)

	def test_the_till_that_lost_the_answer_is_still_told_its_sale_is_booked(self):
		name = self.collected()

		again = self.books(name, 20)

		self.assertEqual((again["name"], again["duplicate_prevented"]), (name, True))

	def test_the_refusal_is_an_answer_not_an_error_of_ours(self):
		name = self.collected()
		with patch.object(frappe, "log_error") as logged, self.assertRaises(SaleAlreadyCollectedError):
			self.saves(self.the_sale(name, 20), user=COLLEAGUE)
		logged.assert_not_called()

	# Asked before the money moves

	def test_the_till_asks_before_it_takes_the_money(self):
		token, _phone = self.a_cart()
		name = self.the_draft(token).name
		self.assertEqual(self.asks(name), {"state": "open", "paid_amount": 0})

		self.the_provider(token)
		self.as_guest(shop_scan.confirm_shop_payment, token)
		self.assertEqual(self.asks(name), {"state": "open", "paid_amount": 20})

		self.saves(self.the_sale(name, 0))
		self.books(name, 0)
		now = self.asks(name, user=COLLEAGUE)
		self.assertEqual(now["state"], "collected")
		self.assertIn(name, now["why"])

	def test_a_sale_that_is_no_more_is_said_so(self):
		now = self.asks("ACC-SINV-NEVER-WAS")
		self.assertEqual(now["state"], "gone")
		self.assertTrue(now["why"])

	def test_neither_a_visitor_nor_somebody_without_a_till_may_ask(self):
		name = self.collected()
		with self.assertRaises(frappe.PermissionError):
			self.as_guest(invoices.sale_to_collect, name, self.fx.profile)
		# An account of the house that has no till and reads no sale
		_user(DESK, ["Blogger"], "System User")
		with self.assertRaises(frappe.PermissionError):
			self.asks(name, user=DESK)

	# A phone's cart sold without the network

	def test_a_phones_cart_sold_without_the_network_is_the_phones_own_sale(self):
		token, _phone = self.a_paid_cart()
		name = self.the_draft(token).name
		before = frappe.db.count("Sales Invoice", {"pos_profile": self.fx.profile})

		answer = self.as_cashier(
			invoices.submit_invoice,
			json.dumps(
				self.the_sale(None, 10, qty=3, pays_order=name, offline_id="pos_offline_e2e-phone-cart")
			),
			json.dumps({}),
		)

		self.assertEqual(answer["name"], name)
		self.assertEqual(frappe.db.count("Sales Invoice", {"pos_profile": self.fx.profile}), before)
		sale = frappe.get_doc("Sales Invoice", name)
		self.assertEqual((sale.docstatus, flt(sale.grand_total), flt(sale.outstanding_amount)), (1, 30, 0))
		self.assertEqual(
			{row.mode_of_payment: flt(row.amount) for row in sale.payments if row.amount},
			{self.web_mode: 20, self.fx.mode: 10},
		)

	def test_a_phones_cart_sold_meanwhile_is_refused_to_the_sale_of_a_cut(self):
		name = self.collected()
		with self.assertRaises(OrderNoLongerOpenError):
			self.as_cashier(
				invoices.submit_invoice,
				json.dumps(
					self.the_sale(None, 20, pays_order=name, offline_id="pos_offline_e2e-phone-cart-2")
				),
				json.dumps({}),
			)

	# The stock of a line

	def test_the_till_is_told_whether_the_article_of_a_line_has_a_stock(self):
		token, _phone = self.a_cart()
		code = self.as_guest(shop_scan.finish_shop_cart, token)["code"]

		frappe.db.set_value("Item", self.fx.item, "is_stock_item", 0)
		line = self.as_cashier(shop_scan.open_shop_cart, code, self.fx.profile)["items"][0]
		self.assertEqual(line["is_stock_item"], 0)
		self.assertNotIn("actual_qty", line)

		frappe.db.set_value("Item", self.fx.item, "is_stock_item", 1)
		frappe.get_doc(
			{"doctype": "Bin", "item_code": self.fx.item, "warehouse": self.warehouse, "actual_qty": 7}
		).insert(ignore_permissions=True, ignore_if_duplicate=True)
		frappe.db.set_value("Bin", {"item_code": self.fx.item, "warehouse": self.warehouse}, "actual_qty", 7)
		line = self.as_cashier(shop_scan.open_shop_cart, code, self.fx.profile)["items"][0]
		self.assertEqual((line["is_stock_item"], line["actual_qty"]), (1, 7))
