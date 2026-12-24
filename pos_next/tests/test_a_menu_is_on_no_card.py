# //// Neoffice — added file (no upstream equivalent).
"""A menu at a fixed price is its restaurant's own, on no card (22.12.2026).

It used to reach the till by a "Menu" row of a card. These tests pin the three sides of the change: the till offers every menu that is on,
in a steady order, whatever the cards; the menus print on a sheet of their own, for the day asked; and the patch that takes the menus off
the cards leaves each one sold exactly when it was sold before.
"""

import unittest
from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase
from frappe.utils import add_days, today

from pos_next.api import menu_pdf
from pos_next.api import restaurant as till
from pos_next.patches.neorestau import the_menus_leave_the_cards as leaving
from pos_next.restaurant import menu_edit
from pos_next.tests.test_public_menu import PublicMenuFixtures


class MenuCase(PublicMenuFixtures, FrappeTestCase):
	def setUp(self):
		super().setUp()
		self.soup = self.make_item("_Test NC Soup")
		self.salad = self.make_item("_Test NC Salad")
		self.roast = self.make_item("_Test NC Roast")

	def a_menu(self, name, **values):
		doc = frappe.get_doc(
			{
				"doctype": "Restaurant Menu",
				"restaurant": self.restaurant,
				"menu_name": name,
				"price": 24.5,
				"is_active": 1,
				"courses": [
					{"course_name": "Starter", "item": self.soup, "sort_order": 10, "days": "1"},
					{"course_name": "Starter", "item": self.salad, "sort_order": 11, "days": "2"},
					{"course_name": "Main", "item": self.roast, "sort_order": 20},
				],
				**values,
			}
		)
		return doc.insert(ignore_permissions=True)


class TestTheTillOffersTheMenusOfTheRestaurant(MenuCase):
	def offered(self):
		with as_role("cashier"):
			return [menu["menu_name"] for menu in till.get_active_menus(restaurant=self.restaurant)]

	def test_a_menu_that_is_on_is_offered_with_no_card_naming_it(self):
		self.a_card_with([{"item_type": "Item", "item": self.roast}])
		self.a_menu("_Test NC Day")
		self.assertIn("_Test NC Day", self.offered())

	def test_one_switched_off_is_not(self):
		self.a_menu("_Test NC Day", is_active=0)
		self.assertNotIn("_Test NC Day", self.offered())

	def test_the_menus_of_the_day_come_first_then_those_of_the_card_each_by_name(self):
		self.a_menu("_Test NC A tasting", is_card_menu=1)
		self.a_menu("_Test NC Z day")
		self.a_menu("_Test NC B day")
		mine = [name for name in self.offered() if name.startswith("_Test NC")]
		self.assertEqual(mine, ["_Test NC B day", "_Test NC Z day", "_Test NC A tasting"])


class TestTheSheetOfTheMenus(MenuCase):
	def sheet(self, menus=None, on=None, paper="A4"):
		served = menu_edit.menus_of_the_day(self.restaurant, menus, card_menus=True, on=on)
		return menu_pdf._printed_menus_html(self.restaurant, served, on or today(), paper)[0]

	def a_monday(self):
		return next(day for day in (add_days(today(), n) for n in range(7)) if menu_edit.weekday(day) == 1)

	def test_the_sheet_carries_the_dishes_of_the_day_asked_not_of_today(self):
		self.a_menu("_Test NC Day")
		monday = self.a_monday()
		html = self.sheet(on=monday)
		self.assertIn("_Test NC Soup", html)
		self.assertNotIn("_Test NC Salad", html)
		tuesday = self.sheet(on=add_days(monday, 1))
		self.assertIn("_Test NC Salad", tuesday)
		self.assertNotIn("_Test NC Soup", tuesday)

	def test_only_the_menus_named_are_on_it_and_one_page_each(self):
		self.a_menu("_Test NC Day")
		self.a_menu("_Test NC Tasting", is_card_menu=1)
		self.assertEqual(self.sheet(["_Test NC Tasting"]).count('<section class="sheet">'), 1)
		both = self.sheet(["_Test NC Tasting", "_Test NC Day"])
		self.assertEqual(both.count('<section class="sheet">'), 2)

	def test_what_a_menu_says_is_escaped(self):
		self.a_menu(
			"_Test NC Day",
			description="Served <b>hot</b>",
			courses=[{"course_name": "<i>Main</i>", "item": self.roast}],
		)
		html = self.sheet(["_Test NC Day"])
		self.assertIn("&lt;b&gt;hot", html)
		self.assertNotIn("<b>hot", html)
		self.assertNotIn("<i>Main", html)

	def test_the_pdf_is_made_for_whoever_reads_the_menus_on_both_papers(self):
		self.a_menu("_Test NC Tasting", is_card_menu=1)
		for paper in ("A4", "A5"):
			with self.subTest(paper=paper), as_role("cashier"):
				frappe.local.response.clear()
				menu_pdf.print_menus(menus='["_Test NC Tasting"]', restaurant=self.restaurant, paper=paper)
				self.assertTrue(frappe.local.response.filecontent.startswith(b"%PDF"))

	def test_a_day_no_menu_is_served_says_so_and_a_visitor_is_refused(self):
		with as_role("cashier"), self.assertRaises(frappe.ValidationError):
			menu_pdf.print_menus(menus='["_Test NC Nothing"]', restaurant=self.restaurant)
		with as_role("Guest"), self.assertRaises(frappe.PermissionError):
			menu_pdf.print_menus(restaurant=self.restaurant)

	def test_what_is_no_list_of_names_and_an_unknown_paper_are_refused(self):
		self.a_menu("_Test NC Day")
		with as_role("cashier"):
			with self.assertRaises(frappe.PermissionError):
				menu_pdf.print_menus(menus='[["like", "%"]]', restaurant=self.restaurant)
			with self.assertRaises(frappe.ValidationError):
				menu_pdf.print_menus(restaurant=self.restaurant, paper="A0")


