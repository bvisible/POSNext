# //// Neoffice — added file (no upstream equivalent).
"""The QR code of the public menu on paper: the sheet printed from a card's form, and the code at the foot of the card.

Two ways to get it on paper, one code: the button of the Restaurant Card's form opens a PDF sheet to stand on the tables,
and the menu designer's option puts the same code at the foot of the printed card. Both print only for a restaurant that
publishes its menu: a code that opens « This menu is not available » is worse than none. These tests pin the drawing (it
is the matrix of the address and nothing else), the gate (off, no guest menu, another card, a card not published), the
option (kept by the design, printed or not) and the PDF itself.
"""

import json
import re
from unittest.mock import patch
from urllib.parse import quote

import frappe
import pyqrcode
from frappe.tests.utils import FrappeTestCase

from pos_next.api import menu_pdf
from pos_next.restaurant import menu_qr
from pos_next.tests.test_public_menu import PREFIX, PublicMenuFixtures

CAPTION = "Scan to see the menu"


def modules_drawn(svg):
	"""The dark modules of a QR code's SVG, read back from its path as a matrix (runs of `M x y h n v1 h-n z`)."""
	size = int(re.search(r'viewBox="0 0 (\d+) \d+"', svg).group(1)) - 2 * menu_qr.QUIET_ZONE_MODULES
	matrix = [[0] * size for _ in range(size)]
	for x, y, run in re.findall(r"M(\d+) (\d+)h(\d+)v1h-\d+z", svg):
		for dx in range(int(run)):
			matrix[int(y) - menu_qr.QUIET_ZONE_MODULES][int(x) - menu_qr.QUIET_ZONE_MODULES + dx] = 1
	return matrix


class TestTheCodeIsTheAddress(FrappeTestCase):
	def test_the_drawing_is_the_matrix_of_the_address_and_nothing_else(self):
		url = "https://example.test/pos/menu/Le%20Bistrot"

		self.assertEqual(modules_drawn(menu_qr.qr_svg(url)), pyqrcode.create(url, error="M").code)

	def test_the_drawing_scales_to_any_size_and_stays_square(self):
		svg = menu_qr.qr_svg("https://example.test/pos/menu/A")

		# A view box, in modules: the page's CSS gives the size it is printed at
		modules = int(re.search(r'viewBox="0 0 (\d+) \1"', svg).group(1))
		# ... and a square size of its own: the PDF engine stretches an SVG image that has none to the shape of its box, and a
		# code stretched cannot be scanned (seen on a printed sheet, 13.12.2026)
		root = re.match(r"<svg[^>]*>", svg).group(0)
		self.assertIn(f'width="{modules * 10}"', root)
		self.assertIn(f'height="{modules * 10}"', root)

	def test_the_image_is_a_data_address_the_pdf_engine_needs_no_file_for(self):
		self.assertTrue(
			menu_qr.qr_image("https://example.test/pos/menu/A").startswith("data:image/svg+xml;base64,")
		)

	def test_the_address_is_this_site_and_the_menu_of_the_restaurant_escaped(self):
		self.assertEqual(
			menu_qr.menu_url("Café & Bar"),
			f"{frappe.utils.get_url()}/pos/menu/{quote('Café & Bar', safe='')}",
		)


