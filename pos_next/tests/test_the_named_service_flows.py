# //// Neoffice — added file (no upstream equivalent).
"""Several named flows per restaurant: which flow an order takes, who prepares a dish there, how it is told ready, and what a flow refuses
(22.12.2026). The cases are those written with the restaurant's owner (rooms and takeaway, one station in two flows, a station for what
nobody prepares, a pass in the middle, a flow put aside, a self-service), then the migration from the stations of before.

Each test rolls back to its savepoint; nothing is committed.
"""

import unittest
from unittest.mock import patch

import frappe

from pos_next.patches import the_restaurants_get_their_service_flow as migration
from pos_next.restaurant import flows, routing
from pos_next.tests import test_till_writes_need_the_till as till_fixtures
from pos_next.tests.test_table_and_station_edits import TheFloorAndItsUsers


def flow(name, default=0, active=1, tills=(), areas=(), kind="Any", stations=(), fallback=None):
	return {
		"name": name,
		"flow_name": name,
		"is_default": default,
		"is_active": active,
		"order_type": kind,
		"tills": list(tills),
		"areas": list(areas),
		"stations": [
			row if isinstance(row, dict) else {"station": row, "ready": "Runner", "via": None}
			for row in stations
		],
		"default_station": fallback,
	}


class TestWhichFlowAnOrderTakes(unittest.TestCase):
	"""The rule alone, on plain data: the very cases the till's own copy is held to (stationRouting.spec.js)."""

	def taken(self, drawn, **order):
		found = flows.choose(drawn, **order)
		return found and found["name"]

	def test_the_default_takes_what_no_other_flow_takes(self):
		drawn = [flow("Service", default=1), flow("Terrace", areas=["terrace"])]
		self.assertEqual(self.taken(drawn, area="hall"), "Service")
		self.assertEqual(self.taken(drawn), "Service")
		self.assertEqual(self.taken(drawn, area="terrace"), "Terrace")

	def test_takeaway_and_on_site_are_told_apart(self):
		drawn = [flow("Service", default=1), flow("Away", kind="Takeaway"), flow("Here", kind="On site")]
		self.assertEqual(self.taken(drawn, takeaway=True), "Away")
		self.assertEqual(self.taken(drawn, takeaway=False), "Here")

	def test_the_flow_that_names_the_most_wins_then_the_oldest(self):
		drawn = [
			flow("Service", default=1),
			flow("Bar till", tills=["bar"]),
			flow("Terrace", areas=["terrace"]),
			flow("Bar till on the terrace", tills=["bar"], areas=["terrace"]),
		]
		self.assertEqual(self.taken(drawn, till="bar", area="terrace"), "Bar till on the terrace")
		self.assertEqual(self.taken(drawn[:3], till="bar", area="terrace"), "Bar till")

	def test_a_flow_put_aside_takes_nothing(self):
		drawn = [flow("Service", default=1), flow("Brunch", active=0, areas=["hall"])]
		self.assertEqual(self.taken(drawn, area="hall"), "Service")

	def test_a_restaurant_with_no_flow_has_none(self):
		self.assertIsNone(self.taken([]))


