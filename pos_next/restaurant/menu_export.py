# //// Neoffice — added file (no upstream equivalent). Upstream POSNext prints no menu: the printed carte is ours.
# //// A restaurant that wants to lay its card out itself (its own fonts, its own page) takes it as a spreadsheet or as a
# //// word-processor document (asked 18.12.2026): the same sheets, groups and dishes the PDF prints, as editable text.
"""The printed card as an Excel workbook or a Word document.

Both are built from `menu_sheets.arrange`, so a hidden group stays out, a generic article is not listed and the dishes
come in the order of the sheets, exactly as on the PDF. A dish row is: group, dish, description, price.
"""

from io import BytesIO

from frappe import _

from pos_next.restaurant import menu_sheets


def sheets_of_dishes(data, design) -> list:
	"""The sheets of a card as plain rows: [{"position", "groups": [{"label", "dishes": [{"name", "description", "price"}]}]}]."""
	by_label = {}
	for category in menu_sheets.printable_categories(data.get("categories")):
		by_label.setdefault(category.get("label"), []).append(category)
	currency = data.get("currency") or "CHF"
	rows = []
	for sheet in menu_sheets.arrange(data.get("categories"), design):
		groups = []
		for label in sheet["groups"]:
			dishes = []
			for category in by_label.get(label, []):
				for item in category.get("menu_items") or []:
					dishes.append(
						{
							"name": item.get("item_name") or "",
							"description": _description(item, design),
							"price": _price(item, currency),
						}
					)
			groups.append({"label": label, "dishes": dishes})
		rows.append({"position": sheet["position"], "groups": groups})
	return rows


def _description(item, design) -> str:
	if design.get("show_descriptions") and menu_sheets.is_described(item):
		return (item.get("description") or "").strip()
	return ""


def _price(item, currency) -> str:
	if (item.get("price") or 0) > 0:
		amount = "%.2f" % item["price"]
		return amount if currency == "CHF" else f"{amount} {currency}"
	return (item.get("price_text") or "").strip()


def _title(data) -> str:
	card = (data.get("card") or {}).get("card_name") or ""
	restaurant = data.get("restaurant_name") or data.get("company_name") or ""
	return " · ".join(part for part in (restaurant, card) if part)


def card_workbook(data, design) -> bytes:
	"""An Excel workbook: one worksheet to a printed sheet, a header row, then group, dish, description and price."""
	from openpyxl import Workbook
	from openpyxl.styles import Font
	from openpyxl.utils import get_column_letter

	workbook = Workbook()
	workbook.remove(workbook.active)
	sheets = sheets_of_dishes(data, design) or [{"position": 1, "groups": []}]
	for sheet in sheets:
		worksheet = workbook.create_sheet(title=f"{_('Sheet')} {sheet['position']}"[:31])
		worksheet.append([_("Group"), _("Dish"), _("Description"), _("Price")])
		for cell in worksheet[1]:
			cell.font = Font(bold=True)
		for group in sheet["groups"]:
			for dish in group["dishes"]:
				worksheet.append([group["label"], dish["name"], dish["description"], dish["price"]])
		for index, width in enumerate((24, 38, 52, 12), start=1):
			worksheet.column_dimensions[get_column_letter(index)].width = width
		worksheet.freeze_panes = "A2"
	buffer = BytesIO()
	workbook.save(buffer)
	return buffer.getvalue()


def card_document(data, design) -> bytes:
	"""A Word document: the card's title, then each sheet on its own page, a group a heading and a dish a line with its price at the right."""
	from docx import Document
	from docx.enum.text import WD_BREAK, WD_TAB_ALIGNMENT, WD_TAB_LEADER
	from docx.shared import Cm, Pt

	document = Document()
	section = document.sections[0]
	usable = section.page_width - section.left_margin - section.right_margin
	title = _title(data)
	if title:
		document.add_heading(title, level=0)
	for index, sheet in enumerate(sheets_of_dishes(data, design)):
		if index:
			document.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
		for group in sheet["groups"]:
			document.add_heading(group["label"], level=1)
			for dish in group["dishes"]:
				line = document.add_paragraph()
				line.paragraph_format.space_after = Pt(0)
				line.paragraph_format.tab_stops.add_tab_stop(usable, WD_TAB_ALIGNMENT.RIGHT, WD_TAB_LEADER.DOTS)
				line.add_run(dish["name"])
				if dish["price"]:
					line.add_run("\t" + dish["price"])
				if dish["description"]:
					note = document.add_paragraph()
					note.paragraph_format.left_indent = Cm(0.4)
					note.paragraph_format.space_after = Pt(4)
					run = note.add_run(dish["description"])
					run.italic = True
					run.font.size = Pt(9)
	buffer = BytesIO()
	document.save(buffer)
	return buffer.getvalue()
