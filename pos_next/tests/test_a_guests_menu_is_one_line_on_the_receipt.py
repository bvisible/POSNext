# //// Neoffice — added file (no upstream equivalent).
"""A guest's menu is ONE line on the receipt (gastro menus, layer 1, 13.12.2026).

The lines of one guest's menu share a `menu_group`. The receipt prints the menu's name with its price once and the
dishes beneath without a price; a line with no group (every line of before, a menu of the day) prints as it always did."""

import json
from pathlib import Path

import frappe
from frappe.tests.utils import FrappeTestCase

# The receipt the till prints is the "Neopos Receipt" of the fixtures (the format of the module folder is the upstream copy, which is not loaded)
FORMAT = Path(__file__).resolve().parents[1] / "fixtures" / "print_format.json"


def _line(code, name, rate, group="", qty=1, discount=0, supplement=0):
	return frappe._dict(
		item_code=code,
		item_name=name,
		qty=qty,
		rate=rate - discount,
		price_list_rate=rate,
		discount_percentage=0,
		discount_amount=discount,
		posa_special_instructions="[Menu Chasse] Plat" if group else "",
		menu_group=group,
		menu_supplement=supplement,
		is_free_item=0,
		serial_no="",
	)


def _render(items):
	html = next(
		format_["html"]
		for format_ in json.loads(FORMAT.read_text(encoding="utf-8"))
		if format_["name"] == "Neopos Receipt"
	)
	# A real invoice: its `items` is the list of its lines, where a plain dict would answer with its own method
	doc = frappe.new_doc("Sales Invoice")
	doc.name = "ACC-SINV-TEST"
	for item in items:
		doc.append("items", item)
	doc.posting_date = "2026-12-13"
	doc.posting_time = "20:30:00"
	doc.currency = "CHF"
	doc.total = doc.grand_total = sum(i.qty * i.rate for i in items)
	doc.company = "Test"
	doc.customer_name = "Test"
	return frappe.render_template(html, {"doc": doc, "currency_symbol": "CHF"})


def _rows(rendered):
	return rendered.split('<div class="item-section">')[1:]


def _money(amount):
	"""An amount as the receipt writes it: the format prints the symbol the site gives the currency, « CHF » on a Swiss
	site and « Fr » on the bare site of the CI, never the `currency_symbol` it is handed."""
	return f"{frappe.db.get_value('Currency', 'CHF', 'symbol') or 'CHF'} {amount}"


class TestAGuestsMenuIsOneLineOnTheReceipt(FrappeTestCase):
	def test_two_guests_are_two_lines_with_their_dishes_beneath(self):
		rendered = _render(
			[
				_line("TERRINE", "Terrine de gibier", 98, "G1"),
				_line("SELLE", "Selle de chevreuil", 0, "G1"),
				_line("TERRINE", "Terrine de gibier", 98, "G2"),
				_line("CIVET", "Civet de cerf", 0, "G2"),
				_line("CAFE", "Cafe", 4, qty=2),
			]
		)
		rows = _rows(rendered)
		self.assertEqual(len(rows), 3, rendered)
		self.assertIn("Menu Chasse", rows[0])
		self.assertIn("1 \u00d7 " + _money("98.00"), rows[0])
		self.assertIn("Terrine de gibier", rows[0])
		self.assertIn("Selle de chevreuil", rows[0])
		self.assertNotIn("Civet de cerf", rows[0])
		self.assertIn("Civet de cerf", rows[1])
		self.assertIn("2 \u00d7 " + _money("4.00"), rows[2])

	def test_the_dishes_carry_no_price(self):
		rows = _rows(_render([_line("A", "Terrine", 98, "G1"), _line("B", "Selle", 0, "G1")]))
		self.assertEqual(len(rows), 1)
		self.assertNotIn("0.00", rows[0].replace("98.00", ""))

	def test_the_discounts_of_the_group_are_one_line(self):
		rows = _rows(
			_render([_line("A", "Terrine", 98, "G1", discount=5), _line("B", "Selle", 12, "G1", discount=1)])
		)
		self.assertIn("110.00", rows[0])
		self.assertIn(_money("-6.00"), rows[0])

	def test_a_line_with_no_group_prints_as_before(self):
		rows = _rows(_render([_line("A", "Tiramisu", 9.5, qty=2)]))
		self.assertEqual(len(rows), 1)
		self.assertIn("2 \u00d7 " + _money("9.50"), rows[0])
		self.assertIn("19.00", rows[0])


class TestADishThatCostsMoreThanTheMenu(FrappeTestCase):
	"""Layer 3: a dish with a supplement says so beside its name; the sum is already in the price of the menu's line."""

	def test_the_dish_names_what_it_costs_more_and_the_line_carries_the_sum(self):
		rows = _rows(
			_render(
				[
					_line("A", "Terrine", 110, "G1", supplement=12),
					_line("B", "Selle", 0, "G1"),
				]
			)
		)
		self.assertEqual(len(rows), 1)
		self.assertIn("1 \u00d7 " + _money("110.00"), rows[0])
		self.assertIn("Terrine (+12.00)", rows[0])
		self.assertIn("Selle", rows[0])
		self.assertNotIn("Selle (+", rows[0])

	def test_a_menu_with_no_supplement_prints_as_it_did(self):
		rows = _rows(_render([_line("A", "Terrine", 98, "G1"), _line("B", "Selle", 0, "G1")]))
		self.assertNotIn("(+", rows[0])
