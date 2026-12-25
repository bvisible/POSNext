# //// Neoffice — added file (no upstream equivalent).
"""The time each line of a table's order left for the kitchen (NeoResto lot 1, Daniel's test of 01.11: « au sommet, on voit que le temps
est toujours le temps de départ […] il faudrait afficher le temps maintenant du départ du dessert »).

The timer at the head of a kitchen ticket counted from the order's last change, so a table that had eaten for three hours still read
« 3 h 03 » when its desserts were sent. A line carries now the time it LEFT (`kds_sent_at`), so that the ticket counts from the course
that is at the kitchen:

- a line that leaves in a save takes the time of that save; a line held back (Waiting) has none, until the save that releases it;
- a line that already left keeps its time when the till saves the order again (the document is rebuilt from the payload, which carries
  no time), and a save that sends nothing changes no time;
- the kitchen's and the runner's lists hand it back on every line.

The suite builds everything it needs (the menu of `test_service_families`, a restaurant, a table, a till) and rolls back.
"""

import frappe

from pos_next.api import restaurant as restaurant_api
from pos_next.tests.test_service_families import ServiceCase


class TheTimeALineWasSent(ServiceCase):
	def first_round(self):
		"""A drink, a starter, a main and a dessert ordered at once: the drink and the starter leave, the two courses after them wait."""
		return self.save(
			[self.line(self.cola), self.line(self.soup), self.line(self.penne), self.line(self.tart)]
		)

	def the_cart(self, mains, desserts):
		return [
			self.line(self.cola, "Pending", service_family="Drink"),
			self.line(self.soup, "Pending", service_family="Starter"),
			self.line(self.penne, mains, service_family="Main"),
			self.line(self.tart, desserts, service_family="Dessert"),
		]

	def sent_times(self, order):
		"""The time each line left, in the order of the lines (None for a line that has not left)."""
		return [
			row.kds_sent_at
			for row in frappe.get_all(
				"Sales Invoice Item", filters={"parent": order}, fields=["kds_sent_at"], order_by="idx asc"
			)
		]

	def test_the_lines_that_leave_in_the_first_save_take_its_time_and_the_held_ones_have_none(self):
		order = self.first_round()

		drink, starter, main, dessert = self.sent_times(order)

		self.assertTrue(drink)
		self.assertEqual(drink, starter, "one save, one time")
		self.assertIsNone(main)
		self.assertIsNone(dessert)

	def test_the_course_that_is_released_takes_the_time_of_its_own_save_and_the_others_keep_theirs(self):
		order = self.first_round()
		first = self.sent_times(order)[0]

		self.save(self.the_cart("Pending", "Waiting"), name=order)
		drink, starter, main, dessert = self.sent_times(order)

		self.assertEqual(drink, first, "a line that already left keeps its time")
		self.assertEqual(starter, first)
		self.assertGreater(main, first, "the mains left with the second send")
		self.assertIsNone(dessert)

		self.save(self.the_cart("Pending", "Pending"), name=order)
		drink, starter, main_again, dessert = self.sent_times(order)

		self.assertEqual(main_again, main, "the mains keep the time they left")
		self.assertGreater(dessert, main, "the desserts left with the third send")

	def test_a_save_that_sends_nothing_changes_no_time(self):
		order = self.first_round()
		self.save(self.the_cart("Pending", "Pending"), name=order)
		before = self.sent_times(order)

		self.save(self.the_cart("Pending", "Pending"), name=order)

		self.assertEqual(self.sent_times(order), before)

	def test_a_line_the_kitchen_moved_on_keeps_the_time_it_left(self):
		order = self.first_round()
		before = self.sent_times(order)

		for row in frappe.get_all("Sales Invoice Item", filters={"parent": order}, pluck="name"):
			frappe.db.set_value("Sales Invoice Item", row, "kds_status", "Preparing", update_modified=False)
		self.save(self.the_cart("Waiting", "Waiting"), name=order)

		self.assertEqual(self.sent_times(order)[:2], before[:2])

	def test_the_kitchens_list_hands_the_time_back_on_every_line(self):
		order = self.first_round()
		self.save(self.the_cart("Pending", "Waiting"), name=order)
		stored = dict(zip(["Cola", "Soup", "Penne", "Tart"], self.sent_times(order), strict=True))

		orders = {o["name"]: o for o in restaurant_api.get_kds_orders(restaurant=self.a)}
		lines = {line["item_code"].replace("_Test SF ", ""): line for line in orders[order]["items"]}

		self.assertEqual(str(lines["Cola"]["kds_sent_at"]), str(stored["Cola"]))
		self.assertEqual(str(lines["Penne"]["kds_sent_at"]), str(stored["Penne"]))
		self.assertFalse(lines["Tart"]["kds_sent_at"], "a held line has not left")

	def test_units_given_an_option_afterwards_stay_in_the_send_they_left_with(self):
		"""24.12.2026: three beers sent, one of them wants a syrup. It is the same beer, not a second one to draw: its line keeps the time and the
		send of the line it comes from, whatever follows it on the order, and a line really added is a send of its own."""
		order = self.save([self.line(self.cola, qty=3), self.line(self.soup)])
		sent = self.sent_times(order)[0]
		mint = frappe.as_json([{"group_name": "Syrup", "options": [{"name": "Mint", "price_adjustment": 0}]}])
		# The till reads the order back with the unit of each line, and sends it
		unit = frappe.db.get_value("Sales Invoice Item", {"parent": order, "item_code": self.cola}, "uom")
		cola = {"service_family": "Drink", "uom": unit}

		self.save(
			[
				self.line(self.cola, "Pending", qty=2, **cola),
				self.line(self.cola, "Pending", posa_item_modifiers=mint, split_from_sent=1, **cola),
				self.line(self.soup, "Pending", service_family="Starter", uom=unit),
				self.line(self.cola, "Pending", **cola),
			],
			name=order,
		)
		rows = frappe.get_all(
			"Sales Invoice Item",
			filters={"parent": order},
			fields=["qty", "kds_sent_at", "kds_batch", "posa_item_modifiers"],
			order_by="idx asc",
		)

		self.assertEqual([row.qty for row in rows], [2, 1, 1, 1])
		self.assertIn("Mint", rows[1].posa_item_modifiers)
		self.assertEqual([row.kds_sent_at for row in rows[:3]], [sent] * 3)
		self.assertEqual(rows[1].kds_batch, rows[0].kds_batch)
		self.assertGreater(rows[3].kds_sent_at, sent)
		self.assertGreater(rows[3].kds_batch or 0, rows[0].kds_batch or 0)

	def test_units_taken_out_of_the_second_round_stay_in_the_second_round(self):
		"""25.12.2026: a cola, three more later, and one of the three takes a syrup (or is offered). The site gave it the time and the send of the FIRST cola, the
		first line of that dish: at the bar it stood in the first round, late by all the time between the two. The till names the line the units leave."""
		mint = frappe.as_json([{"group_name": "Syrup", "options": [{"name": "Mint", "price_adjustment": 0}]}])
		for change in (
			{"split_from_sent": 1, "posa_item_modifiers": mint},
			{"posa_is_offered": 1, "rate": 0, "discount_percentage": 100},
		):
			with self.subTest(change=sorted(change)):
				order = self.save([self.line(self.cola)])
				unit = frappe.db.get_value("Sales Invoice Item", {"parent": order, "item_code": self.cola}, "uom")
				cola = {"service_family": "Drink", "uom": unit}
				self.save([self.line(self.cola, "Pending", **cola), self.line(self.cola, qty=3, uom=unit)], name=order)
				first, second = self.sends(order)
				self.assertGreater(second.kds_sent_at, first.kds_sent_at)

				self.save(
					[
						self.line(self.cola, "Pending", **cola),
						self.line(self.cola, "Pending", qty=2, **cola),
						self.line(self.cola, "Pending", split_from_row=second.name, **change, **cola),
					],
					name=order,
				)
				rows = self.sends(order)

				self.assertEqual([row.qty for row in rows], [1, 2, 1])
				self.assertEqual(
					[(row.kds_sent_at, row.kds_batch) for row in rows],
					[(row.kds_sent_at, row.kds_batch) for row in (first, second, second)],
				)

	def sends(self, order):
		return frappe.get_all(
			"Sales Invoice Item",
			filters={"parent": order},
			fields=["name", "qty", "kds_sent_at", "kds_batch"],
			order_by="idx asc",
		)
