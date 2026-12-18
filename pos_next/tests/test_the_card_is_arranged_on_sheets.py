# //// Neoffice — added file (no upstream equivalent). The printed card is arranged on sheets (asked 18.12.2026).
import re
from frappe.tests.utils import FrappeTestCase

from pos_next.api import menu_pdf
from pos_next.restaurant import menu_sheets

DESIGN = {"style_theme": "elegant", "paper_format": "A4 Portrait", "columns": 1, "show_descriptions": 1}


def group(label, count, parent=None, description=True):
	items = [
		{
			"item_name": f"{label} {n}",
			"description": f"{label} {n} described" if description else f"{label} {n}",
			"price": 5.0,
			"badges": [],
			"product_options": [],
		}
		for n in range(count)
	]
	return {"label": label, "parent": parent, "menu_items": items}


def design(**changes):
	return {**DESIGN, **changes}


class TestTheCardIsArrangedOnSheets(FrappeTestCase):
	def test_a_card_with_no_arrangement_is_packed_in_its_order_and_every_group_is_printed_once(self):
		categories = [group(name, 8) for name in ("Soups", "Mains", "Desserts", "Wines", "Beers", "Coffees")]
		sheets = menu_sheets.arrange(categories, design())
		self.assertGreater(len(sheets), 1)
		printed = [label for sheet in sheets for label in sheet["groups"]]
		self.assertEqual(printed, [c["label"] for c in categories])
		self.assertTrue(all(not sheet["overflow"] for sheet in sheets), [s["fill"] for s in sheets])

	def test_the_arrangement_of_the_restaurant_is_followed_with_its_columns(self):
		categories = [group(name, 4) for name in ("Drinks", "Wines", "Food")]
		sheets = menu_sheets.arrange(
			categories,
			design(sheets=[{"groups": ["Food"], "columns": 1}, {"groups": ["Wines", "Drinks"], "columns": 2}]),
		)
		self.assertEqual([s["groups"] for s in sheets], [["Food"], ["Wines", "Drinks"]])
		self.assertEqual([s["columns"] for s in sheets], [1, 2])
		self.assertEqual(len(sheets[1]["columns_parts"]), 2)

	def test_a_group_the_arrangement_does_not_name_goes_on_the_last_sheet_and_a_vanished_one_is_dropped(self):
		categories = [group("Drinks", 3), group("Food", 3), group("New", 2)]
		sheets = menu_sheets.arrange(
			categories,
			design(sheets=[{"groups": ["Food", "Gone"], "columns": 1}, {"groups": ["Drinks"], "columns": 1}]),
		)
		self.assertEqual([s["groups"] for s in sheets], [["Food"], ["Drinks", "New"]])

	def test_a_sheet_that_is_too_full_says_so(self):
		sheets = menu_sheets.arrange([group("Wines", 30)], design(sheets=[{"groups": ["Wines"], "columns": 1}]))
		self.assertTrue(sheets[0]["overflow"])
		self.assertGreater(sheets[0]["fill"], 100)
		wide = menu_sheets.arrange([group("Wines", 30)], design(sheets=[{"groups": ["Wines"], "columns": 3}]))
		self.assertFalse(wide[0]["overflow"])

	def test_the_columns_are_filled_one_after_the_other_and_a_title_stays_with_its_first_dish(self):
		sheets = menu_sheets.arrange(
			[group("Wines", 12), group("Beers", 12)], design(sheets=[{"groups": ["Wines", "Beers"], "columns": 2}])
		)
		first, second = sheets[0]["columns_parts"]
		self.assertTrue(first and second)
		for column in (first, second):
			self.assertTrue(column[0]["items"], "a column never opens on a lone title")
		titled = [part["label"] for column in (first, second) for part in column if part["title"]]
		self.assertEqual(titled, ["Wines", "Beers"])
		dishes = sum(len(part["items"]) for column in (first, second) for part in column)
		self.assertEqual(dishes, 24)

	def test_what_a_caller_sends_is_kept_to_texts_and_one_to_three_columns(self):
		spec = menu_sheets.clean_spec(
			[{"groups": ["A", 5, None, ""], "columns": 9}, "x", {"groups": "nope", "columns": "z"}], 2
		)
		self.assertEqual(spec, [{"groups": ["A"], "columns": 3}, {"groups": [], "columns": 2}])
		self.assertEqual(menu_sheets.clean_spec("nope"), [])

	def test_a_description_that_only_repeats_the_name_is_not_a_description(self):
		self.assertFalse(menu_sheets.is_described({"item_name": "Coffee", "description": " coffee "}))
		self.assertTrue(menu_sheets.is_described({"item_name": "Coffee", "description": "Roasted here"}))

	def test_the_menu_prints_a_page_per_sheet_and_the_tag_of_each(self):
		categories = [group("Drinks", 3, description=False), group("Food", 3)]
		data = {
			"card": {"card_name": "Main", "description": "", "image": ""},
			"categories": categories,
			"design": design(sheets=[{"groups": ["Food"], "columns": 1}, {"groups": ["Drinks"], "columns": 2}]),
			"currency": "CHF",
			"site_url": "",
			"restaurant_name": "Test restaurant",
			"logo": "",
			"company_logo": "",
			"company_name": "",
			"daily_menus": [],
		}
		html, _design = menu_pdf._render_menu(data, "modern")
		self.assertEqual(len(re.findall(r'class="menu-sheet(?: menu-sheet--next)?"', html)), 2)
		self.assertEqual(html.count("menu-sheet--next\""), 1)
		self.assertLess(html.index("Food 0"), html.index("Drinks 0"), "the sheets follow the arrangement")
		self.assertEqual(html.count("sheet-column\""), 3)
		self.assertNotIn("Drinks 0</div>", html.replace("Drinks 0 described", ""), "a description that repeats the name")
		self.assertIn("Food 0 described", html)

	def test_the_margins_are_the_designs_and_the_page_is_as_tall_as_they_leave_it(self):
		safe = menu_pdf._safe_design({"margin_top": 12, "margin_left": 999, "margin_bottom": "x"}, "modern")
		self.assertEqual((safe["margin_top"], safe["margin_left"], safe["margin_bottom"]), (12, 60, 20))
		# The engine adds none (its margins stay white): the margins are padding inside each sheet, so the colour reaches the edge
		options = menu_pdf._get_wkhtmltopdf_options({"paper_format": "A4 Portrait", "margin_top": 12, "margin_right": 8})
		self.assertEqual({options[f"margin-{side}"] for side in ("top", "right", "bottom", "left")}, {"0mm"})
		# The engine lays a page out at 80 % of its CSS size: a page holds 297 x 1.25 - 3 CSS millimetres, less the margins
		self.assertEqual(menu_sheets.usable_height_mm(design()), 328.25)
		self.assertEqual(menu_sheets.usable_height_mm(design(margin_top=10, margin_bottom=10)), 348.25)

	def test_each_sheet_is_a_page_with_the_margins_inside_it_and_the_header_and_footer_in_the_first_and_last(self):
		categories = [group("Drinks", 3), group("Food", 3)]
		data = {
			"card": {"card_name": "Main", "description": "", "image": ""},
			"categories": categories,
			"design": design(
				sheets=[{"groups": ["Drinks"], "columns": 1}, {"groups": ["Food"], "columns": 1}],
				margin_top=12,
				margin_left=8,
				show_header=1,
				footer_text="Open every day",
			),
			"currency": "CHF",
			"site_url": "",
			"restaurant_name": "Test restaurant",
			"logo": "",
			"company_logo": "",
			"company_name": "",
			"daily_menus": [],
		}
		html, _design = menu_pdf._render_menu(data, "modern")
		self.assertIn("padding: 12mm 20mm 20mm 8mm", html)
		self.assertIn("min-height: 368.25mm", html)
		sheet_one, sheet_two = html.split('class="menu-sheet menu-sheet--next"')
		self.assertIn("Test restaurant", sheet_one)
		# The footer text closes every sheet; the card's head and its QR code only the first and the last
		self.assertIn("Open every day", sheet_one)
		self.assertIn("Open every day", sheet_two)
		self.assertEqual(html.count("Open every day"), 2)

	def test_a_group_left_off_is_not_printed_and_the_summary_says_so(self):
		categories = [group("Drinks", 3), group("Snacks", 3), group("Food", 3)]
		with_hidden = design(hidden_groups=["Snacks", "Gone"])
		sheets = menu_sheets.arrange(categories, with_hidden)
		self.assertEqual([label for sheet in sheets for label in sheet["groups"]], ["Drinks", "Food"])
		summary = menu_sheets.summary(sheets, categories, with_hidden)
		self.assertEqual(summary["hidden"], ["Snacks"])
		self.assertIn("Snacks", [g["label"] for g in summary["groups"]])
		safe = menu_pdf._safe_design({"hidden_groups": ["Snacks", 3, "", "Snacks"]}, "modern")
		self.assertEqual(safe["hidden_groups"], ["Snacks"])

	def test_a_larger_text_makes_the_sheet_fuller_and_is_kept_in_range(self):
		categories = [group("Drinks", 8)]
		normal = menu_sheets.arrange(categories, design())[0]["fill"]
		large = menu_sheets.arrange(categories, design(font_scale=140))[0]["fill"]
		self.assertGreater(large, normal)
		self.assertEqual(menu_pdf._safe_design({"font_scale": 999}, "modern")["font_scale"], 200)
		self.assertEqual(menu_pdf._safe_design({}, "modern")["font_scale"], 100)
		html, _design = menu_pdf._render_menu(
			{"card": {"card_name": "Main"}, "categories": categories, "design": design(font_scale=120), "currency": "CHF"},
			"modern",
		)
		self.assertIn("zoom: 1.2", html)

	def test_the_sheets_after_the_first_carry_a_title_and_the_footer_text_unless_left_off(self):
		categories = [group("Drinks", 3), group("Food", 3)]
		sheets = [{"groups": ["Drinks"], "columns": 1}, {"groups": ["Food"], "columns": 1}]

		def render(**changes):
			data = {
				"card": {"card_name": "Main"},
				"restaurant_name": "The Bar",
				"categories": categories,
				"design": design(sheets=sheets, footer_text="See you soon", **changes),
				"currency": "CHF",
			}
			return menu_pdf._render_menu(data, "modern")[0]

		html = render()
		self.assertEqual(html.count('class="running-title"'), 1)
		self.assertIn("The Bar · Main", html)
		self.assertEqual(html.count('class="footer-text running-foot"'), 1)
		off = render(hide_running_title=1)
		self.assertNotIn('class="running-title"', off)
		self.assertNotIn("running-foot\"", off)

	def test_a_dish_with_no_price_and_no_price_text_is_not_printed_and_a_group_left_empty_goes_too(self):
		wines = group("Wines", 3)
		wines["menu_items"].append({"item_name": "Wine", "description": "", "price": 0.0, "price_text": "", "badges": []})
		wines["menu_items"].append({"item_name": "By the day", "description": "", "price": 0.0, "price_text": "ask", "badges": []})
		generic = group("Kitchen", 0)
		generic["menu_items"].append({"item_name": "Kitchen", "description": "", "price": 0, "badges": []})
		categories = [wines, generic]
		sheets = menu_sheets.arrange(categories, design())
		self.assertEqual([label for sheet in sheets for label in sheet["groups"]], ["Wines"])
		names = [item["item_name"] for sheet in sheets for column in sheet["columns_parts"] for part in column for item in part["items"]]
		self.assertNotIn("Wine", names)
		self.assertIn("By the day", names)
		summary = menu_sheets.summary(sheets, categories, design())
		self.assertEqual([g["label"] for g in summary["groups"]], ["Wines"])

	def test_a_sheet_that_prints_over_its_page_is_flagged_as_it_was_measured_on_paper(self):
		# Measured on a printed card: 17 dishes in three groups fill the page at the normal size and run over it at a large one
		categories = [group("Drinks", 2, description=False), group("Starters", 4, description=False), group("Mains", 11, description=False), group("Desserts", 2, description=False)]
		sheets = [{"groups": ["Drinks"], "columns": 1}, {"groups": ["Starters", "Mains", "Desserts"], "columns": 1}]
		page = design(sheets=sheets)
		self.assertFalse(menu_sheets.arrange(categories, page)[1]["overflow"])
		self.assertTrue(menu_sheets.arrange(categories, {**page, "font_scale": 125})[1]["overflow"])

	def test_the_foot_of_the_card_takes_room_under_the_last_sheet(self):
		categories = [group("Drinks", 2, description=False), group("Starters", 4, description=False), group("Mains", 14, description=False)]
		sheets = [{"groups": ["Drinks"], "columns": 1}, {"groups": ["Starters", "Mains"], "columns": 1}]
		plain = menu_sheets.arrange(categories, design(sheets=sheets))[1]
		with_qr = menu_sheets.arrange(categories, design(sheets=sheets, show_menu_qr=1))[1]
		self.assertFalse(plain["overflow"])
		self.assertTrue(with_qr["overflow"])
		self.assertGreater(with_qr["fill"], plain["fill"] - 1)

	def test_the_qr_code_stands_at_the_foot_or_beside_the_title_as_chosen(self):
		categories = [group("Drinks", 2)]
		qr = {"image": "data:image/png;base64,AAAA", "url": "https://example.test/menu"}

		def render(**changes):
			data = {"card": {"card_name": "Main"}, "categories": categories, "menu_qr": qr, "currency": "CHF",
				"design": design(show_menu_qr=1, **changes)}
			return menu_pdf._render_menu(data, "modern")[0]

		foot = render()
		self.assertEqual(foot.count('class="menu-qr"'), 1)
		self.assertNotIn('class="header-qr ', foot)
		top = render(qr_position="top_right")
		self.assertEqual(top.count('class="header-qr header-qr--top_right"'), 1)
		self.assertNotIn('class="menu-qr"', top)
		self.assertEqual(menu_pdf._safe_design({"qr_position": "<b>"}, "modern")["qr_position"], "foot")
		# At the top the QR code takes nothing from the last sheet
		sheets = [{"groups": ["Drinks"], "columns": 1}]
		self.assertEqual(menu_sheets.foot_height_mm(design(show_menu_qr=1, qr_position="top_left"), True), 0.0)
		self.assertGreater(menu_sheets.foot_height_mm(design(show_menu_qr=1), True), 0.0)

	def test_a_card_without_a_head_prints_no_logo_title_or_running_title(self):
		categories = [group("Drinks", 2), group("Food", 2)]
		sheets = [{"groups": ["Drinks"], "columns": 1}, {"groups": ["Food"], "columns": 1}]

		def render(**changes):
			data = {"card": {"card_name": "Main"}, "restaurant_name": "The Bar", "categories": categories, "currency": "CHF",
				"design": design(sheets=sheets, **changes)}
			return menu_pdf._render_menu(data, "modern")[0]

		self.assertIn('class="menu-header"', render())
		self.assertIn('class="menu-header"', render(show_header=1))
		off = render(show_header=0)
		self.assertNotIn('class="menu-header"', off)
		self.assertNotIn('class="running-title"', off)
		self.assertEqual(menu_pdf._safe_design({"show_header": False}, "modern")["show_header"], 0)
		self.assertEqual(menu_pdf._safe_design({}, "modern")["show_header"], 1)
		# The page is as tall for dishes as the head leaves it
		full = menu_sheets.arrange(categories, design(sheets=sheets))[0]["fill"]
		self.assertGreater(full, menu_sheets.arrange(categories, design(sheets=sheets, show_header=0))[0]["fill"])

	def test_the_line_spacing_scales_the_space_under_each_dish_in_the_card_and_in_the_gauge(self):
		categories = [group("Food", 10, description=False)]
		sheets = [{"groups": ["Food"], "columns": 1}]

		def fill(**changes):
			return menu_sheets.arrange(categories, design(sheets=sheets, **changes))[0]["fill"]

		self.assertLess(fill(line_spacing=50), fill())
		self.assertGreater(fill(line_spacing=130), fill())
		self.assertEqual(fill(line_spacing="bad"), fill())
		self.assertEqual(menu_pdf._safe_design({"line_spacing": 999}, "elegant")["line_spacing"], 150)

		def render(**changes):
			data = {"card": {"card_name": "Main"}, "categories": categories, "currency": "CHF",
				"design": design(sheets=sheets, style_theme="elegant", **changes)}
			return menu_pdf._render_menu(data, "elegant")[0]

		self.assertNotIn("margin-bottom: 2.00mm;", render())
		self.assertIn("margin-bottom: 2.00mm;", render(line_spacing=50))
		self.assertIn("padding-bottom: 1.00mm;", render(line_spacing=50))

	def test_the_background_colour_of_the_page_is_chosen_checked_and_reaches_the_paper(self):
		categories = [group("Food", 2)]

		def render(**changes):
			data = {"card": {"card_name": "Main"}, "categories": categories, "currency": "CHF", "design": design(**changes)}
			return menu_pdf._render_menu(data, "elegant")[0]

		self.assertNotIn("html, body, .menu-sheet { background-color", render())
		self.assertIn("html, body, .menu-sheet { background-color: #112233;", render(color_background="#112233"))
		self.assertNotIn("html, body, .menu-sheet { background-color", render(color_background="red; } body { display:none"))
		self.assertNotIn("color_background", menu_pdf._safe_design({"color_background": ""}, "elegant"))

	def test_the_running_title_has_no_opacity_so_the_engine_prints_it_as_text(self):
		categories = [group("Drinks", 2), group("Food", 2)]
		sheets = [{"groups": ["Drinks"], "columns": 1}, {"groups": ["Food"], "columns": 1}]
		data = {"card": {"card_name": "Main"}, "restaurant_name": "The Bar", "categories": categories, "currency": "CHF",
			"design": design(sheets=sheets)}
		html = menu_pdf._render_menu(data, "elegant")[0]
		rule = [line for line in html.splitlines() if ".running-title {" in line][0]
		self.assertNotIn("opacity", rule)
		self.assertNotIn("#bbbbbb", html)


	def test_a_margin_outside_its_range_is_brought_back_before_it_is_saved(self):
		kept = menu_pdf._parse_overrides({"margin_left": 200, "margin_top": -5, "margin_right": 0, "margin_bottom": 12})
		self.assertEqual(
			(kept["margin_left"], kept["margin_top"], kept["margin_right"], kept["margin_bottom"]), (60, 5, 20, 12)
		)

	def test_a_qr_meant_for_the_top_goes_to_the_foot_when_the_card_has_no_head(self):
		categories = [group("Food", 2)]
		qr = {"image": "data:image/png;base64,AAAA", "url": "https://example.test/menu"}
		data = {"card": {"card_name": "Main"}, "restaurant_name": "The Bar", "categories": categories,
			"currency": "CHF", "menu_qr": qr, "design": design(show_menu_qr=1, qr_position="top_right", show_header=0)}
		html = menu_pdf._render_menu(data, "elegant")[0]
		self.assertIn('class="menu-qr-code"', html)
		self.assertNotIn('class="header-qr', html)
		self.assertEqual(menu_sheets.foot_height_mm({"show_menu_qr": 1, "qr_position": "top_left", "show_header": 0}, True),
			float(menu_sheets.FOOT_QR_MM))

	def test_a_pdf_with_more_pages_than_sheets_is_printed_again_smaller_until_each_sheet_is_a_page(self):
		from unittest import mock

		categories = [group("Food", 2)]
		data = {"card": {"card_name": "Main"}, "restaurant_name": "The Bar", "categories": categories,
			"currency": "CHF", "design": design()}
		pages = iter([3, 2, 1])
		htmls = []

		def fake_pdf(html, _design):
			htmls.append(html)
			return b"pdf"

		with mock.patch.object(menu_pdf, "_html_to_pdf", fake_pdf), mock.patch.object(
			menu_pdf, "_page_count", lambda _pdf: next(pages)
		):
			pdf, used = menu_pdf._menu_pdf(data)
		self.assertEqual(len(htmls), 3)
		self.assertEqual(used["fit_step"], 2)
		self.assertNotEqual(htmls[0], htmls[1])

	def test_a_pdf_that_already_has_one_page_a_sheet_is_printed_once(self):
		from unittest import mock

		data = {"card": {"card_name": "Main"}, "restaurant_name": "The Bar", "categories": [group("Food", 2)],
			"currency": "CHF", "design": design()}
		calls = []
		with mock.patch.object(menu_pdf, "_html_to_pdf", lambda *a: calls.append(1) or b"pdf"), mock.patch.object(
			menu_pdf, "_page_count", lambda _pdf: 1
		):
			menu_pdf._menu_pdf(data)
		self.assertEqual(len(calls), 1)

	def test_a_long_dish_name_may_wrap_and_a_short_one_stays_on_its_line(self):
		long_name = "Carafe d'eau facturée si aucune boisson"
		categories = [group("Drinks", 1)]
		categories[0]["menu_items"][0]["item_name"] = long_name
		categories[0]["menu_items"].append({"item_name": "Café", "price": 3.8, "badges": [], "product_options": []})
		data = {"card": {"card_name": "Main"}, "restaurant_name": "The Bar", "categories": categories,
			"currency": "CHF", "design": design(price_alignment="dotted")}
		html = menu_pdf._render_menu(data, "elegant")[0]
		self.assertEqual(html.count('class="item-name item-name--long"'), 1)
		self.assertIn('class="item-name">Café', html)

	def test_every_theme_estimates_a_dish_at_least_as_tall_as_it_was_measured_on_paper(self):
		measured = {"elegant": 11.9, "modern": 14.5, "bistrot": 10.5, "ardoise": 12.1}
		item = {"item_name": "Dish", "description": "", "price": 5.0, "badges": [], "product_options": []}
		for theme, mm in measured.items():
			self.assertGreaterEqual(menu_sheets.item_height_mm(item, {"style_theme": theme}), mm, theme)

	def test_the_card_exports_to_excel_and_word_with_the_sheets_and_dishes_of_the_pdf(self):
		from io import BytesIO

		from docx import Document
		from openpyxl import load_workbook

		from pos_next.restaurant import menu_export

		categories = [group("Soups", 2), group("Wines", 2), group("Generic", 1)]
		categories[1]["menu_items"][0]["price"] = 0
		categories[1]["menu_items"][0]["price_text"] = "market price"
		categories[2]["menu_items"][0]["price"] = 0
		data = {"categories": categories, "currency": "CHF", "card": {"card_name": "Main"}, "restaurant_name": "R"}
		d = design(hidden_groups=["Soups"], sheets=[{"groups": ["Wines", "Generic"], "columns": 1}])
		rows = menu_export.sheets_of_dishes(data, menu_pdf._safe_design(d, "elegant"))
		self.assertEqual([g["label"] for g in rows[0]["groups"]], ["Wines"])
		self.assertEqual([x["price"] for x in rows[0]["groups"][0]["dishes"]], ["market price", "5.00"])
		safe = menu_pdf._safe_design(d, "elegant")
		sheet = load_workbook(BytesIO(menu_export.card_workbook(data, safe))).worksheets[0]
		self.assertEqual([c.value for c in sheet[2]], ["Wines", "Wines 0", "Wines 0 described", "market price"])
		self.assertEqual(sheet.max_row, 3)
		text = "\n".join(p.text for p in Document(BytesIO(menu_export.card_document(data, safe))).paragraphs)
		self.assertIn("Wines 1", text)
		self.assertNotIn("Soups", text)

	def test_a_card_with_nothing_to_list_still_prints_its_foot_and_its_code(self):
		generic = [{"item_name": "Wine", "description": "", "price": 0, "badges": [], "product_options": []}]
		data = {
			"categories": [{"label": "Generic", "parent": None, "menu_items": generic}],
			"currency": "CHF",
			"card": {"card_name": "Main"},
			"restaurant_name": "R",
			"design": design(footer_text="Open every day"),
		}
		html, shown = menu_pdf._render_menu(data, "modern")
		self.assertEqual(shown["sheet_count"], 1)
		self.assertIn("Open every day", html)
