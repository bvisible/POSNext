# //// Neoffice — added file (no upstream equivalent).
"""An order moves to another table (asked on 20.12.2026: « ils se déplacent sur une autre table […] ça devient un deuxième ticket sur la table »).

A party that changes table keeps its order: the draft Sales Invoice takes the new table. On a table that is free the order is its first
note; on a table that already holds a note it becomes the next one (« T2.1 »), with its own bill, never merged. The table left is freed
when it holds no other open note, the table reached is seated, and the screens (the kitchen's cards, the floor plan) are told.
"""

from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role

from pos_next.api import restaurant as restaurant_api
from pos_next.tests.test_the_notes_of_a_table import NotesCase


class TestAnOrderMovesToAnotherTable(NotesCase):
	def move(self, order, table):
		with self.waiter():
			return restaurant_api.move_order_to_table(order, table)

	def test_an_order_moves_to_a_free_table_and_frees_the_one_it_left(self):
		order = self.save()
		self.assertEqual(self.status_of_table(self.table_a), "Occupied")

		answer = self.move(order, self.table_a2)

		self.assertEqual(frappe.db.get_value("Sales Invoice", order, "restaurant_table"), self.table_a2)
		self.assertEqual(answer["table"], self.table_a2)
		self.assertEqual(self.status_of_table(self.table_a), "Empty")
		self.assertEqual(self.status_of_table(self.table_a2), "Occupied")
		self.assertEqual(self.open_drafts(self.table_a), [])

	def test_the_lines_already_at_the_kitchen_go_with_the_order(self):
		order = self.save()
		lines_before = [(row.item_code, row.qty) for row in self.lines_of(order)]

		self.move(order, self.table_a2)

		self.assertEqual([(row.item_code, row.qty) for row in self.lines_of(order)], lines_before)

	def test_an_order_moved_to_a_table_that_holds_a_note_becomes_its_next_note(self):
		there = self.save(restaurant_table=self.table_a2)
		order = self.save()

		answer = self.move(order, self.table_a2)

		self.assertEqual(self.rank_of(there), 1)
		self.assertEqual(self.rank_of(order), 2)
		self.assertEqual(answer["note"], 2)
		self.assertEqual(sorted(self.open_drafts(self.table_a2)), sorted([there, order]))
		self.assertEqual(self.status_of_table(self.table_a2), "Occupied")
		self.assertEqual(self.status_of_table(self.table_a), "Empty")

	def test_the_table_left_stays_seated_while_another_note_is_open_there(self):
		first, second = self.two_notes()

		self.move(second, self.table_a2)

		self.assertEqual(self.open_drafts(self.table_a), [first])
		self.assertEqual(self.status_of_table(self.table_a), "Occupied")
		self.assertEqual(self.rank_of(second), 1)

	def test_the_covers_and_the_name_of_the_party_follow_the_order(self):
		order = self.save(restaurant_covers=4, restaurant_note_name="Dupont")

		self.move(order, self.table_a2)

		self.assertEqual(self.covers_of(order), 4)
		self.assertEqual(self.party_of(order), "Dupont")

	def test_the_kitchen_and_the_floor_are_told(self):
		order = self.save()

		with patch.object(frappe, "publish_realtime") as told:
			self.move(order, self.table_a2)

		events = [call.args[0] for call in told.call_args_list]
		self.assertIn("kds_update", events)
		self.assertIn("table_update", events)

	def test_a_guest_code_of_the_order_follows_it(self):
		order = self.save()
		code = frappe.get_doc(
			{"doctype": "Guest Order Token", "mode": "restaurant", "table": self.table_a, "pos_profile": self.fx.profile, "invoice": order}
		).insert(ignore_permissions=True)

		self.move(order, self.table_a2)

		self.assertEqual(frappe.db.get_value("Guest Order Token", code.name, "table"), self.table_a2)
		self.assertEqual(frappe.db.get_value("Guest Order Token", code.name, "status"), "Active")

	def test_what_cannot_move_is_refused_and_nothing_changes(self):
		order = self.save()
		other_restaurant = self.table_b
		cleaning = self.make_table(self.a, self.room_a, table_name="T3", status="Cleaning")
		for table in (self.table_a, other_restaurant, cleaning, "No such table", None, ["x"]):
			with self.subTest(table=table), self.assertRaises((frappe.ValidationError, frappe.PermissionError, frappe.DoesNotExistError)):
				self.move(order, table)
		self.assertEqual(frappe.db.get_value("Sales Invoice", order, "restaurant_table"), self.table_a)

	def test_a_paid_order_does_not_move(self):
		order = self.save()
		self.pay(order)

		with self.assertRaises(frappe.ValidationError):
			self.move(order, self.table_a2)

	def test_whoever_has_no_right_at_the_till_cannot_move_an_order(self):
		order = self.save()

		with as_role("portal_customer"), self.assertRaises(frappe.PermissionError):
			restaurant_api.move_order_to_table(order, self.table_a2)
		self.assertEqual(frappe.db.get_value("Sales Invoice", order, "restaurant_table"), self.table_a)
