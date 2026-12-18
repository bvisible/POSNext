# //// Neoffice — added file (no upstream equivalent). Upstream POSNext prints no menu: the printed carte is ours.
# //// It arranges the groups of a card on the sheets of paper the restaurant prints (asked 18.12.2026: the PDF flowed
# //// the groups one after the other, a page broke wherever the engine decided, and the restaurant had no say in what
# //// stands on which sheet). One sheet is one printed page: the groups it holds, in how many columns.
"""The groups of a printed card, arranged on sheets.

A *sheet* is a printed page: a list of group labels and a number of columns. The restaurant sets them in the menu
designer (`design.sheets`); a card with no arrangement gets the groups packed in the card's own order, a sheet filled
before the next one starts. The page is told by *height in millimetres*, estimated: the PDF engine lays the real page
out, and an estimate is enough to say « this sheet is nearly full » or « this one will not fit ».

The columns are filled by this module (a table cell per column, the engine lays out no CSS columns well), a group
that does not fit the end of a column goes on to the next one, and it keeps its title with its first dish.
"""

PAPER_MM = {"A4 Portrait": (210, 297), "A4 Landscape": (297, 210), "A3": (297, 420)}
# The margins when a design gives none; they are padding inside each sheet, in the same millimetres as the dishes
MARGIN_MM = 20
# The PDF engine lays a page out at about 80 % of its CSS size, so a page holds 1.25 times its height in CSS millimetres
# (the template gives a sheet that height, less 3 mm: templates/menu/base.html `page_h`)
ENGINE_SCALE = 1.25
ENGINE_SLACK_MM = 3
FONT_SCALE_RANGE = (60, 200)
LINE_SPACING_RANGE = (30, 150)
# The space a theme leaves under each dish (its margin plus its padding, in the template's CSS millimetres): the part
# of a dish's height that the line spacing scales. `templates/menu/base.html` holds the same pairs, split in the two.
ITEM_GAP_MM = {"elegant": 6, "modern": 9, "bistrot": 5, "ardoise": 5.5}
# The head of the card (logo, restaurant, card name) stands over the first sheet
HEADER_MM = 62
# A group's title, and a dish, by theme (a theme is airier or tighter); a description or the options add a line
# Measured on a printed card (18.12.2026, elegant theme): a dish takes 11.9 mm and a group title with its space 25.4 mm,
# in the template's CSS millimetres; the other themes are the same sizes scaled by their own looseness
# The other three themes were measured the same way on a printed card of 30 dishes (18.12.2026, the dish pitch and the
# distance from a group's title to its first dish read off the PDF): modern 14.6 mm and 13.2, bistrot 10.6 and 11.9,
# ardoise 12.2 and 17.1; a title also carries the space above it (about 8 mm)
TITLE_MM = {"elegant": 25, "modern": 21, "bistrot": 20, "ardoise": 25}
ITEM_MM = {"elegant": 12, "modern": 14.5, "bistrot": 10.5, "ardoise": 12.2}
# The small title that opens each sheet after the first (its line and the space under it)
RUNNING_TITLE_MM = 16
# What the foot takes under the last sheet: the QR code with its caption, and the footer text (also repeated, smaller, on
# the other sheets)
FOOT_QR_MM = 48
FOOT_TEXT_MM = 12
DESCRIPTION_MM = 5
OPTIONS_MM = 4
BADGES_MM = 4
IMAGE_MM = 14
MAX_SHEETS = 30
MAX_LABEL = 140


def is_described(item) -> bool:
	"""Whether a dish prints a description line: one that only repeats its name says nothing."""
	description = (item.get("description") or "").strip().lower()
	return bool(description) and description != (item.get("item_name") or "").strip().lower()


def head_height_mm(design, position) -> float:
	"""What the head of a sheet takes: the card's head over the first, the small title over the others; none when the design has no head."""
	if design.get("show_header") in (0, False, "0"):
		return 0.0
	return float(HEADER_MM if position == 0 else RUNNING_TITLE_MM)


