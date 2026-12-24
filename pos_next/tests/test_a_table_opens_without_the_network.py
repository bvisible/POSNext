# //// Neoffice — added file (no upstream equivalent).
"""A table opens without the network: the till has kept its order (NeoResto, 24.12.2026).

After each reading of its floor a till asks for the open orders that changed since it last asked, and keeps them on its device. The suite pins that answer: each order
exactly as the table opens (`open_table`), only what changed, the orders paid or cancelled no longer named, nobody else's restaurant, a long list in several answers.

The suite builds its own restaurant, till, menu and orders and rolls everything back. Whoever acts is the waiter of the till (neoffice-maintenance#2125).
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role

from pos_next.api import restaurant as restaurant_api
from pos_next.restaurant import orders_for_a_cut
from pos_next.tests.test_a_tables_order_has_several_hands import SeveralHandsCase
from pos_next.tests.test_till_writes_need_the_till import TILL, _user

# Somebody of the house, with a desk account and no role of the till
OFFICE_ONLY = "essais+tests-office-only@neoemail.ch"


class TestATableOpensWithoutTheNetwork(SeveralHandsCase):
	def kept(self, known=None):
		with as_role("cashier", email=TILL):
			return restaurant_api.get_orders_for_a_cut(self.fx.profile, known=known)

	def test_each_order_comes_as_the_table_opens(self):
		order = self.save([self.line(self.soup, "Pending"), self.line(self.cola, qty=2)], restaurant_covers=3)

		answer = self.kept()

		self.assertEqual(list(answer["open"]), [order])
		self.assertEqual(answer["orders"][order]["table"], self.table_a)
		self.assertEqual(
			frappe.as_json(answer["orders"][order]["answer"]), frappe.as_json(self.opened()), "one path opens a table"
		)
		self.assertFalse(answer["more"])

	def test_only_what_changed_is_answered_again(self):
		first = self.save([self.line(self.soup, "Pending")])
		second = self.save([self.line(self.penne)], restaurant_table=self.table_a2)
		known = self.kept()["open"]

		self.assertEqual(self.kept(known)["orders"], {})
		self.assertEqual(self.kept(json.dumps(known))["orders"], {}, "as a text too")

		cart = self.cart(table=self.table_a2)
		cart["items"].append(self.new_line(self.cola))
		self.validate(cart, restaurant_table=self.table_a2)
		again = self.kept(known)

		self.assertEqual(list(again["orders"]), [second])
		self.assertEqual(set(again["open"]), {first, second})
		self.assertEqual(self.kept(again["open"])["orders"], {})

	def test_a_dish_that_moves_in_the_kitchen_is_answered_again(self):
		order = self.save([self.line(self.soup, "Pending")])
		known = self.kept()["open"]
		# The kitchen marks a dish without touching the order's own date
		frappe.db.set_value("Sales Invoice Item", self.rows_of(order)[0].name, "kds_status", "Ready", update_modified=False)

		again = self.kept(known)

		self.assertEqual(again["orders"][order]["answer"]["items"][0]["kds_status"], "Ready")

	def test_an_order_paid_or_cancelled_is_no_longer_named(self):
		order = self.save([self.line(self.soup)])
		known = self.kept()["open"]
		self.pay_the_cart(self.cart())

		self.assertEqual(self.kept(known), {"open": {}, "orders": {}, "more": False})
		self.assertIn(order, known)

	def test_each_group_of_a_table_and_the_list_of_its_groups(self):
		first = self.save([self.line(self.soup)])
		known = self.kept()["open"]
		second = self.save([self.line(self.cola)], restaurant_note=2)

		again = self.kept(known)

		self.assertEqual(set(again["orders"]), {first, second}, "the first group names the second one now")
		self.assertEqual([note["name"] for note in again["orders"][first]["answer"]["notes"]], [first, second])
		self.assertEqual(again["orders"][second]["answer"]["note"], 2)

	def test_the_orders_of_another_restaurant_are_not_told(self):
		mine = self.save([self.line(self.soup)])
		theirs = self.save([self.line(self.soup)], restaurant_table=self.table_a2)
		frappe.db.set_value("Restaurant Table", self.table_a2, "restaurant", self.b)

		self.assertEqual(list(self.kept()["open"]), [mine])
		self.assertTrue(frappe.db.exists("Sales Invoice", theirs))

	def test_a_long_list_comes_in_several_answers(self):
		orders = {self.save([self.line(self.soup)]), self.save([self.line(self.soup)], restaurant_table=self.table_a2)}
		with patch.object(orders_for_a_cut, "ORDERS_PER_ANSWER", 1):
			first = self.kept()
			(got,) = first["orders"]
			second = self.kept({got: first["open"][got]})

		self.assertTrue(first["more"])
		self.assertEqual(set(first["open"]), orders)
		self.assertEqual({got, *second["orders"]}, orders)
		self.assertFalse(second["more"])

	def test_what_the_device_says_it_has_is_only_compared(self):
		order = self.save([self.line(self.soup)])
		for known in ("not json", "[1]", [], 5, {"": 1, order: {"a": 1}}, {order: None}):
			with self.subTest(known=str(known)):
				self.assertEqual(list(self.kept(known)["orders"]), [order])

	def test_nobody_but_the_people_of_the_till_reads_them(self):
		self.save([self.line(self.soup)])
		_user(OFFICE_ONLY, ["Blogger"], "System User")
		for who in ("Guest", "portal_customer", OFFICE_ONLY):
			with self.subTest(who=who), as_role(who), self.assertRaises(frappe.PermissionError):
				restaurant_api.get_orders_for_a_cut(self.fx.profile)


class TestAnOrderValidatedWithoutTheNetwork(SeveralHandsCase):
	"""The till kept it on the device and sends it once the site answers again, perhaps for the second time: the first answer may have been lost."""

	def orders_of_the_table(self):
		return frappe.get_all("Sales Invoice", filters={"restaurant_table": self.table_a, "docstatus": 0}, pluck="name", order_by="creation")

	def test_an_order_emptied_before_it_ever_reached_the_site_is_nothing(self):
		cart = {**self.cart(), "items": []}
		cart["read_order"]["rows"] = {"newrow00001": 1}

		self.assertEqual(self.validate(cart), {"cancelled": True})

		self.assertEqual(self.orders_of_the_table(), [])

	def test_an_order_changed_before_it_ever_reached_the_site_is_made_as_it_is_now(self):
		"""The first try died on the way with a soup; the waiter then made it a cola. The device says the soup was taken off, in case that try had arrived."""
		cart = {**self.cart(), "items": [self.new_line(self.cola, name="newrow00002")]}
		cart["read_order"]["rows"] = {"newrow00001": 1}

		order = self.validate(cart)["name"]

		self.assertEqual(self.orders_of_the_table(), [order])
		self.assertEqual(self.dishes(order), [("Cola", 1)])

	def test_one_emptied_after_a_send_that_had_been_written_is_cancelled(self):
		cart = self.cart()
		cart["items"] = [self.new_line(self.soup, name="newrow00001")]
		self.validate(cart)
		self.assertEqual(len(self.orders_of_the_table()), 1)

		cart = {**cart, "items": [], "read_order": {**cart["read_order"], "rows": {"newrow00001": 1}}}

		self.assertEqual(self.validate(cart), {"cancelled": True})
		self.assertEqual(self.orders_of_the_table(), [])

	def test_a_takeaway_sent_again_is_one_order(self):
		key = "3b8a1f52-6c1d-4a5e-8f0b-2f9e7d6c5b4a:d1"
		order = {"items": [self.line(self.soup, "Pending")], "draft_key": key, "is_takeaway": 1, "takeaway_number": "T-041"}

		first = self.validate(order)["name"]
		again = self.validate({**order, "items": [self.line(self.soup, "Pending"), self.line(self.cola, "Pending")]})["name"]

		self.assertEqual(again, first)
		self.assertEqual([row.item_code for row in self.rows_of(first)], [self.soup, self.cola])
		self.assertEqual(frappe.db.get_value("Sales Invoice", first, "takeaway_number"), "T-041")
