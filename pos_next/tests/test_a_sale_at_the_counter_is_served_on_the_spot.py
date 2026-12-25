# //// Neoffice — added file (no upstream equivalent).
"""What is typed at the counter is served on the spot, when the flow says so of a station (asked on 25.12.2026).

« Le comptoir, […] c'est l'endroit où on fait le service et qu'on encaisse directement. […] peut-être d'avoir une coche pour dire que sur le comptoir, donc la table
qui est le service par défaut, on peut avoir une coche quelque part qui dit ne passe pas par la tablette bar. »

T1 is the counter (a table of direct service), T2 a table with guests; the bar prepares the drinks and the tarts, the kitchen the rest, and the flow says of the bar that
it does not see what is typed at the counter. The cook still cooks what is sold there, the bar still prepares what the tables order, and so it does for a guest who orders
from his phone. Each test rolls back; the people it acts as are the waiter (the cashier of the till) and the restaurant's administrator.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role

from pos_next.api import invoices, kitchen_events
from pos_next.api import restaurant as restaurant_api
from pos_next.api import service_flow as flow_api
from pos_next.restaurant import direct_service, flows, open_orders
from pos_next.tests.test_a_table_of_direct_service_is_never_seated import DirectCase
from pos_next.tests.test_service_families import DRINKS, PASTA, STARTERS, TARTS
from pos_next.tests.test_the_notes_of_a_table import TENDERED
from pos_next.tests.test_till_writes_need_the_till import TILL, _sale

FIELD = "served_at_counter"


class CounterCase(DirectCase):
	def setUp(self):
		super().setUp()
		self.kitchen = self.station_a
		self.prepares(self.kitchen, STARTERS, PASTA)
		self.bar = self.make_station(self.a, station_name="Bar", station_type="Bar")
		self.prepares(self.bar, DRINKS, TARTS)
		self.tick(self.bar)

	def prepares(self, station, *groups):
		doc = frappe.get_doc("Preparation Station", station)
		for group in groups:
			doc.append("item_groups", {"item_group": group})
		doc.save()

	def flow(self):
		return frappe.get_doc("Service Flow", {"restaurant": self.a, "is_default": 1})

	def tick(self, station, on=1):
		"""The box « at the counter, served on the spot » of a station, in the flow the orders take."""
		doc = self.flow()
		[row] = [row for row in doc.stations if row.station == station]
		row.set(FIELD, on)
		doc.save()

	def where(self, order):
		"""Each line of the order: the dish, its state, the station that has it."""
		return [
			(row.item_code.replace("_Test SF ", ""), row.kds_status, row.preparation_station or None)
			for row in frappe.get_all(
				"Sales Invoice Item",
				filters={"parent": order},
				fields=["item_code", "kds_status", "preparation_station"],
				order_by="idx asc",
			)
		]

	def shown(self, order, station=None, **more):
		"""The dishes of the order a kitchen's screen shows (that of every station when none is named); None when the order is not there."""
		found = self.kitchen_order(order, station=station, **more)
		return found and [line["item_code"].replace("_Test SF ", "") for line in found["items"]]

	def row_of(self, order, at=0):
		return self.lines_of_the_order(order)[at]


