# //// Neoffice — added file (no upstream equivalent).
"""A dish stays where it is on the way of its stations whatever the room does to its table (25.12.2026).

A save of the till rebuilds the lines of the order from the cart, which knows nothing of the stations a dish went through; a part of a table
is paid on a ticket of its own; the table moves to another room, whose orders take another flow. Each time the plating station keeps the dish
it was plating, and no till can say where a dish is.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role
from frappe.utils import add_to_date, flt, now_datetime

from pos_next.api import invoices, kitchen_events
from pos_next.api import restaurant as restaurant_api
from pos_next.restaurant import dish_way
from pos_next.tests.test_a_dish_goes_on_to_the_next_station import AChainOfStations
from pos_next.tests.test_till_writes_need_the_till import TILL, _sale

WHERE = ("kds_status", "kds_step", "kds_passed", "kds_seen_at", "kds_ready_qty", "kds_delivered_qty")


class ADishAtItsSecondStation(AChainOfStations):
	"""Two dishes of a table; the first one is being garnished at the plating station."""

	def setUp(self):
		super().setUp()
		self.steps(self.plating, ["Garnishing", "Checking"])
		self.an_order([(2, "Preparing", 0, 0), (1, "Preparing", 0, 0)])
		self.press_line("Ready", station=self.kitchen)
		self.press_line("Preparing", station=self.plating, step="Checking")
		self.was = self.kitchen_word(self.rows[0])
		self.assertEqual((self.was[0], self.was[1]), ("Preparing", "Checking"))

	def kitchen_word(self, row):
		return tuple(frappe.db.get_value("Sales Invoice Item", row, WHERE))

	def lines(self, order=None):
		return frappe.get_all(
			"Sales Invoice Item",
			filters={"parent": order or self.name},
			fields=["name", "item_code", "qty", "rate", "uom", "preparation_station", *WHERE],
			order_by="idx asc",
		)

	def cart(self, named=True):
		"""The table as the till holds it: its lines as they were opened, naming their rows unless the page is an older one."""
		lines = self.lines()
		cart = {
			"name": self.name,
			"restaurant_table": self.table_a,
			"items": [
				{
					"item_code": line.item_code,
					"qty": line.qty,
					"rate": line.rate,
					"price_list_rate": line.rate,
					"uom": line.uom,
					"kds_status": line.kds_status,
					"preparation_station": line.preparation_station,
					**({"order_rows": [line.name]} if named else {}),
				}
				for line in lines
			],
		}
		if named:
			cart["read_order"] = {
				"rows": {line.name: line.qty for line in lines},
				"customer": self.fx.customer,
				"restaurant_table": self.table_a,
			}
		return cart

	def new_line(self, **more):
		return {"item_code": self.fx.item, "qty": 1, "rate": 10, "price_list_rate": 10, **more}

	def validate(self, cart):
		payload = _sale(self.fx, **cart)
		payload.pop("payments")
		with as_role("cashier", email=TILL):
			return invoices.update_invoice(json.dumps(payload))


class TestTheWaiterValidatesAgain(ADishAtItsSecondStation):
	def test_a_dish_added_leaves_the_others_where_they_are(self):
		cart = self.cart()
		cart["items"].append(self.new_line(order_rows=[frappe.generate_hash(length=12)]))
		self.validate(cart)
		lines = self.lines()
		self.assertEqual([line.name for line in lines[:2]], self.rows)
		self.assertEqual(self.kitchen_word(self.rows[0]), self.was)
		self.assertEqual(self.where(), (self.plating, "Preparing"))
		self.assertEqual((lines[2].kds_status, lines[2].kds_step, lines[2].kds_passed), ("Pending", None, None))

	def test_a_page_opened_before_which_names_no_row_neither(self):
		cart = self.cart(named=False)
		cart["items"].append(self.new_line())
		self.validate(cart)
		self.assertEqual(self.kitchen_word(self.lines()[0].name), self.was)

	def test_what_the_till_had_read_of_the_kitchen_is_not_written_over_it(self):
		"""The till opened the table before the kitchen began the dish: its copy still says « to do »."""
		for named in (True, False):
			with self.subTest(named=named):
				cart = self.cart(named=named)
				for line in cart["items"]:
					line["kds_status"] = "Pending"
				self.validate(cart)
				self.assertEqual(self.kitchen_word(self.lines()[0].name), self.was)

	def test_units_given_an_option_afterwards_are_where_their_line_is(self):
		cart = self.cart()
		cart["items"][0]["qty"] = 1
		cart["items"].insert(
			1,
			{
				**cart["items"][0],
				"order_rows": [frappe.generate_hash(length=12)],
				"split_from_sent": 1,
				"split_from_row": self.rows[0],
				"posa_item_modifiers": frappe.as_json(
					[{"group_name": "Sauce", "options": [{"name": "Pepper", "price_adjustment": 0}]}]
				),
			},
		)
		self.validate(cart)
		first, apart, _other = self.lines()
		self.assertEqual((flt(first.qty), flt(apart.qty)), (1, 1))
		for line in (first, apart):
			self.assertEqual(
				(dish_way.station_of(line), line.kds_status, line.kds_step), (self.plating, "Preparing", "Checking")
			)

	def test_no_till_says_where_a_dish_is(self):
		"""The way of a dish is the kitchen's word: what a payload says of it is not read, whatever the sale."""
		made_up = {
			"kds_step": "Pending",
			"kds_passed": json.dumps([{"station": self.kitchen, "to": self.plating, "at": "2026-12-25 08:00:00", "was": {}}]),
		}
		cart = self.cart()
		cart["items"][1].update(made_up)
		cart["items"].append(self.new_line(order_rows=[frappe.generate_hash(length=12)], **made_up))
		self.validate(cart)
		self.assertEqual(self.kitchen_word(self.rows[0]), self.was)
		for line in self.lines()[1:]:
			self.assertEqual((line.kds_step, line.kds_passed), (None, None))
		counter = self.save(items=[self.new_line(**made_up)]).name
		self.assertEqual([(line.kds_step, line.kds_passed) for line in self.lines(counter)], [(None, None)])


