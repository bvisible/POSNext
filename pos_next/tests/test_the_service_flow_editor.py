# //// Neoffice — added file (no upstream equivalent).
"""The « Stations and flows » screen: it reads the flows with their stations, writes a flow whole, and tries a dish over the flow being
drawn without writing (21.12.2026, several named flows on 22.12.2026). Each test rolls back to its savepoint; nothing is committed.
"""

import json
from unittest.mock import patch

import frappe

from pos_next.api import restaurant as restaurant_api
from pos_next.api import service_flow as api
from pos_next.restaurant import service_flow, station_steps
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
