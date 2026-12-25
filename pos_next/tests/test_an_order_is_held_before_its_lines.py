# //// Neoffice — added file (no upstream equivalent).
"""A press of the kitchen and a save of the till hold the order first, then its lines (25.12.2026).

One that holds the lines and wants the order, while the other holds the order and wants the lines, wait for each other: the database refuses
one of the two, and a cook or a waiter reads an error for a press that was right. Every write of a restaurant's order goes the same way round.
"""

import re
from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role

from pos_next.api import restaurant as restaurant_api
from pos_next.tests.test_kitchen_partial_ready import PartialCase

HOLDS = re.compile(r"\bfor update\b|^\s*(update|delete)\b", re.IGNORECASE)
TABLE = re.compile(r"`tab([^`]+)`")
ORDER, LINES = "Sales Invoice", "Sales Invoice Item"


class TestTheOrderIsHeldBeforeItsLines(PartialCase):
	def assert_held_first(self, act):
		held, sql = [], frappe.local.db.sql

		def listen(query, *args, **more):
			table = HOLDS.search(str(query)) and TABLE.search(str(query))
			if table and table.group(1) in (ORDER, LINES) and table.group(1) not in held:
				held.append(table.group(1))
			return sql(query, *args, **more)

		with patch.object(frappe.local.db, "sql", listen):
			act()
		self.assertEqual(held, [ORDER, LINES])

	def test_by_the_presses_of_the_screens(self):
		for label, press in (
			("the ticket", lambda: restaurant_api.update_kds_status(self.name, "Ready", station=self.station_a)),
			("a line", lambda: restaurant_api.update_item_kds_status(self.name, self.fx.item, "Ready", row=self.rows[0])),
			("the runner", lambda: restaurant_api.mark_items_delivered(self.name)),
		):
			self.an_order([(1, "Preparing", 0, 0)], table=self.table_a2)
			with self.subTest(label), as_role("cashier"):
				self.assert_held_first(press)

	def test_the_order_follows_its_lines_as_they_are_now(self):
		"""Two stations say « ready » at the same moment. A plain read answers as the lines were when the request began: each saw the other's dish still at the stove, and the order never became ready."""
		for label, press in (
			("the ticket", lambda: restaurant_api.update_kds_status(self.name, "Ready", station=self.station_a)),
			("a line", lambda: restaurant_api.update_item_kds_status(self.name, self.fx.item, "Ready", row=self.rows[0])),
			("the runner", lambda: restaurant_api.mark_items_delivered(self.name)),
		):
			self.an_order([(1, "Preparing", 0, 0)], table=self.table_a2)
			written, reads, sql = [], [], frappe.local.db.sql

			def listen(query, *args, **more):
				text = str(query).lower()
				if f"`tab{LINES.lower()}`" in text:
					if text.lstrip().startswith("update"):
						written.append(text)
					elif written and "kds_status" in text:
						reads.append("for update" in text)
				return sql(query, *args, **more)

			with self.subTest(label), patch.object(frappe.local.db, "sql", listen), as_role("cashier"):
				press()
				self.assertTrue(written)
				self.assertTrue(reads[0], "the state of the order is read from the lines held")

	def test_the_runner_delivers_the_lines_as_they_are_now(self):
		"""A dish the kitchen takes back while the runner presses is no longer at the pass: what is delivered is read from the lines held, not from what they were before."""
		for named in (False, True):
			self.an_order([(1, "Ready", 1, 0)], table=self.table_a2)
			reads, sql = [], frappe.local.db.sql

			def listen(query, *args, **more):
				text = str(query).lower()
				if f"from `tab{LINES.lower()}`" in text:
					reads.append("for update" in text)
				return sql(query, *args, **more)

			with self.subTest(named=named), patch.object(frappe.local.db, "sql", listen), as_role("cashier"):
				restaurant_api.mark_items_delivered(self.name, frappe.as_json(self.rows) if named else None)
				self.assertTrue(reads[0])
			self.assertEqual(self.state(self.rows[0])[0], "Delivered")

	def test_by_the_saves_of_the_till(self):
		table = {"restaurant_table": self.table_a}
		takeaway = {"is_takeaway": 1, "takeaway_number": "T-001"}
		for label, order in (("a table", table), ("a takeaway", takeaway)):
			name = self.save(**order).name
			with self.subTest(label):
				self.assert_held_first(lambda order=order, name=name: self.save(name=name, **order))
