# //// Neoffice — added file (no upstream equivalent).
"""The service-flow editor reads the stations as one flow, saves how a station says a dish is ready, and tries a dish (21.12.2026).

The flow is the stations themselves: a read gathers them with their rooms and names what does not hold together, a save writes
the way a station says a dish is ready (till, runner, pass), and the trial walks a dish to a room by the till's own routing rule
and writes nothing. Each test rolls back to its savepoint; nothing is committed.
"""

import unittest
from unittest.mock import patch

import frappe

from pos_next.api import service_flow as api
from pos_next.restaurant import routing, service_flow
from pos_next.tests import test_till_writes_need_the_till as till_fixtures
from pos_next.tests.test_table_and_station_edits import TheFloorAndItsUsers, as_user


class TestTheServiceFlowEditor(TheFloorAndItsUsers):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		cls.restaurant = cls.insert("Restaurant", restaurant_name="_Test Service Flow", company=cls.company)
		cls.chalet = cls.insert("Restaurant Area", restaurant=cls.restaurant, area_name="_Test Flow Chalet")
		cls.barn = cls.insert("Restaurant Area", restaurant=cls.restaurant, area_name="_Test Flow Barn")
		with patch.object(till_fixtures, "ITEM", "_PNXT service flow burger"):
			cls.burger = till_fixtures._item(cls.company)
		cls.kitchen = cls.insert(
			"Preparation Station",
			restaurant=cls.restaurant,
			station_name="_Test Flow Kitchen",
			# The doctype's default is the runner: this station starts by telling the till
			use_runner=0,
			items=[{"item": cls.burger}],
			areas=[{"area": cls.chalet}],
		)
		cls.pass_station = cls.insert(
			"Preparation Station",
			restaurant=cls.restaurant,
			station_name="_Test Flow Pass",
			station_type="Pass",
		)

	def flow(self):
		return service_flow.read(self.restaurant)

	def station(self, flow, name):
		return next(row for row in flow["stations"] if row["name"] == name)

	def test_the_read_gathers_the_stations_with_their_rooms_and_the_way_they_say_ready(self):
		flow = self.flow()

		kitchen = self.station(flow, self.kitchen)
		self.assertEqual(kitchen["ready"], "till")
		self.assertEqual(kitchen["areas"], [self.chalet])
		self.assertEqual(kitchen["dishes"], 1)
		self.assertEqual({room["name"] for room in flow["rooms"]}, {self.chalet, self.barn})

	def test_a_save_writes_the_runner_then_the_pass_then_back_to_the_till(self):
		service_flow.save_station(self.kitchen, ready="runner")
		self.assertEqual(self.station(self.flow(), self.kitchen)["ready"], "runner")

		service_flow.save_station(self.kitchen, ready="pass", via_pass=self.pass_station)
		kitchen = self.station(self.flow(), self.kitchen)
		self.assertEqual((kitchen["ready"], kitchen["via_pass"]), ("pass", self.pass_station))
		self.assertEqual(frappe.db.get_value("Preparation Station", self.kitchen, "use_runner"), 0)

		service_flow.save_station(self.kitchen, ready="till")
		self.assertEqual(self.station(self.flow(), self.kitchen)["ready"], "till")

	def test_a_pass_must_be_another_station(self):
		with self.assertRaises(frappe.ValidationError):
			service_flow.save_station(self.kitchen, ready="pass", via_pass=self.kitchen)
		# No pass named: the restaurant's own pass is taken, never the station itself
		service_flow.save_station(self.kitchen, ready="pass")
		kitchen = self.station(self.flow(), self.kitchen)
		self.assertEqual(kitchen["via_pass"], self.pass_station)

	def test_the_rooms_a_station_serves_are_written_and_emptied(self):
		service_flow.save_station(self.kitchen, areas=[self.chalet, self.barn])
		self.assertEqual(set(self.station(self.flow(), self.kitchen)["areas"]), {self.chalet, self.barn})

		service_flow.save_station(self.kitchen, areas=[])
		self.assertEqual(self.station(self.flow(), self.kitchen)["areas"], [])

	def test_a_room_that_no_station_serves_is_named(self):
		# The kitchen serves the chalet only and the pass serves a room of its own: the barn is in none of them
		service_flow.save_station(self.pass_station, areas=[self.chalet])
		codes = {(problem["code"], problem.get("room")) for problem in self.flow()["problems"]}

		self.assertIn(("room_unserved", self.barn), codes)

	def test_a_station_that_prepares_nothing_is_named(self):
		problems = [p for p in self.flow()["problems"] if p["code"] == "prepares_nothing"]

		self.assertEqual([p["station"] for p in problems], [self.pass_station])

	def test_the_trial_walks_a_dish_to_its_room_and_writes_nothing(self):
		service_flow.save_station(self.kitchen, ready="pass", via_pass=self.pass_station)
		service_flow.save_station(self.pass_station, ready="runner")
		before = frappe.db.count("Preparation Station")

		walk = service_flow.trial(self.burger, self.chalet, self.restaurant)

		self.assertIsNone(walk["warning"])
		self.assertEqual(
			[step["title"] for step in walk["steps"]][:2], ["_Test Flow Kitchen", "_Test Flow Pass"]
		)
		self.assertEqual(walk["steps"][-1]["title"], "_Test Flow Chalet")
		self.assertEqual(frappe.db.count("Preparation Station"), before)

	def test_the_trial_warns_when_the_room_is_served_by_no_station_for_the_dish(self):
		walk = service_flow.trial(self.burger, self.barn, self.restaurant)

		self.assertEqual(walk["steps"], [])
		self.assertIn("_Test Flow Barn", walk["warning"])

	def test_the_endpoints_are_for_whoever_may_write_the_stations(self):
		with as_user(self.cashier):
			with self.assertRaises(frappe.PermissionError):
				api.save_service_flow_station(self.kitchen, ready="runner")
		with as_user(self.manager):
			flow = api.save_service_flow_station(self.kitchen, ready="runner")
		self.assertEqual(self.station(flow, self.kitchen)["ready"], "runner")

	# //// Neoffice — the tills whose orders a station receives (asked on 21.12.2026)
	def two_tills(self):
		tills = frappe.get_all("POS Profile", pluck="name", limit=2, order_by="name asc")
		if len(tills) < 2:
			raise unittest.SkipTest("The site has fewer than two POS Profiles")
		return tills

	def test_a_station_that_names_tills_receives_their_orders_only(self):
		first, second = self.two_tills()
		service_flow.save_station(self.kitchen, areas=[], tills=[first])

		self.assertEqual(routing.station_for(self.burger, None, self.restaurant, till=first), self.kitchen)
		self.assertIsNone(routing.station_for(self.burger, None, self.restaurant, till=second))
		self.assertEqual(routing.route(self.burger, None, self.restaurant, till=second)["status"], "unrouted")

	def test_an_order_with_no_known_till_and_a_station_with_no_till_are_received_as_before(self):
		first, second = self.two_tills()
		service_flow.save_station(self.kitchen, areas=[], tills=[first])

		self.assertEqual(routing.station_for(self.burger, None, self.restaurant), self.kitchen)
		service_flow.save_station(self.kitchen, tills=[])
		self.assertEqual(routing.station_for(self.burger, None, self.restaurant, till=second), self.kitchen)

	def test_a_till_that_no_station_receives_is_named_and_only_from_two_tills(self):
		stations = [
			{
				"name": "S",
				"label": "S",
				"tills": ["T1"],
				"areas": [],
				"ready": "till",
				"dishes": 1,
				"families": 0,
			}
		]
		tills = [{"name": "T1", "label": "T1"}, {"name": "T2", "label": "T2"}]

		found = service_flow.problems(stations, [], tills)

		self.assertEqual([(p["code"], p["till"]) for p in found], [("till_unserved", "T2")])
		self.assertEqual(service_flow.problems(stations, [], []), [])

	def test_the_trial_takes_the_till_into_account(self):
		first, second = self.two_tills()
		service_flow.save_station(self.kitchen, areas=[], tills=[first])

		walk = service_flow.trial(self.burger, None, self.restaurant, till=second)

		self.assertEqual(walk["steps"], [])
		self.assertIsNotNone(walk["warning"])

	# //// Neoffice — the stations a restaurant starts with, their creation, their service and their place (21.12.2026)
	def test_a_restaurant_without_stations_gets_a_kitchen_a_bar_and_a_pass_out_of_service(self):
		empty = self.insert("Restaurant", restaurant_name="_Test Flow Empty", company=self.company)

		made = service_flow.ensure_defaults(empty)

		self.assertEqual(len(made), 3)
		flow = service_flow.read(empty)
		by_type = {row["type"]: row for row in flow["stations"]}
		self.assertEqual(set(by_type), {"Kitchen", "Bar", "Pass"})
		self.assertEqual(
			[by_type["Kitchen"]["active"], by_type["Bar"]["active"], by_type["Pass"]["active"]], [1, 1, 0]
		)
		self.assertEqual(service_flow.ensure_defaults(empty), [])

	def test_a_restaurant_that_has_a_station_is_given_nothing(self):
		before = frappe.db.count("Preparation Station", {"restaurant": self.restaurant})

		self.assertEqual(service_flow.ensure_defaults(self.restaurant), [])
		self.assertEqual(frappe.db.count("Preparation Station", {"restaurant": self.restaurant}), before)

	def test_a_station_is_made_then_removed(self):
		flow = service_flow.create_station("_Test Flow Grill", "Kitchen", self.restaurant)

		made = self.station(flow, flow["created"])
		self.assertEqual((made["label"], made["active"], made["place"]), ("_Test Flow Grill", 1, None))
		with self.assertRaises(frappe.ValidationError):
			service_flow.create_station("_Test Flow Grill", "Kitchen", self.restaurant)

		gone = service_flow.delete_station(flow["created"])
		self.assertNotIn(flow["created"], [row["name"] for row in gone["stations"]])

	def test_a_station_that_sales_used_is_put_out_of_service_not_deleted(self):
		flow = service_flow.create_station("_Test Flow Used", "Bar", self.restaurant)
		name = flow["created"]
		original = frappe.db.exists

		def sales_used_it(doctype, *args, **kwargs):
			return True if doctype == "Sales Invoice Item" else original(doctype, *args, **kwargs)

		with patch.object(frappe.db, "exists", side_effect=sales_used_it):
			kept = service_flow.delete_station(name)

		self.assertEqual(kept["kept"], 1)
		self.assertEqual(self.station(kept, name)["active"], 0)

	def test_a_station_is_switched_off_and_placed_in_a_room_or_outside(self):
		service_flow.save_station(self.kitchen, active=0)
		off = self.station(self.flow(), self.kitchen)
		self.assertEqual(off["active"], 0)
		# an inactive station is not part of the flow's problems
		self.assertFalse([p for p in self.flow()["problems"] if p.get("station") == self.kitchen])

		service_flow.save_station(self.kitchen, active=1, place=self.barn)
		self.assertEqual(self.station(self.flow(), self.kitchen)["place"], self.barn)
		service_flow.save_station(self.kitchen, place="")
		self.assertIsNone(self.station(self.flow(), self.kitchen)["place"])

	def test_choosing_the_pass_puts_the_pass_in_service_or_makes_one(self):
		# no pass given: the restaurant's pass, put out of service, is switched on and used
		service_flow.save_station(self.pass_station, active=0)
		service_flow.save_station(self.kitchen, ready="pass")

		kitchen = self.station(self.flow(), self.kitchen)
		self.assertEqual((kitchen["ready"], kitchen["via_pass"]), ("pass", self.pass_station))
		self.assertEqual(self.station(self.flow(), self.pass_station)["active"], 1)

	def test_choosing_the_pass_makes_one_when_the_restaurant_has_none(self):
		bare = self.insert("Restaurant", restaurant_name="_Test Flow Bare", company=self.company)
		grill = self.insert("Preparation Station", restaurant=bare, station_name="_Test Flow Bare Grill")

		service_flow.save_station(grill, ready="pass")

		flow = service_flow.read(bare)
		made = next(row for row in flow["stations"] if row["type"] == "Pass")
		self.assertEqual(made["active"], 1)
		self.assertEqual(self.station(flow, grill)["via_pass"], made["name"])

	def test_a_runner_screen_belongs_to_a_place_not_to_a_person(self):
		from pos_next.restaurant import devices

		label = devices.device_label(devices.RUNNER, self.pass_station)
		self.assertIn(self.station(self.flow(), self.pass_station)["label"], label)
		self.assertEqual(devices.device_label(devices.RUNNER), "Runner")

		device = frappe._dict(restaurant=self.restaurant, screen=devices.RUNNER, station=self.pass_station)
		self.assertIn("station=" + self.pass_station.replace(" ", "+"), devices.screen_path(device))
		device.station = None
		self.assertNotIn("station=", devices.screen_path(device))
