# //// Neoffice — added file (no upstream equivalent).
"""A table and a room leave the floor plan, whatever they served (asked on 23.12.2026: « on doit pouvoir supprimer une table »).

A table that had served once could never be deleted: an invoice or a tip names it, and the database refuses. A room could not
be deleted while it had a table on it. Now a record that nothing names is deleted; one that the history names is taken off the
plan (`disabled`): nothing offers it any more, its label is free for another, and what it served still names it. A room goes
with its tables when it is asked to. What is in use is refused, with the reason: guests at the table, an open ticket, a booking
to come, a station standing in the room, a till that opens there.

Nothing is committed: each test rolls back to the savepoint it started from (see `TheFloorAndItsUsers`).
"""

from unittest.mock import patch

import frappe
from frappe.utils import add_days, nowdate

from pos_next.api import guest_ordering, reservations, restaurant_setup
from pos_next.api import restaurant as restaurant_api
from pos_next.restaurant import removal
from pos_next.restaurant.setup_steps import _has_tables
from pos_next.tests.test_table_and_station_edits import TheFloorAndItsUsers, as_user
from pos_next.till_settings import api as till_settings

ROOM = "_Test Removal Terrace"


class OnAFloor(TheFloorAndItsUsers):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		cls.restaurant = cls.insert("Restaurant", restaurant_name="_Test Removal", company=cls.company)
		cls.hall = cls.insert("Restaurant Area", restaurant=cls.restaurant, area_name="_Test Removal Hall")
		cls.terrace = cls.insert("Restaurant Area", restaurant=cls.restaurant, area_name=ROOM)
		cls.kept = cls.insert("Restaurant Table", area=cls.hall, table_name="1")
		cls.unused = cls.insert("Restaurant Table", area=cls.terrace, table_name="41")
		cls.used = cls.insert("Restaurant Table", area=cls.terrace, table_name="42")

	def setUp(self):
		super().setUp()
		self.bill(self.used, docstatus=1)

	def row(self, doctype, **values):
		"""A record written as it is: what a test needs of it is what it names, not the way it was made."""
		doc = frappe.get_doc({"doctype": doctype, "name": frappe.generate_hash(length=12), **values})
		doc.db_insert()
		return doc.name

	def bill(self, table, docstatus):
		return self.row("Sales Invoice", company=self.company, restaurant_table=table, docstatus=docstatus)

	def booking(self, table, date, status="Confirmed"):
		name = self.row(
			"Restaurant Reservation",
			restaurant=self.restaurant,
			reservation_date=date,
			reservation_time="19:00:00",
			status=status,
			no_of_guests=2,
			guest_name="A guest",
		)
		self.row(
			"Restaurant Reservation Table",
			parent=name,
			parenttype="Restaurant Reservation",
			parentfield="tables",
			restaurant_table=table,
		)
		return name

	def plan(self):
		"""The rooms and the tables the floor plan shows, by name."""
		floor = restaurant_api.get_tables(restaurant=self.restaurant)
		return {row.name for row in floor["areas"]}, {row.name for row in floor["tables"]}

	def refused(self, call, *said):
		before = self.plan()
		with self.assertRaises(frappe.ValidationError) as raised:
			call()
		for words in said:
			self.assertIn(words, str(raised.exception))
		self.assertEqual(self.plan(), before)


