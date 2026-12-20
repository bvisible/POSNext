# //// Neoffice — added file (no upstream equivalent).
"""A dish goes to the station that prepares it for the area of its table (restaurant flow, layer 1).

A restaurant with two kitchens: the ground floor's and the first floor's. The same dish, eaten upstairs, goes to the
upstairs kitchen; a station with no area serves every area; a dish no station serves for its area is reported as
unrouted, never dropped in the first station. The suite builds the restaurant, the areas and the stations, and rolls back.
"""

import frappe
from frappe.tests.utils import FrappeTestCase

from pos_next.restaurant import routing
from pos_next.tests.test_two_restaurants_on_one_site import TwoRestaurants


class TestADishGoesToTheStationThatServesItsArea(TwoRestaurants, FrappeTestCase):
	def setUp(self):
		super().setUp()
		self.ground = self.room_a
		self.upstairs = self.make_room(self.a, label="_Test Upstairs")
		self.terrace = self.make_room(self.a, label="_Test Terrace")
		self.item = frappe.get_all("Item", filters={"disabled": 0, "is_stock_item": 0}, pluck="name", limit=1)[0]
		for name in frappe.get_all("Preparation Station", filters={"restaurant": self.a}, pluck="name"):
			frappe.delete_doc("Preparation Station", name, force=True, ignore_permissions=True)

	def station(self, label, areas=None):
		name = self.make_station(self.a, station_name=label)
		doc = frappe.get_doc("Preparation Station", name)
		doc.append("items", {"item": self.item})
		for area in areas or []:
			doc.append("areas", {"area": area})
		doc.save(ignore_permissions=True)
		return name

	def test_a_station_with_no_area_serves_every_area(self):
		only = self.station("_Test Only kitchen")
		for area in (self.ground, self.upstairs, None):
			self.assertEqual(routing.station_for(self.item, area, self.a), only)

	def test_the_same_dish_goes_to_the_kitchen_of_its_area(self):
		down = self.station("_Test Kitchen down", [self.ground])
		up = self.station("_Test Kitchen up", [self.upstairs])
		self.assertEqual(routing.station_for(self.item, self.ground, self.a), down)
		self.assertEqual(routing.station_for(self.item, self.upstairs, self.a), up)

	def test_a_station_that_names_the_area_beats_one_that_serves_all(self):
		self.station("_Test Kitchen all")
		up = self.station("_Test Kitchen up", [self.upstairs])
		self.assertEqual(routing.station_for(self.item, self.upstairs, self.a), up)

	def test_a_dish_no_station_serves_for_its_area_is_unrouted(self):
		self.station("_Test Kitchen down", [self.ground])
		result = routing.route(self.item, self.terrace, self.a)
		self.assertEqual(result, {"station": None, "status": "unrouted"})

	def test_a_dish_no_station_prepares_is_not_unrouted(self):
		result = routing.route(self.item, self.ground, self.a)
		self.assertEqual(result, {"station": None, "status": "no_station"})

	def test_a_dish_with_no_table_goes_to_a_station_that_prepares_it(self):
		up = self.station("_Test Kitchen up", [self.upstairs])
		self.assertEqual(routing.station_for(self.item, None, self.a), up)