def slot(day, start, end):
	return {"day_of_week": day, "from_time": start, "to_time": end}


def row(name, kind, label=None, sub=0):
	return frappe._dict(name=name, item_type=kind, label=label, is_subcategory=sub)


class TestWhatTheMenusTakeWithThem(FrappeTestCase):
	"""The rules of the patch, on data alone: they hold on a site whose card rows never had a menu (the CI's)."""

	def test_the_days_and_the_hours_of_a_lunch_card(self):
		week = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday")
		self.assertEqual(
			leaving.hours_of([slot(day, "11:30:00", "14:00:00") for day in week]),
			{"served_days": "1,2,3,4,5", "served_from": "11:30", "served_to": "14:00"},
		)

	def test_every_day_is_no_day_named(self):
		self.assertEqual(
			leaving.hours_of([slot(day, "11:00", "15:00") for day in leaving.WEEKDAYS])["served_days"], ""
		)

	def test_a_lunch_and_an_evening_become_the_span_of_both(self):
		hours = leaving.hours_of([slot("Monday", "11:00", "14:00"), slot("Monday", "18:00", "22:00")])
		self.assertEqual((hours["served_from"], hours["served_to"]), ("11:00", "22:00"))

	def test_a_night_slot_keeps_its_hours_alone_and_gives_none_among_others(self):
		self.assertEqual(
			leaving.hours_of([slot("Friday", "22:00", "02:00")]),
			{"served_days": "5", "served_from": "22:00", "served_to": "02:00"},
		)
		several = leaving.hours_of([slot("Friday", "22:00", "02:00"), slot("Friday", "11:00", "14:00")])
		self.assertEqual(several, {"served_days": "5"})

	def test_a_menu_with_days_or_hours_of_its_own_keeps_to_where_its_card_agreed(self):
		lunch = {"served_days": "1,2,5", "served_from": "11:30", "served_to": "14:00"}

		def kept(**menu):
			values = leaving.both(menu, lunch)
			return values["served_days"], values["served_from"], values["served_to"]

		self.assertEqual(kept(), ("1,2,5", "11:30", "14:00"))
		# Its days alone would have sold it all day long
		self.assertEqual(kept(served_days="1,2,3,4"), ("1,2", "11:30", "14:00"))
		self.assertEqual(kept(served_from="12:00"), ("1,2,5", "12:00", "14:00"))
		self.assertEqual(kept(served_from="09:00", served_to="13:00"), ("1,2,5", "11:30", "13:00"))
		# Days and hours that never meet: what its owner wrote
		self.assertEqual(kept(served_days="6"), ("6", "11:30", "14:00"))
		self.assertEqual(kept(served_from="19:00", served_to="22:00"), ("1,2,5", "19:00", "22:00"))

	def test_a_menu_of_a_night_card_keeps_its_own_hours_and_a_card_of_every_day_takes_no_day_away(self):
		night = {"served_days": "", "served_from": "22:00", "served_to": "02:00"}
		self.assertEqual(
			leaving.both({"served_days": "5", "served_from": "23:00"}, night),
			{"served_days": "5", "served_from": "23:00", "served_to": None},
		)
		self.assertEqual(leaving.both({}, night), night)
		self.assertEqual(
			leaving.both({}, {"served_days": "5"}),
			{"served_days": "5", "served_from": None, "served_to": None},
		)

	def test_the_menus_go_with_the_heading_that_held_nothing_else(self):
		rows = [
			row("h1", "Category", "Menus"),
			row("m1", "Menu"),
			row("h2", "Category", "Drinks"),
			row("i1", "Item"),
			row("m2", "Menu"),
		]
		gone, kept, headings = leaving.what_goes(rows)
		self.assertEqual((gone, headings), (["m1", "h1", "m2"], ["Menus"]))
		self.assertEqual([kept_row.name for kept_row in kept], ["h2", "i1"])

	def test_an_empty_heading_and_one_with_sub_categories_stay(self):
		rows = [
			row("h1", "Category", "Soon"),
			row("h2", "Category", "Food"),
			row("m1", "Menu"),
			row("s1", "Category", "Pasta", sub=1),
			row("i1", "Item"),
		]
		gone, kept, headings = leaving.what_goes(rows)
		self.assertEqual((gone, headings), (["m1"], []))
		self.assertEqual([kept_row.name for kept_row in kept], ["h1", "h2", "s1", "i1"])