def foot_height_mm(design, last) -> float:
	"""What the foot of the card takes at the bottom of a sheet: all of it under the last, the footer text under the others."""
	text = FOOT_TEXT_MM if design.get("footer_text") else 0
	# //// Neoffice — a QR code meant for the top corner goes to the foot when the card has no head to carry it
	at_foot = design.get("qr_position", "foot") == "foot" or not design.get("show_header", 1)
	if last and design.get("show_menu_qr") and at_foot:
		return float(FOOT_QR_MM + text)
	return float(text)


def usable_height_mm(design) -> float:
	"""The height of a page between its margins."""
	_width, height = PAPER_MM.get(design.get("paper_format"), PAPER_MM["A4 Portrait"])
	if design.get("paper_format") == "Custom":
		height = design.get("custom_height_mm") or 297
	top = design.get("margin_top") or MARGIN_MM
	bottom = design.get("margin_bottom") or MARGIN_MM
	return float(height * ENGINE_SCALE - ENGINE_SLACK_MM - top - bottom)


def font_factor(design) -> float:
	"""How much taller the text prints than at its normal size (`design.font_scale`, a percentage)."""
	low, high = FONT_SCALE_RANGE
	try:
		scale = int(design.get("font_scale") or 100)
	except (TypeError, ValueError):
		scale = 100
	return min(max(scale, low), high) / 100


def line_factor(design) -> float:
	"""How much of the theme's own space between two dishes is kept (`design.line_spacing`, a percentage)."""
	low, high = LINE_SPACING_RANGE
	try:
		spacing = int(design.get("line_spacing") or 100)
	except (TypeError, ValueError):
		spacing = 100
	return min(max(spacing, low), high) / 100


def item_height_mm(item, design) -> float:
	theme = design.get("style_theme")
	gap = ITEM_GAP_MM.get(theme, 6)
	height = ITEM_MM.get(theme, 9) - gap + gap * line_factor(design)
	if design.get("show_descriptions") and is_described(item):
		height += DESCRIPTION_MM
	if design.get("show_options") and item.get("product_options"):
		height += OPTIONS_MM
	if design.get("show_allergens") and item.get("badges"):
		height += BADGES_MM
	if design.get("show_images") and item.get("image"):
		height += IMAGE_MM
	return float(height) * font_factor(design)


def title_height_mm(design) -> float:
	return float(TITLE_MM.get(design.get("style_theme"), 14)) * font_factor(design)


def group_height_mm(category, design) -> float:
	"""The height of a group printed whole."""
	items = category.get("menu_items") or []
	return title_height_mm(design) + sum(item_height_mm(item, design) for item in items)


def is_priced(item) -> bool:
	"""Whether a dish has something to print where its price goes: a price, or a price text (« market price »).

	A dish with neither is a generic article (a till button for « Wine », « Kitchen »): it is sold, never listed.
	"""
	return bool((item.get("price") or 0) > 0 or (item.get("price_text") or "").strip())


def printable_categories(categories) -> list:
	"""The groups of a card as they are printed: the generic dishes left out, and a group they leave empty goes too."""
	kept = []
	for category in categories or []:
		items = [item for item in category.get("menu_items") or [] if is_priced(item)]
		if items or not category.get("menu_items"):
			kept.append({**category, "menu_items": items})
	return kept


def clean_hidden(hidden) -> list:
	"""The labels of the groups the restaurant leaves off the printed card."""
	if not isinstance(hidden, list):
		return []
	return list(dict.fromkeys(label[:MAX_LABEL] for label in hidden[:200] if isinstance(label, str) and label))


def clean_spec(sheets, default_columns=1) -> list:
	"""The sheets a caller sends, kept to what they may hold: texts, and columns from 1 to 3. Anything else is dropped."""
	if not isinstance(sheets, list):
		return []
	clean = []
	for sheet in sheets[:MAX_SHEETS]:
		if not isinstance(sheet, dict):
			continue
		groups = sheet.get("groups")
		groups = [g[:MAX_LABEL] for g in groups if isinstance(g, str) and g] if isinstance(groups, list) else []
		try:
			columns = int(sheet.get("columns") or default_columns)
		except (TypeError, ValueError):
			columns = default_columns
		clean.append({"groups": groups, "columns": min(max(columns, 1), 3)})
	return clean


