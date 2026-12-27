# //// Neoffice — added file (no upstream equivalent).
"""The « Stations and flows » screen: it reads the flows with their stations, writes a flow whole, and tries a dish over the flow being
drawn without writing (21.12.2026, several named flows on 22.12.2026). Each test rolls back to its savepoint; nothing is committed.
"""

import json
from unittest.mock import patch

import frappe

from pos_next.api import restaurant as restaurant_api
from pos_next.api import service_flow as api
from pos_next.restaurant import routing, service_flow, station_steps
from pos_next.tests import test_till_writes_need_the_till as till_fixtures
from pos_next.tests.test_table_and_station_edits import as_user
from pos_next.tests.test_the_named_service_flows import FlowsOnTheSite


class TestTheServiceFlowEditor(FlowsOnTheSite):
	def read(self):
		return service_flow.read(self.restaurant)

	def drawn(self, **values):
		return {
			"flow_name": "_Test Terrace",
			"is_active": 1,
			"order_type": "Any",
			"tills": [],
			"areas": [self.terrace],
			"stations": [{"station": self.kitchen, "ready": "Pass", "via": self.passe}],
			"default_station": None,
			**values,
		}

	def test_the_read_gathers_the_flows_the_stations_the_rooms(self):
		screen = self.read()
		(only,) = screen["flows"]
		self.assertEqual((only["is_default"], len(only["stations"])), (1, 2))
		kitchen = next(row for row in screen["stations"] if row["name"] == self.kitchen)
		self.assertEqual((kitchen["dishes"], kitchen["active"]), (1, 1))
		self.assertEqual({room["name"] for room in screen["rooms"]}, {self.hall, self.terrace})

	def test_a_flow_is_written_whole_then_changed_then_removed(self):
		screen = service_flow.save(self.drawn(), self.restaurant)
		made = next(row for row in screen["flows"] if row["name"] == screen["saved"])
		self.assertEqual(made["areas"], [self.terrace])
		# The page sent no steps for the kitchen, as one opened before they were in the flow: it takes those it has elsewhere
		self.assertEqual(
			made["stations"],
			[
				{
					"station": self.kitchen,
					"ready": "Pass",
					"via": self.passe,
					"steps": station_steps.of(self.kitchen),
					"served_at_counter": 0,
				}
			],
		)
		changed = service_flow.save(
			self.drawn(name=made["name"], areas=[], order_type="Takeaway", stations=[]), self.restaurant
		)
		again = next(row for row in changed["flows"] if row["name"] == made["name"])
		self.assertEqual((again["areas"], again["order_type"], again["stations"]), ([], "Takeaway", []))
		left = service_flow.delete(made["name"])
		self.assertEqual([row["is_default"] for row in left["flows"]], [1])

	def test_a_flow_of_another_restaurant_is_not_written(self):
		other = self.insert("Restaurant", restaurant_name="_Test Other Editor", company=self.company)
		with self.assertRaises(frappe.PermissionError):
			service_flow.save(self.drawn(name=self.default().name), other)

	def test_the_trial_walks_the_flow_being_drawn_and_writes_nothing(self):
		before = frappe.db.count("Service Flow")
		walk = service_flow.trial(self.burger, self.terrace, self.restaurant, flow=self.drawn())
		self.assertEqual(walk["flow"], "_Test Terrace")
		self.assertEqual(
			[step["title"] for step in walk["steps"]],
			["_Test Flows Kitchen", "_Test Flows Pass", frappe._("A runner"), "_Test Flows Terrace"],
		)
		self.assertEqual(frappe.db.count("Service Flow"), before)
		# The same dish in the hall takes the default flow, as it stands
		hall = service_flow.trial(self.burger, self.hall, self.restaurant, flow=self.drawn())
		self.assertEqual(hall["flow"], self.default().flow_name)

	def test_the_trial_says_when_the_dish_would_be_sent_nowhere(self):
		walk = service_flow.trial(
			self.burger, self.terrace, self.restaurant, flow=self.drawn(stations=[{"station": self.bar}])
		)
		self.assertIn("_Test Terrace", walk["warning"])
		self.assertEqual(walk["steps"], [])

	def test_a_station_is_made_put_out_of_service_and_removed(self):
		made = service_flow.create_station("_Test Flow Grill", "Kitchen", self.restaurant)["created"]
		self.assertIn(made, [row["station"] for row in self.read()["flows"][0]["stations"]])
		with self.assertRaises(frappe.ValidationError):
			service_flow.create_station("_Test Flow Grill", "Kitchen", self.restaurant)
		out = service_flow.set_station_active(made, 0)
		self.assertEqual(next(row for row in out["stations"] if row["name"] == made)["active"], 0)
		service_flow.delete_station(made)
		self.assertFalse(frappe.db.exists("Preparation Station", made))

	def test_the_floor_plan_removes_a_station_that_a_flow_has_and_no_sale_names(self):
		"""24.12.2026: every new station is in the restaurant's flow, and the plan took that for a dish it had prepared."""
		made = service_flow.create_station("_Test Flow Grill", "Kitchen", self.restaurant)["created"]
		with patch("pos_next.api.cash_entry.require_till_user"):
			restaurant_api.delete_station(made)
		self.assertFalse(frappe.db.exists("Preparation Station", made))
		self.assertNotIn(made, [row["station"] for flow in self.read()["flows"] for row in flow["stations"]])

	def test_a_station_the_plan_refuses_to_remove_stays_in_its_flow(self):
		made = service_flow.create_station("_Test Flow Grill", "Kitchen", self.restaurant)["created"]
		with (
			patch("pos_next.api.cash_entry.require_till_user"),
			patch("pos_next.restaurant.removal.is_named_elsewhere", return_value=True),
			self.assertRaises(frappe.ValidationError),
		):
			restaurant_api.delete_station(made)
		self.assertIn(made, [row["station"] for row in self.read()["flows"][0]["stations"]])

	def test_a_station_the_sales_name_is_kept_out_of_service(self):
		real = frappe.db.exists

		def used(doctype, name=None, *args, **kwargs):
			return True if doctype == "Sales Invoice Item" else real(doctype, name, *args, **kwargs)

		with patch.object(frappe.db, "exists", side_effect=used):
			kept = service_flow.delete_station(self.bar)
		self.assertEqual(kept["kept"], 1)
		self.assertEqual(frappe.db.get_value("Preparation Station", self.bar, "is_active"), 0)

	def test_a_station_that_prepares_nothing_is_said_once(self):
		service_flow.save(self.drawn(stations=[{"station": self.bar}]), self.restaurant)
		said = [p for p in self.read()["problems"] if p["code"] == "prepares_nothing"]
		self.assertEqual([p["station"] for p in said], [self.bar])

	def test_a_new_restaurant_starts_with_its_stations_and_their_flow(self):
		empty = self.insert("Restaurant", restaurant_name="_Test Empty Flow", company=self.company)
		made = service_flow.ensure_defaults(empty)
		self.assertEqual(len(made), 3)
		(only,) = service_flow.read(empty)["flows"]
		self.assertEqual([row["station"] for row in only["stations"]], made[:2])
		self.assertEqual(service_flow.ensure_defaults(empty), [])

	def test_the_stations_of_a_site_older_than_its_restaurants_are_not_doubled(self):
		# Such stations name no restaurant until the patch attaches them: « Kitchen » made again beside them stopped the migration
		default = self.insert("Restaurant", restaurant_name="_Test Older Site", company=self.company)
		frappe.db.set_value("Preparation Station", self.bar, "restaurant", None)
		with patch("pos_next.restaurant.scope.default_restaurant", return_value=default):
			self.assertEqual(service_flow.ensure_defaults(default), [])

	def test_who_may_read_and_who_may_write(self):
		with as_user(self.cashier):
			self.assertTrue(api.get_service_flow(self.restaurant)["flows"])
			with self.assertRaises(frappe.PermissionError):
				api.save_service_flow(json.dumps(self.drawn()), self.restaurant)
			with self.assertRaises(frappe.PermissionError):
				api.delete_service_flow(self.default().name)
		with as_user(self.manager):
			saved = api.save_service_flow(json.dumps(self.drawn()), self.restaurant)["saved"]
			api.delete_service_flow(saved)
		with as_user("Guest"), self.assertRaises(frappe.PermissionError):
			api.get_service_flow(self.restaurant)


