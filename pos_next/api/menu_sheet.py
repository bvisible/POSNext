# //// Neoffice — added file (no upstream equivalent). What the menu screens (the desk's menu and the till's menu editor) ask of the server about
# //// the recipe behind each dish and the shopping list of a menu (NeoResto, 22.12.2026). The rules, and the rights they ask, are
# //// pos_next/restaurant/menu_sheet.py. Where the site does not run NeoResto every call refuses.
"""The menu sheet's calls."""

import frappe

from pos_next.restaurant import menu_sheet


@frappe.whitelist()
def get_menu_overview(menu):
	"""A menu as a card: services, dishes with their recipe, what a cover costs, the recipes written, the allergens."""
	return menu_sheet.overview(menu)


@frappe.whitelist()
def get_dish_sheet(dish):
	"""A dish and the recipe behind it, with the badges they share."""
	return menu_sheet.dish_sheet(dish)


@frappe.whitelist()
def get_library_fits(dish):
	"""The fiches of the free library that fit a dish's name."""
	return menu_sheet.library_fits(dish)


@frappe.whitelist(methods=["POST"])
def save_dish_recipe(dish, recipe, badges=None, spice_level=None):
	"""Write the recipe of a dish (and, when sent, its badges and spice level); link them."""
	return menu_sheet.save_dish_recipe(dish, recipe, badges, spice_level)


@frappe.whitelist(methods=["POST"])
def take_over_badges(dish, badges):
	"""Put on the dish the badges its recipe names and the person ticked."""
	return menu_sheet.take_over_badges(dish, badges)


@frappe.whitelist(methods=["POST"])
def adopt_fiche(dish, fiche):
	"""Give a dish the recipe of a fiche of the free library."""
	return menu_sheet.adopt_fiche(dish, fiche)


@frappe.whitelist(methods=["POST"])
def sell_recipe(recipe, item_group, price=None, restaurant=None):
	"""Make a dish to sell out of a recipe, or link the dish of that name that exists."""
	return menu_sheet.sell_recipe(recipe, item_group, price, restaurant)


@frappe.whitelist()
def get_menu_shopping(menu, covers, portions=None):
	"""What a menu needs for so many guests, and nothing written."""
	return menu_sheet.shopping_plan(menu, covers, portions)


@frappe.whitelist(methods=["POST"])
def add_menu_to_shopping_list(menu, covers, portions=None, list_name=None):
	"""Put what a menu needs on the shopping list in progress (or the one named)."""
	return menu_sheet.add_to_shopping_list(menu, covers, portions, list_name)


@frappe.whitelist()
def get_article_suggestions(text):
	"""The articles bought that an ingredient typed could be (nothing is applied)."""
	return menu_sheet.article_suggestions(text)