class TestTheCardPrintsTheCode(PublicMenuFixtures, FrappeTestCase):
	def setUp(self):
		super().setUp()
		self.card = self.a_card_with([{"item_type": "Item", "item": self.make_item("Soup")}])

	def html(self, **design):
		data = menu_pdf.get_menu_preview_data(self.card)
		html, _design = menu_pdf._render_menu(menu_pdf._with_overrides(data, design), "modern")
		return html

	def test_the_design_has_the_option_and_it_is_off_unless_chosen(self):
		field = frappe.get_meta("Menu Design Template").get_field("show_menu_qr")

		self.assertEqual(field.fieldtype, "Check")
		self.assertEqual(int(field.default or 0), 0)
		self.assertIn("show_menu_qr", menu_pdf.DESIGN_CHECKS)

	def test_the_option_survives_what_a_design_may_carry(self):
		self.assertEqual(menu_pdf._parse_overrides(json.dumps({"show_menu_qr": 1}))["show_menu_qr"], 1)
		self.assertEqual(menu_pdf._safe_design({"show_menu_qr": 1}, "modern")["show_menu_qr"], 1)
		self.assertEqual(menu_pdf._safe_design({}, "modern")["show_menu_qr"], 0)

	def test_the_card_data_carries_the_code_of_a_public_menu(self):
		data = menu_pdf.get_menu_preview_data(self.card)

		self.assertEqual(data["menu_qr"]["url"], menu_qr.menu_url(self.restaurant))
		self.assertTrue(data["menu_qr"]["image"].startswith("data:image/svg+xml;base64,"))

	def test_the_card_data_carries_none_where_the_menu_is_off(self):
		frappe.db.set_value("Restaurant", self.restaurant, "enable_public_menu", 0)
		frappe.clear_document_cache("Restaurant", self.restaurant)

		self.assertIsNone(menu_pdf.get_menu_preview_data(self.card)["menu_qr"])

	def test_asked_for_the_printed_card_carries_the_code_and_its_words(self):
		html = self.html(show_menu_qr=1)
		image = menu_pdf.get_menu_preview_data(self.card)["menu_qr"]["image"]

		self.assertIn('class="menu-qr"', html)
		self.assertIn(f'src="{image}"', html)
		self.assertIn(CAPTION, html)

	def test_not_asked_for_the_printed_card_has_no_code(self):
		self.assertNotIn("menu-qr", self.html(show_menu_qr=0).replace(".menu-qr", ""))

	def test_asked_for_but_off_the_printed_card_has_no_code(self):
		frappe.db.set_value("Restaurant", self.restaurant, "enable_public_menu", 0)
		frappe.clear_document_cache("Restaurant", self.restaurant)

		self.assertNotIn(CAPTION, self.html(show_menu_qr=1))

	def test_the_footer_text_and_the_code_stand_together(self):
		html = self.html(show_menu_qr=1, footer_text="Open every day")

		self.assertIn("Open every day", html)
		self.assertIn('class="menu-qr"', html)
		self.assertLess(html.index("Open every day"), html.index('class="menu-qr"'))

	def test_the_footer_text_alone_is_as_it_was(self):
		html = self.html(footer_text="Open every day")

		self.assertIn("Open every day", html)
		self.assertNotIn(CAPTION, html)

	def test_several_cards_printed_as_one_carry_the_code_too(self):
		second = self.make_card(
			self.restaurant, "Second", [{"item_type": "Item", "item": self.make_item("Salad")}]
		)

		combined = menu_pdf._combined([self.card, second], None)

		self.assertEqual(combined["menu_qr"]["url"], menu_qr.menu_url(self.restaurant))

	def test_the_pdf_of_the_card_is_made_with_the_code(self):
		frappe.local.response.clear()
		menu_pdf.generate_menu_pdf(self.card, overrides=json.dumps({"show_menu_qr": 1}))

		self.assertTrue(frappe.local.response.filecontent.startswith(b"%PDF"))


