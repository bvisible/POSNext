# //// Neoffice — added file (no upstream equivalent). The QR code of a restaurant's public menu, drawn on the server
# //// for what is printed from the desk and from the menu designer: the sheet to stand on the tables (printed from the
# //// card's form) and the code at the foot of the printed card. The till's own sheet (POS/src/utils/menuQrSheet.js)
# //// draws the same address in the browser; both hold what the guest's phone opens, `/pos/menu/<restaurant>`.
"""The QR code of a restaurant's public menu, as an image for a page that is turned into a PDF.

The code is drawn from the matrix `pyqrcode` computes (the library Frappe's own two-factor set-up uses, so every site
has it) as one SVG path, with a view box: it scales to any size and prints sharp. It is handed over as a `data:` address,
since the PDF engine reads no local file and fetches nothing it does not have to.

Only a restaurant that publishes its menu has a code to print: a code that opens a page saying « This menu is not
available » is worse than none. `printable()` is that gate, the one the public menu itself uses.
"""

import base64
from urllib.parse import quote

import frappe
from frappe import _
from markupsafe import escape

# What the code is drawn in: the design system's ink on white, and the white margin a scanner needs around it
INK = "#141414"
PAPER = "#ffffff"
QUIET_ZONE_MODULES = 2


def menu_path(restaurant: str) -> str:
	"""The path of a restaurant's public menu in the app (the router's base is /pos)."""
	return f"/pos/menu/{quote(restaurant, safe='')}"


def menu_url(restaurant: str) -> str:
	"""The address a restaurant's QR code holds: its public menu on this site."""
	return f"{frappe.utils.get_url()}{menu_path(restaurant)}"


def qr_svg(url: str) -> str:
	"""The QR code of an address as an SVG: one path of the dark modules, in a view box measured in modules.

	The drawing carries a square size of its own (ten units a module): the PDF engine (an old WebKit) stretches an SVG image that
	has none to the shape of its box, and a code stretched is a code nobody can scan. The page's CSS gives the size it is printed at.
	"""
	import pyqrcode

	matrix = pyqrcode.create(url, error="M").code
	size = len(matrix) + 2 * QUIET_ZONE_MODULES
	runs = []
	for y, row in enumerate(matrix):
		x = 0
		while x < len(row):
			if not row[x]:
				x += 1
				continue
			start = x
			while x < len(row) and row[x]:
				x += 1
			runs.append(f"M{start + QUIET_ZONE_MODULES} {y + QUIET_ZONE_MODULES}h{x - start}v1h-{x - start}z")
	return (
		f'<svg xmlns="http://www.w3.org/2000/svg" width="{size * 10}" height="{size * 10}" viewBox="0 0 {size} {size}" shape-rendering="crispEdges">'
		f'<rect width="{size}" height="{size}" fill="{PAPER}"/>'
		f'<path fill="{INK}" d="{"".join(runs)}"/></svg>'
	)


def qr_image(url: str) -> str:
	"""The QR code of an address as a `data:` address an `<img>` takes."""
	return "data:image/svg+xml;base64," + base64.b64encode(qr_svg(url).encode()).decode("ascii")


def printable(restaurant: str | None) -> dict | None:
	"""`{url, image}` for a restaurant that publishes its menu, else None: no code is printed to a menu that is off."""
	from pos_next.api import public_menu

	published = public_menu._published(restaurant)
	if not published:
		return None
	url = menu_url(published.name)
	return {"url": url, "image": qr_image(url)}


def why_it_cannot_be_printed(card_name: str, restaurant: str) -> str | None:
	"""The sentence that tells a person why the sheet of a card's QR cannot be printed yet, or None when it can.

	The code opens the restaurant's guest menu, so it is printed from the card that is that menu: from another card it
	would send the guests to a page that is not the one the person is looking at.
	"""
	from pos_next.api import public_menu

	published = public_menu._published(restaurant)
	if not published:
		return _(
			"The public menu of {0} is off. Tick « Public menu (QR) » in the restaurant's settings, then print the QR again."
		).format(restaurant)
	if not published.guest_menu:
		return _(
			"{0} has no guest menu yet. Choose this card as « Guest Menu » in the restaurant's settings, then print the QR again."
		).format(restaurant)
	if published.guest_menu != card_name:
		return _(
			"This card is not the guest menu of {0}: the QR opens {1}. Choose this card as « Guest Menu » in the restaurant's settings, then print the QR again."
		).format(restaurant, published.guest_menu)
	if not public_menu._published_card(published):
		return _("This card is not published: it must be active and within its dates for guests to see it.")
	return None


# A white page in a plain face: the engine fetches no web font, and the printer leaves the margins of a page unpainted,
# so a tinted one would show as a frame. Blocks and `text-align`, not flex: the PDF engine's WebKit is an old one.
SHEET_STYLE = """
	@page { size: A4 portrait; margin: 0; }
	* { box-sizing: border-box; }
	html, body { margin: 0; padding: 0; background: #ffffff; color: #171717; }
	body { font-family: Helvetica, Arial, sans-serif; text-align: center; }
	.sheet { padding-top: 14mm; }
	.sheet-logo { display: block; margin: 0 auto 9mm; max-width: 90mm; max-height: 32mm; }
	.sheet-name { margin: 0 0 9mm; font-size: 34pt; font-weight: 700; line-height: 1.15; }
	.sheet-qr { display: block; width: 130mm; height: 130mm; margin: 0 auto 9mm; }
	.sheet-caption { margin: 0 0 9mm; font-size: 26pt; font-weight: 700; line-height: 1.2; }
	.sheet-url { margin: 0; font-family: Courier, monospace; font-size: 10pt; line-height: 1.4; color: #7c7c7c; }
"""


def sheet_html(restaurant_name: str, logo_url: str, url: str, image: str) -> str:
	"""The page to stand on the tables: the restaurant's logo (or its name), the code, « Scan to see the menu », the address.

	Every text is escaped; the code is drawn from the address alone. The logo stands in place of the name where there is
	one, in its own proportions (an address the caller has checked as a public file).
	"""
	name = escape(restaurant_name)
	head = (
		f'<img class="sheet-logo" src="{escape(logo_url)}" alt="{name}">'
		if logo_url
		else f'<h1 class="sheet-name">{name}</h1>'
	)
	return (
		'<!DOCTYPE html><html><head><meta charset="utf-8">'
		f"<title>{name}</title><style>{SHEET_STYLE}</style></head><body>"
		f'<div class="sheet">{head}<img class="sheet-qr" src="{escape(image)}" alt="">'
		f'<p class="sheet-caption">{escape(_("Scan to see the menu"))}</p>'
		f'<p class="sheet-url">{escape(url)}</p></div></body></html>'
	)