class TestTheDishesOfTheCardWithoutAStation(FlowsOnTheSite):
	"""An article of the card that no station prepares is served as it is, with no ticket: right for a pack of gum, not for a salad the kitchen never saw (27.12.2026: its item
	group was the site's usual one, which no station had). The screen names them, and gives each a station on the spot."""

	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		with patch.object(till_fixtures, "ITEM", "_PNXT named flows salad"):
			cls.salad = till_fixtures._item(cls.company)

	def on_the_card(self, *dishes, **values):
		rows = [{"item_type": "Category", "label": "_Test Starters"}]
		rows += [{"item_type": "Item", "item": dish, "price": 5} for dish in dishes]
		values = {"card_name": "_Test Flows Card", "is_active": 1, **values}
		return self.insert("Restaurant Card", restaurant=self.restaurant, items=rows, **values)

	def without(self):
		return [dish["item"] for dish in service_flow.read(self.restaurant)["without_station"]]

	def test_the_screen_names_the_dishes_of_the_cards_that_no_station_prepares(self):
		self.assertEqual(self.without(), [], "nothing is said of an article that is on no card")

		self.on_the_card(self.burger, self.salad)
		self.on_the_card(self.salad, card_name="_Test Flows Second Card")

		(dish,) = service_flow.read(self.restaurant)["without_station"]
		self.assertEqual(dish, {"item": self.salad, "label": "_PNXT named flows salad"})

	def test_a_card_out_of_service_and_a_dish_switched_off_say_nothing(self):
		card = self.on_the_card(self.salad)
		self.assertEqual(self.without(), [self.salad])

		row = frappe.db.get_value("Restaurant Card Item", {"parent": card, "item": self.salad})
		frappe.db.set_value("Restaurant Card Item", row, "disabled", 1)
		self.assertEqual(self.without(), [])
		frappe.db.set_value("Restaurant Card Item", row, "disabled", 0)
		frappe.db.set_value("Restaurant Card", card, "is_active", 0)
		self.assertEqual(self.without(), [])

	def test_the_family_of_a_station_in_service_is_enough(self):
		self.on_the_card(self.salad)
		bar = frappe.get_doc("Preparation Station", self.bar)
		bar.append("item_groups", {"item_group": frappe.db.get_value("Item", self.salad, "item_group")})
		bar.save()
		self.assertEqual(self.without(), [])

		frappe.db.set_value("Preparation Station", self.bar, "is_active", 0)
		self.assertEqual(self.without(), [self.salad], "a station out of service prepares nothing")

	def test_a_dish_is_given_its_station_on_the_spot(self):
		self.on_the_card(self.salad)
		before = frappe.db.get_value("Item", self.salad, ["modified", "item_group"])
		self.assertEqual(routing.route(self.salad, restaurant=self.restaurant)["status"], "no_station")

		with as_user(self.manager):
			for _twice in range(2):
				screen = api.give_service_flow_dish(self.salad, self.kitchen)

		self.assertEqual(screen["without_station"], [])
		self.assertEqual(
			routing.route(self.salad, restaurant=self.restaurant), {"station": self.kitchen, "status": "routed"}
		)
		held = frappe.get_all("Preparation Station Item", {"parent": self.kitchen}, pluck="item", order_by="idx")
		self.assertEqual(held, [self.burger, self.salad], "once, after those it had")
		self.assertEqual(frappe.db.get_value("Item", self.salad, ["modified", "item_group"]), before)

	def test_who_may_give_a_dish_its_station(self):
		self.on_the_card(self.salad)
		with as_user(self.cashier), self.assertRaises(frappe.PermissionError):
			api.give_service_flow_dish(self.salad, self.kitchen)
		with as_user(self.manager):
			for item, station in (("_Test no such dish", self.kitchen), (self.salad, "_Test no such station"), (None, None)):
				with self.subTest(item=item, station=station), self.assertRaises(frappe.ValidationError):
					api.give_service_flow_dish(item, station)
		self.assertEqual(self.without(), [self.salad])
