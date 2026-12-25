# //// Neoffice — added file (no upstream equivalent).
"""A station that prepares nothing hands its tickets over in ONE tap (asked on 24.12.2026 for a bar, which pours a drink and serves it).

The steps of a station say it: nothing between "to do" and "ready". They are noted in the flow that holds the station (25.12.2026); the
kitchen screen is told them and its button follows them (POS/src/utils/kitchenRunner.js); a new bar starts that way, and the bars that
were there take it once. Each test rolls back to its savepoint; nothing is committed.
"""

import frappe

from pos_next.api import restaurant as restaurant_api
from pos_next.api import service_flow as api
from pos_next.patches.neorestau import the_bars_hand_over_in_one_tap as migration
from pos_next.restaurant import service_flow, station_steps
from pos_next.tests.test_table_and_station_edits import as_user
from pos_next.tests.test_the_named_service_flows import FlowsOnTheSite

USUAL = ["Pending", "Preparing", "Ready"]
ONE_TAP = ["Pending", "Ready"]


class TestAStationInOneTap(FlowsOnTheSite):
	def setUp(self):
		super().setUp()
		# Whatever the site does for the stations that never said their steps, it is not what these tests are about
		frappe.db.set_value("Preparation Workflow", {"is_default": 1}, "is_default", 0)
		self.note(self.kitchen, USUAL)
		self.note(self.bar, USUAL)

	def note(self, station, steps):
		"""The steps of a station as its flows hold them; none for a flow made before they were there."""
		frappe.db.set_value(
			"Service Flow Station", {"station": station}, "steps", "\n".join(steps) if steps else None
		)

	def steps(self):
		"""What the kitchen screen is told, by station."""
		stations = restaurant_api.get_preparation_stations(restaurant=self.restaurant)
		return {station["name"]: station["steps"] for station in stations}

	def shown(self):
		"""What the box says, by station."""
		return {row["name"]: row["one_tap"] for row in service_flow.read(self.restaurant)["stations"]}

	def workflow(self, name, steps, **values):
		"""The steps as a station said them before the flows did."""
		return self.insert(
			"Preparation Workflow", workflow_name=name, steps=[{"step_name": step} for step in steps], **values
		)

	def test_the_box_writes_the_steps_the_kitchen_screen_reads_and_takes_them_back(self):
		self.assertEqual((self.steps()[self.kitchen], self.shown()[self.kitchen]), (USUAL, 0))
		with as_user(self.manager):
			ticked = api.set_service_flow_station(self.kitchen, one_tap=1)
		row = next(row for row in ticked["stations"] if row["name"] == self.kitchen)
		self.assertEqual((row["one_tap"], row["active"]), (1, 1))
		self.assertEqual(self.steps()[self.kitchen], ONE_TAP)

		with as_user(self.manager):
			api.set_service_flow_station(self.kitchen, one_tap=0)
		self.assertEqual((self.steps()[self.kitchen], self.shown()[self.kitchen]), (USUAL, 0))

	def test_a_station_put_away_keeps_its_steps(self):
		with as_user(self.manager):
			api.set_service_flow_station(self.kitchen, one_tap=1)
			api.set_service_flow_station(self.kitchen, active=0)
		self.assertEqual(self.shown()[self.kitchen], 1)
		self.assertEqual(frappe.db.get_value("Preparation Station", self.kitchen, "is_active"), 0)

	def test_the_box_is_taken_off_even_where_every_station_started_in_one_tap(self):
		"""The site's default workflow could itself be in one tap: taking the box off gives the station steps of its own."""
		self.workflow("_Test Straight", ONE_TAP, is_default=1)
		self.note(self.kitchen, None)
		self.assertEqual(self.shown()[self.kitchen], 1)
		with as_user(self.manager):
			api.set_service_flow_station(self.kitchen, one_tap=0)
		self.assertEqual((self.steps()[self.kitchen], self.shown()[self.kitchen]), (USUAL, 0))

	def test_a_step_of_the_restaurants_own_is_a_tap(self):
		self.note(self.bar, ["Pending", "Shaking", "Ready"])
		self.assertEqual(self.shown()[self.bar], 0)

	def test_a_new_bar_starts_in_one_tap_wherever_it_is_made_and_a_kitchen_does_not(self):
		with as_user(self.manager):
			made = {
				"the screen's bar": service_flow.create_station("_Test Tap 1", "Bar", self.restaurant)[
					"created"
				],
				"the plan's bar": restaurant_api.create_station(
					"_Test Tap 2", station_type="Bar", restaurant=self.restaurant
				)["name"],
				"the screen's kitchen": service_flow.create_station(
					"_Test Tap 3", "Kitchen", self.restaurant
				)["created"],
				"the plan's kitchen": restaurant_api.create_station(
					"_Test Tap 4", restaurant=self.restaurant
				)["name"],
			}
		shown = self.shown()
		self.assertEqual(
			{label: shown[name] for label, name in made.items()},
			{"the screen's bar": 1, "the plan's bar": 1, "the screen's kitchen": 0, "the plan's kitchen": 0},
		)

	def test_a_new_restaurant_starts_with_its_bar_in_one_tap(self):
		empty = self.insert("Restaurant", restaurant_name="_Test Empty Taps", company=self.company)
		kitchen, bar, _passe = service_flow.ensure_defaults(empty)
		shown = {row["name"]: row["one_tap"] for row in service_flow.read(empty)["stations"]}
		self.assertEqual((shown[kitchen], shown[bar]), (0, 1))

	def test_the_bars_of_before_take_it_once_unless_they_chose_their_steps(self):
		own = self.workflow("_Test Cocktails", USUAL)
		chosen = self.station("Cocktails", station_type="Bar", workflow=own)
		for station in (self.kitchen, self.bar, chosen):
			self.note(station, None)
		migration.execute()
		shown = self.shown()
		self.assertEqual((shown[self.bar], shown[self.kitchen], shown[chosen]), (1, 0, 0))

		self.note(self.bar, USUAL)
		migration.execute()
		self.assertEqual(self.shown()[self.bar], 0, "steps chosen since are never written over")

	def test_the_trial_says_the_steps_in_the_kitchens_words(self):
		frappe.local.lang, kept = "fr", frappe.local.lang
		self.addCleanup(setattr, frappe.local, "lang", kept)
		said = service_flow.trial(self.burger, restaurant=self.restaurant)["steps"][0]["text"]
		self.assertIn("À faire → En préparation → À livrer", said)
		station_steps.set_one_tap(self.kitchen, True)
		said = service_flow.trial(self.burger, restaurant=self.restaurant)["steps"][0]["text"]
		self.assertIn("À faire → À livrer", said)

	def test_who_may_change_it(self):
		with as_user(self.cashier), self.assertRaises(frappe.PermissionError):
			api.set_service_flow_station(self.bar, one_tap=1)
