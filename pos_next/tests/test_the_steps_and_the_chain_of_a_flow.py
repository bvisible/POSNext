# //// Neoffice — added file (no upstream equivalent).
"""The flow says it all (asked on 21 and 22.12.2026: one place where the flows are kept, the stations put in them, and the actions of a
station noted in the flow): the steps a station taps for a dish, and the station the dish goes on to when it is done there.

The steps stood on the station, through a list of workflows kept in a window of its own; they are the row's now. A row can hand its dishes
to another station of the same flow, and that one to the next, as far as the restaurant wants. Each test rolls back to its savepoint;
nothing is committed.
"""

import json
import unittest
from unittest.mock import patch

import frappe

from pos_next.api import restaurant as restaurant_api
from pos_next.api import restaurant_setup
from pos_next.api import service_flow as api
from pos_next.patches.neorestau import the_flows_hold_the_steps_of_their_stations as migration
from pos_next.restaurant import flows, service_flow, station_steps
from pos_next.tests.test_table_and_station_edits import as_user
from pos_next.tests.test_the_named_service_flows import FlowsOnTheSite
from pos_next.tests.test_the_named_service_flows import flow as drawn_flow

USUAL = ["Pending", "Preparing", "Ready"]
ONE_TAP = ["Pending", "Ready"]


def row(station, ready="Runner", via=None, steps=()):
	return {"station": station, "ready": ready, "via": via, "steps": list(steps)}


class TestTheWayOfAStation(unittest.TestCase):
	"""The rule alone, on plain data: what a kitchen screen says on its last button, and where the dish goes."""

	CHAIN = drawn_flow(
		"Service",
		default=1,
		stations=[row("kitchen", "Station", "plating"), row("plating", "Station", "check"), row("check", "Pass", "pass")],
	)

	def way(self, station, active, flow=None):
		way = flows.way_of(flow or self.CHAIN, station, active)
		return way["next"], way["ready"], way["via"]

	def test_a_dish_goes_on_to_the_station_the_row_names(self):
		self.assertEqual(self.way("kitchen", ["kitchen", "plating", "check"]), ("plating", "Station", "plating"))
		self.assertEqual(self.way("check", ["kitchen", "plating", "check"]), (None, "Pass", "pass"))

	def test_a_station_out_of_service_is_passed_over(self):
		self.assertEqual(self.way("kitchen", ["kitchen", "check"])[0], "check")

	def test_with_none_left_the_dish_is_told_as_the_end_of_the_chain_says(self):
		self.assertEqual(self.way("kitchen", ["kitchen"]), (None, "Pass", "pass"))
		self.assertEqual(flows.pickup_place(self.CHAIN, "kitchen", ["kitchen"]), "pass")

	def test_a_loop_drawn_by_nobody_does_not_turn_for_ever(self):
		turning = drawn_flow("Service", default=1, stations=[row("a", "Station", "b"), row("b", "Station", "a")])
		self.assertEqual(self.way("a", ["a"], turning), (None, "Runner", None))

	def test_a_station_the_flow_does_not_hold_says_nothing(self):
		self.assertEqual(self.way("grill", ["grill"]), (None, None, None))
		self.assertEqual(flows.way_of(None, "grill", ["grill"])["next"], None)


