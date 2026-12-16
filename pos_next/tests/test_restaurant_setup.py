# //// Neoffice — added file (no upstream equivalent).
"""The first steps of a restaurant written by the windows of the desk (asked on 16.12.2026): tables, who prepares, the families of the
menu, a trial order, the opening hours. Played by the restaurant's manager; a portal account is refused. Built on the service
tests' fixture: restaurant A with a room, a table « T1 », a station « Kitchen » and a till."""

import frappe
from frappe.utils import add_to_date, now_datetime

from pos_next.api import restaurant_setup as setup
from pos_next.restaurant import permissions, setup_steps
from pos_next.tests.test_restaurant_devices import (
	CASHIER_ROLE,
	MANAGER,
	PORTAL,
	_user,
	as_user,
	ensure_restaurant_roles,
	grant_restaurant_permissions,
)
from pos_next.tests.test_service_families import ServiceCase


class SetupCase(ServiceCase):
	def setUp(self):
		super().setUp()
		ensure_restaurant_roles()
		rules = grant_restaurant_permissions()
		self.addCleanup(lambda: [frappe.clear_cache(doctype=doctype) for doctype in rules or []])
		_user(MANAGER, [permissions.MANAGER_ROLE, CASHIER_ROLE], "System User")
		_user(PORTAL, [permissions.MANAGER_ROLE, CASHIER_ROLE], "Website User")

	def tables_of(self, area):
		return frappe.get_all(
			"Restaurant Table",
			filters={"area": area},
			fields=["table_name", "capacity", "shape", "pos_x", "pos_y"],
			order_by="creation",
		)


class TestTables(SetupCase):
	def test_rooms_and_tables_numbered_in_one_series_laid_in_rows(self):
		# a floor plan often names its tables « Table 14 »: the next one is the 15th, never a second « 1 »
		frappe.get_doc(
			{"doctype": "Restaurant Table", "table_name": "Table 14", "area": self.room_a, "capacity": 4}
		).insert()
		with as_user(MANAGER):
			answer = setup.create_tables(
				rooms=[
					{"name": "Room 1", "rows": [{"count": 7, "seats": 4}]},
					{"name": "_Test Terrace", "rows": [{"count": 2, "seats": 2, "shape": "Round"}]},
				],
				restaurant=self.a,
			)
		self.assertEqual(answer["created"], 9)
		# the room that existed is reused, not made twice
		self.assertEqual(answer["rooms"][0]["area"], self.room_a)
		room = [t for t in self.tables_of(self.room_a) if t.table_name not in ("T1", "Table 14")]
		terrace = self.tables_of(answer["rooms"][1]["area"])
		self.assertEqual(
			[t.table_name for t in room] + [t.table_name for t in terrace], [str(n) for n in range(15, 24)]
		)
		self.assertEqual({t.shape for t in terrace}, {"Round"})
		self.assertEqual({t.capacity for t in terrace}, {2})
		# six to a row: the seventh table of the room stands under the first ones
		self.assertGreater(room[-1].pos_y, room[0].pos_y)

	def test_more_than_the_limit_is_refused_and_a_portal_account_too(self):
		with as_user(MANAGER):
			with self.assertRaises(frappe.ValidationError):
				setup.create_tables(
					rooms=[{"name": "Room 1", "rows": [{"count": 150}, {"count": 150}]}], restaurant=self.a
				)
		with as_user(PORTAL):
			with self.assertRaises(frappe.PermissionError):
				setup.create_tables(rooms=[{"name": "Room 1", "rows": [{"count": 1}]}], restaurant=self.a)


class TestStations(SetupCase):
	def test_a_bar_with_two_steps_gets_its_workflow_and_the_kitchen_is_taken_up(self):
		before = frappe.db.count("Preparation Station", {"restaurant": self.a})
		with as_user(MANAGER):
			answer = setup.create_stations(
				stations=[
					{
						"name": "Kitchen",
						"type": "Kitchen",
						"output": "screen",
						"steps": ["Pending", "Preparing", "Ready"],
					},
					{
						"name": "_Test Setup Bar",
						"type": "Bar",
						"output": "screen",
						"steps": ["Pending", "Ready"],
					},
					{"name": "_Test Setup Grill", "type": "Kitchen", "output": "none"},
				],
				restaurant=self.a,
			)
		self.assertEqual([s["station_name"] for s in answer["stations"]], ["Kitchen", "_Test Setup Bar"])
		self.assertEqual(answer["stations"][0]["name"], self.station_a)
		self.assertEqual(frappe.db.count("Preparation Station", {"restaurant": self.a}), before + 1)
		workflow = frappe.db.get_value("Preparation Station", answer["stations"][1]["name"], "workflow")
		self.assertEqual(
			frappe.get_all(
				"Preparation Workflow Step", filters={"parent": workflow}, pluck="step_name", order_by="idx"
			),
			["Pending", "Ready"],
		)


