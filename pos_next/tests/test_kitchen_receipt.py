# //// Neoffice — added file (no upstream equivalent).
"""The kitchen's receipt: a screen says which lines it displayed, the till is told of the orders no screen has shown (NeoResto lot 1, Daniel, 15.12.2026).

A send answered « saved » on the till, and nothing told the waiter whether any screen of the kitchen had shown it. The kitchen screen now names the
lines it displays; the server stamps each once (`kds_seen_at`), and the floor plan carries, for each table, since when its oldest sent line is
displayed by no screen. A table every screen has shown says nothing, and neither does a kitchen with no screen in use. It builds on the tablets'
fixture: a restaurant with a grill and a pastry station, an order at its table with a dish at each, a paired tablet for the grill.
"""

from unittest.mock import patch

import frappe
from frappe.utils import add_to_date, now_datetime

from pos_next.api import restaurant
from pos_next.restaurant import kitchen_receipt
from pos_next.tests.test_kitchen_copy import CopyCase, call
from pos_next.tests.test_restaurant_devices import CASHIER, MANAGER, PORTAL, as_user

ACKNOWLEDGE = "pos_next.api.kitchen_events.acknowledge_kitchen_screen"


class ReceiptCase(CopyCase):
	def setUp(self):
		super().setUp()
		# the lines of the Bistro's order: the grill's dish, then the pastry's, both sent two minutes ago and shown by nobody
		self.lines = frappe.get_all(
			"Sales Invoice Item", filters={"parent": self.order}, order_by="idx", pluck="name"
		)
		self.assertEqual(len(self.lines), 2)
		for line in self.lines:
			frappe.db.set_value(
				"Sales Invoice Item",
				line,
				{"kds_sent_at": add_to_date(now_datetime(), seconds=-120), "kds_seen_at": None},
				update_modified=False,
			)
		self.grill_line, self.pastry_line = self.lines
		# the clone may hold lines shown by real screens: the test judges the screens it has paired itself
		frappe.db.sql("update `tabSales Invoice Item` set kds_seen_at = null where kds_seen_at is not null")

	def seen_at(self, line):
		return frappe.db.get_value("Sales Invoice Item", line, "kds_seen_at")

	def summary_of_the_table(self):
		with as_user(MANAGER):
			tables = restaurant.get_tables(restaurant=self.bistro)["tables"]
		return next(table for table in tables if table["name"] == self.table)["order_summary"]


class TestAScreenSaysWhatItDisplayed(ReceiptCase):
	def test_a_tablet_stamps_the_lines_it_names_and_only_those(self):
		with as_user(self.grill_tablet):
			answer = call(ACKNOWLEDGE, [self.grill_line])

		self.assertEqual(answer, {"stamped": 1})
		self.assertTrue(self.seen_at(self.grill_line))
		self.assertIsNone(self.seen_at(self.pastry_line))

	def test_a_line_is_stamped_once_by_the_first_screen_that_showed_it(self):
		with as_user(self.grill_tablet):
			call(ACKNOWLEDGE, [self.grill_line])
		first = self.seen_at(self.grill_line)
		frappe.db.set_value(
			"Sales Invoice Item", self.grill_line, "kds_seen_at", add_to_date(first, seconds=-30)
		)
		earlier = self.seen_at(self.grill_line)

		with as_user(self.kitchen_tablet):
			answer = call(ACKNOWLEDGE, [self.grill_line, self.pastry_line])

		self.assertEqual(answer, {"stamped": 1}, "only the pastry line was new")
		self.assertEqual(self.seen_at(self.grill_line), earlier, "the first stamp is kept")

	def test_a_json_list_is_read_as_the_page_sends_it(self):
		with as_user(MANAGER):
			answer = call(ACKNOWLEDGE, frappe.as_json([self.grill_line, self.pastry_line]))

		self.assertEqual(answer, {"stamped": 2})

	def test_a_name_that_is_no_line_is_ignored_and_a_list_that_is_not_a_list_is_refused(self):
		with as_user(self.grill_tablet):
			self.assertEqual(call(ACKNOWLEDGE, ["no-such-line", 12, None, ""]), {"stamped": 0})
			with self.assertRaises(frappe.ValidationError):
				call(ACKNOWLEDGE, "42")

	def test_a_tablet_of_another_restaurant_stamps_nothing_of_this_one(self):
		with as_user(self.bar_tablet):
			answer = call(ACKNOWLEDGE, self.lines)

		self.assertEqual(answer, {"stamped": 0})
		self.assertEqual([self.seen_at(line) for line in self.lines], [None, None])

	def test_a_portal_account_and_a_visitor_are_refused(self):
		for user in (PORTAL, "Guest"):
			with self.subTest(user=user), as_user(user), self.assertRaises(frappe.PermissionError):
				call(ACKNOWLEDGE, self.lines)
		self.assertEqual([self.seen_at(line) for line in self.lines], [None, None])

	def test_an_order_that_is_not_an_open_order_is_not_stamped(self):
		frappe.db.set_value("Sales Invoice", self.order, {"restaurant_table": None}, update_modified=False)

		with as_user(MANAGER):
			answer = call(ACKNOWLEDGE, self.lines)

		self.assertEqual(answer, {"stamped": 0})

	def test_the_tills_read_their_tables_again_only_when_something_was_stamped(self):
		with patch("frappe.publish_realtime") as publish, as_user(self.grill_tablet):
			call(ACKNOWLEDGE, [self.grill_line])
			call(ACKNOWLEDGE, [self.grill_line])

		self.assertEqual([args[0][0] for args in publish.call_args_list], ["table_update"])