class TestATableLeavesThePlan(OnAFloor):
	def test_a_table_that_nothing_names_is_deleted(self):
		with as_user(self.manager):
			answer = restaurant_api.delete_table(self.unused)
		self.assertEqual(answer["outcome"], "deleted")
		self.assertFalse(frappe.db.exists("Restaurant Table", self.unused))

	def test_a_table_that_served_leaves_the_plan_and_its_history_still_names_it(self):
		with as_user(self.manager):
			answer = restaurant_api.delete_table(self.used)
		self.assertEqual(answer["outcome"], "removed")
		self.assertNotIn(self.used, self.plan()[1])
		self.assertTrue(frappe.db.exists("Sales Invoice", {"restaurant_table": self.used, "docstatus": 1}))
		self.assertEqual(frappe.db.get_value("Restaurant Table", self.used, "table_name"), "42")

	def test_its_label_is_free_for_another_table(self):
		restaurant_api.delete_table(self.used)
		made = restaurant_api.create_table(table_name="42", area=self.hall)
		self.assertIn(made["name"], self.plan()[1])
		# Two tables of the plan still cannot share one
		with self.assertRaises(frappe.ValidationError):
			restaurant_api.create_table(table_name="42", area=self.terrace)

	def test_nothing_offers_it_any_more(self):
		frappe.db.set_value("Restaurant Table", self.used, "direct_service", 1)
		till = frappe._dict(restaurant=self.restaurant)
		self.assertIn(self.used, [row["value"] for row in till_settings._direct_service_tables(till, None)])
		restaurant_api.delete_table(self.used)
		self.assertNotIn(
			self.used, [row["value"] for row in till_settings._direct_service_tables(till, None)]
		)

		frappe.db.set_value("Restaurant Table", self.used, "direct_service", 0)
		with (
			patch.object(reservations, "require_neoresto"),
			patch.object(
				reservations,
				"get_restaurant_settings",
				return_value=frappe._dict(
					name=self.restaurant, enable_reservations=1, enable_online_reservations=1
				),
			),
		):
			free = reservations.get_available_tables(
				date=add_days(nowdate(), 1), time="19:00:00", restaurant=self.restaurant
			)["tables"]
		self.assertEqual({row["name"] for row in free}, {self.kept, self.unused})
		with self.assertRaises(frappe.ValidationError):
			reservations._the_tables([self.used], self.restaurant)

		state = {
			row["name"] for row in restaurant_setup._records("Restaurant Table", self.restaurant, ["name"])
		}
		self.assertEqual(state, {self.kept, self.unused})

	def test_a_till_that_still_shows_it_cannot_seat_it(self):
		"""Another till reads the floor every 30 seconds: until then a tap on the table must not open an order nobody sees."""
		restaurant_api.delete_table(self.used)
		with (
			patch("pos_next.api.cash_entry.require_till_access"),
			self.assertRaises(frappe.ValidationError) as raised,
		):
			restaurant_api.open_table(self.used, "_Test Till")
		self.assertIn("not found", str(raised.exception))
		with (
			patch.object(guest_ordering, "require_neoresto"),
			patch.object(guest_ordering.scope, "current_restaurant", return_value=self.restaurant),
			self.assertRaises(frappe.ValidationError) as raised,
		):
			guest_ordering.create_table_token(self.used, "_Test Till")
		self.assertIn("not found", str(raised.exception))

		order = self.bill(self.kept, docstatus=0)
		with (
			patch("pos_next.api.cash_entry.require_document_till"),
			self.assertRaises(frappe.DoesNotExistError),
		):
			restaurant_api.move_order_to_table(order, self.used)

	def test_the_code_of_its_guests_expires(self):
		code = self.row(
			"Guest Order Token", token="removal-token", table=self.used, status="Active", mode="restaurant"
		)
		restaurant_api.delete_table(self.used)
		self.assertEqual(frappe.db.get_value("Guest Order Token", code, "status"), "Expired")

	def test_a_table_with_guests_or_an_open_ticket_stays(self):
		frappe.db.set_value("Restaurant Table", self.unused, "status", "Occupied")
		with self.assertRaises(frappe.ValidationError):
			restaurant_api.delete_table(self.unused)
		frappe.db.set_value("Restaurant Table", self.unused, "status", "Empty")
		self.bill(self.unused, docstatus=0)
		self.refused(lambda: restaurant_api.delete_table(self.unused), "41")

	def test_a_table_booked_for_later_stays_and_a_booking_that_is_over_holds_nothing(self):
		tomorrow = add_days(nowdate(), 1)
		self.booking(self.unused, add_days(nowdate(), -1))
		self.booking(self.unused, tomorrow, status="Cancelled")
		coming = self.booking(self.unused, tomorrow)
		self.refused(lambda: restaurant_api.delete_table(self.unused), "41", frappe.format(tomorrow, "Date"))
		frappe.db.set_value("Restaurant Reservation", coming, "status", "Cancelled")
		self.assertEqual(restaurant_api.delete_table(self.unused)["outcome"], "removed")

	def test_a_table_a_till_opens_on_stays_and_the_till_is_named(self):
		till = self.row(
			"POS Settings", pos_profile="_Test Removal Till", enabled=1, default_restaurant_table=self.used
		)
		self.refused(lambda: restaurant_api.delete_table(self.used), "42", "_Test Removal Till")
		frappe.db.set_value("POS Settings", till, "enabled", 0)
		self.assertEqual(restaurant_api.delete_table(self.used)["outcome"], "removed")

	def test_taking_a_table_off_the_plan_is_laying_out_the_floor(self):
		"""A cashier may write a table, for its status: not to take it off the plan, whatever the route."""
		with as_user(self.cashier):
			table = frappe.get_doc("Restaurant Table", self.used)
			table.disabled = 1
			with self.assertRaises(frappe.PermissionError):
				table.save()

	def test_a_site_not_migrated_yet_says_so_and_keeps_its_table(self):
		with patch.object(removal, "has_column", return_value=False):
			self.refused(lambda: restaurant_api.delete_table(self.used), "42")
			self.assertEqual(restaurant_api.delete_table(self.unused)["outcome"], "deleted")


