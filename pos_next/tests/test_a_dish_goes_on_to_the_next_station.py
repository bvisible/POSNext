# //// Neoffice — added file (no upstream equivalent).
"""A dish goes from station to station, as its flow says (asked on 21 and 22.12.2026: « de cette dernière action, ça part sur un poste ; de ce
poste, ça peut partir sur un autre »): the kitchen presses « ready », the plating station receives the dish, to do, and the runner is told
only when the last station is done.

A table's order of the till, at a restaurant whose kitchen hands its dishes to a plating station; the presses are those of the kitchen's
screens, made by a cashier or by a paired tablet. Each test rolls back; nothing is committed.
"""

import json
import os
import unittest
from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role
from frappe.utils import add_to_date, get_datetime, now_datetime

from pos_next.api import kitchen_events
from pos_next.api import restaurant as restaurant_api
from pos_next.api import service_flow as flow_api
from pos_next.restaurant import dish_ready, dish_way, kitchen_receipt, service_closing, service_flow
from pos_next.tests.test_kitchen_partial_ready import PartialCase

# The place of a dish on the way of its station, read by the kitchen's screen too (POS/src/utils/stationSteps.js)
CASES = os.path.join(os.path.dirname(__file__), "station_way_cases.json")


class AChainOfStations(PartialCase):
	"""Kitchen → plating → the runner; the bar hands its own dishes to the runner."""

	def setUp(self):
		super().setUp()
		self.kitchen = self.station_a
		self.plating = self.make_station(self.a, station_name="Plating")
		self.check = self.make_station(self.a, station_name="Check")
		self.steps(self.kitchen, ["Preparing"], next=self.plating)
		self.steps(self.plating, ["Preparing"])

	def flow(self):
		return frappe.get_doc("Service Flow", {"restaurant": self.a, "is_default": 1})

	def steps(self, station, between, next=None, ready="Runner", flow=None):
		"""What the flow says of a station: the steps between « to do » and « ready », then where the dish goes."""
		doc = flow or self.flow()
		[row] = [row for row in doc.stations if row.station == station]
		row.update(
			{
				"steps": "\n".join(["Pending", *between, "Ready"]),
				"ready": "Station" if next else ready,
				"via": next,
			}
		)
		doc.save()

	def press(self, status, station=None, step=None, at=None, order=None):
		"""The main button of a ticket, by whoever works at the kitchen's screen."""
		with as_role("cashier"):
			restaurant_api.update_kds_status(
				order or self.name, status, station=station, step=step, at=json.dumps(at) if at is not None else None
			)

	def press_line(self, status, row=None, **more):
		with as_role("cashier"):
			return restaurant_api.update_item_kds_status(
				self.name, self.fx.item, status, row=row or self.rows[0], **more
			)

	def line(self, row=None):
		return frappe.db.get_value(
			"Sales Invoice Item",
			row or self.rows[0],
			[
				"kds_status",
				"kds_step",
				"kds_passed",
				"kds_ready_qty",
				"kds_delivered_qty",
				"kds_seen_at",
				"kds_sent_at",
				"preparation_station",
			],
			as_dict=True,
		)

	def where(self, row=None):
		"""Where the dish is, and the state the screen of that station gives it."""
		line = self.line(row)
		return dish_way.station_of(line), dish_way.state_here(line)

	def screen(self, station=None):
		"""What the kitchen's screen reads of the order: its lines by name, or None when it is not there."""
		with as_role("cashier"):
			orders = restaurant_api.get_kds_orders(station=station, restaurant=self.a)
		order = next((order for order in orders if order["name"] == self.name), None)
		return order and {line["name"]: line for line in order["items"]}

	def ticket(self, station=None):
		with as_role("cashier"):
			orders = restaurant_api.get_kds_orders(station=station, restaurant=self.a)
		return next(order for order in orders if order["name"] == self.name)


class TestHowFarADishIs(unittest.TestCase):
	def test_the_server_and_the_screen_of_the_kitchen_say_the_same(self):
		with open(CASES) as cases:
			for case in json.load(cases)["cases"]:
				with self.subTest(case["name"]):
					self.assertEqual(dish_way.position(case["status"], case["step"], case["steps"]), case["place"])


