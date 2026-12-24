# //// Neoffice — added file (no upstream equivalent). The Z sheet: the one A4 paper every closing prints (22.12.2026).
"""The Z sheet of a till, laid out: one upright A4 page, the same whether one session was closed or ten were closed together.

Its order is the one asked for: what the till sold (the tiles), who sold it (the table of people), then the drawer told step by step
(opening float, received in cash, expected, counted, taken out, left) beside what was expected and counted per payment method. The
list of the tickets is a page of its own, added when it is asked for. The text is large enough to be read on paper; it gets smaller
only when many people closed together, so that the sheet stays one page.

`render` is a pure function of the report open_shifts.build_recap_report makes: nothing is read nor computed here, so the sheet, the
screen and the roll never say two different things. It replaces the sheet of 20.12.2026 (Arial at 9 px, two columns of small blocks).
"""

from collections import Counter

from frappe import _
from frappe.utils import escape_html, flt

from pos_next.pos_next.report.neopos_register.cash_report import money

# What Chrome is asked for: an upright A4 with a margin on every side
PDF_OPTIONS = {
	"page-width": "210mm",
	"page-height": "297mm",
	"margin-top": "10mm",
	"margin-bottom": "10mm",
	"margin-left": "10mm",
	"margin-right": "10mm",
}

# The fonts of the Neoffice papers ship with the theme; a site without it falls back to the ones every server has
FONTS = "".join(
	f"@font-face{{font-family:'{family}';font-weight:{weight};src:url('/assets/neoffice_theme/fonts/webfonts/{name}') format('truetype')}}"
	for family, weight, name in (
		("Forum", 400, "Forum-Regular.ttf"),
		("Karla", 400, "Karla-Regular.ttf"),
		("Karla", 700, "Karla-Bold.ttf"),
	)
)

CSS = """
@page { size: A4; margin: 10mm }
* { box-sizing: border-box }
body { margin: 0; font: 14px/1.35 Karla, Arial, 'Liberation Sans', sans-serif; color: #141414; -webkit-print-color-adjust: exact }
h1, h2, p { margin: 0; font-weight: 400 }
h1, h2, .tile b { font-family: Forum, Georgia, 'Liberation Serif', serif; font-weight: 400 }
header { margin-bottom: 14px; padding-bottom: 10px; border-bottom: 1px solid #141414 }
header .company { font-weight: 700 }
h1 { margin-top: 2px; font-size: 32px; line-height: 1.15 }
header .sub { margin-top: 4px; font-size: 12.5px; color: #524b41 }
.tiles { display: flex; gap: 8px }
.tile { flex: 1 1 0; min-width: 0; padding: 10px; border-radius: 6px; background: #f6f3ed }
.tile i, .tile b, .tile u { display: block; font-style: normal; text-decoration: none; white-space: nowrap }
.tile i { font-size: 11px; color: #524b41 }
.tile b { margin-top: 3px; font-size: 22px }
.tile u { min-height: 14px; margin-top: 2px; font-size: 10.5px; color: #524b41 }
.tile small { display: block; font-size: 1em }
.tile b small { font-size: 16px; line-height: 1.2 }
table { width: 100%; border-collapse: collapse }
tr { break-inside: avoid }
th, td { text-align: right; vertical-align: bottom; font-variant-numeric: tabular-nums }
th { padding: 6px 4px; font-size: 11px; font-weight: 700; color: #524b41; border-bottom: 1px solid #bfb5a4 }
td { padding: 7px 4px; white-space: nowrap; border-bottom: 1px solid #ece7de }
th:first-child, td:first-child, .left { text-align: left }
td:first-child { white-space: normal }
.b td, .total td { font-weight: 700 }
.total td { border-top: 1.5px solid #141414; border-bottom: 0 }
.bad { font-weight: 700; color: #a4312a }
.people { margin-top: 16px; font-size: 13px }
.people td:first-child { min-width: 26mm }
.two { display: flex; align-items: flex-start; gap: 9mm; margin-top: 24px }
.two > div { flex: 1 1 0; min-width: 0 }
.modes th:first-child { width: 36% }
section { margin-bottom: 22px }
h2 { padding-bottom: 4px; font-size: 20px; border-bottom: 1px solid #141414 }
.sum td { font-weight: 700; border-top: 1.5px solid #141414 }
.end td { font-size: 15px; font-weight: 700; background: #f6f3ed; border-bottom: 0 }
.who td { font-weight: 700; background: #f6f3ed; break-after: avoid }
td small { font-size: 11.5px; color: #524b41 }
.who small { display: block; font-size: 11.5px; font-weight: 400; color: #524b41 }
.none td { color: #524b41 }
footer { margin-top: 6px; padding-top: 8px; font-size: 11px; text-align: center; color: #524b41; border-top: 1px solid #dcd4c7 }
.many { font-size: 12.5px }
.many .people { font-size: 12px }
.many td { padding: 3.5px 4px }
.many .two { margin-top: 16px }
.many section { margin-bottom: 14px }
.many h2 { font-size: 18px }
.many .end td { font-size: 13.5px }
.many .who small { display: inline; margin-left: 6px; font-size: 10.5px }
.snug td { padding: 2px 4px }
.snug th { padding: 4px }
.snug header { margin-bottom: 10px; padding-bottom: 8px }
.snug .people, .snug .two { margin-top: 12px }
.snug section { margin-bottom: 11px }
.snug h2 { padding-bottom: 3px; font-size: 17px }
.tight { font-size: 11.5px; line-height: 1.3 }
.tight .people { margin-top: 10px; font-size: 11.5px }
.tight td { padding: 1.5px 4px }
.tight th { padding: 3px 4px; font-size: 10.5px }
.tight h1 { font-size: 26px }
.tight header { margin-bottom: 10px; padding-bottom: 6px }
.tight .tile { padding: 5px 10px }
.tight .tile b { font-size: 19px }
.tight .two { margin-top: 12px }
.tight section { margin-bottom: 10px }
.tight h2 { padding-bottom: 2px; font-size: 16px }
.tight .end td { font-size: 12.5px }
.tickets { break-before: page; font-size: 13px }
.tickets td { padding: 5.5px 4px }
.tickets h2 + table + h2 { margin-top: 22px }
"""

