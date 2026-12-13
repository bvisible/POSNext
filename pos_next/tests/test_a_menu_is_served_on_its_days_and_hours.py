# //// Neoffice — added file (no upstream equivalent).
"""The days, the hours and the fewest guests of a menu (13.12.2026, layer 2 of the gastro menus).

A menu of the card is served on its days and within its hours (a tasting menu from Friday to Sunday, in the evening) and is taken by
two guests at least. These belong to the menu itself, not to its dishes. The suite pins:

- what is written and read back: the days (Monday = 1, seven days being every day, so none), the hours « 19:00 » to « 22:00 »,
  the fewest guests (one or none is none);
- what the save refuses and writes nothing for: an hour nobody has, two equal hours, a count of guests that is no whole number or
  is more than 99;
- that the till reads them with the menu (the till shows or hides the menu with its own clock);
- that the printed menu of the day leaves out a menu whose days are not today's.

The suite builds everything it needs and rolls back.
"""

import frappe
from frappe.tests.roles import as_role

from pos_next.api import restaurant as till
from pos_next.restaurant import menu_edit
from pos_next.tests.test_the_menus_are_edited_at_the_till import NEW_MENU, MenuEditCase

FRIDAY, SATURDAY, SUNDAY = 5, 6, 7


class TestTheDaysAndHoursOfAMenu(MenuEditCase):
	def test_a_menu_is_served_every_day_at_every_hour_unless_it_says_otherwise(self):
		saved = self.save()["menu"]
		self.assertEqual(saved["days"], [])
		self.assertEqual(saved["served_from"], "")
		self.assertEqual(saved["served_to"], "")
		self.assertEqual(saved["min_guests"], 0)

	def test_a_menu_made_at_the_desk_with_no_hours_keeps_none(self):
		# Frappe gives a Time field the hour of the creation of a new document: the hours are text so that nothing is given
		doc = frappe.get_doc(
			{
				"doctype": "Restaurant Menu",
				"menu_name": NEW_MENU,
				"restaurant": self.restaurant,
				"price": 10,
				"is_active": 1,
			}
		).insert(ignore_permissions=True)
		stored = frappe.db.get_value("Restaurant Menu", doc.name, ["served_from", "served_to"], as_dict=True)
		self.assertFalse(stored.served_from)
		self.assertFalse(stored.served_to)

	def test_the_days_the_hours_and_the_fewest_guests_are_written_and_read_back(self):
		more = {
			"days": [SUNDAY, FRIDAY, SATURDAY],
			"served_from": "19:00",
			"served_to": "22:00",
			"min_guests": 2,
		}
		saved = self.save(self.menu(is_card_menu=1, **more))["menu"]
		for key, value in {**more, "days": [FRIDAY, SATURDAY, SUNDAY]}.items():
			self.assertEqual(saved[key], value, key)
		read = {menu["menu_name"]: menu for menu in self.read()["menus"]}[NEW_MENU]
		for key in ("days", "served_from", "served_to", "min_guests"):
			self.assertEqual(read[key], saved[key], key)

	def test_the_days_are_read_as_the_editor_may_send_them(self):
		saved = self.save(self.menu(days="5,6"))["menu"]
		self.assertEqual(saved["days"], [FRIDAY, SATURDAY])

	def test_seven_days_are_every_day(self):
		saved = self.save(self.menu(days=[1, 2, 3, 4, 5, 6, 7]))["menu"]
		self.assertEqual(saved["days"], [])

	def test_a_window_may_end_after_midnight(self):
		saved = self.save(self.menu(served_from="20:00", served_to="02:00"))["menu"]
		self.assertEqual((saved["served_from"], saved["served_to"]), ("20:00", "02:00"))

	def test_only_a_start_or_only_an_end_is_kept(self):
		saved = self.save(self.menu(served_from="18:30"))["menu"]
		self.assertEqual((saved["served_from"], saved["served_to"]), ("18:30", ""))

	def test_hours_with_seconds_are_cut_to_the_minute(self):
		saved = self.save(self.menu(served_from="18:30:45", served_to="21:00:00"))["menu"]
		self.assertEqual((saved["served_from"], saved["served_to"]), ("18:30", "21:00"))

	def test_the_menu_can_be_set_back_to_every_day_and_every_hour(self):
		name = self.save(self.menu(days=[FRIDAY], served_from="19:00", served_to="22:00", min_guests=2))[
			"name"
		]
		saved = self.save(self.menu(name=name, days=[], served_from="", served_to="", min_guests=0))["menu"]
		self.assertEqual(
			(saved["days"], saved["served_from"], saved["served_to"], saved["min_guests"]), ([], "", "", 0)
		)