class TestATableCutOrMoved(ADishAtItsSecondStation):
	def cut(self, qty):
		frappe.db.delete("Sales Invoice Payment", {"parent": self.name})
		frappe.db.set_value("Sales Invoice", self.name, {"paid_amount": 0, "base_paid_amount": 0}, update_modified=False)
		with as_role("cashier", email=TILL):
			return restaurant_api.move_lines_to_note(self.name, [{"pos": 1, "item_code": self.fx.item, "qty": qty}])[
				"invoice"
			]

	def test_the_part_that_is_paid_goes_on_at_the_plating_station(self):
		part = self.lines(self.cut(1))[0]
		for line in (part, self.lines()[0]):
			self.assertEqual((flt(line.qty), dish_way.station_of(line), line.kds_step), (1, self.plating, "Checking"))

	def test_a_move_taken_back_after_the_cut_gives_no_line_more_than_it_has(self):
		"""Six plates, four already carried, handed on, then two of them paid apart, then « Undo »: the units served are shared out, not counted twice."""
		self.an_order([(6, "Preparing", 5, 4)], table=self.table_a2)
		self.press("Ready", station=self.kitchen)
		part = self.lines(self.cut(2))[0]
		stays = self.lines()[0]
		undo = json.dumps({"ready_qty": 5, "delivered_qty": 4, "step": None})
		for line, order in ((stays, self.name), (part, frappe.db.get_value("Sales Invoice Item", part.name, "parent"))):
			with as_role("cashier"):
				restaurant_api.update_item_kds_status(
					order, self.fx.item, "Preparing", row=line.name, restore=undo, station=self.kitchen
				)
		lines = [self.kitchen_word(stays.name), self.kitchen_word(part.name)]
		self.assertEqual([(line[0], line[2]) for line in lines], [("Preparing", None)] * 2)
		self.assertEqual([flt(line[5]) for line in lines], [2, 2])
		self.assertEqual([flt(line[4]) for line in lines], [3, 2])

	def test_a_table_moved_to_a_room_with_another_flow_finishes_its_dish_where_it_is(self):
		terrace = self.make_room(self.a, label="_Test Terrace")
		away = self.make_table(self.a, terrace, table_name="T9")
		flow = frappe.new_doc("Service Flow")
		flow.update({"restaurant": self.a, "flow_name": "_Test Terrace flow", "is_active": 1})
		flow.append("areas", {"area": terrace})
		flow.append("stations", {"station": self.kitchen, "ready": "Till", "steps": "Pending\nReady"})
		flow.insert()
		with as_role("cashier", email=TILL):
			restaurant_api.move_order_to_table(self.name, away)
		self.assertEqual(self.where(), (self.plating, "Preparing"))
		self.press("Ready", station=self.plating)
		self.assertEqual(self.state()[0], "Ready")
		# The dish still at the kitchen takes the way of the terrace: it goes nowhere else
		self.press("Ready", station=self.kitchen)
		self.assertEqual(self.where(self.rows[1]), (self.kitchen, "Ready"))