class TestTheTillIsToldOfWhatNoScreenHasShown(ReceiptCase):
	def test_the_table_says_since_when_its_oldest_sent_line_has_been_shown_by_no_screen(self):
		summary = self.summary_of_the_table()

		self.assertTrue(summary["kitchen_unseen_since"])
		self.assertEqual(summary["kitchen_unseen_after"], kitchen_receipt.UNSEEN_AFTER_SECONDS)

	def test_the_table_is_told_no_more_once_every_sent_line_has_been_shown(self):
		with as_user(self.grill_tablet):
			call(ACKNOWLEDGE, [self.grill_line])
		self.assertTrue(self.summary_of_the_table()["kitchen_unseen_since"], "the pastry line still waits")

		with as_user(self.kitchen_tablet):
			call(ACKNOWLEDGE, [self.pastry_line])

		self.assertIsNone(self.summary_of_the_table()["kitchen_unseen_since"])

	def test_a_line_the_kitchen_has_moved_on_was_seen_whatever_the_receipt_says(self):
		frappe.db.set_value("Sales Invoice Item", self.grill_line, "kds_status", "Preparing")
		frappe.db.set_value("Sales Invoice Item", self.pastry_line, "kds_status", "Ready")

		self.assertIsNone(self.summary_of_the_table()["kitchen_unseen_since"])

	def test_a_line_that_never_left_the_till_is_not_waited_for(self):
		for line in self.lines:
			frappe.db.set_value("Sales Invoice Item", line, {"kds_sent_at": None, "kds_status": "Waiting"})

		self.assertIsNone(self.summary_of_the_table()["kitchen_unseen_since"])

	def test_the_lines_of_a_station_that_works_on_paper_alone_are_never_waited_for(self):
		if not frappe.db.has_column("Preparation Station", "paper_only"):
			self.skipTest("this site has no paper-only stations")
		frappe.db.set_value("Preparation Station", self.grill, "paper_only", 1)
		frappe.db.set_value("Preparation Station", self.pastry, "paper_only", 1)

		self.assertIsNone(self.summary_of_the_table()["kitchen_unseen_since"])

		frappe.db.set_value("Preparation Station", self.pastry, "paper_only", 0)

		self.assertTrue(
			self.summary_of_the_table()["kitchen_unseen_since"], "the pastry line is on a screen again"
		)

	def test_a_kitchen_with_no_screen_in_use_is_never_told_not_received(self):
		frappe.db.delete("Restaurant Device", {"restaurant": self.bistro})

		self.assertFalse(kitchen_receipt.screens_in_use(self.bistro))
		self.assertIsNone(self.summary_of_the_table()["kitchen_unseen_since"])

	def test_a_line_shown_lately_says_the_screens_are_in_use_though_no_tablet_is_paired(self):
		frappe.db.delete("Restaurant Device", {"restaurant": self.bistro})
		frappe.db.set_value(
			"Sales Invoice Item", self.grill_line, "kds_seen_at", add_to_date(now_datetime(), days=-1)
		)

		self.assertTrue(kitchen_receipt.screens_in_use(self.bistro))
		self.assertTrue(
			self.summary_of_the_table()["kitchen_unseen_since"], "the pastry line was shown by no screen"
		)

	def test_a_line_shown_long_ago_says_nothing(self):
		frappe.db.delete("Restaurant Device", {"restaurant": self.bistro})
		long_ago = add_to_date(now_datetime(), days=-(kitchen_receipt.SCREENS_USED_WITHIN_DAYS + 3))
		frappe.db.set_value("Sales Invoice Item", self.grill_line, "kds_seen_at", long_ago)

		self.assertFalse(kitchen_receipt.screens_in_use(self.bistro))

	def test_a_site_not_migrated_yet_is_silent_not_in_error(self):
		with patch.object(kitchen_receipt, "available", return_value=False):
			self.assertEqual(kitchen_receipt.unseen_since_of_orders([self.order], self.bistro), {})
			self.assertEqual(kitchen_receipt.stamp_seen(self.lines), 0)

	def test_the_other_restaurants_orders_are_not_read_for_this_one(self):
		answer = kitchen_receipt.unseen_since_of_orders([self.bar_order], self.bar)

		self.assertTrue(answer.get(self.bar_order), "the Bar's own order waits at its own screen")
		self.assertNotIn(self.order, answer)

	def test_a_cashier_reads_the_floor_with_the_same_answer(self):
		with as_user(CASHIER):
			tables = restaurant.get_tables(restaurant=self.bistro)["tables"]

		summary = next(table for table in tables if table["name"] == self.table)["order_summary"]
		self.assertTrue(summary["kitchen_unseen_since"])
