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

from pos_next.api import invoices
from pos_next.api import restaurant as restaurant_api
from pos_next.restaurant import orders_for_a_cut
from pos_next.tests.test_a_tables_order_has_several_hands import SeveralHandsCase
from pos_next.tests.test_till_writes_need_the_till import TILL, _sale, _user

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

	def test_the_answer_of_a_send_gives_the_order_as_it_is_now(self):
		"""The next reading comes up to ten seconds later: cut off meanwhile, the device opened the table without the dish it had just sent, and the bill was taken without it."""
		self.save([self.line(self.soup, "Pending")])
		cart = self.cart()
		cart["items"].append(self.new_line(self.cola))

		answer = self.validate(cart, send_id="5e2b7c10-9d3a-4f61-8b24-6a1c0f9e7d36:s1")

		read = self.kept()
		self.assertEqual(
			frappe.as_json(answer["order"]),
			frappe.as_json({"name": answer["name"], "stamp": read["open"][answer["name"]], **read["orders"][answer["name"]]}),
			"as the next reading would say it: nothing is read twice",
		)
		self.assertEqual([item["item_code"] for item in answer["order"]["answer"]["items"]], [self.soup, self.cola])
		again = self.validate(cart, send_id="5e2b7c10-9d3a-4f61-8b24-6a1c0f9e7d36:s1")
		self.assertEqual(frappe.as_json(again), frappe.as_json({"already_written": True, "name": answer["name"], "order": answer["order"]}))

	def test_a_till_that_does_not_keep_orders_and_a_payment_are_answered_as_ever(self):
		self.save([self.line(self.soup, "Pending")])

		self.assertNotIn("order", self.validate({key: value for key, value in self.cart().items() if key != "read_order"}))
		# Read again: a cart that says nothing of what it read writes the lines anew
		payment = self.payment_of(self.cart())
		with as_role("cashier", email=TILL):
			self.assertNotIn("order", invoices.update_invoice(json.dumps(payment)))

	def test_an_order_that_cannot_be_read_again_is_sent_all_the_same(self):
		cart = self.cart()
		cart["items"].append(self.new_line(self.cola))

		with patch.object(orders_for_a_cut, "read_as_written", side_effect=RuntimeError("no reading")), patch("frappe.log_error") as logged:
			answer = self.validate(cart)

		self.assertEqual(self.dishes(answer["name"]), [("Cola", 1)])
		self.assertNotIn("order", answer)
		self.assertEqual(logged.call_count, 1)

	def test_nobody_but_the_people_of_the_till_reads_them(self):
		self.save([self.line(self.soup)])
		_user(OFFICE_ONLY, ["Blogger"], "System User")
		for who in ("Guest", "portal_customer", OFFICE_ONLY):
			with self.subTest(who=who), as_role(who), self.assertRaises(frappe.PermissionError):
				restaurant_api.get_orders_for_a_cut(self.fx.profile)