class TestADrinkTypedAtTheCounter(CounterCase):
	def test_it_is_served_and_no_station_has_it(self):
		order = self.save([self.line(self.cola)])

		self.assertEqual(self.where(order), [("Cola", "Delivered", None)])
		self.assertIsNone(self.shown(order, self.bar))
		self.assertIsNone(self.shown(order), "nor the screen of every station")
		self.assertEqual(self.where(order), [("Cola", "Delivered", None)], "reading the screens gives it no station")

	def test_the_order_says_that_all_of_it_is_served(self):
		order = self.save([self.line(self.cola)], kds_status="Pending")

		self.assertEqual(frappe.db.get_value("Sales Invoice", order, "kds_status"), "Delivered")

	def test_a_dish_of_the_kitchen_sold_there_is_still_cooked(self):
		order = self.save([self.line(self.cola), self.line(self.penne)], kds_status="Pending")

		self.assertEqual(self.where(order)[0], ("Cola", "Delivered", None))
		self.assertEqual(self.where(order)[1][:2], ("Penne", "Pending"))
		self.assertEqual(self.shown(order, self.kitchen), ["Penne"])
		self.assertEqual(self.shown(order), ["Penne"], "the drink is nobody's to prepare: the ticket does not name it")
		self.assertIsNone(self.shown(order, self.bar))
		self.assertEqual(frappe.db.get_value("Sales Invoice", order, "kds_status"), "Pending")

	def test_a_drink_of_a_table_goes_to_the_bar(self):
		order = self.save([self.line(self.cola)], restaurant_table=self.table_a2)

		self.assertEqual(self.shown(order, self.bar), ["Cola"])
		self.assertEqual(self.where(order), [("Cola", "Pending", self.bar)])

	def test_a_drink_to_take_away_goes_to_the_bar(self):
		order = self.save([self.line(self.cola)], restaurant_table=None, is_takeaway=1, takeaway_number="T-001")

		self.assertEqual(self.where(order)[0][1], "Pending")

	def test_a_station_that_says_nothing_has_what_is_typed_at_the_counter(self):
		self.tick(self.bar, 0)

		order = self.save([self.line(self.cola)])

		self.assertEqual(self.shown(order, self.bar), ["Cola"])
		self.assertEqual(self.where(order), [("Cola", "Pending", self.bar)])

	def test_a_page_opened_before_names_the_bar_and_the_site_decides(self):
		order = self.save([self.line(self.cola, "Pending", preparation_station=self.bar)])

		self.assertEqual(self.where(order), [("Cola", "Delivered", None)])

	def test_the_flow_the_counter_takes_is_the_one_that_says_it(self):
		"""The terrace has a counter of its own, whose drinks the bar prepares."""
		terrace = self.make_room(self.a, label="Terrace")
		table = self.make_table(self.a, terrace, table_name="Buvette", **{direct_service.FIELD: 1})
		doc = frappe.new_doc("Service Flow")
		doc.update({"restaurant": self.a, "flow_name": "Terrace", "is_active": 1, "areas": [{"area": terrace}]})
		doc.set("stations", [{"station": self.kitchen}, {"station": self.bar}])
		doc.insert()

		there = self.save([self.line(self.cola)], restaurant_table=table)
		here = self.save([self.line(self.cola)])

		self.assertEqual(self.where(there)[0][1], "Pending")
		self.assertEqual(self.where(here), [("Cola", "Delivered", None)])

	def test_a_site_not_migrated_yet_sends_it_to_the_bar(self):
		has_column = frappe.db.has_column
		with patch.object(
			frappe.db, "has_column", side_effect=lambda table, column: column != FIELD and has_column(table, column)
		):
			order = self.save([self.line(self.cola)])

		self.assertEqual(self.where(order)[0][1], "Pending")