# The sizes of the sheet, from the widest: what each block takes of the height, in the pixels of the CSS above, measured in Chrome on
# 22.12.2026 (`above`: the head and the tiles; `people`: a row of the table of people; `title`: a title with its margins; `who`: the line of a
# person's name; `heads`: the names of the columns). The sheet takes the first size that holds on the page.
SIZES = (
	("", {"above": 268, "people": 31, "title": 54, "heads": 28, "row": 34, "who": 50}),
	("many", {"above": 278, "people": 24, "title": 44, "heads": 28, "row": 25, "who": 25}),
	("many snug", {"above": 266, "people": 21.5, "title": 38, "heads": 24, "row": 22, "who": 22}),
	("many tight", {"above": 208, "people": 19.5, "title": 34, "heads": 20.5, "row": 19.5, "who": 19.5}),
)
# The height of an A4 without its margins, less what the estimate was short of over 192 sheets (28) and a second line of the footer (15)
ROOM = 1047 - 43


def _height(column, takes):
	return sum(takes[block] * count for block, count in column.items())


def _size_of(people, *columns, more=0):
	"""The first size whose table of people and longest column hold on the page. On two pages anyway, the text stays readable.

	`more` is what the tiles take besides, where a drawer in another currency has its own lines in them."""
	for css, takes in SIZES:
		longest = max(_height(column, takes) for column in columns)
		if takes["above"] + more + takes["people"] * (people + 1) + longest <= ROOM:
			return css
	return SIZES[1][0]


def _cell(value, css="", tag="td"):
	return f'<{tag}{f" class={css!r}" if css else ""}>{value}</{tag}>'


def _counted(value):
	"""An amount of the count; a dash while it is not counted yet (an X printed during the count)."""
	return "\u2013" if value is None else money(value)


def _difference(value):
	"""A difference of the count: red when there is one, a dash while the amount is not counted yet."""
	if value is None:
		return "\u2013"
	if not round(flt(value), 2):
		return money(0)
	return f'<span class="bad">{money(value)}</span>'


def _section(title, body):
	return f"<section><h2>{escape_html(title)}</h2>{body}</section>"


def tips_title(whole):
	"""The title of the block of the tips: to hand out, handed out, or their name alone when the closing paid a part of them."""
	paid = round(flt(whole.get("paid")), 2)
	if not paid:
		return _("Tips to hand out")
	return (
		_("Tips handed out")
		if paid == round(whole["cash"] + whole["other"], 2)
		else _("Tips", context="Closing")
	)


