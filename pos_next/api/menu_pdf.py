# //// Neoffice — added file (no upstream equivalent). A restaurant needs a printable menu
# //// card, which a retail POS has no notion of: renders a Restaurant Card (categories, items,
# //// allergen / spice badges, cover page with the company logo) to HTML and to PDF through
# //// wkhtmltopdf, the on-screen preview being served from the very same HTML so what is shown
# //// is what prints (b6e757dd 2026-03-26 "feat: add menu PDF generator with badges", then
# //// bbbe36f4, cf0d5410, 8bfc37f3, 125046dd / 005436df — WeasyPrint OOM'd on Osiris —,
# //// 57687612 / 57164782 / 37746a8f for DPI and margins, 72f2d0d4 base64 badge icons,
# //// fe2fcc72, eedb9d4c, 7835b234).
import json
import re

import frappe
from frappe import _
from frappe.utils import cint, cstr, format_date, getdate, today
from markupsafe import escape

from pos_next.restaurant import menu_edit, menu_export, menu_qr, menu_sheets, permissions, scope

# What a card's design may hold and override: the fields of a Menu Design Template the templates print, and the option
# groups to print. Anything else a card or a caller sends is ignored (NeoResto lot 1, task 3; maintenance#2002).
DESIGN_SELECTS = ("style_theme", "paper_format", "price_alignment")
# `show_menu_qr`: the QR code of the restaurant's public menu, at the foot of the card (printed only where the menu is public)
# `show_daily_menu`: the menus sold today, with their dishes of today, under the head of the card
DESIGN_CHECKS = (
	"show_descriptions",
	"show_allergens",
	"show_options",
	"show_images",
	"show_menu_qr",
	"show_daily_menu",
	# //// Neoffice — set to leave the title (and the footer text) off the sheets after the first (asked 18.12.2026)
	"hide_running_title",
	# //// Neoffice — « Header / Title »: the logo, the restaurant and the card name over the first sheet. The box was shown in the
	# //// designer and read by nobody; it is on unless the design says 0 (a card saved before it existed keeps its head)
	"show_header",
)
# A number: its lowest, its highest, and what it is when not given
DESIGN_NUMBERS = {
	"columns": (1, 3, 1),
	"custom_width_mm": (50, 1000, 210),
	"custom_height_mm": (50, 1000, 297),
	# //// Neoffice — the margins of the printed page, in millimetres (asked 18.12.2026: there was no way to set them)
	"margin_top": (5, 60, 20),
	"margin_right": (5, 60, 20),
	"margin_bottom": (5, 60, 20),
	"margin_left": (5, 60, 20),
	# //// Neoffice — the size of the text, in percent of its normal size (asked 18.12.2026)
	"font_scale": (60, 200, 100),
	# //// Neoffice — the space between two dishes, in percent of the theme's own (asked 18.12.2026: « un curseur d'interligne »)
	"line_spacing": (30, 150, 100),
}
# //// Neoffice — where the QR code of the public menu stands: at the foot of the card, or beside its title (asked 18.12.2026)
QR_POSITIONS = ("foot", "top_right", "top_left")
DESIGN_FONTS = {"font_header": "Montserrat", "font_body": "Inter"}
# //// Neoffice — `color_background`: the colour of the page itself (asked 18.12.2026); empty keeps the theme's own
DESIGN_COLORS = ("color_primary", "color_secondary", "color_accent", "color_background")
DESIGN_TEXTS = ("header_text", "footer_text")
DESIGN_KEYS = (
	*DESIGN_SELECTS,
	*DESIGN_CHECKS,
	*DESIGN_NUMBERS,
	*DESIGN_FONTS,
	*DESIGN_COLORS,
	*DESIGN_TEXTS,
	"custom_css",
	"selected_option_groups",
	# //// Neoffice — the sheets of the printed card: which groups stand on which page, in how many columns (menu_sheets)
	"sheets",
	# //// Neoffice — the groups left off the printed card (their labels)
	"hidden_groups",
	"qr_position",
)
DESIGN_DEFAULTS = {"paper_format": "A4 Portrait", "price_alignment": "right"}
# A font is a family name; a colour a hex code or a CSS colour name
FONT = re.compile(r"[A-Za-z0-9][A-Za-z0-9 \-]{0,59}")
COLOR = re.compile(r"#[0-9A-Fa-f]{3,8}|[A-Za-z]{1,20}")
# What would make the PDF engine fetch something, read once the CSS escapes are decoded (an escaped `u\72l(` is a
# `url(` to the engine); a `<` would let a custom CSS leave its style sheet
FORBIDDEN_CSS = ("url(", "@import", "image(", "image-set(", "expression(")
# A CSS escape: a backslash and 1 to 6 hex digits (one following whitespace is part of it), or any other character
CSS_ESCAPE = re.compile(r"\\(?:([0-9a-fA-F]{1,6})\s?|(.))", re.S)
# The web fonts the menu links (templates/menu/base.html), fetched from Google's host when the page is printed
WEB_FONTS = re.compile(r"<link\b[^>]*\bhref=\"https://fonts\.googleapis\.com/[^\"]*\"[^>]*>")


