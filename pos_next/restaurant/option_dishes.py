# //// Neoffice — added file (no upstream equivalent).
"""The dishes the window of the options lists, each with its group of articles (asked on 25.12.2026: « on voit pas très bien à quel groupe d'articles on attribue ces options »).

What a restaurant sells is on its cards: the window lists that, not the whole catalogue of the shop beside it. A dish an option group is given to is listed whatever became of it, off the
card or off sale: its option could not be taken off otherwise."""

import frappe

MOST_WITHOUT_A_CARD = 600


def dishes(given_in, for_sale):
	"""`[{name, item_name, item_group}]`, each article once: those of the cards in the order of the card, then the others an option group is given to, by name.

	`given_in`: the doctype of the rows that give an option group to an article; `for_sale`: the filters of the articles for sale, which stand in for the cards where there is none."""
	on_cards = _on_the_cards()
	given = set(frappe.get_all(given_in, pluck="item", order_by="idx asc"))
	read = _read(on_cards or _for_sale(for_sale))
	shown = [article for article in read if not article.disabled or article.name in given]
	missing = _read(given - {article.name for article in shown})
	return [
		{"name": article.name, "item_name": article.item_name, "item_group": article.item_group}
		for article in [*shown, *sorted(missing, key=lambda article: (article.item_name or "", article.name))]
	]


def _on_the_cards():
	"""The articles of every card, in the order they stand there: the cards in service first, the one that is always shown after the others, as at the till."""
	cards = frappe.get_all("Restaurant Card", pluck="name", order_by="is_active desc, is_permanent asc, creation asc")
	place = {card: at for at, card in enumerate(cards)}
	rows = frappe.get_all(
		"Restaurant Card Item", filters={"parenttype": "Restaurant Card", "item_type": "Item"}, fields=["parent", "item"], order_by="parent asc, idx asc"
	)
	rows.sort(key=lambda row: place.get(row.parent, len(place)))
	return list(dict.fromkeys(row.item for row in rows if row.item))


def _for_sale(filters):
	return frappe.get_all("Item", filters=filters, pluck="name", order_by="item_group asc, item_name asc", limit_page_length=MOST_WITHOUT_A_CARD)


def _read(codes):
	"""The articles of these codes, in the same order."""
	codes = list(codes)
	if not codes:
		return []
	rows = frappe.get_all("Item", filters={"name": ["in", codes]}, fields=["name", "item_name", "item_group", "disabled"], order_by="name asc", limit_page_length=0)
	by_code = {row.name: row for row in rows}
	return [by_code[code] for code in codes if code in by_code]