class TestADishGoesOn(AChainOfStations):
	def test_ready_at_the_kitchen_is_to_do_at_the_plating_station(self):
		self.an_order([(2, "Preparing", 0, 0)])
		sent = add_to_date(now_datetime(), minutes=-12)
		frappe.db.set_value("Sales Invoice Item", self.rows[0], {"kds_sent_at": sent, "kds_seen_at": sent})

		self.press("Ready", station=self.kitchen)

		self.assertEqual(self.where(), (self.plating, "Pending"))
		line = self.line()
		self.assertEqual((line.kds_ready_qty, line.kds_delivered_qty, line.kds_seen_at), (0, 0, None))
		# The paper of the kitchen printers is keyed on the station the till sent the dish to, and the guest waits since it was sent
		self.assertEqual(line.preparation_station, self.kitchen)
		self.assertEqual(line.kds_sent_at, get_datetime(sent).replace(microsecond=line.kds_sent_at.microsecond))
		shown = self.screen(self.plating)[self.rows[0]]
		self.assertEqual(
			(shown["kds_status"], shown["preparation_station"], shown["station_name"]),
			("Pending", self.plating, "Plating"),
		)
		self.assertTrue(shown["arrived_at"] > str(sent))

	def test_the_room_reads_a_dish_in_preparation_and_the_runner_is_told_nothing_yet(self):
		self.an_order([(2, "Preparing", 0, 0)])
		self.press("Ready", station=self.kitchen)
		self.assertEqual(self.line().kds_status, "Preparing")
		self.assertEqual(self.order_status(), "Preparing")
		self.assertIsNone(self.runner_line())

	def test_the_last_station_tells_the_runner(self):
		self.an_order([(2, "Preparing", 0, 0)])
		self.press("Ready", station=self.kitchen)
		self.press("Preparing", station=self.plating)
		self.assertEqual((self.where(), self.order_status()), ((self.plating, "Preparing"), "Preparing"))
		self.press("Ready", station=self.plating)
		self.assertEqual((self.state(), self.order_status()), (("Ready", 2, 0), "Ready"))
		carried = self.runner_line()
		self.assertEqual(
			(carried["qty"], carried["preparation_station"], carried["pickup_place"], carried["station_name"]),
			(2, self.plating, self.plating, "Plating"),
		)

	def test_a_chain_as_long_as_the_restaurant_wants(self):
		self.steps(self.plating, [], next=self.check)
		self.an_order([(1, "Pending", 0, 0)])
		for station in (self.kitchen, self.plating):
			self.press("Ready", station=station)
		self.assertEqual(self.where(), (self.check, "Pending"))
		self.press("Ready", station=self.check)
		self.assertEqual(self.state()[0], "Ready")

	def test_the_cook_who_delivers_himself_hands_the_dish_on_too(self):
		"""A restaurant with no runner: the last word of the screen is « Livrer », and it is not the last station."""
		self.an_order([(1, "Preparing", 0, 0)])
		self.press("Delivered", station=self.kitchen)
		self.assertEqual(self.where(), (self.plating, "Pending"))
		self.press("Delivered", station=self.plating)
		self.assertEqual((self.state()[0], self.order_status()), ("Delivered", "Delivered"))

	def test_one_dish_goes_on_alone(self):
		self.an_order([(1, "Preparing", 0, 0), (1, "Preparing", 0, 0)])
		self.press_line("Ready", station=self.kitchen)
		self.assertEqual(self.where(), (self.plating, "Pending"))
		self.assertEqual(self.where(self.rows[1]), (self.kitchen, "Preparing"))

	def test_the_dishes_of_one_press_arrive_together(self):
		"""The next station's screen rings once for them, and names them all: it tells an arrival by its time."""
		self.an_order([(1, "Preparing", 0, 0), (1, "Preparing", 0, 0), (1, "Pending", 0, 0)])
		self.press("Ready", station=self.kitchen)
		self.assertEqual(len({line["arrived_at"] for line in self.screen(self.plating).values()}), 1)

	def test_the_dishes_of_the_bar_do_not_go_through_the_plating_station(self):
		self.an_order([(1, "Preparing", 0, 0), (1, "Preparing", 0, 0)])
		frappe.db.set_value("Sales Invoice Item", self.rows[1], "preparation_station", self.bar)
		self.press("Ready", at={self.rows[0]: self.kitchen, self.rows[1]: self.bar})
		self.assertEqual((self.where(), self.where(self.rows[1])), ((self.plating, "Pending"), (self.bar, "Ready")))
		self.assertEqual(self.order_status(), "Preparing")

	def test_a_dish_held_back_is_nobodys(self):
		self.an_order([(1, "Preparing", 0, 0), (1, "Waiting", 0, 0)])
		self.press("Ready", station=self.kitchen)
		self.assertEqual(self.where(self.rows[1]), (self.kitchen, "Waiting"))