def _tips_of_people(tips):
	"""Who the tips are for and where the money is (22.12.2026): in the drawer, or gone to the bank with the card and Twint. When the
	closing handed a part of them out, what it paid and what is left to hand out are said beside."""
	whole = {key: sum(flt(line.get(key)) for line in tips) for key in ("cash", "other", "paid")}
	in_part = whole["paid"] and round(whole["cash"] + whole["other"] - whole["paid"], 2)
	heads = (
		_("Person"),
		_("In cash"),
		_("Card/Twint"),
		*((_("Handed out"), _("Left to hand out")) if in_part else (_("Total"),)),
	)

	def line(name, amounts, css=""):
		total = amounts["cash"] + amounts["other"]
		paid = flt(amounts.get("paid"))
		said = (amounts["cash"], amounts["other"], *((paid, total - paid) if in_part else (total,)))
		return f'<tr class="{css}">{_cell(escape_html(name))}{"".join(_cell(money(amount)) for amount in said)}</tr>'

	return _section(
		tips_title(whole),
		f'<table><thead><tr>{"".join(_cell(escape_html(head), tag="th") for head in heads)}</tr></thead><tbody>'
		+ "".join(line(entry["person"], entry) for entry in tips)
		+ (line(_("Total"), whole, "total") if len(tips) > 1 else "")
		+ "</tbody></table>",
	)


def _pairs(rows):
	"""Lines of a label and a value; `kind` is the look of the line (« sum », « end », « b »), `note` a few words after the label."""
	return (
		"<table>"
		+ "".join(
			f'<tr class="{row.get("kind") or ("b" if row.get("bold") else "")}">'
			f"{_cell(_named(row))}{_cell(row['html'] if 'html' in row else escape_html(row['value']))}</tr>"
			for row in rows
		)
		+ "</table>"
	)


def _named(row):
	note = f" <small>{escape_html(row['note'])}</small>" if row.get("note") else ""
	return escape_html(row["label"]) + note


def _head(report):
	sheet = report["sheet"]
	return (
		f'<header><div class="company">{escape_html(report["lines"][0])}</div><h1>{escape_html(sheet["title"])}</h1>'
		f'<div class="sub">{escape_html(sheet["subtitle"])}</div></header>'
	)


def _tiles(tiles):
	def lines(text):
		"""A drawer in another currency has its amount under the one of the company's money, a little smaller (23.12.2026)."""
		first, *others = escape_html(text or "").split("\n")
		return first + "".join(f"<small>{other}</small>" for other in others)

	return (
		'<div class="tiles">'
		+ "".join(
			f'<div class="tile"><i>{escape_html(tile["label"])}</i>'
			f'<b{" class=bad" if tile.get("negative") else ""}>{lines(tile["value"])}</b>'
			f'<u>{lines(tile.get("note"))}</u></div>'
			for tile in tiles
		)
		+ "</div>"
	)


def _people(table):
	"""The table of people of the screen, less the status (every row of a sheet says the same) and less the two parts of the tips, which
	have a block of their own here (22.12.2026): two columns more would make the text of the whole table smaller."""
	apart = ("status", "tips_cash", "tips_other")
	kept = [index for index, column in enumerate(table["columns"]) if column.get("key") not in apart]

	def line(row, tag="td"):
		# A cell says one line per currency, where a drawer is kept in another one (recap_table)
		return "".join(_cell(escape_html(row[index]).replace("\n", "<br>"), tag=tag) for index in kept)

	# Ten columns fit the text of the sheet; each payment method more takes a little of it
	size = f' style="font-size:{max(9.5, 130 / len(kept)):.1f}px"' if len(kept) > 10 else ""
	return (
		f'<table class="people"{size}><thead><tr>{line([column["label"] for column in table["columns"]], "th")}</tr></thead>'
		f'<tbody>{"".join(f"<tr>{line(row)}</tr>" for row in table["rows"])}<tr class="total">{line(table["total"])}</tr></tbody></table>'
	)