def _require_cards(*card_names):
	"""The menu designer is the card editor's: whoever manages the cards, and reads each card named.

	Until 30.10.2026 these endpoints answered any signed-in account, a portal account included (maintenance#2002).
	"""
	permissions.require_right("manage_cards")
	for card_name in card_names:
		permissions.require("Restaurant Card", "read", card_name)


def _decoded_css(css) -> str:
	"""The CSS with its escapes decoded, as the engine reads its words; nothing else is taken out of it.

	Its comments stay: a comment cannot make a word of the CSS, it only separates them, so the check may read
	through it. Taking comments out first hid what followed a `/*` written inside a string, up to the next `*/`.
	"""

	def decode(match):
		digits, other = match.groups()
		if digits is None:
			return other
		code = int(digits, 16)
		return chr(code) if 0 < code <= 0x10FFFF else "\ufffd"

	return CSS_ESCAPE.sub(decode, css)


def css_is_safe(css) -> bool:
	"""Whether a custom CSS only styles the page: no fetch (url, @import, image), escaped or not, and no `<`.

	The whole text is read, comments and strings included: a fetch named only inside a comment is refused as well,
	which costs nothing to a menu. A harmless escape passes (`content: "\\2022"`, a bullet); until 30.10.2026 any
	backslash dropped the whole CSS. The card's save, the design template's save and the render use this one check.
	"""
	css = cstr(css)
	if "<" in css:
		return False
	folded = re.sub(r"\s+", "", _decoded_css(css)).lower()
	return not any(token in folded for token in FORBIDDEN_CSS)


def _known_overrides(overrides) -> dict:
	"""The overrides a card's design may carry (DESIGN_KEYS); every other key is ignored."""
	if not isinstance(overrides, dict):
		return {}
	known = {key: value for key, value in overrides.items() if key in DESIGN_KEYS and value is not None}
	# //// Neoffice — a number outside its range is brought back to it before it is saved: 200 mm of margin was kept on a
	# //// card and its preview then no longer loaded
	for key, (low, high, _default) in DESIGN_NUMBERS.items():
		if key in known:
			number = cint(known[key])
			known[key] = min(max(number, low), high) if number else _default
	return known


def _parse_overrides(overrides) -> dict:
	if isinstance(overrides, str):
		try:
			overrides = json.loads(overrides)
		except (json.JSONDecodeError, TypeError):
			overrides = {}
	return _known_overrides(overrides)