class TestWhatAPressMoves(AChainOfStations):
	def test_a_double_press_does_not_start_the_dish_at_the_next_station(self):
		self.an_order([(1, "Preparing", 0, 0)])
		for _press in range(2):
			self.press("Ready", station=self.kitchen)
		self.assertEqual(self.where(), (self.plating, "Pending"))

	def test_nor_on_the_screen_of_all_the_stations_which_says_where_each_dish_was(self):
		self.an_order([(1, "Preparing", 0, 0)])
		for _press in range(2):
			self.press("Ready", at={self.rows[0]: self.kitchen})
		self.assertEqual(self.where(), (self.plating, "Pending"))

	def test_nor_the_line_pressed_twice(self):
		self.an_order([(1, "Preparing", 0, 0)])
		for _press in range(2):
			self.press_line("Ready", station=self.kitchen)
		self.assertEqual(self.where(), (self.plating, "Pending"))

	def test_a_dish_the_screen_had_not_shown_yet_does_not_move(self):
		"""The waiter adds a dish while the cook presses « ready »: it was not cooked."""
		self.an_order([(1, "Preparing", 0, 0), (1, "Pending", 0, 0)])
		self.press("Ready", station=self.kitchen, at={self.rows[0]: self.kitchen})
		self.assertEqual(self.where(self.rows[1]), (self.kitchen, "Pending"))

	def test_what_a_station_on_paper_sent_goes_along_with_the_whole_ticket(self):
		"""No screen shows its dishes, so none can name them: the screen of every station still says the whole order, as it always did."""
		self.an_order([(1, "Preparing", 0, 0), (1, "Pending", 0, 0)])
		frappe.db.set_value("Preparation Station", self.bar, "paper_only", 1)
		frappe.db.set_value("Sales Invoice Item", self.rows[1], "preparation_station", self.bar)
		self.assertEqual(list(self.screen()), [self.rows[0]])

		self.press("Delivered", station=self.kitchen, at={self.rows[0]: self.kitchen})
		self.assertEqual(self.state(self.rows[1])[0], "Pending")
		self.press("Ready", at={self.rows[0]: self.plating})
		self.press("Delivered", at={self.rows[0]: self.plating})
		self.assertEqual([self.state(row)[0] for row in self.rows], ["Delivered", "Delivered"])
		self.assertEqual(self.order_status(), "Delivered")

	def test_a_ticket_whose_lines_were_all_written_again_is_said_not_answered_with_nothing(self):
		"""A takeaway the till saves again has new lines: the press names those the screen had read a moment before."""
		self.an_order([(1, "Preparing", 0, 0)])
		with self.assertRaises(frappe.DoesNotExistError):
			self.press("Ready", station=self.kitchen, at={"a-line-of-before": self.kitchen})
		self.assertEqual(self.where(), (self.kitchen, "Preparing"))

	def test_a_page_opened_before_still_moves_every_dish_of_the_ticket(self):
		self.an_order([(1, "Preparing", 0, 0)])
		with as_role("cashier"):
			restaurant_api.update_kds_status(self.name, "Ready")
		self.assertEqual((self.where(), self.order_status()), ((self.plating, "Pending"), "Preparing"))

	def test_what_the_screen_says_of_its_dishes_is_read_or_refused(self):
		self.an_order([(1, "Preparing", 0, 0)])
		for at in ("[1]", "not json", '"text"'):
			with self.subTest(at=at), as_role("cashier"), self.assertRaises(frappe.ValidationError):
				restaurant_api.update_kds_status(self.name, "Ready", at=at)
		self.assertEqual(self.where(), (self.kitchen, "Preparing"))

	def test_a_part_of_a_line_does_not_go_on_alone(self):
		self.an_order([(6, "Preparing", 0, 0)])
		with self.assertRaises(frappe.ValidationError) as caught:
			self.press_line("Ready", qty=4, station=self.kitchen)
		self.assertIn("Plating", str(caught.exception))
		self.assertEqual(self.state(), ("Preparing", 0, 0))
		self.press_line("Ready", qty=6, station=self.kitchen)
		self.assertEqual(self.where(), (self.plating, "Pending"))

	def test_the_whole_order_served_is_served_wherever_its_dishes_are(self):
		"""« Delivered » said of no station (the desk, a page opened before): the guests have their plates."""
		self.an_order([(1, "Preparing", 0, 0), (1, "Preparing", 0, 0)])
		self.press_line("Ready", station=self.kitchen)
		self.press("Delivered")
		self.assertEqual([self.state(row)[0] for row in self.rows], ["Delivered", "Delivered"])
		self.assertEqual((self.line().kds_step, self.order_status()), (None, "Delivered"))

	def test_what_was_already_served_of_a_line_stays_served_further_on(self):
		"""Four of six were carried before the restaurant drew the next station: the plating station has two to do, not six."""
		self.an_order([(6, "Preparing", 4, 4)])
		self.press("Ready", station=self.kitchen)
		self.assertEqual(self.state()[1:], (4, 4))