def _blocks(category, design):
	"""A group cut into blocks a column may end between: the title goes with the first dish, then one block a dish."""
	items = category.get("menu_items") or []
	title = title_height_mm(design)
	if not items:
		return [{"title": True, "items": [], "height": title}]
	blocks = [{"title": True, "items": [items[0]], "height": title + item_height_mm(items[0], design)}]
	blocks.extend({"title": False, "items": [item], "height": item_height_mm(item, design)} for item in items[1:])
	return blocks


SPLIT_PENALTY_MM = 20.0  # what cutting a group between two columns costs, against a column that is longer than the other
ORPHAN_PENALTY_MM = 30.0  # and cutting it so that one side keeps fewer than three dishes


def _cut_points(blocks, columns):
	"""Where each column after the first begins, chosen so the columns are about as tall and groups are cut as little as possible."""
	count = len(blocks)
	if columns <= 1 or count <= 1:
		return []
	columns = min(columns, count)
	# For each block, where its group begins and ends (block indexes), to price a cut inside it
	first, last = [0] * count, [0] * count
	begin = 0
	for i, block in enumerate(blocks):
		if i and blocks[i - 1]["category"] is not block["category"]:
			begin = i
		first[i] = begin
	end = count - 1
	for i in range(count - 1, -1, -1):
		if i < count - 1 and blocks[i + 1]["category"] is not blocks[i]["category"]:
			end = i
		last[i] = end
	prefix = [0.0]
	for block in blocks:
		prefix.append(prefix[-1] + block["height"])

	def cost(cuts):
		bounds = [0, *cuts, count]
		tallest = max(prefix[bounds[j + 1]] - prefix[bounds[j]] for j in range(len(bounds) - 1))
		penalty = 0.0
		for j, cut in enumerate(cuts, start=1):
			if blocks[cut - 1]["category"] is blocks[cut]["category"]:
				penalty += SPLIT_PENALTY_MM
				before = cut - max(first[cut], bounds[j - 1])
				after = min(last[cut] + 1, bounds[j + 1]) - cut
				if min(before, after) < 3:
					penalty += ORPHAN_PENALTY_MM
		return tallest + penalty

	if columns == 2:
		return [min(range(1, count), key=lambda cut: cost([cut]))]
	best, best_cost = None, None
	for one in range(1, count - 1):
		for two in range(one + 1, count):
			c = cost([one, two])
			if best_cost is None or c < best_cost:
				best, best_cost = [one, two], c
	return best


def _flow(units, columns, design):
	"""The blocks of a sheet's groups, divided into its columns where the columns come out level and groups stay whole.

	Returns the columns, each a list of parts (a group, or the rest of one: its title only where it begins), and the
	height of each column.
	"""
	blocks = []
	for category in units:
		for block in _blocks(category, design):
			blocks.append({**block, "category": category})
	cuts = _cut_points(blocks, columns)
	columns_parts, heights = [[] for _ in range(columns)], [0.0] * columns
	at = 0
	for i, block in enumerate(blocks):
		if at < len(cuts) and i == cuts[at]:
			at += 1
		parts = columns_parts[at]
		if parts and parts[-1]["category"] is block["category"]:
			if block["items"]:
				parts[-1]["items"].append(block["items"][0])
		else:
			parts.append(
				{
					"category": block["category"],
					"label": block["category"].get("label"),
					"parent": block["category"].get("parent"),
					"title": block["title"],
					"items": list(block["items"]),
				}
			)
		heights[at] += block["height"]
	return columns_parts, heights


