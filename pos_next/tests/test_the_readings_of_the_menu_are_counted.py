# //// Neoffice — added file (no upstream equivalent).
"""How many people read a restaurant's menu by its QR code (asked on 26.12.2026: « on peut savoir combien de personnes sont allées voir le
menu avec le QR »).

The phone says that it shows the menu, and whether it is its first time today: the site adds one to the day, and knows nobody. What is
refused is refused without a word, as the menu itself is: whoever knocks learns nothing of what a restaurant publishes. The count is read
in a report of the restaurant's space, by whoever runs the restaurant.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase
from frappe.utils import add_days, formatdate, nowdate

from pos_next.api import public_menu
from pos_next.pos_next.doctype.restaurant.restaurant import Restaurant
from pos_next.pos_next.report.qr_menu_readings import qr_menu_readings
from pos_next.restaurant import menu_readings, neoresto
from pos_next.restaurant.mode import SITE_FLAG

REPORT = "QR Menu Readings"
READINGS = "Restaurant Menu Reading"
BISTRO, BRASSERIE = "_Test Readings Bistro", "_Test Readings Brasserie"


class MenuReadings(FrappeTestCase):
	def setUp(self):
		super().setUp()
		self.addCleanup(frappe.set_user, "Administrator")
		self.addCleanup(frappe.db.rollback)
		company = frappe.get_all("Company", limit=1, pluck="name")
		if not company:
			self.skipTest("The site has no company")
		# The tip account and the tip item are the restaurant's own test: switched off here
		for method in ("_ensure_tip_account", "_ensure_tip_item"):
			patcher = patch.object(Restaurant, method)
			patcher.start()
			self.addCleanup(patcher.stop)
		flag = patch.dict(frappe.conf, {SITE_FLAG: 1})
		flag.start()
		self.addCleanup(flag.stop)
		self.bistro = self.restaurant(BISTRO, company[0])

	def restaurant(self, name, company=None, **values):
		values = {"enable_public_menu": 1, **values}
		return (
			frappe.get_doc(
				{
					"doctype": "Restaurant",
					"restaurant_name": name,
					"company": company or frappe.db.get_value("Restaurant", self.bistro, "company"),
					**values,
				}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def a_phone_reads(self, restaurant=None, first_today=1, day=None):
		"""What a guest's phone tells the site once the menu is on its screen."""
		with as_role("Guest"), patch.object(menu_readings, "nowdate", return_value=day or nowdate()):
			return public_menu.tell_menu_was_read(restaurant or self.bistro, first_today)

	def counted(self, restaurant=None):
		"""The days of a restaurant: {day: (people, readings)}."""
		return {
			str(row.reading_date): (row.people, row.readings)
			for row in frappe.get_all(
				READINGS,
				{"restaurant": restaurant or self.bistro},
				["reading_date", "people", "readings"],
			)
		}


class TestAReadingIsCounted(MenuReadings):
	def test_a_phone_is_one_person_however_often_it_opens_the_menu_that_day(self):
		self.a_phone_reads(first_today=1)
		self.a_phone_reads(first_today=0)
		self.a_phone_reads(first_today=0)

		self.assertEqual(self.counted(), {nowdate(): (1, 3)})

	def test_each_phone_is_a_person(self):
		self.a_phone_reads()
		self.a_phone_reads()

		self.assertEqual(self.counted(), {nowdate(): (2, 2)})

	def test_each_day_and_each_restaurant_has_its_own_count(self):
		brasserie = self.restaurant(BRASSERIE)
		yesterday = add_days(nowdate(), -1)
		self.a_phone_reads(day=yesterday)
		self.a_phone_reads()
		self.a_phone_reads(brasserie)

		self.assertEqual(self.counted(), {yesterday: (1, 1), nowdate(): (1, 1)})
		self.assertEqual(self.counted(brasserie), {nowdate(): (1, 1)})

	def test_what_a_phone_says_is_a_yes_or_a_no_never_a_number(self):
		# The endpoint is open to anybody: a number sent in its place counts one person, not that many
		self.a_phone_reads(first_today="500")
		self.a_phone_reads(first_today=-3)

		self.assertEqual(self.counted(), {nowdate(): (2, 2)})

	def test_whoever_is_signed_in_is_not_a_guest(self):
		# The till's own tablet and the owner's phone open the menu to look at it: they are not the restaurant's guests
		with as_role("cashier"):
			public_menu.tell_menu_was_read(self.bistro, 1)

		self.assertEqual(self.counted(), {})


class TestARestaurantThatGoes(MenuReadings):
	def test_its_readings_go_with_it(self):
		# A day that was counted is a number, not a reason to keep a restaurant its owner deletes
		brasserie = self.restaurant(BRASSERIE)
		self.a_phone_reads()
		self.a_phone_reads(brasserie)

		with as_role("till_manager"):
			frappe.delete_doc("Restaurant", self.bistro)

		self.assertFalse(frappe.db.exists("Restaurant", self.bistro))
		self.assertEqual(self.counted(), {})
		self.assertEqual(self.counted(brasserie), {nowdate(): (1, 1)})