class TestTheStepsOfAStation(AChainOfStations):
	def setUp(self):
		super().setUp()
		self.steps(self.kitchen, ["Marinating", "Grilling"], next=self.plating)

	def test_each_step_is_a_press_and_none_goes_back(self):
		self.an_order([(1, "Pending", 0, 0)])
		self.press("Preparing", station=self.kitchen, step="Marinating")
		self.assertEqual((self.line().kds_status, self.line().kds_step), ("Preparing", "Marinating"))
		self.press("Preparing", station=self.kitchen, step="Grilling")
		self.assertEqual(self.line().kds_step, "Grilling")
		self.press("Preparing", station=self.kitchen, step="Marinating")
		self.assertEqual(self.line().kds_step, "Grilling")
		self.assertEqual(self.screen(self.kitchen)[self.rows[0]]["kds_step"], "Grilling")
		self.press("Ready", station=self.kitchen)
		self.assertEqual((self.where(), self.screen(self.plating)[self.rows[0]]["kds_step"]), ((self.plating, "Pending"), None))

	def test_a_press_brings_up_the_dishes_that_are_behind(self):
		self.an_order([(1, "Preparing", 0, 0), (1, "Pending", 0, 0)])
		self.press("Preparing", station=self.kitchen, step="Grilling")
		self.assertEqual([self.line(row).kds_step for row in self.rows], ["Grilling", "Grilling"])

	def test_one_line_takes_a_step(self):
		self.an_order([(1, "Pending", 0, 0), (1, "Pending", 0, 0)])
		self.press_line("Preparing", step="Marinating", station=self.kitchen)
		self.assertEqual([self.line(row).kds_step for row in self.rows], ["Marinating", None])

	def test_a_step_renamed_meanwhile_counts_as_the_first(self):
		self.an_order([(1, "Pending", 0, 0)])
		self.press("Preparing", station=self.kitchen, step="Marinating")
		self.steps(self.kitchen, ["Cutting", "Grilling"], next=self.plating)
		self.press("Preparing", station=self.kitchen, step="Grilling")
		self.assertEqual(self.line().kds_step, "Grilling")

	def test_a_station_in_one_tap_takes_a_dish_begun_before(self):
		self.an_order([(1, "Preparing", 0, 0)])
		self.steps(self.kitchen, [], next=self.plating)
		self.press("Ready", station=self.kitchen)
		self.assertEqual(self.where(), (self.plating, "Pending"))

	def test_a_tablet_sends_no_step_of_its_own_making(self):
		"""The step written is one the flow holds, or none: a name typed by a request is no state of the kitchen."""
		self.an_order([(1, "Pending", 0, 0)])
		self.press("Preparing", station=self.kitchen, step="<b>Anything</b>")
		self.assertEqual((self.line().kds_status, self.line().kds_step), ("Preparing", None))


