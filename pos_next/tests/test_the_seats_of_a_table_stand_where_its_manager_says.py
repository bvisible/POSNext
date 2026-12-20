# //// Neoffice — added file (no upstream equivalent).
"""Where the seats stand around a table is a choice of the table (asked on 20.12.2026).

« Quand on n'a qu'une table pour deux, il faudrait mettre les deux points l'un en face de l'autre […] des tables à 4 ou 6, c'est vraiment 2 en dessus, 2 en dessous, ou 2 à côté […]
ou avoir un choix de table, choisir dans quel sens on le veut. » The table carries the Select `seat_layout` (Automatic, Top and bottom, Left and right, All around): the floor plan
works out where the seats stand from the table's proportions while it says Automatic, and the manager may say otherwise for one table. The suite pins what the server does with it:
the field, the way it is written (by whoever lays out the floor), what is refused, what a table that never had the choice reads, and the answer that matches the floor's read.

It stands on the fixtures of the table-edits suite (two restaurants, the roles, the users) and rolls everything back.
"""

import frappe

from pos_next.api import restaurant as restaurant_api
from pos_next.restaurant import seat_layout
from pos_next.tests.test_table_and_station_edits import ORDER_FIELDS, TheFloorAndItsUsers, as_user

FOUR = ("Automatic", "Top and bottom", "Left and right", "All around")


class TestTheSeatsOfATable(TheFloorAndItsUsers):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		cls.restaurant = cls.insert("Restaurant", restaurant_name="_Test Seat Layout", company=cls.company)
		cls.room = cls.insert(
			"Restaurant Area", restaurant=cls.restaurant, area_name="_Test Seat Layout Room"
		)
		cls.table_name = cls.insert(
			"Restaurant Table",
			area=cls.room,
			table_name="T1",
			capacity=2,
			shape="Square",
			width=170,
			height=55,
		)

	def layout(self, table=None):
		return frappe.db.get_value("Restaurant Table", table or self.table_name, seat_layout.FIELD)

	def test_it_is_a_select_of_four_choices_that_reads_automatic_by_default(self):
		field = frappe.get_meta("Restaurant Table").get_field(seat_layout.FIELD)

		self.assertEqual(field.fieldtype, "Select")
		self.assertEqual(tuple(field.options.split("\n")), FOUR)
		self.assertEqual(field.default, "Automatic")
		self.assertEqual(self.layout(), "Automatic")

	def test_a_manager_says_where_the_seats_stand(self):
		for choice in FOUR[1:]:
			with self.subTest(choice=choice), as_user(self.manager):
				answer = restaurant_api.update_table(name=self.table_name, seat_layout=choice)
				self.assertEqual(answer["seat_layout"], choice)
				self.assertEqual(self.layout(), choice)

	def test_the_answer_is_what_the_floor_plan_reads(self):
		answer = restaurant_api.update_table(name=self.table_name, seat_layout="Left and right")
		read = next(
			table
			for table in restaurant_api.get_tables(restaurant=self.restaurant)["tables"]
			if table.name == self.table_name
		)

		self.assertEqual({k: v for k, v in read.items() if k not in ORDER_FIELDS}, answer)
		self.assertEqual(read["seat_layout"], "Left and right")

	def test_nothing_sent_is_no_change(self):
		restaurant_api.update_table(name=self.table_name, seat_layout="All around")

		restaurant_api.update_table(name=self.table_name, capacity=6)
		restaurant_api.update_table(name=self.table_name, seat_layout="")
		restaurant_api.update_table(name=self.table_name, seat_layout=None)

		self.assertEqual(self.layout(), "All around")

	def test_a_choice_that_is_none_of_the_four_is_refused_and_nothing_changes(self):
		restaurant_api.update_table(name=self.table_name, seat_layout="Top and bottom")
		for choice in ("Diagonal", "top and bottom", " Automatic", ["Automatic"], 1, True):
			with self.subTest(choice=choice), self.assertRaises(frappe.ValidationError):
				restaurant_api.update_table(name=self.table_name, table_name="Mine", seat_layout=choice)

		self.assertEqual(self.layout(), "Top and bottom")
		self.assertEqual(frappe.db.get_value("Restaurant Table", self.table_name, "table_name"), "T1")

	def test_a_table_is_made_with_the_choice_it_is_given_and_automatic_without_one(self):
		made = restaurant_api.create_table(
			table_name="T2", area=self.room, capacity=4, seat_layout="Left and right"
		)
		plain = restaurant_api.create_table(table_name="T3", area=self.room)

		self.assertEqual(self.layout(made["name"]), "Left and right")
		self.assertEqual(self.layout(plain["name"]), "Automatic")
		with self.assertRaises(frappe.ValidationError):
			restaurant_api.create_table(table_name="T4", area=self.room, seat_layout="Diagonal")
		self.assertFalse(frappe.db.exists("Restaurant Table", {"area": self.room, "table_name": "T4"}))

	def test_a_cashier_does_not_lay_out_the_seats(self):
		with as_user(self.cashier), self.assertRaises(frappe.PermissionError):
			restaurant_api.update_table(name=self.table_name, seat_layout="All around")

		self.assertEqual(self.layout(), "Automatic")

	def test_a_table_that_stored_nothing_reads_automatic(self):
		self.assertEqual(seat_layout.of(None), "Automatic")
		self.assertEqual(seat_layout.of(""), "Automatic")
		self.assertEqual(seat_layout.of("Diagonal"), "Automatic")
		for choice in FOUR:
			self.assertEqual(seat_layout.of(choice), choice)

	def test_a_site_not_migrated_yet_reads_automatic_and_ignores_the_choice(self):
		from unittest.mock import patch

		with patch.object(seat_layout, "has_column", return_value=False):
			answer = restaurant_api.update_table(name=self.table_name, seat_layout="All around")
			read = next(
				table
				for table in restaurant_api.get_tables(restaurant=self.restaurant)["tables"]
				if table.name == self.table_name
			)

		self.assertEqual(answer["seat_layout"], "Automatic")
		self.assertEqual(read["seat_layout"], "Automatic")
		self.assertEqual(self.layout(), "Automatic")
