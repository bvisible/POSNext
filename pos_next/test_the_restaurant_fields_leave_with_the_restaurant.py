# //// Neoffice — added file (no upstream equivalent). The restaurant's fields on the forms of the base are declared in
# //// its footprint, so that a site without the restaurant lists none of them.
import json
import unittest
from pathlib import Path

from pos_next.restaurant.footprint import footprint

FIXTURES = Path(__file__).parent / "fixtures" / "custom_field.json"


class TestTheRestaurantFieldsLeaveWithTheRestaurant(unittest.TestCase):
	def test_every_field_the_restaurant_puts_on_a_form_of_the_base_is_declared(self):
		owns = footprint()[0]["owns"]
		declared = {tuple(pair) for pair in owns.get("custom_fields", [])}
		# A link or a table to one of the restaurant's own documents needs no line: the theme reads it by itself
		restaurants = {
			(field["dt"], field["fieldname"])
			for field in json.loads(FIXTURES.read_text())
			if field["dt"] not in owns["doctypes"]
			and ("neoresto_active" in (field.get("depends_on") or "") or field["fieldname"].startswith("restaurant_"))
		}
		# The kitchen's and the takeaway's columns, hidden on the forms already and read by no one else: by name
		restaurants |= {
			("Item", "custom_spice_level"),
			("Sales Invoice", "kds_status"),
			("Sales Invoice", "is_takeaway"),
			("Sales Invoice", "takeaway_number"),
			("Sales Invoice Item", "kds_status"),
			("Sales Invoice Item", "kds_batch"),
			("Sales Invoice Item", "kds_ready_qty"),
			("Sales Invoice Item", "kds_delivered_qty"),
			("Sales Invoice Item", "kds_sent_at"),
			("Sales Invoice Item", "kds_ahead"),
			("Sales Invoice Item", "kds_called_at"),
			("Sales Invoice Item", "kds_step"),
			("Sales Invoice Item", "kds_passed"),
			("Sales Invoice Item", "service_family"),
			("Sales Invoice Item", "menu_group"),
			("Sales Invoice Item", "menu_supplement"),
		}
		self.assertTrue(restaurants)
		self.assertEqual(sorted(restaurants - declared), [])