class TestWhatTheScreensAreTold(AChainOfStations):
	def test_the_first_station_sees_where_its_dish_went_until_its_ticket_is_over(self):
		self.an_order([(1, "Preparing", 0, 0), (1, "Preparing", 0, 0)])
		self.press_line("Ready", station=self.kitchen)
		shown = self.screen(self.kitchen)
		gone = shown[self.rows[0]]
		self.assertEqual(
			(gone["kds_status"], gone["went_to"], gone["went_to_name"], gone["preparation_station"]),
			("Delivered", self.plating, "Plating", self.kitchen),
		)
		self.assertEqual(shown[self.rows[1]]["kds_status"], "Preparing")
		self.press("Ready", station=self.kitchen)
		self.assertIsNone(self.screen(self.kitchen))
		self.assertEqual(set(self.screen(self.plating)), set(self.rows))

	def test_the_screen_of_every_station_has_each_dish_once_where_it_is(self):
		self.an_order([(1, "Preparing", 0, 0), (1, "Preparing", 0, 0)])
		self.press_line("Ready", station=self.kitchen)
		shown = self.screen()
		self.assertEqual(
			[(line["preparation_station"], line["kds_status"]) for line in shown.values()],
			[(self.plating, "Pending"), (self.kitchen, "Preparing")],
		)

	def test_the_next_station_does_not_see_a_dish_before_it_arrives(self):
		self.an_order([(1, "Preparing", 0, 0)])
		self.assertIsNone(self.screen(self.plating))

	def test_each_order_says_the_way_of_its_stations(self):
		self.an_order([(1, "Preparing", 0, 0)])
		ways = self.ticket(self.kitchen)["ways"]
		self.assertEqual(
			ways[self.kitchen],
			{
				"steps": ["Pending", "Preparing", "Ready"],
				"use_runner": 1,
				"next": self.plating,
				"next_label": "Plating",
			},
		)
		self.press("Ready", station=self.kitchen)
		self.assertEqual(self.ticket(self.plating)["ways"][self.plating]["next"], None)

	def test_two_flows_give_the_same_kitchen_two_ways(self):
		away = frappe.new_doc("Service Flow")
		away.update({"restaurant": self.a, "flow_name": "_Test Room flow", "is_active": 1})
		away.append("areas", {"area": self.room_a})
		away.append("stations", {"station": self.kitchen, "ready": "Till", "steps": "Pending\nReady"})
		away.insert()
		self.an_order([(1, "Pending", 0, 0)])
		way = self.ticket(self.kitchen)["ways"][self.kitchen]
		self.assertEqual((way["steps"], way["use_runner"], way["next"]), (["Pending", "Ready"], 0, None))
		self.press("Ready", station=self.kitchen)
		self.assertEqual(self.where(), (self.kitchen, "Ready"))

	def test_the_finished_orders_are_shown_when_asked_at_every_station_they_went_through(self):
		self.an_order([(1, "Preparing", 0, 0)])
		self.press("Ready", station=self.kitchen)
		self.press("Delivered", station=self.plating)
		with as_role("cashier"):
			orders = restaurant_api.get_kds_orders(station=self.kitchen, restaurant=self.a, include_delivered=1)
		self.assertIn(self.name, [order["name"] for order in orders])


class TestAMoveTakenBack(AChainOfStations):
	def setUp(self):
		super().setUp()
		self.steps(self.kitchen, ["Marinating", "Grilling"], next=self.plating)
		self.an_order([(2, "Preparing", 0, 0)])
		self.seen = add_to_date(now_datetime(), minutes=-3).replace(microsecond=0)
		frappe.db.set_value("Sales Invoice Item", self.rows[0], {"kds_step": "Grilling", "kds_seen_at": self.seen})

	def undo(self, status="Preparing", step="Grilling", **more):
		self.press_line(
			status, restore=json.dumps({"ready_qty": 0, "delivered_qty": 0, "step": step}), **more
		)

	def as_it_was(self):
		line = self.line()
		self.assertEqual(
			(self.where(), line.kds_status, line.kds_step, line.kds_seen_at, dish_way.passed(line)),
			((self.kitchen, "Preparing"), "Preparing", "Grilling", self.seen, []),
		)

	def test_the_dish_comes_back_as_it_was(self):
		self.press("Ready", station=self.kitchen)
		self.undo(station=self.kitchen)
		self.as_it_was()

	def test_a_page_opened_before_takes_it_back_without_naming_its_station(self):
		self.press("Ready", station=self.kitchen)
		self.press_line("Preparing", restore=json.dumps({"ready_qty": 0, "delivered_qty": 0}))
		self.as_it_was()

	def test_a_dish_the_next_station_has_begun_stays_there(self):
		self.press("Ready", station=self.kitchen)
		self.press("Preparing", station=self.plating)
		with self.assertRaises(frappe.ValidationError) as caught:
			self.undo(station=self.kitchen)
		self.assertIn("Plating", str(caught.exception))
		self.assertEqual(self.where(), (self.plating, "Preparing"))

	def test_the_second_station_takes_back_its_own_moves_only(self):
		self.press("Ready", station=self.kitchen)
		self.press("Preparing", station=self.plating)
		self.undo("Pending", None, station=self.plating)
		self.assertEqual((self.where(), self.line().kds_status), ((self.plating, "Pending"), "Preparing"))

	def test_a_dish_ready_at_the_last_station_goes_back_to_it(self):
		self.press("Ready", station=self.kitchen)
		self.press("Ready", station=self.plating)
		self.undo("Pending", None, station=self.plating)
		self.assertEqual(self.where(), (self.plating, "Pending"))
		self.assertEqual(self.state()[1:], (0, 0))