class TestWhoPreparesInAFlow(unittest.TestCase):
	ACTIVE = ("kitchen", "bar", "grill")

	def at(self, drawn, by_item=(), by_group=(), active=None, counter=False):
		found = flows.place(drawn, set(by_item), set(by_group), active or self.ACTIVE, counter)
		return found["station"], found["status"]

	def test_the_first_station_of_the_flow_that_prepares_it(self):
		both = {"kitchen", "grill"}
		self.assertEqual(
			self.at(flow("A", stations=["grill", "kitchen"]), by_group=both), ("grill", "routed")
		)
		self.assertEqual(
			self.at(flow("B", stations=["kitchen", "grill"]), by_group=both), ("kitchen", "routed")
		)

	def test_a_station_that_names_the_dish_beats_one_that_names_its_family(self):
		drawn = flow("A", stations=["kitchen", "grill"])
		self.assertEqual(self.at(drawn, by_item={"grill"}, by_group={"kitchen"}), ("grill", "routed"))

	def test_what_nobody_prepares_goes_to_the_station_the_flow_says_else_is_served_as_it_is(self):
		self.assertEqual(self.at(flow("A", stations=["kitchen", "bar"], fallback="bar")), ("bar", "routed"))
		self.assertEqual(self.at(flow("A", stations=["kitchen", "bar"])), (None, "no_station"))

	def test_a_dish_only_another_flow_prepares_is_said_not_lost(self):
		self.assertEqual(self.at(flow("A", stations=["bar"]), by_group={"kitchen"}), (None, "unrouted"))

	def test_a_self_service_prepares_nothing(self):
		self.assertEqual(self.at(flow("A"), by_group={"kitchen"}), (None, "no_station"))

	def test_a_station_out_of_service_receives_nothing(self):
		drawn = flow("A", stations=["grill", "kitchen"])
		self.assertEqual(
			self.at(drawn, by_group={"grill", "kitchen"}, active=["kitchen", "bar"]), ("kitchen", "routed")
		)

	def test_at_the_counter_a_station_whose_box_is_ticked_does_not_see_its_dishes(self):
		"""Asked on 25.12.2026: whoever rings the coffee up makes it and hands it over."""
		bar = {"station": "bar", "ready": "Till", "via": None, "served_at_counter": 1}
		drawn = flow("A", stations=["kitchen", bar], fallback="bar")
		self.assertEqual(self.at(drawn, by_group={"bar"}, counter=True), (None, "served"))
		self.assertEqual(self.at(drawn, by_group={"kitchen"}, counter=True), ("kitchen", "routed"))
		self.assertEqual(self.at(drawn, counter=True), (None, "served"), "what nobody prepares is the bar's too")
		self.assertEqual(self.at(drawn, by_group={"bar"}), ("bar", "routed"), "a table's coffee goes to the bar")
		self.assertEqual(
			self.at(flow("B", stations=["kitchen", "bar"]), by_group={"bar"}, counter=True), ("bar", "routed")
		)

	def test_the_same_station_hands_its_dishes_over_as_each_flow_says(self):
		room = flow("Room", stations=[{"station": "kitchen", "ready": "Pass", "via": "pass"}])
		away = flow("Away", stations=[{"station": "kitchen", "ready": "Till", "via": None}])
		self.assertEqual(flows.pickup_place(room, "kitchen"), "pass")
		self.assertEqual(flows.pickup_place(away, "kitchen"), "kitchen")
		self.assertEqual(flows.pickup_place(None, "kitchen"), "kitchen")


class FlowsOnTheSite(TheFloorAndItsUsers):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		cls.restaurant = cls.insert("Restaurant", restaurant_name="_Test Named Flows", company=cls.company)
		cls.hall = cls.insert("Restaurant Area", restaurant=cls.restaurant, area_name="_Test Flows Hall")
		cls.terrace = cls.insert(
			"Restaurant Area", restaurant=cls.restaurant, area_name="_Test Flows Terrace"
		)
		with patch.object(till_fixtures, "ITEM", "_PNXT named flows burger"):
			cls.burger = till_fixtures._item(cls.company)
		cls.kitchen = cls.station("Kitchen", items=[{"item": cls.burger}])
		cls.bar = cls.station("Bar", station_type="Bar", use_runner=0)
		cls.passe = cls.station("Pass", station_type="Pass")

	@classmethod
	def station(cls, label, **values):
		return cls.insert(
			"Preparation Station", restaurant=cls.restaurant, station_name=f"_Test Flows {label}", **values
		)

	def default(self):
		return frappe.get_doc("Service Flow", {"restaurant": self.restaurant, "is_default": 1})

	def make(self, name, stations=(), **more):
		doc = frappe.new_doc("Service Flow")
		doc.update({"restaurant": self.restaurant, "flow_name": name, "is_active": 1, **more})
		doc.set("stations", [row if isinstance(row, dict) else {"station": row} for row in stations])
		return doc.insert()

	def refused(self, words, name="_Test Refused", **values):
		with self.assertRaises(frappe.ValidationError) as caught:
			self.make(name, **values)
		self.assertIn(words, str(caught.exception))