class TestTheStepsOfAStation(FlowsOnTheSite):
	def steps_in(self, station, flow=None):
		doc = flow or self.default()
		return station_steps.written(next(row.steps for row in doc.stations if row.station == station))

	def told_to_the_screen(self):
		stations = restaurant_api.get_preparation_stations(restaurant=self.restaurant)
		return {station["name"]: station["steps"] for station in stations}

	def write(self, steps, station=None, **more):
		"""The default flow, written by the screen with these steps for the station."""
		station = station or self.kitchen
		screen = service_flow.read(self.restaurant)
		default = next(flow for flow in screen["flows"] if flow["is_default"])
		for held in default["stations"]:
			if held["station"] == station:
				held.update(steps=steps, **more)
		return service_flow.save(default, self.restaurant)

	def test_the_steps_are_written_in_the_flow_and_the_kitchen_screen_follows_them(self):
		self.write(["Pending", "Marinating", "Grilling", "Ready"])
		self.assertEqual(self.steps_in(self.kitchen), ["Pending", "Marinating", "Grilling", "Ready"])
		self.assertEqual(self.told_to_the_screen()[self.kitchen], ["Pending", "Marinating", "Grilling", "Ready"])
		self.write(ONE_TAP)
		self.assertEqual(self.told_to_the_screen()[self.kitchen], ONE_TAP)
		self.assertFalse(frappe.db.get_value("Preparation Station", self.kitchen, "workflow"))

	def test_the_ends_are_always_there_and_a_name_is_tidied(self):
		self.write(["  Dress   the plate "])
		self.assertEqual(self.steps_in(self.kitchen), ["Pending", "Dress the plate", "Ready"])

	def test_the_usual_step_typed_by_hand_is_the_usual_step(self):
		"""Typed in the person's language it would be said to nobody else in theirs, and the screen would not know its colour."""
		frappe.local.lang, kept = "fr", frappe.local.lang
		self.addCleanup(setattr, frappe.local, "lang", kept)
		self.write(["en préparation"])
		self.assertEqual(self.steps_in(self.kitchen), USUAL)

	def test_what_a_row_cannot_hold_is_refused_in_words(self):
		for steps, words in (
			(["Grilling", "grilling"], "twice"),
			(["One", "Two", "Three", "Four", "Five", "Six", "Seven"], "6"),
			(["Ready", "Grilling"], "Ready"),
			(["Delivered"], "Delivered"),
		):
			with self.subTest(steps=steps), self.assertRaises(frappe.ValidationError) as caught:
				self.write(steps)
			self.assertIn(words, str(caught.exception))

	def test_an_editor_opened_before_keeps_the_steps_it_knows_nothing_of(self):
		self.write(["Marinating"])
		screen = service_flow.read(self.restaurant)
		default = next(flow for flow in screen["flows"] if flow["is_default"])
		for held in default["stations"]:
			del held["steps"]
		service_flow.save(default, self.restaurant)
		self.assertEqual(self.steps_in(self.kitchen), ["Pending", "Marinating", "Ready"])

	def test_each_flow_has_its_own_steps(self):
		self.make(
			"_Test Terrace",
			[{"station": self.kitchen, "steps": "Pending\nReady"}],
			areas=[{"area": self.terrace}],
		)
		self.write(["Marinating"])
		loaded = flows.load(self.restaurant)
		terrace = flows.choose(loaded, area=self.terrace)
		hall = flows.choose(loaded, area=self.hall)
		self.assertEqual(flows.way_of(terrace, self.kitchen, [self.kitchen])["steps"], ONE_TAP)
		self.assertEqual(flows.way_of(hall, self.kitchen, [self.kitchen])["steps"], ["Pending", "Marinating", "Ready"])

	def test_a_station_only_another_flow_holds_says_the_steps_it_has_there(self):
		grill = self.station("Grill")
		default = self.default()
		default.set("stations", [held for held in default.stations if held.station != grill])
		default.save()
		self.make("_Test Terrace", [{"station": grill, "steps": "Pending\nReady"}], areas=[{"area": self.terrace}])
		self.assertEqual(station_steps.of(grill), ONE_TAP)

	def test_a_page_opened_before_still_ticks_the_box(self):
		"""The box « One tap » of the old window: it writes the row of the station in every flow that holds it."""
		terrace = self.make("_Test Terrace", [self.kitchen], areas=[{"area": self.terrace}])
		with as_user(self.manager):
			api.set_service_flow_station(self.kitchen, one_tap=1)
		self.assertEqual(self.steps_in(self.kitchen), ONE_TAP)
		self.assertEqual(self.steps_in(self.kitchen, terrace.reload()), ONE_TAP)
		with as_user(self.manager):
			shown = api.set_service_flow_station(self.kitchen, one_tap=0)
		self.assertEqual(self.steps_in(self.kitchen), USUAL)
		self.assertEqual(next(s for s in shown["stations"] if s["name"] == self.kitchen)["one_tap"], 0)

	def test_a_new_station_starts_with_its_steps_in_the_flow(self):
		bar = service_flow.create_station("_Test Steps Bar", "Bar", self.restaurant)["created"]
		grill = service_flow.create_station("_Test Steps Grill", "Kitchen", self.restaurant)["created"]
		self.assertEqual((self.steps_in(bar), self.steps_in(grill)), (ONE_TAP, USUAL))
		self.assertFalse(frappe.db.get_value("Preparation Station", bar, "workflow"))

	def test_a_station_made_for_the_middle_of_a_flow_takes_no_place_of_its_own(self):
		"""The screen puts it between two stations of the flow it draws, and writes that flow itself. Placed at the end of the default flow as
		well, it would stand there with nothing to do when the drawing is given up, or when it is another flow's."""
		with as_user(self.manager):
			made = api.create_service_flow_station("_Test Steps Dressing", "Other", self.restaurant, placed=0)
		shown = next(station for station in made["stations"] if station["name"] == made["created"])
		self.assertEqual((shown["active"], shown["steps"]), (1, USUAL))
		self.assertEqual([held.station for held in self.default().stations], [self.kitchen, self.bar])

	def test_a_station_no_flow_holds_is_shown_with_the_steps_it_will_start_with(self):
		made = service_flow.create_station("_Test Steps Wine", "Bar", self.restaurant, placed=0)
		(shown,) = [station for station in made["stations"] if station["name"] == made["created"]]
		self.assertEqual(shown["steps"], ONE_TAP)

	def test_the_setup_guide_writes_the_steps_in_the_flow(self):
		self.enterContext(patch.dict(frappe.conf, {"neoresto_active": 1}))
		frappe.db.set_value("Preparation Station", self.kitchen, "station_name", "_Test Steps Guide")
		restaurant_setup.create_stations(
			json.dumps(
				[
					{"name": "_Test Steps Guide", "type": "Kitchen", "output": "screen", "steps": ONE_TAP},
					{"name": "_Test Steps Cold", "type": "Kitchen", "output": "screen", "steps": ONE_TAP},
					{"name": "_Test Steps Wine", "type": "Bar", "output": "screen", "steps": None},
				]
			),
			self.restaurant,
		)
		by_label = {s["label"]: s["steps"] for s in service_flow.read(self.restaurant)["stations"]}
		self.assertEqual(by_label["_Test Steps Guide"], ONE_TAP)
		self.assertEqual(by_label["_Test Steps Cold"], ONE_TAP)
		self.assertEqual(by_label["_Test Steps Wine"], ONE_TAP)
		state = {s["station_name"]: s["steps"] for s in restaurant_setup.get_state(self.restaurant)["stations"]}
		self.assertEqual(state["_Test Steps Cold"], ONE_TAP)