class TestWhenTheFlowChangesMeanwhile(AChainOfStations):
	def test_a_next_station_out_of_service_is_passed_over_then_the_end_speaks(self):
		self.steps(self.plating, [], next=self.check)
		self.an_order([(1, "Preparing", 0, 0), (1, "Preparing", 0, 0)])
		frappe.db.set_value("Preparation Station", self.plating, "is_active", 0)
		self.press_line("Ready", station=self.kitchen)
		self.assertEqual(self.where(), (self.check, "Pending"))
		frappe.db.set_value("Preparation Station", self.check, "is_active", 0)
		self.press_line("Ready", row=self.rows[1], station=self.kitchen)
		self.assertEqual(self.where(self.rows[1]), (self.kitchen, "Ready"))

	def test_a_next_station_put_on_paper_is_passed_over_too(self):
		"""No screen shows a dish of a station that works on paper, and nothing prints one that comes from another station: it would be nowhere."""
		self.steps(self.plating, [], next=self.check)
		self.an_order([(1, "Preparing", 0, 0), (1, "Preparing", 0, 0)])
		frappe.db.set_value("Preparation Station", self.plating, "paper_only", 1)
		self.assertEqual(self.ticket(self.kitchen)["ways"][self.kitchen]["next"], self.check)
		self.press_line("Ready", station=self.kitchen)
		self.assertEqual(self.where(), (self.check, "Pending"))
		frappe.db.set_value("Preparation Station", self.check, "paper_only", 1)
		self.press_line("Ready", row=self.rows[1], station=self.kitchen)
		self.assertEqual(self.where(self.rows[1]), (self.kitchen, "Ready"))

	def test_a_dish_that_came_to_a_station_on_paper_goes_along_with_the_whole_ticket(self):
		self.steps(self.plating, [], next=self.check)
		self.an_order([(1, "Preparing", 0, 0)])
		self.press("Ready", station=self.kitchen)
		frappe.db.set_value("Preparation Station", self.plating, "paper_only", 1)
		self.press("Ready")
		self.assertEqual(self.where(), (self.plating, "Ready"), "it hands nothing on: nobody there says when")

	def test_a_dish_at_a_station_taken_out_of_the_flow_finishes_there(self):
		self.an_order([(1, "Preparing", 0, 0)])
		self.press("Ready", station=self.kitchen)
		doc = self.flow()
		doc.set("stations", [row for row in doc.stations if row.station != self.plating])
		next(row for row in doc.stations if row.station == self.kitchen).update({"ready": "Runner", "via": None})
		doc.save()
		self.assertIn(self.rows[0], self.screen(self.plating))
		self.press("Ready", station=self.plating)
		self.assertEqual((self.state()[0], self.runner_line()["preparation_station"]), ("Ready", self.plating))

	def test_a_station_taken_out_from_between_two_finishes_its_dishes_which_then_go_on(self):
		self.steps(self.check, [], next=self.plating)
		self.steps(self.kitchen, ["Preparing"], next=self.check)
		self.an_order([(1, "Preparing", 0, 0), (1, "Preparing", 0, 0)])
		self.press_line("Ready", station=self.kitchen)
		self.assertEqual(self.where()[0], self.check)
		doc = self.flow()
		doc.set("stations", [row for row in doc.stations if row.station != self.check])
		next(row for row in doc.stations if row.station == self.kitchen).via = self.plating
		doc.save()

		self.press_line("Ready", row=self.rows[1], station=self.kitchen)
		self.assertEqual(self.where(self.rows[1])[0], self.plating, "a dish still at the kitchen follows the flow as it is now")
		self.assertIn(self.rows[0], self.screen(self.check))
		way = self.ticket(self.check)["ways"][self.check]
		self.assertEqual((way["next"], way["use_runner"]), (self.plating, 1), "its ticket says where the dish goes")
		self.press("Ready", station=self.check)
		self.assertEqual(self.where(), (self.plating, "Pending"))

	def test_when_those_that_followed_are_gone_too_the_dish_is_told_ready_where_it_is(self):
		self.steps(self.check, [], next=self.plating)
		self.steps(self.kitchen, ["Preparing"], next=self.check)
		self.an_order([(1, "Preparing", 0, 0)])
		self.press("Ready", station=self.kitchen)
		doc = self.flow()
		doc.set("stations", [row for row in doc.stations if row.station not in (self.check, self.plating)])
		next(row for row in doc.stations if row.station == self.kitchen).update({"ready": "Runner", "via": None})
		doc.save()
		self.press("Ready", station=self.check)
		self.assertEqual((self.where()[0], self.state()[0]), (self.check, "Ready"))

	def test_a_station_put_in_the_middle_takes_the_dishes_that_follow(self):
		self.an_order([(1, "Preparing", 0, 0), (1, "Preparing", 0, 0)])
		self.press_line("Ready", station=self.kitchen)
		self.steps(self.check, [], next=self.plating)
		self.steps(self.kitchen, ["Preparing"], next=self.check)
		self.press_line("Ready", row=self.rows[1], station=self.kitchen)
		self.assertEqual((self.where()[0], self.where(self.rows[1])[0]), (self.plating, self.check))

	def test_a_station_that_holds_a_dish_is_put_away_not_deleted(self):
		self.an_order([(1, "Preparing", 0, 0)])
		self.press("Ready", station=self.kitchen)
		self.assertEqual(service_flow.delete_station(self.plating)["kept"], 1)
		self.assertTrue(frappe.db.exists("Preparation Station", self.plating))

	def test_nor_is_it_deleted_from_the_plan_or_from_the_desk(self):
		"""It only received the dish: no line names it in the field the link checks read."""
		self.an_order([(1, "Preparing", 0, 0)])
		self.press("Ready", station=self.kitchen)
		for where, delete in (
			("the plan", lambda: restaurant_api.delete_station(self.plating)),
			("the desk", lambda: frappe.delete_doc("Preparation Station", self.plating)),
		):
			with self.subTest(where), as_role("till_manager"), self.assertRaises(frappe.ValidationError) as caught:
				delete()
			self.assertIn("Plating", str(caught.exception))
		self.assertTrue(frappe.db.exists("Preparation Station", self.plating))
		self.assertIn(self.plating, [row.station for row in self.flow().stations])

	def test_a_site_not_migrated_keeps_the_dish_where_it_is(self):
		self.an_order([(1, "Preparing", 0, 0)])
		with patch.object(dish_way, "available", return_value=False):
			self.press("Ready", station=self.kitchen)
			self.assertEqual(self.ticket(self.kitchen)["ways"][self.kitchen]["next"], None)
		self.assertEqual(self.line().kds_status, "Ready")

	def test_a_history_nobody_can_read_is_no_history(self):
		for text in ("not json", "{}", '["x"]', '[{"to": 1}]', "null"):
			with self.subTest(text=text):
				line = {"kds_passed": text, "preparation_station": "k", "kds_status": "Pending"}
				self.assertEqual((dish_way.passed(line), dish_way.station_of(line)), ([], "k"))


