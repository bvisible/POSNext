# //// Neoffice — added file (no upstream equivalent).
"""Where the screens of the stations open from a till (Daniel, 20.12.2026).

The choice belongs to the till (its POS Settings, so its POS Profile), not to the device nor to the person: Automatic follows the
device (a panel over the till on a tablet or the installed app, a tab on a computer), the two other values force one of them.
The browser does the rest; this suite holds what the server owes it: the field, its default, and its place in the till's settings.
"""

import frappe
from frappe.tests.utils import FrappeTestCase

from pos_next.till_settings import registry

CHOICES = ["Automatic", "On the till", "In a tab"]


class TestTheTillSaysWhereTheStationScreensOpen(FrappeTestCase):
	def test_the_till_has_a_select_with_automatic_as_default(self):
		field = frappe.get_meta("POS Settings").get_field("station_screens")

		self.assertEqual(field.fieldtype, "Select")
		self.assertEqual((field.options or "").split("\n"), CHOICES)
		self.assertEqual(field.default, "Automatic")

	def test_the_till_settings_list_it_with_the_same_three_choices(self):
		setting = next(s for s in registry.SETTINGS if s.key == "station_screens")

		self.assertEqual(setting.doctype, registry.POS_SETTINGS)
		self.assertEqual(setting.till, registry.RESTAURANT_TILL)
		self.assertEqual([value for value, _label in setting.options], CHOICES)