class TestFamilies(SetupCase):
	def test_a_family_is_made_with_its_service_and_given_to_its_station(self):
		with as_user(MANAGER):
			answer = setup.create_families(
				families=[
					{"name": "_Test Setup Juices", "service_family": "Drink", "station": self.station_a}
				],
				restaurant=self.a,
			)
		group = answer["families"][0]["name"]
		self.assertEqual(frappe.db.get_value("Item Group", group, "service_family"), "Drink")
		self.assertTrue(
			frappe.db.exists(
				"Preparation Station Item Group", {"parent": self.station_a, "item_group": group}
			)
		)
		self.assertTrue(setup_steps._has_menu(self.a))


class TestTheTrialOrder(SetupCase):
	def test_the_order_reaches_the_kitchen_then_leaves_no_trace(self):
		with as_user(MANAGER):
			sent = setup.send_trial_order(restaurant=self.a)
		order = frappe.get_doc("Sales Invoice", sent["order"])
		self.assertEqual(order.docstatus, 0)
		self.assertEqual(order.restaurant_table, self.table_a)
		self.assertEqual({row.kds_status for row in order.items}, {"Pending"})
		self.assertEqual({row.preparation_station for row in order.items}, {self.station_a})

		# a station with a printer queues a ticket that names the order
		printer = frappe.db.table_exists("CloudPRNT Print Queue")
		if printer:
			frappe.get_doc(
				{
					"doctype": "CloudPRNT Print Queue",
					"status": "Pending",
					"job_token": frappe.generate_hash(length=10),
					"reference_doctype": "Sales Invoice",
					"reference_name": sent["order"],
				}
			).insert(ignore_permissions=True)

		# another request may have cached the site's defaults before this one was committed
		frappe.cache.hset("defaults", "__default", frappe._dict())

		with as_user(MANAGER):
			setup.finish_trial(restaurant=self.a)
		if printer:
			self.assertFalse(frappe.db.exists("CloudPRNT Print Queue", {"reference_name": sent["order"]}))
		self.assertFalse(frappe.db.exists("Sales Invoice", sent["order"]))
		self.assertFalse(frappe.db.exists("Item", {"name": ["like", f"{setup.TRIAL_ITEM_PREFIX}-%"]}))
		self.assertEqual(frappe.db.get_value("Restaurant Table", self.table_a, "status"), "Empty")
		self.assertTrue(setup_steps._trial_done(self.a))


ONLY_MANAGER = "_test_setup_manager_only@example.com"
ONLY_CASHIER = "_test_setup_cashier_only@example.com"


