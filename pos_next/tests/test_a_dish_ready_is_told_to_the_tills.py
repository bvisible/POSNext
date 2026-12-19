# //// Neoffice — added file (no upstream equivalent).
"""A restaurant with no runner: the tills are told which dishes a station made ready (asked on 19.12.2026).

`pos_next.restaurant.dish_ready` publishes `dish_ready` (table, dishes, stations) when a line moves forward to Ready or Delivered.
A restaurant with a runner is not told this way (its pass screen says it), an undo and a line already ready tell nothing.
"""

from unittest import mock

import frappe
from frappe.tests.utils import FrappeTestCase  # noqa: F401  (the case below builds on it)

from pos_next.api import restaurant as restaurant_api
from pos_next.restaurant import dish_ready
from pos_next.tests.test_the_list_of_tables_reads_the_floor import _dish
from pos_next.tests.test_ticket_numbers import TicketCase


class TestADishReadyIsToldToTheTills(TicketCase):
	def setUp(self):
		super().setUp()
		self.bar = self.make_station(self.a, station_name="Bar")
		self.second_dish = _dish(self.fx.company)
		saved = self.save(
			restaurant_table=self.table_a,
			items=[
				{"item_code": self.fx.item, "qty": 2, "rate": 10, "price_list_rate": 10},
				{"item_code": self.second_dish, "qty": 1, "rate": 10, "price_list_rate": 10},
			],
		)
		self.name = saved.name
		self.lines = frappe.get_all("Sales Invoice Item", filters={"parent": self.name}, order_by="idx", pluck="name")
		for line, station in zip(self.lines, (self.station_a, self.bar), strict=True):
			frappe.db.set_value("Sales Invoice Item", line, {"preparation_station": station, "kds_status": "Preparing"})
		frappe.db.set_value("Restaurant", self.a, "enable_runner", 0)

	def told(self, call):
		"""What the tills were told by `call()`: the payloads of `dish_ready`."""
		with mock.patch("pos_next.restaurant.dish_ready.frappe.publish_realtime") as publish:
			call()
		return [args[1] for args, _kw in publish.call_args_list if args[0] == dish_ready.EVENT]

	def ready(self, line, status="Ready"):
		item = frappe.db.get_value("Sales Invoice Item", line, "item_code")
		return self.told(lambda: restaurant_api.update_item_kds_status(self.name, item, status))

	def test_a_dish_made_ready_names_the_table_the_dish_and_its_station(self):
		told = self.ready(self.lines[1])

		self.assertEqual(len(told), 1)
		self.assertEqual(told[0]["table"], self.table_a)
		self.assertEqual(told[0]["restaurant"], self.a)
		self.assertEqual([line["item_name"] for line in told[0]["items"]], [frappe.db.get_value("Sales Invoice Item", self.lines[1], "item_name")])
		self.assertEqual(told[0]["count"], 1)
		self.assertEqual(len(told[0]["stations"]), 1)

	def test_a_dish_that_is_only_started_tells_nothing(self):
		self.assertEqual(self.told(lambda: restaurant_api.update_item_kds_status(
			self.name, frappe.db.get_value("Sales Invoice Item", self.lines[0], "item_code"), "Preparing")), [])

	def test_the_same_dish_made_ready_twice_is_told_once(self):
		self.assertEqual(len(self.ready(self.lines[0])), 1)
		self.assertEqual(self.ready(self.lines[0]), [])

	def test_a_restaurant_with_a_runner_is_not_told_this_way(self):
		frappe.db.set_value("Restaurant", self.a, "enable_runner", 1)

		self.assertEqual(self.ready(self.lines[1]), [])

	def test_a_whole_station_made_ready_by_the_station_move_is_told_with_all_its_dishes(self):
		told = self.told(lambda: restaurant_api.update_kds_status(self.name, "Ready", station=self.station_a))

		self.assertEqual(len(told), 1)
		self.assertEqual(told[0]["count"], 1)

	def test_a_dish_taken_back_tells_nothing(self):
		self.ready(self.lines[0])

		self.assertEqual(self.ready(self.lines[0], "Preparing"), [])