def _safe_design(design, default_theme) -> dict:
	"""The design the templates print, every value checked for where it lands.

	Frappe's Jinja does not escape what it prints: a select takes one of its options, a number its range, a font a
	family name, a colour a colour, a text is escaped, and a custom CSS that would fetch something or leave its style
	sheet is dropped. A colour that is not one is left out, so that the template's own default applies.
	"""
	design = design or {}
	meta = frappe.get_meta("Menu Design Template")
	safe = {}
	for key in DESIGN_SELECTS:
		options = (meta.get_options(key) or "").split("\n")
		value = design.get(key)
		safe[key] = value if value in options else DESIGN_DEFAULTS.get(key)
	safe["style_theme"] = safe["style_theme"] or default_theme
	for key in DESIGN_CHECKS:
		safe[key] = 1 if cint(design.get(key)) else 0
	for key, (low, high, default) in DESIGN_NUMBERS.items():
		value = cint(design.get(key))
		safe[key] = min(max(value, low), high) if value else default
	for key, default in DESIGN_FONTS.items():
		value = cstr(design.get(key)).strip()
		safe[key] = value if FONT.fullmatch(value) else default
	for key in DESIGN_COLORS:
		value = cstr(design.get(key)).strip()
		if COLOR.fullmatch(value):
			safe[key] = value
	for key in DESIGN_TEXTS:
		safe[key] = escape(design[key]) if design.get(key) else ""
	css = cstr(design.get("custom_css"))
	safe["custom_css"] = css if css and css_is_safe(css) else ""
	groups = design.get("selected_option_groups")
	safe["selected_option_groups"] = (
		[escape(group) for group in groups if isinstance(group, str)] if isinstance(groups, list) else []
	)
	safe["sheets"] = menu_sheets.clean_spec(design.get("sheets"), safe["columns"])
	safe["hidden_groups"] = menu_sheets.clean_hidden(design.get("hidden_groups"))
	safe["show_header"] = 0 if design.get("show_header") in (0, False, "0") else 1
	safe["qr_position"] = design.get("qr_position") if design.get("qr_position") in QR_POSITIONS else "foot"
	return safe


def _escaped(value):
	"""Every text of a card's data escaped for the HTML it lands in; numbers stay numbers."""
	if isinstance(value, str):
		return escape(value)
	if isinstance(value, dict):
		return {key: _escaped(item) for key, item in value.items()}
	if isinstance(value, list | tuple):
		return [_escaped(item) for item in value]
	return value


def _render_menu(data, default_theme, fit_step=0):
	"""The HTML of a menu: the card's data escaped and its design checked (_safe_design). Returns (html, design).

	`fit_step` is how many times the PDF has been printed again to make every sheet one page (see `_menu_pdf`): each
	step shrinks the text and the sheet's height a little."""
	design = _safe_design(data.get("design"), default_theme)
	# //// Neoffice — the groups are arranged on the sheets of paper before anything is escaped (the arrangement names the
	# //// groups by their label); the template prints the sheets, and the design it is given does not carry them
	sheets = menu_sheets.arrange(data.get("categories"), design)
	context = _escaped({key: value for key, value in data.items() if key != "design"})
	context["sheets"] = _escaped(sheets)
	design = {key: value for key, value in design.items() if key not in ("sheets", "hidden_groups")}
	design["fit_step"] = fit_step
	design["sheet_count"] = len(sheets)
	context["design"] = design
	return frappe.render_template(f"pos_next/templates/menu/{design['style_theme']}.html", context), design


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_menu_preview_data(card_name: str | None, template_name: str | None = None):
	"""Return structured data for menu preview and PDF generation.

	The printed card carries its restaurant: the restaurant's name (`restaurant_name`) and logo (`logo`) head the
	card, the company's name and logo standing in for a restaurant that has none of its own.
	"""
	_require_cards(card_name)
	from pos_next.api.restaurant import get_card_items_with_badges

	card_data = get_card_items_with_badges(card_name)

	template = _design_of_card(card_name, template_name)

	# The restaurant the card belongs to, and the company behind it
	restaurant = scope.restaurant_of_record("Restaurant Card", card_name)
	restaurant_name, logo, restaurant_company = "", "", None
	if restaurant:
		restaurant_name, logo, restaurant_company = frappe.db.get_value(
			"Restaurant", restaurant, ["restaurant_name", "logo", "company"]
		) or ("", "", None)

	# Get currency and company logo
	company = restaurant_company or frappe.defaults.get_defaults().get("company")
	currency = frappe.db.get_value("Company", company, "default_currency") or "CHF"
	company_logo = frappe.db.get_value("Company", company, "company_logo") or ""
	company_name = frappe.db.get_value("Company", company, "company_name") or ""

	# Encode chili icon for spice level (replaces emoji which pixelates in PDF)
	chili_uri = ""
	try:
		import base64

		chili_path = frappe.get_app_path("pos_next", "public", "icons", "badges", "png", "chili.png")
		with open(chili_path, "rb") as f:
			b64 = base64.b64encode(f.read()).decode("ascii")
			chili_uri = f"data:image/png;base64,{b64}"
	except FileNotFoundError:
		pass

	# Collect unique option group names
	option_groups = set()
	for cat in card_data["categories"]:
		for item in cat["menu_items"]:
			for opt in item.get("product_options", []):
				option_groups.add(opt["group_name"])

	return {
		"card": card_data["card"],
		"categories": card_data["categories"],
		"design": template,
		"currency": currency,
		"site_url": frappe.utils.get_url(),
		"restaurant": restaurant,
		"restaurant_name": restaurant_name or "",
		"logo": logo or "",
		"company_logo": company_logo,
		"company_name": company_name,
		"chili_uri": chili_uri,
		"option_groups": sorted(option_groups),
		# The code of the restaurant's public menu, None where the menu is not public: the card prints it when the design
		# asks for it, and the designer says why the option does nothing where it is None
		"menu_qr": menu_qr.printable(restaurant),
		# //// Neoffice — the menus sold today, with their dishes of today: the card prints them when the design asks for it
		# //// (`show_daily_menu`; always read, since the designer turns the option on and off over the card's data)
		"daily_menus": menu_edit.menus_of_the_day(restaurant),
	}


