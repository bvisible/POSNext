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
		self.assertTrue(restaurants)
		self.assertEqual(sorted(restaurants - declared), [])