class TestTheRestOfTheTicket(CounterCase):
	def told_the_printers(self, *lines, **more):
		"""What the printers of the kitchen are told of a save: nothing, or the dishes it added to an order they had."""
		told = []

		def listen(_invoice, batch):
			told.append((batch, frappe.flags.kitchen_additions))

		with patch.object(kitchen_events, "kitchen_send", side_effect=listen):
			order = self.save(list(lines), **more)
		return order, told

	def test_the_printers_are_not_told_of_drinks_alone(self):
		_order, told = self.told_the_printers(self.line(self.cola))

		self.assertEqual(told, [])

	def test_the_dish_that_follows_a_drink_is_a_first_send(self):
		order, _told = self.told_the_printers(self.line(self.cola))

		_order, told = self.told_the_printers(
			self.line(self.cola, "Delivered", name=self.row_of(order)), self.line(self.penne, "Pending"), name=order
		)

		self.assertEqual(self.batches(order)[1], 0, "the kitchen had nothing of this order")
		self.assertEqual([added for _batch, added in told], [{}], "its paper says no « addition »")

	def test_a_second_drink_on_the_same_ticket_is_served_too(self):
		order = self.save([self.line(self.cola)])

		self.save([self.line(self.cola, "Delivered", name=self.row_of(order)), self.line(self.cola)], name=order)

		self.assertEqual(self.where(order), [("Cola", "Delivered", None)] * 2)

	def test_a_dish_held_back_is_served_when_it_is_called(self):
		order = self.save([self.line(self.penne), self.line(self.tart)])
		self.assertEqual(self.where(order)[1], ("Tart", "Waiting", None))

		penne, tart = self.lines_of_the_order(order)
		self.save([self.line(self.penne, "Pending", name=penne), self.line(self.tart, "Pending", name=tart)], name=order)

		self.assertEqual(self.where(order)[0][:2], ("Penne", "Pending"))
		self.assertEqual(self.where(order)[1], ("Tart", "Delivered", None))

	def test_what_the_bar_already_has_stays_there_when_the_box_is_ticked(self):
		self.tick(self.bar, 0)
		order = self.save([self.line(self.cola)])
		self.shown(order, self.bar)
		self.tick(self.bar)

		self.save([self.line(self.cola, "Pending", name=self.row_of(order), preparation_station=self.bar)], name=order)

		self.assertEqual(self.where(order), [("Cola", "Pending", self.bar)])

	def test_units_taken_out_of_a_drink_stay_with_it(self):
		self.tick(self.bar, 0)
		at_the_bar = self.save([self.line(self.cola, qty=2)])
		self.shown(at_the_bar, self.bar)
		self.tick(self.bar)
		served = self.save([self.line(self.cola, qty=2)], restaurant_note=2)

		for order, state in ((at_the_bar, "Pending"), (served, "Delivered")):
			with self.subTest(state=state):
				row = self.row_of(order)
				# The till says the unit of every line; the units taken out are found by it
				unit = {"uom": frappe.db.get_value("Sales Invoice Item", row, "uom")}
				one_apart = self.line(self.cola, "Pending", split_from_sent=1, split_from_row=row, **unit)
				self.save([self.line(self.cola, state, name=row), one_apart], name=order)

				self.assertEqual([status for _dish, status, _station in self.where(order)], [state, state])

	def test_what_a_guest_ordered_from_his_phone_goes_to_the_bar(self):
		"""Nobody at the counter typed it: whoever takes the money may not know of it."""
		order = self.save([self.line(self.cola)], restaurant_table=self.table_a)
		row = self.row_of(order)
		# As a guest's order is written, until the waiter accepts it
		frappe.db.set_value("Sales Invoice Item", row, {"kds_status": "Waiting", "kds_batch": 1})

		self.save([self.line(self.cola, "Pending", name=row)], name=order)

		self.assertEqual(self.where(order)[0][1], "Pending")
		self.assertEqual(self.shown(order, self.bar), ["Cola"])

	def test_an_order_moved_to_a_table_keeps_its_drink_served_and_the_next_one_goes_to_the_bar(self):
		order = self.save([self.line(self.cola)])
		with self.waiter():
			restaurant_api.move_order_to_table(order, self.table_a2)
		self.assertIsNone(self.shown(order, self.bar))

		self.save(
			[self.line(self.cola, "Delivered", name=self.row_of(order)), self.line(self.cola)],
			name=order,
			restaurant_table=self.table_a2,
		)

		self.assertEqual(self.where(order)[0], ("Cola", "Delivered", None))
		self.assertEqual(self.shown(order, self.bar), ["Cola"])


class TestTheTicketIsPaid(CounterCase):
	def paid(self, *lines, name=None, **more):
		"""The two steps of a payment at the till: the draft takes the money, then it is booked."""
		payments = [{"mode_of_payment": self.fx.mode, "amount": TENDERED}]
		sale = _sale(self.fx, restaurant_table=self.table_a, items=list(lines), payments=payments, **more)
		with as_role("cashier", email=TILL):
			if name:
				sale["name"] = name
				invoices.update_invoice(json.dumps(sale))
			return invoices.submit_invoice(invoice=json.dumps(sale), data="{}")["name"]

	def test_the_payment_does_not_send_what_was_served_to_the_bar(self):
		order = self.save([self.line(self.cola)])

		# The cart still says « Pending », and a page opened before still names the bar
		self.paid(self.line(self.cola, "Pending", preparation_station=self.bar), name=order)

		self.assertEqual(frappe.db.get_value("Sales Invoice", order, "docstatus"), 1)
		self.assertEqual(self.where(order), [("Cola", "Delivered", None)])
		self.assertIsNone(self.shown(order, self.bar))
		self.assertEqual(self.status_of_table(), "Empty")

	def test_a_sale_booked_at_once_is_served_too(self):
		"""The sale a device kept while the network was cut: its cart is the order."""
		sale = self.paid(self.line(self.cola, "Pending"), offline_id=f"pos_offline_{frappe.generate_hash(length=24)}")

		self.assertEqual(self.where(sale), [("Cola", "Delivered", None)])
		self.assertIsNone(self.shown(sale, self.bar))

	def test_the_completed_orders_of_a_screen_do_not_name_it(self):
		order = self.paid(self.line(self.cola, "Pending"), name=self.save([self.line(self.cola)]))

		for station in (None, self.bar):
			with self.subTest(station=station):
				self.assertIsNone(self.shown(order, station, include_delivered=1))

	def test_a_drink_served_and_not_paid_is_a_debt(self):
		order = self.save([self.line(self.cola)])

		state = open_orders.line_states([order])[order]

		self.assertTrue(state["consumed"])
		self.assertTrue(state["served"])