class TestTheFlowsOfARestaurant(FlowsOnTheSite):
	def test_the_stations_made_joined_the_default_flow_each_with_its_way_and_the_pass_did_not(self):
		doc = self.default()
		self.assertEqual(
			[(row.station, row.ready) for row in doc.stations], [(self.kitchen, "Runner"), (self.bar, "Till")]
		)

	def test_a_dish_follows_the_flow_of_its_order(self):
		grill = self.station("Grill", items=[{"item": self.burger}])
		self.make("_Test Terrace", [grill], areas=[{"area": self.terrace}])
		self.assertEqual(routing.station_for(self.burger, self.hall, self.restaurant), self.kitchen)
		self.assertEqual(routing.station_for(self.burger, self.terrace, self.restaurant), grill)

	def test_a_flow_without_the_kitchen_says_the_dish_is_sent_nowhere(self):
		self.make("_Test Away", [self.bar], order_type="Takeaway")
		self.assertEqual(
			routing.route(self.burger, restaurant=self.restaurant, takeaway=True),
			{"station": None, "status": "unrouted"},
		)

	def test_the_kitchen_screen_stops_at_ready_where_one_flow_has_a_runner(self):
		self.assertEqual(frappe.db.get_value("Preparation Station", self.bar, "use_runner"), 0)
		doc = self.make(
			"_Test Terrace",
			[{"station": self.bar, "ready": "Pass", "via": self.passe}],
			areas=[{"area": self.terrace}],
		)
		self.assertEqual(frappe.db.get_value("Preparation Station", self.bar, "use_runner"), 1)
		doc.is_active = 0
		doc.save()
		self.assertEqual(frappe.db.get_value("Preparation Station", self.bar, "use_runner"), 0)

	def test_a_station_deleted_leaves_the_flows_and_its_dishes_are_the_runners(self):
		doc = self.default()
		doc.stations[0].update({"ready": "Pass", "via": self.passe})
		doc.default_station = self.bar
		doc.save()
		frappe.delete_doc("Preparation Station", self.passe)
		frappe.delete_doc("Preparation Station", self.bar)
		doc.reload()
		self.assertEqual(
			[(row.station, row.ready, row.via) for row in doc.stations], [(self.kitchen, "Runner", None)]
		)
		self.assertFalse(doc.default_station)


class TestWhatAFlowRefuses(FlowsOnTheSite):
	def test_a_flow_that_says_no_order_and_two_that_say_the_same(self):
		self.refused("Say which orders take the flow")
		self.make("_Test Away", [self.bar], order_type="Takeaway")
		self.refused("already takes these very orders", order_type="Takeaway")

	def test_a_name_twice_and_no_name(self):
		self.make("_Test Away", order_type="Takeaway")
		self.refused("already called", name="_TEST away", order_type="On site")
		self.refused("Name the flow", name="  ", order_type="On site")

	def test_a_station_twice_a_pass_not_said_and_one_that_is_itself(self):
		self.refused("stands once", stations=[self.bar, self.bar], order_type="Takeaway")
		self.refused("which pass", stations=[{"station": self.bar, "ready": "Pass"}], order_type="Takeaway")
		self.refused(
			"to itself",
			stations=[{"station": self.bar, "ready": "Pass", "via": self.bar}],
			order_type="Takeaway",
		)

	def test_a_room_or_a_station_of_another_restaurant(self):
		other = self.insert("Restaurant", restaurant_name="_Test Other Flows", company=self.company)
		room = self.insert("Restaurant Area", restaurant=other, area_name="_Test Other Room")
		theirs = self.insert("Preparation Station", restaurant=other, station_name="_Test Other Kitchen")
		self.refused("another restaurant", areas=[{"area": room}])
		self.refused("another restaurant", stations=[theirs], order_type="Takeaway")

	def test_a_station_for_the_rest_that_is_not_in_the_flow(self):
		self.refused(
			"must be one of the flow",
			stations=[self.bar],
			default_station=self.kitchen,
			order_type="Takeaway",
		)

	def test_the_default_flow_is_neither_put_aside_nor_deleted_and_stays_the_only_one(self):
		doc = self.default()
		doc.is_active = 0
		with self.assertRaises(frappe.ValidationError):
			doc.save()
		with self.assertRaises(frappe.ValidationError):
			frappe.delete_doc("Service Flow", doc.name)
		second = self.make("_Test Away", order_type="Takeaway", is_default=1)
		self.assertEqual(second.is_default, 0)

	def test_a_restaurant_deleted_takes_its_flows_along(self):
		"""One made by mistake stayed for ever (24.12.2026): its default flow is deleted by nobody, and a flow holds its restaurant back."""
		self.make("_Test Away", [self.bar], order_type="Takeaway")
		for doctype, names in (
			("Preparation Station", (self.kitchen, self.bar, self.passe)),
			("Restaurant Area", (self.hall, self.terrace)),
			("Restaurant", (self.restaurant,)),
		):
			for name in names:
				frappe.delete_doc(doctype, name)
		self.assertFalse(frappe.get_all("Service Flow", {"restaurant": self.restaurant}))


