# //// Neoffice — added file (no upstream equivalent).
"""Who takes the dishes to the table is said by the flows, and nowhere else (25.12.2026). The restaurant had a switch for it too, among the
settings of the till: where it was off, a station the flow gives to a runner had none, and where it was on, a station the flow leaves to the
till told it nothing. The switch follows the flows now; an answer given elsewhere, the start sheet's, is written in them.

Each test rolls back to its savepoint; nothing is committed.
"""

from unittest.mock import patch

import frappe
from frappe.utils import cint

from pos_next.patches.neorestau import the_flows_say_who_takes_the_dishes as migration
from pos_next.restaurant import service_flow
from pos_next.tests.test_table_and_station_edits import as_user
from pos_next.tests.test_the_named_service_flows import FlowsOnTheSite
from pos_next.till_settings import registry


class TheRunnerOfARestaurant(FlowsOnTheSite):
	def switch(self):
		return cint(frappe.db.get_value("Restaurant", self.restaurant, "enable_runner"))

	def ways(self, flow=None):
		return {row.station: (row.ready, row.via) for row in (flow or self.default()).stations}

	def say(self, **ready):
		"""How the default flow says the dishes of a station are ready: `kitchen="Till"`, `bar=("Pass", self.passe)`."""
		doc = self.default()
		for row in doc.stations:
			for label, way in ready.items():
				if row.station == getattr(self, label):
					row.ready, row.via = way if isinstance(way, tuple) else (way, None)
		doc.save()
		return doc


class TestTheSwitchFollowsTheFlows(TheRunnerOfARestaurant):
	def test_it_is_on_as_long_as_one_flow_in_service_has_a_runner_or_a_pass(self):
		self.assertEqual(self.switch(), 1)
		self.say(kitchen="Till")
		self.assertEqual(self.switch(), 0)
		terrace = self.make(
			"_Test Terrace",
			[{"station": self.bar, "ready": "Pass", "via": self.passe}],
			areas=[{"area": self.terrace}],
		)
		self.assertEqual(self.switch(), 1)
		terrace.is_active = 0
		terrace.save()
		self.assertEqual(self.switch(), 0)
		terrace.is_active = 1
		terrace.save()
		terrace.delete()
		self.assertEqual(self.switch(), 0)

	def test_a_restaurant_that_prepares_nothing_yet_keeps_the_one_it_has(self):
		doc = self.default()
		doc.set("stations", [])
		doc.save()
		self.assertEqual(self.switch(), 1)

	def test_the_screens_are_told_only_when_it_changes(self):
		with patch.object(frappe, "publish_realtime") as published:
			self.say(kitchen="Till")
			self.say(kitchen="Till")
		told = [call.args[0] for call in published.call_args_list if call.args]
		self.assertEqual(told.count("pos_restaurant_settings_updated"), 1)

	def test_a_station_made_where_nobody_has_a_runner_is_left_to_the_till(self):
		self.say(kitchen="Till")
		grill = self.station("Grill")
		self.assertEqual(self.ways()[grill], ("Till", None))
		self.assertEqual(self.switch(), 0)

	def test_the_tills_settings_no_longer_ask_it(self):
		self.assertNotIn("enable_runner", [setting.key for setting in registry.SETTINGS])


class TestAnAnswerGivenElsewhere(TheRunnerOfARestaurant):
	"""The start sheet asks « does someone bring the dishes to the tables? » and writes the switch of the restaurant."""

	def answer(self, on, **more):
		with as_user(self.manager):
			doc = frappe.get_doc("Restaurant", self.restaurant)
			doc.update({"enable_runner": on, **more})
			doc.save()

	def test_no_runner_leaves_every_dish_to_the_till_in_every_flow(self):
		self.say(kitchen=("Pass", self.passe))
		terrace = self.make(
			"_Test Terrace", [{"station": self.bar, "ready": "Runner"}], areas=[{"area": self.terrace}]
		)
		self.answer(0)
		self.assertEqual(self.ways(), {self.kitchen: ("Till", None), self.bar: ("Till", None)})
		terrace.reload()
		self.assertEqual(self.ways(terrace), {self.bar: ("Till", None)})
		self.assertEqual(self.switch(), 0)
		self.assertEqual(frappe.db.get_value("Preparation Station", self.kitchen, "use_runner"), 0)

	def test_a_runner_takes_the_dishes_the_flows_left_to_the_till(self):
		self.say(kitchen="Till")
		self.answer(1)
		self.assertEqual(self.ways(), {self.kitchen: ("Runner", None), self.bar: ("Runner", None)})
		self.assertEqual(self.switch(), 1)

	def test_a_dish_that_goes_on_to_another_station_still_does(self):
		plating = self.station("Plating")
		self.say(kitchen=("Station", plating))
		self.answer(0)
		self.assertEqual(self.ways()[self.kitchen], ("Station", plating))
		self.assertEqual(self.ways()[plating], ("Till", None))
		self.answer(1)
		self.assertEqual(self.ways()[self.kitchen], ("Station", plating))
		self.assertEqual(self.ways()[plating], ("Runner", None))

	def test_a_restaurant_saved_for_something_else_leaves_its_flows_alone(self):
		before = self.ways()
		self.answer(1, ask_covers_on_open=0)
		self.assertEqual(self.ways(), before)

	def test_what_the_screen_of_the_flows_shows_is_what_was_answered(self):
		self.answer(0)
		[default] = [flow for flow in service_flow.read(self.restaurant)["flows"] if flow["is_default"]]
		self.assertEqual([row["ready"] for row in default["stations"]], ["Till", "Till"])


class TestTheRestaurantsOfBefore(TheRunnerOfARestaurant):
	def test_one_whose_switch_was_off_says_so_in_its_flows(self):
		"""Its cooks carried the dishes themselves whatever a station said: they press the same button after the update."""
		self.say(kitchen=("Pass", self.passe))
		frappe.db.set_value("Restaurant", self.restaurant, "enable_runner", 0)
		migration.execute()
		self.assertEqual(self.ways(), {self.kitchen: ("Till", None), self.bar: ("Till", None)})
		self.assertEqual(self.switch(), 0)

	def test_one_that_has_a_runner_keeps_what_each_station_says(self):
		before = self.ways()
		migration.execute()
		self.assertEqual(self.ways(), before)
		self.assertEqual(self.switch(), 1)

	def test_one_whose_stations_were_all_without_a_runner_has_none(self):
		self.say(kitchen="Till")
		frappe.db.set_value("Restaurant", self.restaurant, "enable_runner", 1)
		migration.execute()
		self.assertEqual(self.switch(), 0)