def _auto(categories, design):
	"""No arrangement saved: the groups packed in the card's order, a sheet filled before the next one starts."""
	columns = min(max(int(design.get("columns") or 1), 1), 3)
	limit = usable_height_mm(design)
	sheets, current, used = [], [], 0.0
	for category in categories:
		height = group_height_mm(category, design)
		room = columns * limit - head_height_mm(design, len(sheets))
		# A sheet is not packed to the brim: columns are cut between dishes, and the engine adds a little to each
		if current and used + height > room * 0.9:
			sheets.append({"groups": [c["label"] for c in current], "columns": columns})
			current, used = [], 0.0
		current.append(category)
		used += height
	if current:
		sheets.append({"groups": [c["label"] for c in current], "columns": columns})
	return sheets


def arrange(categories, design) -> list:
	"""The sheets of a card, each with its groups, its columns of parts, how full it is and whether it overflows.

	`design.sheets` is the restaurant's arrangement: a group it does not name (added to the card since) is put on the
	last sheet, a group it names that the card no longer has is dropped, and a sheet left empty is dropped.
	"""
	hidden = set(clean_hidden(design.get("hidden_groups")))
	categories = [c for c in printable_categories(categories) if c.get("label") not in hidden]
	by_label = {}
	for category in categories:
		by_label.setdefault(category.get("label"), []).append(category)
	spec = clean_spec(design.get("sheets"), int(design.get("columns") or 1))
	saved = bool(spec)
	if not spec:
		spec = _auto(categories, design)
	seen, kept = set(), []
	for sheet in spec:
		labels = []
		for label in sheet["groups"]:
			if label in by_label and label not in seen:
				labels.append(label)
				seen.add(label)
		if labels:
			kept.append({"groups": labels, "columns": sheet["columns"]})
	loose = [c["label"] for c in categories if c.get("label") not in seen]
	loose = list(dict.fromkeys(loose))
	if loose:
		if kept:
			kept[-1]["groups"].extend(loose)
		else:
			kept.append({"groups": loose, "columns": min(max(int(design.get("columns") or 1), 1), 3)})
	if not kept:
		# //// Neoffice — a card with nothing to list (only generic articles, or every group hidden) still prints its head,
		# //// the menus of the day, the QR code and the footer on one empty sheet: they stood on the sheets, and went with them
		kept.append({"groups": [], "columns": 1})

	limit = usable_height_mm(design)
	sheets = []
	for position, sheet in enumerate(kept):
		units = [c for label in sheet["groups"] for c in by_label[label]]
		columns_parts, heights = _flow(units, sheet["columns"], design)
		room = limit - head_height_mm(design, position) - foot_height_mm(design, position == len(kept) - 1)
		total = sum(heights)
		sheets.append(
			{
				"position": position + 1,
				"groups": sheet["groups"],
				"columns": sheet["columns"],
				"columns_parts": columns_parts,
				"height_mm": round(total),
				"fill": round(100 * total / (sheet["columns"] * room)) if room > 0 else 100,
				"overflow": max(heights or [0]) > room,
				"saved": saved,
			}
		)
	return sheets


def summary(sheets, categories, design) -> dict:
	"""What the designer shows: each sheet's groups (with their height) and how full it is, and the groups there are."""
	heights = {}
	categories = printable_categories(categories)
	for category in categories:
		heights[category.get("label")] = heights.get(category.get("label"), 0) + group_height_mm(category, design)
	parents = {c.get("label"): c.get("parent") for c in categories}
	hidden = clean_hidden(design.get("hidden_groups"))
	return {
		"saved": bool(sheets and sheets[0].get("saved")),
		"page_mm": usable_height_mm(design),
		"hidden": [label for label in hidden if label in heights],
		"groups": [
			{"label": label, "parent": parents.get(label), "height_mm": round(height)}
			for label, height in heights.items()
		],
		"sheets": [
			{
				"position": sheet["position"],
				"columns": sheet["columns"],
				"fill": sheet["fill"],
				"overflow": sheet["overflow"],
				"groups": sheet["groups"],
			}
			for sheet in sheets
		],
	}