def _drawer(steps, currency="", symbol=""):
	"""The cash of the drawer, told as a sum that anybody can redo; one kept in another currency says its own on every line."""
	unit = f" {escape_html(symbol)}" if symbol else ""
	rows = []
	for step in steps:
		html = (
			_difference(step["amount"]) if step.get("kind") == "difference" else money(step["amount"])
		) + unit
		rows.append(
			{
				"label": f"{step['sign']} {step['label']}" if step.get("sign") else step["label"],
				"note": step.get("note"),
				"html": html,
				"kind": step["kind"] if step.get("kind") in ("sum", "end") else "",
			}
		)
	return _section(_("Cash drawer") + (f" {currency}" if currency else ""), _pairs(rows))


def _mode(line, counts):
	def said(key, write):
		"""The amount; of a drawer kept in another currency, the one in it and, smaller, its worth, which is what the total adds up."""
		own = (line.get("in_currency") or {}).get(key)
		if own is None:
			return _cell(write(line[key]))
		worth = f"<br><small>{money(line[key])}</small>" if round(own, 2) else ""
		return _cell(f"{write(own)} {escape_html(line['symbol'])}{worth}")

	cells = _cell(escape_html(line["mode"])) + said("expected", money)
	if counts:
		cells += said("counted", _counted) + said("difference", _difference)
	return f"<tr>{cells}</tr>"


def _table_of_modes(sheet, body):
	counted = _("Counted (provisional)") if sheet["provisional"] else _("Counted")
	heads = [_("Method"), _("Expected"), *([counted, _("Difference")] if sheet["counts"] else [])]
	return (
		f'<table class="modes"><thead><tr>{"".join(_cell(escape_html(head), tag="th") for head in heads)}</tr></thead>'
		f"<tbody>{body}</tbody></table>"
	)


def _total_of_the_till(sheet):
	"""The total of the payments, and under it what the guests paid online: sold by the till, never counted in it."""
	# A total is said once all that it adds up is counted
	total = {
		key: None
		if any(line[key] is None for line in sheet["payments"])
		else sum(flt(line[key]) for line in sheet["payments"])
		for key in ("expected", "counted", "difference")
	}
	cells = _cell(escape_html(_("Total"))) + _cell(money(total["expected"]))
	if sheet["counts"]:
		cells += _cell(_counted(total["counted"])) + _cell(_difference(total["difference"]))
	html = f'<tr class="total">{cells}</tr>'
	if sheet.get("paid_online"):
		empty = "<td></td>" * (2 if sheet["counts"] else 0)
		html += f'<tr>{_cell(escape_html(_("Paid online, not counted")))}{_cell(money(sheet["paid_online"]))}{empty}</tr>'
	return html


def _people_to_count(sheet):
	"""The people whose payments are told. A session with nothing in it is in the table of people already: here it would only take room."""
	return [person for person in sheet["people"] if person["modes"]] or sheet["people"]


def _payments(sheet):
	"""What was expected and counted per payment method, a person after the other; one person alone is the till, with its total."""
	counts = sheet["counts"]
	span = 4 if counts else 2
	body = ""
	for person in _people_to_count(sheet):
		note = " · ".join(
			part for part in (person["closing"], _("opened on {0}").format(person["opened"])) if part
		)
		body += (
			f'<tr class="who"><td colspan="{span}">{escape_html(person["name"])}'
			f"<small>{escape_html(note)}</small></td></tr>"
		)
		body += (
			"".join(_mode(line, counts) for line in person["modes"])
			or f'<tr class="none"><td colspan="{span}">{escape_html(_("No sale"))}</td></tr>'
		)
		if person.get("replaces"):
			body += f'<tr class="none"><td colspan="{span}">{escape_html(person["replaces"])}</td></tr>'
	if len(sheet["people"]) == 1:
		body += _total_of_the_till(sheet)
	return _section(_("Payments"), _table_of_modes(sheet, body))


def _whole_till(sheet):
	"""The payments of everyone together, beside those of each: only when several people closed."""
	if len(sheet["people"]) < 2:
		return ""
	body = "".join(_mode(line, sheet["counts"]) for line in sheet["payments"]) + _total_of_the_till(sheet)
	return _section(_("Whole till"), _table_of_modes(sheet, body))