class TestARoomLeavesThePlan(OnAFloor):
	def remove(self, name=None):
		return restaurant_api.delete_area(name or self.terrace, with_tables=1)

	def test_a_room_keeps_its_tables_unless_they_are_named_too(self):
		self.refused(lambda: restaurant_api.delete_area(self.terrace), "2")

	def test_a_room_goes_with_its_tables(self):
		with as_user(self.manager):
			answer = self.remove()
		self.assertEqual((answer["outcome"], answer["tables"]), ("removed", 2))
		self.assertEqual(self.plan(), ({self.hall}, {self.kept}))
		# What nothing names is gone, what the history names stays
		self.assertFalse(frappe.db.exists("Restaurant Table", self.unused))
		self.assertEqual(frappe.db.get_value("Restaurant Table", self.used, "area"), self.terrace)

	def test_a_room_that_never_served_is_deleted(self):
		restaurant_api.delete_table(self.used)
		frappe.db.delete("Sales Invoice", {"restaurant_table": self.used})
		frappe.db.delete("Restaurant Table", {"name": self.used})
		self.assertEqual(self.remove()["outcome"], "deleted")
		self.assertFalse(frappe.db.exists("Restaurant Area", self.terrace))

	def test_its_name_is_free_and_new_tables_go_to_the_new_room(self):
		self.remove()
		with patch.object(restaurant_setup, "require_neoresto"):
			made = restaurant_setup.create_tables(
				[{"name": ROOM, "rows": [{"count": 1, "seats": 4, "shape": "Square"}]}],
				restaurant=self.restaurant,
			)
		new = made["rooms"][0]["area"]
		self.assertNotEqual(new, self.terrace)
		rooms, tables = self.plan()
		self.assertEqual(rooms, {self.hall, new})
		# Numbered after the tables of the plan (1), not after those that left it (42)
		self.assertEqual(
			{frappe.db.get_value("Restaurant Table", t, "table_name") for t in tables}, {"1", "2"}
		)

	def test_a_room_or_a_station_already_gone_is_no_error(self):
		"""Two people tidy the same plan: the second one's window still shows what the first one deleted."""
		with as_user(self.manager), patch("pos_next.api.cash_entry.require_till_user"):
			self.assertEqual(self.remove("no-such-room")["tables"], 0)
			self.assertEqual(restaurant_api.delete_table("no-such-table")["outcome"], "deleted")
			self.assertEqual(restaurant_api.delete_station("no-such-station")["status"], "success")

	def test_a_second_press_that_waited_for_the_first_is_no_error(self):
		"""Both presses saw the room; the second one waited for its row, and finds it gone once the first has ended."""
		seen = frappe.get_all("Restaurant Table", {"area": self.terrace}, pluck="name")
		self.remove()
		read = frappe.get_all

		def as_the_second_press_saw_it(doctype, *args, **kwargs):
			return seen if doctype == "Restaurant Table" else read(doctype, *args, **kwargs)

		with patch.object(removal.frappe, "get_all", as_the_second_press_saw_it):
			self.assertEqual(removal.remove_room(self.terrace)[0], "removed")
		self.assertFalse(frappe.db.exists("Restaurant Table", self.unused))

	def test_no_till_is_offered_a_room_that_left(self):
		self.remove()
		offered = till_settings._restaurant_areas(frappe._dict(restaurant=self.restaurant), None)
		self.assertEqual([row["value"] for row in offered], [self.hall])

	def test_one_table_in_use_keeps_the_whole_room(self):
		self.bill(self.used, docstatus=0)
		self.refused(self.remove, "42")
		self.assertTrue(frappe.db.exists("Restaurant Table", self.unused))

	def test_a_station_that_stands_in_the_room_keeps_it(self):
		station = self.insert(
			"Preparation Station",
			restaurant=self.restaurant,
			station_name="_Test Removal Bar",
			station_type="Bar",
			area=self.terrace,
			is_active=1,
			show_on_floor_plan=1,
		)
		self.refused(self.remove, "_Test Removal Bar")
		frappe.db.set_value("Preparation Station", station, "is_active", 0)
		self.assertEqual(self.remove()["outcome"], "removed")

	def test_a_room_a_till_opens_on_stays_and_the_till_is_named(self):
		self.row(
			"POS Settings", pos_profile="_Test Removal Till", enabled=1, default_restaurant_area=self.terrace
		)
		self.refused(self.remove, "_Test Removal Till")

	def test_a_cashier_removes_neither(self):
		with as_user(self.cashier):
			for call in (self.remove, lambda: restaurant_api.delete_table(self.unused)):
				with self.assertRaises(frappe.PermissionError):
					call()
		self.assertEqual(self.plan(), ({self.hall, self.terrace}, {self.kept, self.unused, self.used}))

	def test_a_restaurant_whose_tables_all_left_has_none(self):
		self.bill(self.kept, docstatus=1)
		self.remove()
		restaurant_api.delete_table(self.kept)
		self.assertFalse(_has_tables(self.restaurant))


class TestAStationThatPrepared(OnAFloor):
	def test_it_says_why_it_stays_and_what_to_do(self):
		station = self.insert(
			"Preparation Station",
			restaurant=self.restaurant,
			station_name="_Test Removal Kitchen",
			station_type="Kitchen",
			area=self.hall,
		)
		self.row(
			"Sales Invoice Item",
			parent=self.bill(self.kept, 1),
			parenttype="Sales Invoice",
			preparation_station=station,
		)
		with (
			patch("pos_next.api.cash_entry.require_till_user"),
			self.assertRaises(frappe.ValidationError) as raised,
		):
			restaurant_api.delete_station(station)
		self.assertIn("_Test Removal Kitchen", str(raised.exception))
		self.assertNotIn(station, str(raised.exception))