class TestTheSheetOfTheCard(PublicMenuFixtures, FrappeTestCase):
	def setUp(self):
		super().setUp()
		self.card = self.a_card_with([{"item_type": "Item", "item": self.make_item("Soup")}])

	def refusal(self, card=None):
		with self.assertRaises(frappe.ValidationError) as refused:
			menu_pdf.generate_menu_qr_pdf(card or self.card)
		return str(refused.exception)

	def test_the_sheet_is_a_pdf_opened_in_the_browser(self):
		frappe.local.response.clear()

		menu_pdf.generate_menu_qr_pdf(self.card)

		self.assertTrue(frappe.local.response.filecontent.startswith(b"%PDF"))
		self.assertEqual(frappe.local.response.type, "pdf")
		self.assertTrue(frappe.local.response.filename.endswith(".pdf"))

	def test_the_sheet_holds_the_code_the_caption_and_the_address(self):
		url = menu_qr.menu_url(self.restaurant)

		html = menu_qr.sheet_html(PREFIX, "", url, menu_qr.qr_image(url))

		self.assertIn(menu_qr.qr_image(url), html)
		self.assertIn(CAPTION, html)
		self.assertIn(url, html)

	def test_the_sheet_names_the_restaurant_as_text_and_escaped_where_it_has_no_logo(self):
		html = menu_qr.sheet_html("<b>Joe's</b> & Co", "", "https://example.test/pos/menu/x", "data:,")

		self.assertIn("&lt;b&gt;Joe&#39;s&lt;/b&gt; &amp; Co", html)
		self.assertNotIn("<b>", html)
		self.assertNotIn("sheet-logo", html.split("</style>")[1])

	def test_the_sheet_shows_the_logo_in_place_of_the_name(self):
		html = menu_qr.sheet_html("Bistro", "https://example.test/files/logo.png", "u", "data:,")

		body = html.split("</style>")[1]
		self.assertIn('class="sheet-logo" src="https://example.test/files/logo.png"', body)
		self.assertNotIn("<h1", body)

	def test_nothing_is_blocking_a_published_guest_menu(self):
		self.assertIsNone(menu_pdf.get_menu_qr_blocker(self.card))

	def test_a_menu_that_is_off_says_where_to_switch_it_on(self):
		frappe.db.set_value("Restaurant", self.restaurant, "enable_public_menu", 0)
		frappe.clear_document_cache("Restaurant", self.restaurant)

		blocker = menu_pdf.get_menu_qr_blocker(self.card)

		self.assertIn("Public menu (QR)", blocker)
		self.assertIn(self.restaurant, blocker)
		self.assertIn("off", self.refusal())

	def test_a_restaurant_with_no_guest_menu_says_to_choose_this_card(self):
		frappe.db.set_value("Restaurant", self.restaurant, "guest_menu", None)
		frappe.clear_document_cache("Restaurant", self.restaurant)

		self.assertIn("Guest Menu", menu_pdf.get_menu_qr_blocker(self.card))

	def test_another_card_is_told_which_card_the_code_opens(self):
		other = self.make_card(
			self.restaurant, "Other", [{"item_type": "Item", "item": self.make_item("Pie")}]
		)

		blocker = menu_pdf.get_menu_qr_blocker(other)

		self.assertIn(self.card, blocker)
		self.assertIn("not the guest menu", blocker)
		self.assertIn("not the guest menu", self.refusal(other))

	def test_a_card_that_is_not_active_is_not_printed(self):
		frappe.db.set_value("Restaurant Card", self.card, "is_active", 0)

		self.assertIn("not published", menu_pdf.get_menu_qr_blocker(self.card))

	def test_where_neoresto_is_off_there_is_no_code(self):
		from pos_next.tests.test_public_menu import a_site_where_neoresto_is

		with a_site_where_neoresto_is(0):
			self.assertIn("off", menu_pdf.get_menu_qr_blocker(self.card))

	def test_a_visitor_is_refused(self):
		frappe.set_user("Guest")

		with self.assertRaises(frappe.PermissionError):
			menu_pdf.generate_menu_qr_pdf(self.card)
		with self.assertRaises(frappe.PermissionError):
			menu_pdf.get_menu_qr_blocker(self.card)

	def test_an_account_that_is_not_a_desk_account_is_refused_whatever_its_roles(self):
		# A portal account is told apart by the one rule of the app (`is_desk_account`). No user is made for it: creating
		# one runs the hooks of every installed app, and this test is about our rule
		with patch("pos_next.api.cash_entry.is_desk_account", return_value=False):
			with self.assertRaises(frappe.PermissionError):
				menu_pdf.generate_menu_qr_pdf(self.card)
			with self.assertRaises(frappe.PermissionError):
				menu_pdf.get_menu_qr_blocker(self.card)
