# //// Neoffice — added file (no upstream equivalent).
"""The lists of the kitchen and of the pass ask the database as many questions for ten orders as for two.

Every till, pad and kitchen screen of a restaurant reads them again each time a dish moves. On 26.12.2026 a restaurant ended its day with 115 paid
orders whose drinks nobody had ticked: they stay on the lists for the hours of a service, and the lines, the flow and the table of each were read order
by order: 234 questions for one reading of the kitchen and 394 for the pass, a quarter of a second of its server each time.

The suite builds on the Bistro of the tablets' fixture and rolls everything back.
"""

import frappe

from pos_next.api import restaurant
from pos_next.restaurant import routing
from pos_next.tests.invoice_fixtures import QueryCounter
from pos_next.tests.test_restaurant_devices import Tablets


class TestTheKitchensListsAskOnceForAllTheirOrders(Tablets):
	def orders(self, how_many, status="Pending"):
		"""More orders at the table, paid, each with a dish at the grill, one no station prepares and one at the pastry, none of them delivered."""
		made = []
		for _one in range(how_many):
			name = self.make_order(self.table, [self.grill, None, self.pastry])
			for row in frappe.get_all("Sales Invoice Item", filters={"parent": name}, pluck="name"):
				frappe.db.set_value("Sales Invoice Item", row, "kds_status", status)
			frappe.db.set_value("Sales Invoice", name, "docstatus", 1)
			made.append(name)
		return made

	def questions(self, ask):
		"""How many questions a reading asks, once what the first one keeps for the next ones is read."""
		ask()
		with QueryCounter() as counter:
			answer = ask()
		return counter.count, len(answer)

	def assert_same_questions(self, ask, status="Pending"):
		self.orders(2, status)
		few, before = self.questions(ask)
		self.orders(8, status)
		many, after = self.questions(ask)
		self.assertEqual(after - before, 8, "the eight more orders are on the list")
		self.assertEqual(many, few, "and they cost no question more")

	def test_the_kitchens_list(self):
		self.assert_same_questions(lambda: restaurant.get_kds_orders(restaurant=self.bistro))

	def test_the_list_of_one_station(self):
		self.assert_same_questions(lambda: restaurant.get_kds_orders(station=self.grill))

	def test_the_list_of_the_pass(self):
		self.assert_same_questions(lambda: restaurant.get_runner_orders(restaurant=self.bistro), "Ready")

	def test_the_pass_with_nothing_to_carry(self):
		"""What the pass of that evening read: many orders of which nothing is ready."""
		self.orders(2)
		few, listed = self.questions(lambda: restaurant.get_runner_orders(restaurant=self.bistro))
		self.orders(8)
		many, still = self.questions(lambda: restaurant.get_runner_orders(restaurant=self.bistro))
		self.assertEqual((listed, still), (0, 0))
		self.assertEqual(many, few)

	def test_each_order_keeps_its_own_lines_in_the_order_of_the_sale(self):
		made = self.orders(3, "Ready")
		for read in (restaurant.get_kds_orders, restaurant.get_runner_orders):
			told = {order["name"]: order["items"] for order in read(restaurant=self.bistro)}
			for name in made:
				rows = frappe.get_all(
					"Sales Invoice Item", filters={"parent": name}, pluck="name", order_by="idx asc"
				)
				self.assertEqual([line["name"] for line in told[name]], rows, read.__name__)
				self.assertNotIn("parent", told[name][0], "a line says no more than it did")

	def test_what_chooses_the_flow_of_many_orders_is_what_it_is_for_each(self):
		room = frappe.db.get_value("Restaurant Table", self.table, "area")
		away = self.make_order(None, [self.grill])
		frappe.db.set_value("Sales Invoice", away, "is_takeaway", 1)
		names = [self.order, away, self.bar_order]

		told = routing.where_of(names)

		self.assertEqual(told, {name: routing.where(name) for name in names})
		self.assertEqual(told[self.order]["area"], room)
		self.assertEqual((told[away]["area"], told[away]["takeaway"]), (None, True))
		self.assertEqual(routing.where_of([]), {})
