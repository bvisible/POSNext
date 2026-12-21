# //// Neoffice — added file (no upstream equivalent).
"""The menus the kitchen makes in a service (asked on 21.12.2026: « pouvoir en rajouter +1, +2, +3 depuis la fenêtre de choix »).

A menu has a number to start from; the kitchen says another during the service or adds menus, and the orders take them one by one. The
suite pins:

- a menu with no number is limited by nothing, and the first « + » of the service gives it a limit;
- the number to start from (the drawer's) is the limit until the kitchen says another, and adding goes on from it;
- what is left: the limit less the menus sold in the service, counted by the guests' groups (one menu is several lines), the order on the
  till's screen left out so that the till can subtract its own cart;
- a service of another day or of the other half of the day limits nothing, and adding there starts again from the number to start from;
- a menu whose name holds a colon does not take the lines of another menu, and a whole number above zero is the only quantity added.

The suite builds everything it needs and rolls back.
"""

import frappe
from frappe.utils import add_days, nowdate

from pos_next.api import portions as portions_api
from pos_next.restaurant import menu_portions
from pos_next.tests.test_service_families import ServiceCase

MENU = "_Test Menu Portions"
OTHER = "_Test Menu Portions: other"


class MenuPortionsCase(ServiceCase):
	def setUp(self):
		super().setUp()
		self.published = []
		original = frappe.publish_realtime
		self.addCleanup(setattr, frappe, "publish_realtime", original)
		frappe.publish_realtime = lambda event, message=None, **kwargs: self.published.append(
			(event, message)
		)
		self.menu = self.make_menu(MENU)

	def make_menu(self, name, per_service=0):
		doc = frappe.get_doc(
			{
				"doctype": "Restaurant Menu",
				"menu_name": name,
				"restaurant": self.a,
				"price": 20,
				"is_active": 1,
				"portions_per_service": per_service,
			}
		).insert(ignore_permissions=True)
		return doc.name

	def sell(self, menu, guests=1, lines_each=2, **changes):
		"""One order with `guests` menus of `menu`: each guest's menu is several lines that share a group (the stamp is unique)."""
		lines = []
		for guest in range(guests):
			group = f"{menu}:{frappe.generate_hash(length=8)}:{guest + 1}"
			lines.extend(self.line(self.soup, menu_group=group) for _ in range(lines_each))
		return self.save(lines, **changes)

	def state(self, menu=None, **kwargs):
		return menu_portions.state([menu or self.menu], **kwargs).get(menu or self.menu)


class TestTheNumberOfMenus(MenuPortionsCase):
	def test_a_menu_with_no_number_is_limited_by_nothing(self):
		self.assertIsNone(self.state())

	def test_the_first_plus_of_the_service_gives_it_a_limit(self):
		answer = menu_portions.add(self.menu, 10)

		self.assertEqual(answer, {"limit": 10, "sold": 0, "left": 10})
		self.assertIn((menu_portions.EVENT, {"menus": [self.menu]}), self.published)

	def test_the_number_to_start_from_is_the_limit_and_adding_goes_on_from_it(self):
		menu = self.make_menu("_Test Menu Portions Start", per_service=20)
		self.assertEqual(self.state(menu)["limit"], 20)

		self.assertEqual(menu_portions.add(menu, 5)["limit"], 25)
		self.assertEqual(menu_portions.add(menu, 1)["limit"], 26)

	def test_the_kitchen_can_say_another_number(self):
		menu_portions.add(self.menu, 10)

		self.assertEqual(menu_portions.set_made(self.menu, 4)["limit"], 4)

	def test_only_a_whole_number_above_zero_is_added(self):
		for bad in (0, -1, 1.5, "x", None):
			with self.assertRaises(frappe.ValidationError, msg=repr(bad)):
				menu_portions.add(self.menu, bad)
		self.assertIsNone(self.state())


	def test_a_number_that_is_not_a_number_is_refused_in_words_never_a_500(self):
		for bad in ("nan", "inf", "-inf", "1e400", "99999999999999999999", 10**20, 10000):
			for call in (menu_portions.add, menu_portions.set_made):
				with self.assertRaises(frappe.ValidationError, msg=f"{call.__name__} {bad!r}"):
					call(self.menu, bad)
		self.assertIsNone(self.state())

	def test_a_menu_that_does_not_exist_is_refused(self):
		for call in (menu_portions.add, menu_portions.set_made):
			with self.assertRaises(frappe.ValidationError, msg=call.__name__):
				call("_Test no such menu", 3)

	def test_a_list_that_is_not_json_is_refused_in_words(self):
		with self.assertRaises(frappe.ValidationError):
			portions_api.get_menu_portions("nonsense")


class TestWhatIsLeft(MenuPortionsCase):
	def test_a_menu_is_one_distinct_group_whatever_its_lines(self):
		menu_portions.add(self.menu, 10)
		self.sell(self.menu, guests=3, lines_each=2)

		state = self.state()
		self.assertEqual((state["sold"], state["left"]), (3, 7))

	def test_the_order_on_screen_can_be_left_out(self):
		menu_portions.add(self.menu, 10)
		order = self.sell(self.menu, guests=2)
		other = self.make_table(self.a, self.room_a, "T2")
		self.sell(self.menu, guests=1, restaurant_table=other)

		self.assertEqual(self.state()["left"], 7)
		self.assertEqual(self.state(exclude_invoice=order)["left"], 9)

	def test_another_menu_takes_nothing(self):
		menu_portions.add(self.menu, 10)
		other = self.make_menu(OTHER)
		menu_portions.add(other, 10)
		self.sell(other, guests=2)

		self.assertEqual(self.state()["left"], 10)
		self.assertEqual(self.state(other)["left"], 8)

	def test_a_name_that_holds_a_colon_does_not_take_the_lines_of_another_menu(self):
		menu_portions.add(self.menu, 10)
		# The lines of a menu called « _Test Menu Portions:x » begin with the whole name of this one
		self.sell(f"{MENU}:x", guests=2)

		self.assertEqual(self.state()["sold"], 0)


class TestTheService(MenuPortionsCase):
	def test_the_service_is_the_day_and_one_half_of_it(self):
		key, start, end = menu_portions.service_of("2026-12-21 11:59:00")
		self.assertEqual((key, start, end), ("2026-12-21:L", "00:00:00", "15:59:59"))
		key, start, end = menu_portions.service_of("2026-12-21 16:00:00")
		self.assertEqual((key, start, end), ("2026-12-21:D", "16:00:00", "23:59:59"))

	def test_menus_made_for_another_service_limit_nothing(self):
		frappe.db.set_value(
			"Restaurant Menu",
			self.menu,
			{"portions_made": 3, "portions_service": f"{add_days(nowdate(), -1)}:L"},
		)

		self.assertIsNone(self.state())

	def test_adding_in_a_new_service_starts_again_from_the_number_to_start_from(self):
		menu = self.make_menu("_Test Menu Portions Day", per_service=20)
		frappe.db.set_value(
			"Restaurant Menu", menu, {"portions_made": 99, "portions_service": f"{add_days(nowdate(), -1)}:D"}
		)

		self.assertEqual(menu_portions.add(menu, 2)["limit"], 22)


class TestTheCallsOfTheTill(MenuPortionsCase):
	def test_the_till_reads_adds_and_says_a_number(self):
		answer = portions_api.add_menu_portions(self.menu, 5)
		self.assertEqual(answer["limit"], 5)

		read = portions_api.get_menu_portions([self.menu])
		self.assertEqual(read[self.menu]["left"], 5)

		self.assertEqual(portions_api.set_menu_portions(self.menu, 2)["limit"], 2)