class TestWhoIsTold(AChainOfStations):
	def told(self):
		"""The alerts « dish ready » the tills were sent, by the names of their stations."""
		return [
			call.args[1]["stations"] for call in self.sent.call_args_list if call.args and call.args[0] == dish_ready.EVENT
		]

	def setUp(self):
		super().setUp()
		frappe.db.set_value("Restaurant", self.a, "enable_runner", 0)
		self.sent = self.enterContext(patch.object(frappe, "publish_realtime"))

	def test_the_tills_hear_of_the_dish_once_at_the_last_station(self):
		self.an_order([(1, "Preparing", 0, 0)])
		self.press("Delivered", station=self.kitchen)
		self.assertEqual(self.told(), [])
		self.press("Delivered", station=self.plating)
		self.assertEqual(self.told(), [["Plating"]])

	def test_a_dish_no_screen_of_the_next_station_shows_is_told_since_it_arrived(self):
		self.an_order([(1, "Preparing", 0, 0)])
		sent = add_to_date(now_datetime(), minutes=-20)
		frappe.db.set_value("Sales Invoice Item", self.rows[0], {"kds_sent_at": sent, "kds_seen_at": sent})
		self.press("Ready", station=self.kitchen)
		with patch.object(kitchen_receipt, "screens_in_use", return_value=True):
			since = kitchen_receipt.unseen_since_of_orders([self.name], self.a)
			self.assertGreater(get_datetime(since[self.name]), add_to_date(now_datetime(), minutes=-1))
			# The kitchen's own screen still draws the dish it handed on: that is no receipt of the plating station
			with as_role("cashier"):
				kitchen_events.acknowledge_kitchen_screen(json.dumps(self.rows), self.kitchen)
			self.assertIn(self.name, kitchen_receipt.unseen_since_of_orders([self.name], self.a))
			with as_role("cashier"):
				kitchen_events.acknowledge_kitchen_screen(json.dumps(self.rows), self.plating)
			self.assertEqual(kitchen_receipt.unseen_since_of_orders([self.name], self.a), {})

	def test_the_closing_of_the_service_leaves_no_dish_on_its_way(self):
		self.an_order([(1, "Preparing", 0, 0)])
		self.press("Ready", station=self.kitchen)
		frappe.db.set_value("Sales Invoice", self.name, "docstatus", 1)
		self.assertEqual(service_closing._deliver_paid_dishes(self.a), 1)
		self.assertEqual((self.state()[0], self.line().kds_step), ("Delivered", None))

	def test_a_dish_at_the_stove_is_not_the_runners_whatever_the_old_steps_said(self):
		"""The steps a station had before its flow held them could end before « ready »: the runner was then sent for a dish in progress."""
		ends_early = frappe.get_doc(
			{
				"doctype": "Preparation Workflow",
				"workflow_name": "_Test Ends Early",
				"steps": [{"step_name": "Pending"}, {"step_name": "Preparing"}],
			}
		).insert()
		for station in (self.kitchen, self.plating):
			frappe.db.set_value("Preparation Station", station, "workflow", ends_early.name)
		self.an_order([(1, "Preparing", 0, 0)])
		self.assertIsNone(self.runner_line())
		self.press("Ready", station=self.kitchen)
		self.press("Preparing", station=self.plating)
		self.assertIsNone(self.runner_line())

	def test_the_room_delivers_a_dish_wherever_it_is(self):
		self.an_order([(1, "Preparing", 0, 0)])
		self.press("Ready", station=self.kitchen)
		with as_role("cashier"):
			restaurant_api.mark_items_delivered(self.name)
		self.assertEqual((self.state()[0], self.order_status()), ("Delivered", "Delivered"))