class TestTheMigration(FlowsOnTheSite):
	def start_again(self):
		"""The stations as a site had them before the flows: no flow at all."""
		for table in ("Service Flow Station", "Service Flow Area", "Service Flow Till", "Service Flow"):
			names = frappe.get_all("Service Flow", {"restaurant": self.restaurant}, pluck="name")
			column = "name" if table == "Service Flow" else "parent"
			frappe.db.delete(table, {column: ["in", names or [""]]})

	def made(self, named=None):
		self.start_again()
		with patch.object(migration, "_rooms_named", return_value=named or {}):
			names = migration.build_for(self.restaurant)
		return [frappe.get_doc("Service Flow", name) for name in names]

	def test_one_flow_with_every_station_in_the_way_it_had_and_twice_makes_nothing_more(self):
		(only,) = self.made()
		self.assertEqual(only.is_default, 1)
		self.assertEqual(
			[(row.station, row.ready) for row in only.stations],
			[(self.kitchen, "Runner"), (self.bar, "Till")],
		)
		self.assertEqual(migration.build_for(self.restaurant), [])

	def test_a_restaurant_that_had_no_runner_leaves_every_dish_to_the_till(self):
		"""Its stations say « runner », as each does until somebody unticks it: the switch of the restaurant said that nobody carries anything (25.12.2026)."""
		frappe.db.set_value("Restaurant", self.restaurant, "enable_runner", 0)
		(only,) = self.made()
		self.assertEqual([row.ready for row in only.stations], ["Till", "Till"])
		self.assertEqual(frappe.db.get_value("Restaurant", self.restaurant, "enable_runner"), 0)
		on_the_pass = frappe._dict(name=self.kitchen, use_runner=1, via_pass=self.passe)
		self.assertEqual(migration._placed(on_the_pass, runner=0), {"station": self.kitchen, "ready": "Till"})
		self.assertEqual(
			migration._placed(on_the_pass, runner=1), {"station": self.kitchen, "ready": "Pass", "via": self.passe}
		)

	def test_the_stations_that_named_rooms_keep_them(self):
		grill = self.station("Grill", items=[{"item": self.burger}])
		service, hall, terrace = self.made({grill: [self.terrace], self.kitchen: [self.hall]})
		self.assertEqual([row.area for row in hall.areas], [self.hall])
		self.assertEqual([row.station for row in hall.stations], [self.kitchen, self.bar])
		self.assertEqual([row.area for row in terrace.areas], [self.terrace])
		self.assertEqual([row.station for row in terrace.stations], [grill, self.bar])
		self.assertEqual(routing.station_for(self.burger, self.hall, self.restaurant), self.kitchen)
		self.assertEqual(routing.station_for(self.burger, self.terrace, self.restaurant), grill)
		# A dish with no table went to the oldest station that prepares it, and still does
		self.assertEqual(routing.station_for(self.burger, None, self.restaurant), self.kitchen)
		self.assertEqual(len(service.stations), 3)

	def test_a_restaurant_with_no_station_gets_none(self):
		bare = self.insert("Restaurant", restaurant_name="_Test Bare Flows", company=self.company)
		self.assertEqual(migration.build_for(bare), [])