def _design_of_card(card_name: str | None, template_name: str | None = None) -> dict | None:
	"""The design a card prints with: its template (or the one named, or the default one) under the card's own overrides."""
	card_doc = frappe.get_doc("Restaurant Card", card_name) if card_name else frappe._dict()
	template = None
	tpl_name = template_name or card_doc.get("custom_design_template")

	if tpl_name:
		template = frappe.get_doc("Menu Design Template", tpl_name).as_dict()
	else:
		# Fallback to "Moderne Minimaliste" or first available
		default = frappe.db.get_value(
			"Menu Design Template", {"style_theme": "modern"}, "name"
		) or frappe.db.get_value("Menu Design Template", {}, "name")
		if default:
			template = frappe.get_doc("Menu Design Template", default).as_dict()

	# The card's own overrides, among what a design may carry
	overrides = {}
	raw = card_doc.get("custom_design_overrides")
	if raw:
		try:
			overrides = json.loads(raw) if isinstance(raw, str) else raw
		except (json.JSONDecodeError, TypeError):
			pass

	if template:
		template.update(_known_overrides(overrides))

	return template


@frappe.whitelist()
def get_design_templates():
	"""Return all available design templates."""
	permissions.require_right("manage_cards")
	permissions.require("Menu Design Template", "read")
	return frappe.get_all(
		"Menu Design Template",
		fields=["*"],
		order_by="template_name asc",
	)


def _combined(card_names, template_name):
	"""The data of several cards printed as one menu: their categories, under the first card's design."""
	all_categories, daily_menus, seen_menus = [], [], set()
	for name in card_names:
		data = get_menu_preview_data(name, template_name)
		all_categories.extend(data["categories"])
		# The menus of the day are those of each card printed, none twice
		for menu in data.get("daily_menus", []):
			if menu["menu_name"] not in seen_menus:
				seen_menus.add(menu["menu_name"])
				daily_menus.append(menu)
	first_data = get_menu_preview_data(card_names[0], template_name)
	return {
		"card": {"card_name": " + ".join(card_names), "description": "", "image": ""},
		"categories": all_categories,
		"design": first_data.get("design"),
		"currency": first_data.get("currency", "CHF"),
		"site_url": first_data.get("site_url", ""),
		"restaurant": first_data.get("restaurant"),
		"restaurant_name": first_data.get("restaurant_name", ""),
		"logo": first_data.get("logo", ""),
		"company_logo": first_data.get("company_logo", ""),
		"company_name": first_data.get("company_name", ""),
		"chili_uri": first_data.get("chili_uri", ""),
		"menu_qr": first_data.get("menu_qr"),
		"daily_menus": daily_menus,
	}