class TestTheFewestGuests(MenuEditCase):
	def test_one_guest_is_no_minimum(self):
		self.assertEqual(self.save(self.menu(min_guests=1))["menu"]["min_guests"], 0)

	def test_a_minimum_written_as_text_is_taken(self):
		self.assertEqual(self.save(self.menu(min_guests="3"))["menu"]["min_guests"], 3)


class TestWhatTheSaveRefuses(MenuEditCase):
	def test_an_hour_nobody_has_is_refused(self):
		self.refused("hour", self.menu(served_from="25:00", served_to="22:00"))
		self.refused("hour", self.menu(served_from="19:00", served_to="evening"))
		self.refused("hour", self.menu(served_from="19:61"))

	def test_a_window_that_starts_when_it_ends_is_refused(self):
		self.refused("same hour", self.menu(served_from="19:00", served_to="19:00"))

	def test_a_number_of_guests_that_is_no_whole_number_is_refused(self):
		self.refused("guests", self.menu(min_guests="many"))
		self.refused("guests", self.menu(min_guests=2.5))
		self.refused("guests", self.menu(min_guests=-1))

	def test_more_guests_than_a_table_can_hold_is_refused(self):
		self.refused("99", self.menu(min_guests=100))


class TestWhatTheTillReads(MenuEditCase):
	def reads(self):
		with as_role("client_admin"):
			return {menu["menu_name"]: menu for menu in till.get_active_menus(restaurant=self.restaurant)}

	def test_the_till_gets_the_days_the_hours_and_the_fewest_guests(self):
		self.save(self.menu(days=[FRIDAY, SATURDAY], served_from="19:00", served_to="22:00", min_guests=2))
		menu = self.reads()[NEW_MENU]
		self.assertEqual(menu["days"], [FRIDAY, SATURDAY])
		self.assertEqual((menu["served_from"], menu["served_to"]), ("19:00", "22:00"))
		self.assertEqual(menu["min_guests"], 2)

	def test_a_menu_with_none_of_them_reads_as_it_always_did(self):
		self.save()
		menu = self.reads()[NEW_MENU]
		self.assertEqual(menu["days"], [])
		self.assertEqual((menu["served_from"], menu["served_to"], menu["min_guests"]), ("", "", 0))

	def test_the_till_still_reads_a_menu_the_hours_of_which_end_after_midnight_on_the_morning_after(self):
		# The till decides with its own clock: the server keeps the menu whatever the day, a late window crossing the date
		self.save(self.menu(days=[(menu_edit.weekday() % 7) + 1], served_from="20:00", served_to="02:00"))
		self.assertIn(NEW_MENU, self.reads())


class TestThePrintedMenuOfTheDay(MenuEditCase):
	def names(self):
		return [menu["menu_name"] for menu in menu_edit.menus_of_the_day(self.restaurant)]

	def test_a_menu_whose_days_are_not_today_s_is_not_on_the_printed_card(self):
		other = (menu_edit.weekday() % 7) + 1
		self.save(self.menu(days=[other]))
		self.assertNotIn(NEW_MENU, self.names())

	def test_a_menu_whose_days_include_today_is_on_the_printed_card(self):
		self.save(self.menu(days=[menu_edit.weekday()]))
		self.assertIn(NEW_MENU, self.names())

	def test_a_menu_with_no_days_is_on_the_printed_card_every_day(self):
		self.save()
		self.assertIn(NEW_MENU, self.names())