class TestTheTableIsPaid(ADishAtItsSecondStation):
	"""A table paid while its dishes are on their way keeps them where they are (its order stays on the screens until they are delivered)."""

	def setUp(self):
		super().setUp()
		sent = add_to_date(now_datetime(), minutes=-12).replace(microsecond=0)
		for row in self.rows:
			frappe.db.set_value("Sales Invoice Item", row, {"kds_sent_at": sent, "kds_seen_at": sent, "kds_batch": 2})
		self.was = [self.kitchen_word(row) for row in self.rows]
		self.sent = [self.send_of(row) for row in self.rows]
		frappe.db.delete("Sales Invoice Payment", {"parent": self.name})
		frappe.db.set_value("Sales Invoice", self.name, {"paid_amount": 0, "base_paid_amount": 0}, update_modified=False)

	def send_of(self, row):
		return tuple(frappe.db.get_value("Sales Invoice Item", row, ("kds_sent_at", "kds_seen_at", "kds_batch")))

	def pay(self, invoice, data=None):
		with as_role("cashier", email=TILL):
			invoices.submit_invoice(data=json.dumps({"invoice": invoice, "data": data or {}}))
		self.assertEqual(frappe.db.get_value("Sales Invoice", self.name, "docstatus"), 1)

	def assert_nothing_moved(self):
		self.assertEqual([self.kitchen_word(row) for row in self.rows], self.was)
		self.assertEqual([self.send_of(row) for row in self.rows], self.sent)
		self.assertEqual(self.where(), (self.plating, "Preparing"))
		self.assertEqual(self.screen(self.plating)[self.rows[0]]["kds_status"], "Preparing")

	def test_with_the_network(self):
		payments = [{"mode_of_payment": self.fx.mode, "amount": 30}]
		self.pay({"name": self.name, "doctype": "Sales Invoice", "pos_profile": self.fx.profile}, {"payments": payments})
		self.assert_nothing_moved()

	def test_without_it_when_the_till_sends_the_whole_cart_afterwards(self):
		cart = self.cart()
		cart.pop("name")
		cart["read_order"].update({"charged": 1, "tries": []})
		sale = _sale(self.fx, **cart, payments=[{"mode_of_payment": self.fx.mode, "amount": 30}])
		self.pay({**sale, "pays_order": self.name, "offline_id": f"pos_offline_{frappe.generate_hash(length=24)}"})
		self.assert_nothing_moved()

	def test_what_is_cooked_of_a_line_is_not_cooked_again(self):
		"""Four of six were ready when the network went: the kitchen has two left, not six."""
		self.an_order([(6, "Preparing", 4, 1)], table=self.table_a2)
		frappe.db.delete("Sales Invoice Payment", {"parent": self.name})
		cart = self.cart()
		cart.pop("name")
		cart["restaurant_table"] = cart["read_order"]["restaurant_table"] = self.table_a2
		cart["read_order"].update({"charged": 1, "tries": []})
		sale = _sale(self.fx, **cart, payments=[{"mode_of_payment": self.fx.mode, "amount": 60}])
		self.pay({**sale, "pays_order": self.name, "offline_id": f"pos_offline_{frappe.generate_hash(length=24)}"})
		self.assertEqual(self.state(), ("Preparing", 4, 1))


class TestTheCopyOfATicket(ADishAtItsSecondStation):
	def test_a_station_that_only_receives_prints_the_whole_order(self):
		"""The printers know the station the till sent each dish to: asked for the lines of the plating station they would print nothing."""
		asked = []

		def printer(_invoice, station=None, whole_order=False, mark_copy=True):
			asked.append((station, bool(whole_order)))

		with patch.object(kitchen_events, "_listeners", lambda hook: [printer]), as_role("cashier"):
			for station in (self.plating, self.kitchen):
				kitchen_events.print_kitchen_copy(self.name, station=station)
		self.assertEqual(asked, [(self.plating, True), (self.kitchen, False)])