def _with_overrides(data, overrides, paper_format=None):
	"""The data with the caller's overrides (among DESIGN_KEYS) put on its design."""
	design = dict(data.get("design") or {})
	design.update(_parse_overrides(overrides))
	if paper_format:
		design["paper_format"] = paper_format
	return {**data, "design": design}


@frappe.whitelist()
def get_menu_preview_html(card_name=None, card_names=None, template_name=None, overrides=None):
	"""Return the rendered HTML for the menu preview (same HTML used for PDF).

	Supports single card (card_name) or multiple cards (card_names JSON array).
	"""
	# Multi-card support
	if isinstance(card_names, str):
		try:
			card_names = json.loads(card_names)
		except (json.JSONDecodeError, TypeError):
			card_names = None
	if not isinstance(card_names, list):
		card_names = None
	_require_cards(*(card_names or ([card_name] if card_name else [])))

	if card_names and len(card_names) > 1:
		preview_data = _combined(card_names, template_name)
	else:
		name = card_name or (card_names[0] if card_names else None)
		if not name:
			return ""
		preview_data = get_menu_preview_data(name, template_name)

	html, _design = _render_menu(_with_overrides(preview_data, overrides), "modern")
	return html


@frappe.whitelist()
def get_menu_sheets(card_name=None, card_names=None, template_name=None, overrides=None):
	"""The sheets of the printed card as the designer shows them: each sheet's groups, columns and how full it is.

	Read over the card's own data with the overrides the designer holds (so a change is seen before it is saved).
	"""
	if isinstance(card_names, str):
		try:
			card_names = json.loads(card_names)
		except (json.JSONDecodeError, TypeError):
			card_names = None
	if not isinstance(card_names, list):
		card_names = None
	names = card_names or ([card_name] if card_name else [])
	_require_cards(*names)
	if not names:
		return {"saved": False, "page_mm": 0, "groups": [], "sheets": []}
	data = _combined(names, template_name) if len(names) > 1 else get_menu_preview_data(names[0], template_name)
	design = _safe_design(_with_overrides(data, overrides)["design"], "modern")
	sheets = menu_sheets.arrange(data["categories"], design)
	return menu_sheets.summary(sheets, data["categories"], design)


# //// Neoffice — POST only: a write that commits, and a GET is not checked against CSRF, so a link followed
# //// from another site wrote with the session of whoever opened it. The till posts (frappe-ui's `call` and
# //// `createResource`) (maintenance#2296).
@frappe.whitelist(methods=["POST"])
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def save_card_design(card_name: str | None, template_name=None, overrides=None):
	"""Save design settings to a Restaurant Card (not to the template): the design's own keys only."""
	# //// Neoffice — its caller is the till (MenuDesignerDialog), so only the till's users pass
	# //// (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	# And whoever may write the card (not a cashier), saved as that user (NeoResto lot 1, task 3)
	permissions.require("Restaurant Card", "write", card_name)
	overrides = _parse_overrides(overrides)
	_refuse_unsafe_css(overrides.get("custom_css"))

	card = frappe.get_doc("Restaurant Card", card_name)
	if template_name:
		card.custom_design_template = template_name
	if overrides:
		card.custom_design_overrides = json.dumps(overrides)
	card.save()
	frappe.db.commit()
	return {"status": "ok"}


def _refuse_unsafe_css(css):
	"""Refuse a custom CSS that would make the PDF engine fetch something, or leave its style sheet."""
	if css and not css_is_safe(css):
		frappe.throw(_("A menu's custom CSS may not load anything (url(), @import, image()) nor contain <"))