class TestAnOrderValidatedWithoutTheNetwork(SeveralHandsCase):
	"""The till kept it on the device and sends it once the site answers again, perhaps for the second time: the first answer may have been lost."""

	def a_try_of_a_soup(self):
		return {"send_id": "5e2b7c10-9d3a-4f61-8b24-6a1c0f9e7d35:s1", "rows": {"newrow00001": 1}}

	def orders_of_the_table(self):
		return frappe.get_all("Sales Invoice", filters={"restaurant_table": self.table_a, "docstatus": 0}, pluck="name", order_by="creation")

	def test_an_order_emptied_before_it_ever_reached_the_site_is_nothing(self):
		cart = {**self.cart(), "items": []}
		cart["read_order"]["tries"] = [self.a_try_of_a_soup()]

		self.assertEqual(self.validate(cart), {"cancelled": True})

		self.assertEqual(self.orders_of_the_table(), [])

	def test_an_order_changed_before_it_ever_reached_the_site_is_made_as_it_is_now(self):
		"""The first try died on the way with a soup; the waiter then made it a cola. The device names that try, in case it had arrived."""
		cart = {**self.cart(), "items": [self.new_line(self.cola, name="newrow00002")]}
		cart["read_order"]["tries"] = [self.a_try_of_a_soup()]

		order = self.validate(cart)["name"]

		self.assertEqual(self.orders_of_the_table(), [order])
		self.assertEqual(self.dishes(order), [("Cola", 1)])

	def test_one_emptied_after_a_send_that_had_been_written_is_cancelled(self):
		cart = self.cart()
		cart["items"] = [self.new_line(self.soup, name="newrow00001")]
		tried = self.a_try_of_a_soup()
		self.validate(cart, send_id=tried["send_id"])
		self.assertEqual(len(self.orders_of_the_table()), 1)

		cart = {**cart, "items": [], "read_order": {**cart["read_order"], "tries": [tried]}}

		self.assertEqual(self.validate(cart), {"cancelled": True})
		self.assertEqual(self.orders_of_the_table(), [])

	def test_a_takeaway_whose_answer_was_lost_is_told_its_name(self):
		"""It has no table to be found by: a till that did not learn the name made a second order of what the waiter added."""
		order = {"items": [self.line(self.soup, "Pending")], "draft_key": "3b8a1f52-6c1d-4a5e-8f0b-2f9e7d6c5b4b:d1", "is_takeaway": 1, "takeaway_number": "T-042"}
		sent = {"send_id": "5e2b7c10-9d3a-4f61-8b24-6a1c0f9e7d37:s1"}
		first = self.validate(order, **sent)["name"]

		self.assertEqual(self.validate(order, **sent), {"already_written": True, "name": first})

	def give_up(self, cart, **changes):
		"""The waiter gives up an order that waits on the device: the till posts it as it would have sent it."""
		payload = _sale(self.fx, kds_status="Pending", **{**cart, **changes})
		payload.pop("payments", None)
		if not payload.get("name"):
			payload.pop("name", None)
		with as_role("cashier", email=TILL):
			return invoices.give_up_order(json.dumps(payload))

	def test_one_given_up_that_never_came_never_will_be_written(self):
		"""Its request may still be on the way: it is answered, and orders nothing."""
		cart = {**self.cart(), "items": [self.new_line(self.soup, name="newrow00001")]}
		sent = {"send_id": "5e2b7c10-9d3a-4f61-8b24-6a1c0f9e7d41:s1"}

		self.assertEqual(self.give_up(cart, **sent), {"written": False})

		self.assertTrue(self.validate(cart, **sent)["already_written"])
		self.assertEqual(self.orders_of_the_table(), [])

	def test_one_given_up_that_had_arrived_is_said_with_its_order_and_stays_as_it_is(self):
		cart = {**self.cart(), "items": [self.new_line(self.soup, name="newrow00001")]}
		sent = {"send_id": "5e2b7c10-9d3a-4f61-8b24-6a1c0f9e7d42:s1"}
		order = self.validate(cart, **sent)["name"]

		self.assertEqual(self.give_up(cart, **sent), {"written": True, "name": order})

		self.assertEqual(self.dishes(order), [("Soup", 1)])

	def test_nor_is_one_whose_earlier_send_had_arrived(self):
		"""A soup was sent and its answer lost; the waiter made it a cola, which never left. He gives the order up: the kitchen has the soup."""
		cart = {**self.cart(), "items": [self.new_line(self.soup, name="newrow00001")]}
		tried = self.a_try_of_a_soup()
		order = self.validate(cart, send_id=tried["send_id"])["name"]
		changed = {**cart, "items": [self.new_line(self.cola, name="newrow00002")], "read_order": {**cart["read_order"], "tries": [tried]}}

		self.assertEqual(self.give_up(changed, send_id="5e2b7c10-9d3a-4f61-8b24-6a1c0f9e7d43:s1"), {"written": True, "name": order})

	def test_a_takeaway_given_up_is_found_by_the_key_of_its_cart(self):
		"""It says nothing of its earlier sends: the draft its own key took does."""
		order = {"items": [self.line(self.soup, "Pending")], "draft_key": "3b8a1f52-6c1d-4a5e-8f0b-2f9e7d6c5b4c:d1", "is_takeaway": 1, "takeaway_number": "T-043"}
		again = {"send_id": "5e2b7c10-9d3a-4f61-8b24-6a1c0f9e7d45:s1"}
		self.assertEqual(self.give_up(order, **again), {"written": False})
		first = self.validate(order, send_id="5e2b7c10-9d3a-4f61-8b24-6a1c0f9e7d44:s1")["name"]

		self.assertEqual(self.give_up(order, send_id="5e2b7c10-9d3a-4f61-8b24-6a1c0f9e7d46:s1"), {"written": True, "name": first})

		with as_role("cashier", email=TILL):
			restaurant_api.cancel_table_order(first)
		self.assertEqual(self.give_up(order, send_id="5e2b7c10-9d3a-4f61-8b24-6a1c0f9e7d47:s1"), {"written": False})

	def test_only_the_till_gives_one_up(self):
		cart = {**self.cart(), "items": [self.new_line(self.soup, name="newrow00001")]}
		with self.assertRaises(frappe.PermissionError), as_role("Guest"):
			invoices.give_up_order(json.dumps(_sale(self.fx, **cart)))

	def test_a_takeaway_sent_again_is_one_order(self):
		key = "3b8a1f52-6c1d-4a5e-8f0b-2f9e7d6c5b4a:d1"
		order = {"items": [self.line(self.soup, "Pending")], "draft_key": key, "is_takeaway": 1, "takeaway_number": "T-041"}

		first = self.validate(order)["name"]
		again = self.validate({**order, "items": [self.line(self.soup, "Pending"), self.line(self.cola, "Pending")]})["name"]

		self.assertEqual(again, first)
		self.assertEqual([row.item_code for row in self.rows_of(first)], [self.soup, self.cola])
		self.assertEqual(frappe.db.get_value("Sales Invoice", first, "takeaway_number"), "T-041")