class TestTheScreenOfTheFlows(CounterCase):
	def screen(self):
		with as_role("client_admin"):
			return flow_api.get_service_flow(self.a)

	def drawn(self):
		return next(flow for flow in self.screen()["flows"] if flow["is_default"])

	def ticks(self, flow):
		return {row["station"]: row[FIELD] for row in flow["stations"]}

	def test_it_reads_the_counters_of_the_restaurant_and_the_boxes(self):
		self.assertEqual([counter["name"] for counter in self.screen()["counters"]], [self.table_a])
		self.assertEqual(self.ticks(self.drawn()), {self.kitchen: 0, self.bar: 1})

	def test_it_writes_a_box_and_keeps_those_a_page_opened_before_does_not_say(self):
		flow = self.drawn()
		for row in flow["stations"]:
			row[FIELD] = int(row["station"] == self.kitchen)
		with as_role("client_admin"):
			flow_api.save_service_flow(json.dumps(flow), self.a)
		self.assertEqual(self.ticks(self.drawn()), {self.kitchen: 1, self.bar: 0})

		for row in flow["stations"]:
			row.pop(FIELD)
		with as_role("client_admin"):
			flow_api.save_service_flow(json.dumps(flow), self.a)
		self.assertEqual(self.ticks(self.drawn()), {self.kitchen: 1, self.bar: 0})

	def test_a_dish_is_tried_at_the_counter(self):
		def tried(item, **where):
			with as_role("client_admin"):
				return flow_api.try_service_flow(item, restaurant=self.a, **where)

		at_the_counter = tried(self.cola, table=self.table_a)
		self.assertIsNone(at_the_counter["warning"])
		counter = self.screen()["counters"][0]["label"]
		self.assertEqual(
			[step["title"] for step in at_the_counter["steps"]],
			[frappe._("Served on the spot"), counter],
			"it says so in so many words, a tablet shows no hover: no station, no runner",
		)
		self.assertEqual(tried(self.cola, area=self.room_a)["steps"][0]["title"], "Bar")
		self.assertEqual(tried(self.penne, table=self.table_a)["steps"][0]["title"], "Kitchen")

	def test_the_till_is_given_the_boxes_with_its_flows(self):
		with as_role("cashier", email=TILL):
			told = restaurant_api.get_station_items_map(restaurant=self.a)

		self.assertEqual(self.ticks(told["flows"][0]), {self.kitchen: 0, self.bar: 1})

	def test_the_box_is_off_until_somebody_ticks_it(self):
		field = frappe.get_meta("Service Flow Station").get_field(FIELD)

		self.assertEqual((field.fieldtype, field.default or "0"), ("Check", "0"))
		made = self.make_station(self.a, station_name="Grill")
		self.assertEqual(self.ticks(self.drawn())[made], 0)


class TestWhoServesAtACounter(CounterCase):
	def test_only_a_flow_that_holds_the_box_is_asked(self):
		"""A restaurant that ticks nothing reads and writes its orders as ever: a delivered line no station has stays on its ticket."""
		self.tick(self.bar, 0)
		order = self.save([self.line(self.gum), self.line(self.penne, "Pending")])
		frappe.db.set_value("Sales Invoice Item", self.row_of(order), "kds_status", "Delivered")

		self.assertEqual(self.shown(order), ["Gum", "Penne"])

	def test_a_station_the_flow_does_not_hold_serves_nobody_there(self):
		drawn = next(flow for flow in flows.load(self.a) if flow["is_default"])

		self.assertTrue(flows.serves_at_the_counter(drawn, self.bar))
		self.assertFalse(flows.serves_at_the_counter(drawn, self.kitchen))
		self.assertFalse(flows.serves_at_the_counter(drawn, "a station of another flow"))
		self.assertFalse(flows.serves_at_the_counter(None, self.bar))