class TestWhoTriesAndWhatStays(SetupCase):
	"""Found by the screen test of 16.12.2026: who may send the trial, what it costs and takes, whose it is."""

	def setUp(self):
		super().setUp()
		_user(ONLY_MANAGER, [permissions.MANAGER_ROLE], "System User")
		_user(ONLY_CASHIER, [CASHIER_ROLE], "System User")

	def test_the_restaurant_manager_alone_plays_the_trial_shown_to_him(self):
		with as_user(ONLY_MANAGER):
			sent = setup.send_trial_order(restaurant=self.a)
			setup.finish_trial(restaurant=self.a)
		self.assertFalse(frappe.db.exists("Sales Invoice", sent["order"]))

	def test_a_cashier_neither_sends_nor_closes_the_trial(self):
		with as_user(ONLY_CASHIER):
			for method in (setup.get_state, setup.send_trial_order, setup.trial_status, setup.finish_trial):
				with self.assertRaises(frappe.PermissionError):
					method(restaurant=self.a)

	def test_the_trial_of_one_restaurant_is_not_the_trial_of_another(self):
		with as_user(MANAGER):
			setup.finish_trial(restaurant=self.a, done=1)
			self.assertTrue(setup.get_state(restaurant=self.a)["trial"])
			self.assertFalse(setup.get_state(restaurant=self.b)["trial"])

	def test_the_trial_order_carries_no_amount_and_takes_no_invoice_number(self):
		# a family of the station that already holds a dish with a price, as on any restaurant with a menu
		root = frappe.db.get_value("Item Group", {"parent_item_group": ["is", "not set"]}, "name")
		group = frappe.get_doc(
			{"doctype": "Item Group", "item_group_name": "_Test Trial Priced", "parent_item_group": root}
		).insert()
		item = frappe.get_doc(
			{
				"doctype": "Item",
				"item_code": "_Test Trial Dish",
				"item_group": group.name,
				"stock_uom": "Nos",
				"is_stock_item": 0,
				"is_sales_item": 1,
			}
		).insert()
		till = frappe.db.get_value("POS Settings", {"restaurant": self.a, "enabled": 1}, "pos_profile")
		price_list = frappe.db.get_value(
			"POS Profile", till, "selling_price_list"
		) or frappe.db.get_single_value("Selling Settings", "selling_price_list")
		frappe.get_doc(
			{
				"doctype": "Item Price",
				"item_code": item.name,
				"price_list": price_list,
				"price_list_rate": 12,
			}
		).insert()
		station = frappe.get_doc("Preparation Station", self.station_a)
		station.append("item_groups", {"item_group": group.name})
		station.save()
		with as_user(MANAGER):
			sent = setup.send_trial_order(restaurant=self.a)
		self.assertEqual(frappe.db.get_value("Sales Invoice", sent["order"], "grand_total"), 0)
		self.assertTrue(sent["order"].startswith(setup.TRIAL_NAME_PREFIX))

	def test_sending_again_keeps_one_order_on_the_same_table(self):
		with as_user(MANAGER):
			first = setup.send_trial_order(restaurant=self.a)
			second = setup.send_trial_order(restaurant=self.a)
		self.assertEqual(second["table"], first["table"])
		self.assertFalse(frappe.db.exists("Sales Invoice", first["order"]))

	def test_a_trial_nobody_closed_is_erased_later_not_at_once(self):
		with as_user(MANAGER):
			sent = setup.send_trial_order(restaurant=self.a)
		setup.erase_forgotten_trials()
		self.assertTrue(frappe.db.exists("Sales Invoice", sent["order"]))
		frappe.db.set_value(
			"Sales Invoice",
			sent["order"],
			"creation",
			add_to_date(now_datetime(), hours=-2),
			update_modified=False,
		)
		setup.erase_forgotten_trials()
		self.assertFalse(frappe.db.exists("Sales Invoice", sent["order"]))
		self.assertEqual(frappe.db.get_value("Restaurant Table", self.table_a, "status"), "Empty")

	def test_nothing_for_an_existing_station_takes_it_out_of_use_and_back(self):
		station = frappe.db.get_value("Preparation Station", self.station_a, "station_name")
		with as_user(MANAGER):
			setup.create_stations(stations=[{"name": station, "output": "none"}], restaurant=self.a)
		self.assertFalse(frappe.db.get_value("Preparation Station", self.station_a, "is_active"))
		with as_user(MANAGER):
			setup.create_stations(stations=[{"name": station, "output": "screen"}], restaurant=self.a)
		self.assertTrue(frappe.db.get_value("Preparation Station", self.station_a, "is_active"))

	def test_the_whole_menu_is_not_a_family_and_one_row_over_the_limit_is_refused(self):
		root = frappe.db.get_value("Item Group", {"parent_item_group": ["is", "not set"]}, "name")
		with as_user(MANAGER):
			with self.assertRaises(frappe.ValidationError):
				setup.create_families(families=[{"name": root, "station": self.station_a}], restaurant=self.a)
			with self.assertRaises(frappe.ValidationError):
				setup.create_tables(
					rooms=[{"name": "Room 1", "rows": [{"count": setup.MAX_TABLES + 1}]}], restaurant=self.a
				)


class TestHours(SetupCase):
	def test_the_general_hours_are_replaced_and_a_cards_hours_stay(self):
		card = self.make_card(self.a, "_Test Setup Lunch Card")
		doc = frappe.get_doc("Restaurant", self.a)
		doc.append(
			"opening_hours",
			{
				"day_of_week": "Friday",
				"from_time": "12:00:00",
				"to_time": "14:00:00",
				"restaurant_card": card,
			},
		)
		doc.append("opening_hours", {"day_of_week": "Sunday", "from_time": "10:00:00", "to_time": "11:00:00"})
		doc.save(ignore_permissions=True)

		with as_user(MANAGER):
			answer = setup.set_hours(
				services=[{"label": "Lunch", "from": "11:30", "to": "14:00", "days": ["Tuesday", "Monday"]}],
				restaurant=self.a,
			)
		self.assertEqual(
			[(row["day_of_week"], row["from_time"]) for row in answer["hours"]],
			[("Monday", "11:30"), ("Tuesday", "11:30")],
		)
		rows = frappe.get_doc("Restaurant", self.a).opening_hours
		self.assertEqual([row.restaurant_card for row in rows if row.restaurant_card], [card])

	def test_a_service_needs_a_start_and_an_end(self):
		with as_user(MANAGER):
			with self.assertRaises(frappe.ValidationError):
				setup.set_hours(
					services=[{"from": "11:30", "to": "11:30", "days": ["Monday"]}], restaurant=self.a
				)
