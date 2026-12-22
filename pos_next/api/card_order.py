# //// Neoffice — added file (no upstream equivalent). API wrappers for ordering from the card (NeoResto, 22.12.2026).
import frappe

from pos_next.restaurant import card_order, permissions


@frappe.whitelist()
def get_card_order_overview(card):
	"""The articles of a card with how each one orders (see card_order.overview)."""
	permissions.require(card_order.CARD, "read", card)
	return card_order.overview(card)


@frappe.whitelist()
def get_card_order_plan(rows):
	"""The lines the shopping list would get, and nothing written (see card_order.plan)."""
	permissions.require(card_order.LIST, "write")
	return card_order.plan(rows)


@frappe.whitelist(methods=["POST"])
def add_card_order_to_shopping_list(rows, list_name=None):
	"""Work the lines out again and put them on the shopping list in progress (see card_order.add)."""
	permissions.require(card_order.LIST, "write")
	return card_order.add(rows, list_name)


@frappe.whitelist(methods=["POST"])
def set_supply_pack(item, supplier, pack_name, content, price=None):
	"""Say once where an article of the card is bought (see card_order.set_supply)."""
	permissions.require("Item", "write", item)
	return card_order.set_supply(item, supplier, pack_name, content, price)