FIT_STEPS = 6


def _page_count(pdf_bytes):
	from io import BytesIO

	from pypdf import PdfReader

	return len(PdfReader(BytesIO(pdf_bytes)).pages)


def _menu_pdf(data, default_theme="elegant"):
	"""Print the menu, one sheet to a page.

	//// Neoffice — the PDF engine cannot split a table row over two pages: a sheet a little too tall for its page is
	//// moved whole to the next one (a page with only the head, a blank last page, a continuation without its margin).
	//// The sheet count is known, so a PDF with more pages than sheets is printed again with the text and the sheet
	//// a little smaller, up to FIT_STEPS times; the first print that has one page a sheet is kept (or the last one)."""
	pdf_bytes = None
	for step in range(FIT_STEPS + 1):
		html_content, design = _render_menu(data, default_theme, fit_step=step)
		pdf_bytes = _html_to_pdf(html_content, design)
		try:
			if _page_count(pdf_bytes) <= design["sheet_count"]:
				break
		except Exception:
			frappe.log_error("Menu PDF page count failed", frappe.get_traceback())
			break
	return pdf_bytes, design


@frappe.whitelist()
def generate_menu_pdf(card_name, template_name=None, overrides=None, paper_format=None):
	"""Generate a PDF for a restaurant card menu (wkhtmltopdf)."""
	_require_cards(card_name)
	data = _with_overrides(get_menu_preview_data(card_name, template_name), overrides, paper_format)
	pdf_bytes, design = _menu_pdf(data)

	# Return as file response
	card_display = data["card"]["card_name"].replace(" ", "_")
	filename = f"menu_{card_display}.pdf"

	frappe.local.response.filename = filename
	frappe.local.response.filecontent = pdf_bytes
	frappe.local.response.type = "download"


@frappe.whitelist()
# //// Neoffice — the card as an editable file, for a restaurant that lays its card out itself (asked 18.12.2026)
def export_menu_file(card_name, file_format="xlsx", template_name=None, overrides=None):
	"""The card as an Excel workbook (`xlsx`) or a Word document (`docx`): the sheets, groups and dishes of the PDF."""
	_require_cards(card_name)
	if file_format not in ("xlsx", "docx"):
		frappe.throw(_("Choose Excel or Word"))
	data = _with_overrides(get_menu_preview_data(card_name, template_name), overrides)
	design = _safe_design(data.get("design"), "elegant")
	build = menu_export.card_workbook if file_format == "xlsx" else menu_export.card_document
	frappe.local.response.filename = f"menu_{data['card']['card_name'].replace(' ', '_')}.{file_format}"
	frappe.local.response.filecontent = build(data, design)
	frappe.local.response.type = "download"


@frappe.whitelist()
def generate_multi_card_pdf(card_names, template_name=None, overrides=None, paper_format=None):
	"""Generate a single PDF combining multiple restaurant cards."""
	if isinstance(card_names, str):
		card_names = json.loads(card_names)
	if not isinstance(card_names, list) or not card_names:
		frappe.throw(_("Choose the cards to print"))
	_require_cards(*card_names)

	data = _with_overrides(_combined(card_names, template_name), overrides, paper_format)
	pdf_bytes, design = _menu_pdf(data)

	card_display_name = "_".join(name.replace(" ", "_") for name in card_names)
	frappe.local.response.filename = f"menu_{card_display_name}.pdf"
	frappe.local.response.filecontent = pdf_bytes
	frappe.local.response.type = "download"


@frappe.whitelist()
def get_menu_qr_blocker(card_name):
	"""The sentence that says what to set before the card's QR can be printed, or None when it can: the card form asks it
	first, so that a person is told in a window and not left on a page of raw error."""
	_require_cards(card_name)
	return menu_qr.why_it_cannot_be_printed(
		card_name, scope.restaurant_of_record("Restaurant Card", card_name)
	)