class TestADishThatGoesOnToAnotherStation(FlowsOnTheSite):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		cls.plating = cls.station("Plating")
		cls.check = cls.station("Check")

	def chain(self, *rows, **more):
		"""The default flow with these rows, the bar left where it is."""
		doc = self.default()
		doc.set("stations", [row if isinstance(row, dict) else {"station": row} for row in rows])
		doc.update(more)
		return doc.save()

	def refused_chain(self, words, *rows):
		with self.assertRaises(frappe.ValidationError) as caught:
			self.chain(*rows)
		self.assertIn(words, str(caught.exception))

	def test_a_station_hands_its_dishes_to_the_next(self):
		self.chain(
			{"station": self.kitchen, "ready": "Station", "via": self.plating},
			{"station": self.plating, "ready": "Till"},
		)
		(default,) = flows.load(self.restaurant)
		active = [self.kitchen, self.plating]
		self.assertEqual(flows.way_of(default, self.kitchen, active)["next"], self.plating)
		self.assertEqual(flows.way_of(default, self.plating, active)["ready"], "Till")

	def test_what_does_not_hold_together_is_refused_in_words(self):
		self.refused_chain("next", {"station": self.kitchen, "ready": "Station"})
		self.refused_chain("_Test Flows Plating", {"station": self.kitchen, "ready": "Station", "via": self.plating})
		self.refused_chain("itself", {"station": self.kitchen, "ready": "Station", "via": self.kitchen}, self.plating)
		self.refused_chain(
			"forward",
			{"station": self.kitchen, "ready": "Station", "via": self.plating},
			{"station": self.plating, "ready": "Station", "via": self.check},
			{"station": self.check, "ready": "Station", "via": self.kitchen},
		)

	def test_a_pass_and_a_paper_station_are_no_step_of_the_chain(self):
		self.refused_chain(
			"_Test Flows Pass", {"station": self.kitchen, "ready": "Station", "via": self.passe}, self.passe
		)
		frappe.db.set_value("Preparation Station", self.check, "paper_only", 1)
		self.refused_chain("paper", {"station": self.kitchen, "ready": "Station", "via": self.check}, self.check)
		self.refused_chain("paper", {"station": self.check, "ready": "Station", "via": self.plating}, self.plating)

	def on_paper(self, *stations):
		"""The box of the printing settings: whoever ticks it there does not see the flows."""
		for station in stations:
			frappe.db.set_value("Preparation Station", station, "paper_only", 1)

	def test_a_station_put_on_paper_since_takes_no_part_in_the_chain(self):
		self.chain(
			{"station": self.kitchen, "ready": "Station", "via": self.plating},
			{"station": self.plating, "ready": "Station", "via": self.check},
			{"station": self.check, "ready": "Till"},
		)
		self.on_paper(self.plating)
		(default,) = flows.load(self.restaurant)
		active = [self.kitchen, self.plating, self.check]
		self.assertEqual(flows.way_of(default, self.kitchen, active, {self.plating})["next"], self.check)
		way = flows.way_of(default, self.plating, active, {self.plating})
		self.assertEqual((way["next"], way["ready"]), (None, "Till"))
		said = self.problems("next_on_paper")
		self.assertEqual(len(said), 2, "what goes round it, and what it hands on to nobody")
		self.assertIn("_Test Flows Check", said[0])
		self.assertIn("_Test Flows Plating", said[1])
		walk = service_flow.trial(self.burger, self.hall, self.restaurant)
		self.assertEqual(
			[step["title"] for step in walk["steps"]],
			["_Test Flows Kitchen", "_Test Flows Check", frappe._("The till"), "_Test Flows Hall"],
		)

	def test_with_nobody_after_it_the_end_of_the_chain_speaks(self):
		self.chain(
			{"station": self.kitchen, "ready": "Station", "via": self.plating},
			{"station": self.plating, "ready": "Pass", "via": self.passe},
		)
		self.on_paper(self.plating)
		(default,) = flows.load(self.restaurant)
		way = flows.way_of(default, self.kitchen, [self.kitchen, self.plating], {self.plating})
		self.assertEqual((way["next"], way["ready"], way["via"]), (None, "Pass", self.passe))
		self.assertEqual(len(self.problems("next_on_paper")), 1)

	def test_the_flow_it_stands_in_is_still_written(self):
		"""A station made, another one deleted, the flow named anew: none of them is refused for the paper of a third."""
		self.chain(
			{"station": self.kitchen, "ready": "Station", "via": self.plating},
			{"station": self.plating, "ready": "Station", "via": self.check},
			{"station": self.check, "ready": "Till"},
			self.bar,
		)
		self.on_paper(self.check)
		grill = self.station("Grill")
		self.assertIn(grill, [row.station for row in self.default().stations])
		frappe.delete_doc("Preparation Station", self.plating)
		self.assertEqual([row.via for row in self.default().stations if row.station == self.kitchen], [self.check])
		doc = self.default()
		doc.flow_name = "_Test Service Again"
		doc.save()
		# What it never took part in stays refused
		self.on_paper(grill)
		doc = self.default()
		next(row for row in doc.stations if row.station == self.bar).update({"ready": "Station", "via": grill})
		with self.assertRaises(frappe.ValidationError) as caught:
			doc.save()
		self.assertIn("_Test Flows Grill", str(caught.exception))

	def test_the_way_to_a_station_deleted_is_the_way_it_had(self):
		"""Kitchen → plating → the till: with the plating station deleted, the kitchen tells the till, as the plating did."""
		self.chain(
			{"station": self.kitchen, "ready": "Station", "via": self.plating},
			{"station": self.plating, "ready": "Till"},
		)
		frappe.delete_doc("Preparation Station", self.plating)
		(left,) = [held for held in self.default().stations if held.station == self.kitchen]
		self.assertEqual((left.ready, left.via), ("Till", None))

	def test_the_kitchen_screen_of_before_still_stops_at_ready(self):
		"""`use_runner` is what a page opened before reads: a station whose dishes go on does not deliver them itself."""
		self.chain(
			{"station": self.kitchen, "ready": "Station", "via": self.plating},
			{"station": self.plating, "ready": "Till"},
		)
		self.assertEqual(frappe.db.get_value("Preparation Station", self.kitchen, "use_runner"), 1)
		self.assertEqual(frappe.db.get_value("Preparation Station", self.plating, "use_runner"), 0)

	def test_the_trial_walks_the_whole_chain(self):
		self.chain(
			{"station": self.kitchen, "ready": "Station", "via": self.plating},
			{"station": self.plating, "ready": "Pass", "via": self.passe, "steps": "Pending\nReady"},
		)
		walk = service_flow.trial(self.burger, self.hall, self.restaurant)
		self.assertEqual(
			[step["title"] for step in walk["steps"]],
			["_Test Flows Kitchen", "_Test Flows Plating", "_Test Flows Pass", frappe._("A runner"), "_Test Flows Hall"],
		)

	def test_the_trial_of_a_flow_that_would_come_back_says_so(self):
		"""The screen draws no circle; a call made by hand held the server for ever."""
		drawn = {
			"name": self.default().name,
			"flow_name": "Service",
			"is_active": 1,
			"stations": [
				{"station": self.kitchen, "ready": "Station", "via": self.plating},
				{"station": self.plating, "ready": "Station", "via": self.kitchen},
			],
		}
		walked, way_of = iter(range(20)), flows.way_of

		def a_walk_that_ends(*args, **more):
			next(walked)
			return way_of(*args, **more)

		with patch.object(flows, "way_of", a_walk_that_ends), self.assertRaises(frappe.ValidationError) as caught:
			service_flow.trial(self.burger, self.hall, self.restaurant, flow=drawn)
		self.assertIn("forward", str(caught.exception))

	def problems(self, code):
		return [p["text"] for p in service_flow.read(self.restaurant)["problems"] if p["code"] == code]

	def test_a_station_that_only_receives_is_no_station_that_prepares_nothing(self):
		self.chain(
			{"station": self.kitchen, "ready": "Station", "via": self.plating},
			{"station": self.plating, "ready": "Till"},
		)
		self.assertEqual(self.problems("prepares_nothing"), [])

	def test_a_next_station_out_of_service_is_said(self):
		self.chain(
			{"station": self.kitchen, "ready": "Station", "via": self.plating},
			{"station": self.plating, "ready": "Station", "via": self.check},
			{"station": self.check, "ready": "Till"},
		)
		frappe.db.set_value("Preparation Station", self.plating, "is_active", 0)
		(said,) = self.problems("next_out")
		self.assertIn("_Test Flows Plating", said)
		self.assertIn("_Test Flows Check", said)