class TestTheTabletOfOneStation(AChainOfStations):
	def tablet(self, station):
		"""The session of a tablet paired to one station."""
		return patch(
			"pos_next.restaurant.devices.screen_device",
			return_value=frappe._dict(restaurant=self.a, station=station, screen="Kitchen"),
		)

	def test_each_tablet_moves_what_is_at_its_station(self):
		self.an_order([(1, "Preparing", 0, 0)])
		with self.tablet(self.kitchen):
			restaurant_api.update_item_kds_status(self.name, self.fx.item, "Ready", row=self.rows[0], station=self.kitchen)
			# Pressed twice: nothing more moves, and nothing is refused
			restaurant_api.update_item_kds_status(self.name, self.fx.item, "Ready", row=self.rows[0], station=self.kitchen)
		self.assertEqual(self.where(), (self.plating, "Pending"))
		with self.tablet(self.plating):
			restaurant_api.update_kds_status(self.name, "Ready")
		self.assertEqual(self.state()[0], "Ready")

	def test_a_tablet_of_another_station_moves_nothing(self):
		self.an_order([(1, "Preparing", 0, 0)])
		self.press("Ready", station=self.kitchen)
		with self.tablet(self.bar), self.assertRaises(frappe.PermissionError):
			restaurant_api.update_item_kds_status(self.name, self.fx.item, "Ready", row=self.rows[0])
		with self.tablet(self.bar), self.assertRaises(frappe.PermissionError):
			restaurant_api.update_item_kds_status(
				self.name, self.fx.item, "Ready", row=self.rows[0], station=self.plating
			)
		self.assertEqual(self.where(), (self.plating, "Pending"))

	def test_the_screen_of_the_flows_still_answers_a_manager_only(self):
		with as_role("Guest"), self.assertRaises(frappe.PermissionError):
			flow_api.get_service_flow(self.a)