@frappe.whitelist()
def generate_menu_qr_pdf(card_name):
	"""The sheet to stand on the tables: the QR code of the restaurant's public menu, as an A4 PDF.

	It is printed from the card that is the restaurant's guest menu (the button of the card's form); from any other it
	says what to set first, since the code opens the guest menu and not the card in front of the person.
	"""
	_require_cards(card_name)
	restaurant = scope.restaurant_of_record("Restaurant Card", card_name)
	reason = menu_qr.why_it_cannot_be_printed(card_name, restaurant)
	if reason:
		frappe.throw(reason, title=_("The menu QR cannot be printed yet"))

	from pos_next.api import public_menu

	name, logo, company = frappe.db.get_value(
		"Restaurant", restaurant, ["restaurant_name", "logo", "company"]
	)
	company_logo = frappe.db.get_value("Company", company, "company_logo") if company else ""
	# A logo the PDF engine fetches from the site, so a path of the site is made an address; only a public file goes in
	logo = public_menu._public_file(logo) or public_menu._public_file(company_logo)
	if logo.startswith("/"):
		logo = f"{frappe.utils.get_url()}{logo}"

	url = menu_qr.menu_url(restaurant)
	html = menu_qr.sheet_html(name or restaurant, logo, url, menu_qr.qr_image(url))
	pdf_bytes = _html_to_pdf(html, {"paper_format": "A4 Portrait"})

	frappe.local.response.filename = f"menu_qr_{restaurant.replace(' ', '_')}.pdf"
	frappe.local.response.filecontent = pdf_bytes
	# Opened in the browser's own viewer, from which any printer (a tablet's included) is chosen
	frappe.local.response.type = "pdf"


# The paper the menus print on: a sheet for the wall, or one for the tables
SHEET_PAPERS = {
	"A4": {"paper_format": "A4 Portrait"},
	"A5": {"paper_format": "Custom", "custom_width_mm": 148, "custom_height_mm": 210},
}


def _sheet_design(restaurant: str | None, paper: str) -> dict:
	"""The fonts and the colours of the restaurant's own card (its first active one), on the paper of the sheet."""
	cards = frappe.get_all(
		"Restaurant Card",
		filters={"is_active": 1},
		or_filters=scope.restaurant_or_filters(restaurant),
		order_by="is_permanent desc, name asc",
		limit=1,
		pluck="name",
	)
	return _safe_design(
		{**(_design_of_card(cards[0] if cards else None) or {}), **SHEET_PAPERS[paper]}, "modern"
	)


def _printed_menus_html(restaurant: str | None, menus: list[dict], day, paper: str) -> tuple[str, dict]:
	"""The sheet of the menus, one page a menu: the restaurant's logo or name, the date, the menu, its price, its courses."""
	name, logo, company = frappe.db.get_value(
		"Restaurant", restaurant, ["restaurant_name", "logo", "company"]
	) or ("", "", None)
	company = company or frappe.defaults.get_defaults().get("company")
	currency, company_logo, company_name = frappe.db.get_value(
		"Company", company, ["default_currency", "company_logo", "company_name"]
	) or ("CHF", "", "")
	design = _sheet_design(restaurant, paper)
	context = _escaped(
		{
			"menus": menus,
			"day": format_date(day, "EEEE d MMMM yyyy"),
			"currency": currency or "CHF",
			"logo": logo or company_logo or "",
			"restaurant_name": name or company_name or "",
			"site_url": frappe.utils.get_url(),
			"small": paper == "A5",
			"lang": frappe.local.lang or "fr",
		}
	)
	context["design"] = design
	return frappe.render_template("pos_next/templates/menu/printed_menus.html", context), design