class TestAMenuNobodyPublishesIsNotCounted(MenuReadings):
	def test_nothing_is_counted_and_the_answer_is_the_same(self):
		closed = self.restaurant(BRASSERIE, enable_public_menu=0)
		for name in (closed, "_Test Readings Nowhere", "", None, 5, ["a"]):
			with self.subTest(restaurant=name), as_role("Guest"):
				self.assertIsNone(public_menu.tell_menu_was_read(name, 1))
		self.assertIsNone(self.a_phone_reads())

		self.assertEqual(
			frappe.get_all(READINGS, {"restaurant": ["in", [closed, self.bistro]]}, pluck="restaurant"),
			[self.bistro],
		)

	def test_where_neoresto_is_off_nothing_is_counted(self):
		with patch.dict(frappe.conf, {SITE_FLAG: 0}):
			self.a_phone_reads()

		self.assertEqual(self.counted(), {})

	def test_the_door_is_open_to_guests_writes_only_when_asked_to_and_is_limited_by_address(self):
		method = public_menu.tell_menu_was_read
		# What the limit has counted of an address is kept a minute, which a rollback does not empty
		kept = "rl:pos_next.api.public_menu.tell_menu_was_read:198.51.100.77"
		frappe.cache().delete_value(kept)
		self.addCleanup(frappe.cache().delete_value, kept)

		self.assertIn(method, frappe.guest_methods)
		# Frappe 15 keeps them in a tuple, Frappe 16 in a list
		self.assertEqual(list(frappe.allowed_http_methods_for_whitelisted_func[method]), ["POST"])
		with (
			patch.object(public_menu, "RATE_LIMIT", 2),
			# With its headers: neoffice_theme reads one at each save, where it is installed
			patch.object(frappe.local, "request", frappe._dict(method="POST", headers={}), create=True),
			patch.object(frappe.local, "request_ip", "198.51.100.77", create=True),
			patch.dict(frappe.local.form_dict, {"cmd": "pos_next.api.public_menu.tell_menu_was_read"}),
		):
			self.a_phone_reads()
			self.a_phone_reads()
			with self.assertRaises(frappe.RateLimitExceededError):
				self.a_phone_reads()


class TestTheReport(MenuReadings):
	def read(self, role="till_manager", **filters):
		filters = {
			"from_date": add_days(nowdate(), -6),
			"to_date": nowdate(),
			"restaurant": self.bistro,
			**filters,
		}
		with as_role(role):
			return qr_menu_readings.execute(filters)

	def test_it_is_a_standard_report_with_the_roles_that_run_a_restaurant(self):
		with open(
			frappe.get_app_path("pos_next", "pos_next", "report", "qr_menu_readings", "qr_menu_readings.json")
		) as report:
			declared = json.load(report)

		self.assertEqual((declared["name"], declared["ref_doctype"]), (REPORT, READINGS))
		self.assertEqual((declared["report_type"], declared["is_standard"]), ("Script Report", "Yes"))
		self.assertTrue(
			{"Restaurant Manager", "POSNext Manager"} <= {row["role"] for row in declared["roles"]}
		)

	def test_the_days_are_told_one_by_one_the_last_first_and_a_day_nobody_read_it_says_zero(self):
		self.a_phone_reads(day=add_days(nowdate(), -3))
		self.a_phone_reads()
		self.a_phone_reads()
		self.a_phone_reads(first_today=0)

		_columns, rows, _message, chart, summary = self.read()

		self.assertEqual(
			[(str(row["reading_date"]), row["people"], row["readings"]) for row in rows],
			[
				(nowdate(), 2, 3),
				(add_days(nowdate(), -1), 0, 0),
				(add_days(nowdate(), -2), 0, 0),
				(add_days(nowdate(), -3), 1, 1),
			],
		)
		# The curve goes the way time does
		self.assertEqual(chart["data"]["datasets"][0]["values"], [1, 0, 0, 2])
		# Under a bar, the day and its month, « 26.12 »: the desk cuts a whole date to « 26-12- … » as soon as the bars are more than a few
		self.assertEqual(
			chart["data"]["labels"],
			[formatdate(add_days(nowdate(), -back), "dd.MM") for back in (3, 2, 1, 0)],
		)
		self.assertRegex(chart["data"]["labels"][0], r"^\d\d\.\d\d$")
		# The signal of the house, as every chart of the desk: a chart that names no colour is drawn in Frappe's pink
		self.assertEqual(chart["colors"], ["#F55D1A"])
		self.assertEqual([figure["value"] for figure in summary], [2, 3, 4])

	def test_before_the_first_reading_ever_counted_there_is_nothing_to_say(self):
		_columns, rows, _message, chart, _summary = self.read()

		self.assertEqual(rows, [])
		self.assertIsNone(chart)

	def test_a_restaurant_reads_its_own_and_all_of_them_are_added_up_when_none_is_named(self):
		brasserie = self.restaurant(BRASSERIE)
		self.a_phone_reads()
		self.a_phone_reads(brasserie)
		alone, together = self.read()[1], self.read(restaurant=None)[1]

		self.assertEqual(alone[0]["people"], 1)
		self.assertGreaterEqual(together[0]["people"], 2)
		self.assertEqual(len({str(row["reading_date"]) for row in together}), len(together))

	def test_a_waiter_does_not_read_it(self):
		self.a_phone_reads()

		with self.assertRaises(frappe.PermissionError):
			self.read(role="cashier")

	def test_the_space_offers_it_where_a_restaurant_publishes_its_menu_and_nowhere_else(self):
		# Whether the restaurant takes tips is the theme's welcome, which a site may not have: not this test's business
		with patch.object(neoresto, "_no_tips", return_value=True):
			self.assertEqual(neoresto.restaurant_reports()["reports"], [REPORT])

			frappe.db.sql("update `tabRestaurant` set enable_public_menu = 0")

			self.assertEqual(neoresto.restaurant_reports()["reports"], [])