class TestThePatchOnASiteWithMenusOnItsCards(MenuCase):
	def setUp(self):
		if not frappe.db.has_column("Restaurant Card Item", "menu"):
			raise unittest.SkipTest("the card rows of this site never had a menu: nothing to take off")
		super().setUp()

	def put_on(self, card, menu, heading="Menus"):
		"""A heading and a "Menu" row, as the cards held them before: the document takes neither any more."""
		for position, (kind, label, held) in enumerate((("Category", heading, None), ("Menu", None, menu))):
			frappe.db.sql(
				"""INSERT INTO `tabRestaurant Card Item`
				(name, parent, parenttype, parentfield, item_type, label, menu, idx, sort_order)
				VALUES (%s, %s, 'Restaurant Card', 'items', %s, %s, %s, %s, %s)""",
				(frappe.generate_hash(length=10), card, kind, label, held, position - 10, position - 10),
			)

	def test_the_card_keeps_its_dishes_and_loses_its_menus(self):
		card = self.a_card_with(
			[{"item_type": "Category", "label": "Food"}, {"item_type": "Item", "item": self.roast}]
		)
		menu = self.a_menu("_Test NC Day")
		self.put_on(card, menu.name)
		frappe.db.set_value("Restaurant Card", card, "default_category", "Menus")

		leaving.execute()

		doc = frappe.get_doc("Restaurant Card", card)
		self.assertEqual([r.label or r.item for r in doc.items], ["Food", self.roast])
		self.assertEqual([r.idx for r in doc.items], [1, 2])
		self.assertFalse(doc.default_category)
		self.assertEqual(frappe.db.get_value("Restaurant Menu", menu.name, "is_active"), 1)

	def test_a_menu_on_no_active_card_is_switched_off_and_says_why(self):
		card = self.a_card_with([{"item_type": "Item", "item": self.roast}])
		self.put_on(card, self.a_menu("_Test NC Day").name)
		unsold = self.a_menu("_Test NC Forgotten")

		leaving.execute()

		self.assertEqual(frappe.db.get_value("Restaurant Menu", unsold.name, "is_active"), 0)
		self.assertTrue(
			frappe.db.exists(
				"Comment", {"reference_doctype": "Restaurant Menu", "reference_name": unsold.name}
			)
		)

	def test_a_menu_of_a_card_with_slots_takes_them_and_one_with_its_own_hours_keeps_them(self):
		card = self.a_card_with([{"item_type": "Item", "item": self.roast}], is_permanent=0)
		plain, own = self.a_menu("_Test NC Day"), self.a_menu("_Test NC Own", served_days="6")
		self.put_on(card, plain.name)
		self.put_on(card, own.name, heading="Others")
		hours = [{**slot("Monday", "11:00", "14:00"), "restaurant_card": card}]
		with patch.object(leaving, "get_restaurant_settings", return_value={"opening_hours": hours}):
			leaving.execute()

		fields = ["served_days", "served_from", "served_to"]
		self.assertEqual(frappe.db.get_value("Restaurant Menu", plain.name, fields), ("1", "11:00", "14:00"))
		# Saturday is no day of its card: its own day stays, with the hours it never had
		self.assertEqual(frappe.db.get_value("Restaurant Menu", own.name, fields), ("6", "11:00", "14:00"))