@frappe.whitelist(methods=["POST"])
def print_menus(menus=None, day=None, paper: str = "A4", restaurant: str | None = None):
	"""The sheet of the menus as a PDF, apart from the card (22.12.2026): every menu served that day, or the ones named.

	`day` is today unless a date is given (tomorrow's menu is printed the evening before); a day no menu is served says so."""
	permissions.require(menu_edit.DOCTYPE, "read")
	restaurant = restaurant or scope.current_restaurant()
	permissions.require_not_kept_out(restaurant)
	permissions.require_restaurant(restaurant)
	if isinstance(menus, str):
		menus = json.loads(menus)
	if menus is not None and not (isinstance(menus, list) and all(isinstance(name, str) for name in menus)):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	if paper not in SHEET_PAPERS:
		frappe.throw(_("Choose A4 or A5."))
	day = getdate(day or today())
	served = menu_edit.menus_of_the_day(restaurant, menus, card_menus=True, on=day)
	if not served:
		frappe.throw(_("No menu is served on {0}.").format(format_date(day)))
	html, design = _printed_menus_html(restaurant, served, day, paper)

	frappe.local.response.filename = f"menu_{day}.pdf"
	frappe.local.response.filecontent = _html_to_pdf(html, design)
	frappe.local.response.type = "download"


def _html_to_pdf(html_content, template):
	"""Convert HTML to PDF using wkhtmltopdf directly.

	Bypasses frappe.utils.pdf.get_pdf() because it forces margin-top/bottom
	to 0mm when no header-html/footer-html divs are found (frappe/utils/pdf.py:339-344).
	"""
	import pdfkit

	options = _get_wkhtmltopdf_options(template)

	# pdfkit expects string values and '--' prefix is handled internally
	try:
		return pdfkit.from_string(html_content, False, options=dict(options))
	except OSError:
		# Web fonts whose host cannot be found (a server without outbound DNS) end the engine on a network error even
		# though the page was printed: wkhtmltopdf lets a failed file (`.css`, `.png`) go, not an address such as the
		# fonts' `/css2?family=…`, and load-error-handling / load-media-error-handling do not change that (measured
		# with 0.12.6, patched Qt). A missing web font must not cost the menu: it is printed again without its web
		# fonts, in the fallback fonts. Anything else fails the second time too, and is raised.
		without_web_fonts = WEB_FONTS.sub("", html_content)
		if without_web_fonts == html_content:
			raise
		return pdfkit.from_string(without_web_fonts, False, options=dict(options))


def _build_page_css(template):
	"""Build CSS @page rules from template settings."""
	paper = template.get("paper_format", "A4 Portrait")

	size_map = {
		"A4 Portrait": "210mm 297mm",
		"A4 Landscape": "297mm 210mm",
		"A3": "297mm 420mm",
	}

	if paper == "Custom":
		w = template.get("custom_width_mm", 210)
		h = template.get("custom_height_mm", 297)
		size = f"{w}mm {h}mm"
	else:
		size = size_map.get(paper, "210mm 297mm")

	return f"@page {{ size: {size}; margin: 20mm; }}"


def _get_wkhtmltopdf_options(template):
	"""Build wkhtmltopdf options dict from template settings."""
	paper = template.get("paper_format", "A4 Portrait")

	options = {
		# What Frappe's own get_pdf passes: the engine runs no script and reads no local file
		"disable-javascript": "",
		"disable-local-file-access": "",
		# //// Neoffice — none from the engine: the card's margins (20 mm unless the designer sets them) are padding inside
		# //// each sheet (templates/menu/base.html), so the paper's colour runs to the edge of the page
		"margin-top": "0mm",
		"margin-bottom": "0mm",
		"margin-left": "0mm",
		"margin-right": "0mm",
		"print-media-type": "",
		"encoding": "UTF-8",
	}

	if paper == "A4 Portrait":
		options["page-size"] = "A4"
		options["orientation"] = "Portrait"
	elif paper == "A4 Landscape":
		options["page-size"] = "A4"
		options["orientation"] = "Landscape"
	elif paper == "A3":
		options["page-size"] = "A3"
		options["orientation"] = "Portrait"
	elif paper == "Custom":
		w = template.get("custom_width_mm", 210)
		h = template.get("custom_height_mm", 297)
		options["page-width"] = f"{w}mm"
		options["page-height"] = f"{h}mm"

	return options