class TestTheStepsLeaveTheStationsForTheFlows(FlowsOnTheSite):
	def before_the_migration(self):
		frappe.db.sql(
			"update `tabService Flow Station` set steps = null where parent = %s", self.default().name
		)
		frappe.db.set_value("Preparation Workflow", {"is_default": 1}, "is_default", 0)

	def workflow(self, name, steps, **values):
		return self.insert(
			"Preparation Workflow", workflow_name=name, steps=[{"step_name": step} for step in steps], **values
		)

	def rows(self):
		return {held.station: station_steps.written(held.steps) for held in self.default().stations}

	def test_a_bar_in_one_tap_stays_so_and_the_others_keep_their_two(self):
		self.before_the_migration()
		frappe.db.set_value(
			"Preparation Station", self.bar, "workflow", self.workflow("_Test Straight", ONE_TAP)
		)
		migration.execute()
		self.assertEqual(self.rows(), {self.kitchen: USUAL, self.bar: ONE_TAP})

	def test_names_no_kitchen_screen_ever_said_add_no_press(self):
		self.before_the_migration()
		own = self.workflow("_Test Cocktails", ["Pending", "Shaking", "Straining", "Ready"])
		frappe.db.set_value("Preparation Station", self.bar, "workflow", own)
		migration.execute()
		self.assertEqual(self.rows()[self.bar], USUAL)

	def test_it_runs_twice_and_keeps_what_was_chosen_since(self):
		self.before_the_migration()
		migration.execute()
		doc = self.default()
		doc.stations[0].steps = "Pending\nMarinating\nReady"
		doc.save()
		migration.execute()
		self.assertEqual(self.rows()[self.kitchen], ["Pending", "Marinating", "Ready"])

	def test_what_the_screen_reads_before_the_migration_can_be_sent_back_as_it_is(self):
		"""A workflow of before may hold what a flow refuses, "Delivered" after "Ready": the screen is given steps the flow takes."""
		self.before_the_migration()
		own = self.workflow("_Test Cocktails", ["Pending", "Shaking", "Ready", "Delivered"])
		frappe.db.set_value("Preparation Station", self.bar, "workflow", own)
		default = next(flow for flow in service_flow.read(self.restaurant)["flows"] if flow["is_default"])
		self.assertEqual([held["steps"] for held in default["stations"]], [USUAL, USUAL])
		service_flow.save(default, self.restaurant)
		self.assertEqual(self.rows(), {self.kitchen: USUAL, self.bar: USUAL})

	def test_a_site_not_migrated_follows_the_steps_of_before(self):
		self.before_the_migration()
		frappe.db.set_value(
			"Preparation Station", self.bar, "workflow", self.workflow("_Test Straight", ONE_TAP)
		)
		self.assertEqual((station_steps.of(self.bar), station_steps.of(self.kitchen)), (ONE_TAP, USUAL))