def _lines_of_tickets(title, entries, first):
	"""A list of the operations of the closing: one line each, and their total."""
	heads = (
		(first, ""),
		(_("Date"), "left"),
		(_("Person"), "left"),
		(_("Payment"), "left"),
		(_("Amount"), ""),
	)
	rows = "".join(
		"<tr>"
		+ _cell(
			escape_html(entry["name"])
			+ (f'<br><small>{escape_html(entry["about"])}</small>' if entry.get("about") else "")
		)
		+ _cell(escape_html(entry["date"]), "left")
		+ _cell(escape_html(entry["person"]), "left")
		+ _cell(escape_html(entry["mode"]), "left")
		+ _cell(money(entry["amount"]))
		+ "</tr>"
		for entry in entries
	)
	total = money(sum(flt(entry["amount"]) for entry in entries))
	return (
		f"<h2>{escape_html(title)} ({len(entries)})</h2><table><thead><tr>"
		+ "".join(_cell(escape_html(head), css, "th") for head, css in heads)
		+ f'</tr></thead><tbody>{rows}<tr class="total"><td colspan="4">{escape_html(_("Total"))}</td>{_cell(total)}</tr></tbody></table>'
	)


def _tickets(tickets):
	"""The page of the tickets, asked for apart: the sales, then what else moved the money of the till."""
	html = _lines_of_tickets(_("Tickets"), tickets["sales"], _("Ticket"))
	if tickets["other"]:
		html += _lines_of_tickets(_("Other movements"), tickets["other"], _("Reference"))
	return f'<div class="tickets">{html}</div>'


def _columns(report):
	"""The two columns under the table of people, and the size of the text that keeps the sheet on its page.

	The taxes go under the shorter of the two."""
	sheet = report["sheet"]
	taxes = next((section for section in report["sections"] if section.get("kind") == "taxes"), None)
	tips = sheet.get("tips") or []
	people = _people_to_count(sheet)
	others = sheet.get("drawers_in_currency") or []
	# « Counted (provisional) » takes two lines at the head of its column
	heads = 1.5 if sheet.get("provisional") else 1
	till = 2 if sheet.get("paid_online") else 1

	def rows(modes):
		"""An amount in another currency has its worth under it."""
		return sum(1.6 if mode.get("in_currency") else 1 for mode in modes)

	# The notes and coins of a count take a line of their own under it (23.12.2026)
	noted = sum(0.6 * -(-len(step.get("note") or "") // 34) for step in sheet["drawer"])
	left, right = Counter(title=1, row=len(sheet["drawer"]) + noted), Counter(title=1, heads=heads)
	for other in others:
		left.update(
			title=1, row=len(other["steps"]) + sum(0.6 for step in other["steps"] if step.get("note"))
		)
	if tips:
		left.update(title=1, heads=1, row=len(tips) + (1 if len(tips) > 1 else 0))
	for person in people:
		right.update(who=1, row=max(1, rows(person["modes"])) + (2 if person.get("replaces") else 0))
	if len(sheet["people"]) > 1:
		left.update(title=1, heads=heads, row=rows(sheet["payments"]) + till)
	else:
		right.update(row=till)
	taxes_on_the_left = _height(left, SIZES[0][1]) < _height(right, SIZES[0][1])
	if taxes:
		(left if taxes_on_the_left else right).update(title=1, row=len(taxes["rows"]))
	drawn = _section(taxes["title"], _pairs(taxes["rows"])) if taxes else ""
	lines_of_people = sum(1.6 if "\n" in "".join(map(str, row)) else 1 for row in report["table"]["rows"])
	return (
		_drawer(sheet["drawer"])
		+ "".join(_drawer(other["steps"], other["currency"], other["symbol"]) for other in others)
		+ _whole_till(sheet)
		+ (_tips_of_people(tips) if tips else "")
		+ (drawn if taxes_on_the_left else ""),
		_payments(sheet) + ("" if taxes_on_the_left else drawn),
		_size_of(
			lines_of_people,
			left,
			right,
			more=33 * max(str(tile["value"]).count("\n") for tile in sheet["tiles"]),
		),
	)


def render(report):
	"""The Z sheet (or the X one, of sessions still open) as a page Chrome turns into a PDF."""
	sheet = report["sheet"]
	left, right, size = _columns(report)
	return (
		f'<!doctype html><html><head><meta charset="utf-8"><style>{FONTS}{CSS}</style></head>'
		f'<body class="{size}">'
		+ _head(report)
		+ _tiles(sheet["tiles"])
		+ _people(report["table"])
		+ f'<div class="two"><div>{left}</div><div>{right}</div></div>'
		+ (_tickets(sheet["tickets"]) if sheet.get("tickets") else "")
		+ f'<footer>{" · ".join(escape_html(line) for line in report["footer"])}</footer></body></html>'
	)
