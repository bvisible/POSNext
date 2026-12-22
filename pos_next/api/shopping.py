# //// Neoffice — added file (no upstream equivalent). What the Achats screens of NeoResto ask of the server about the shopping
# //// list (purchases, lot B). The rules, and the rights they ask, are pos_next/restaurant/shopping.py.
"""The shopping list's calls."""

import json

import frappe

from pos_next.restaurant import (
	dishes,
	shopping,
	spoken_changes,
	spoken_list,
	supplier_order,
	supply_catalogue,
)


def _gate():
	supply_catalogue.require_purchases()


@frappe.whitelist()
def new_list(company=None, cost_center=None, list_date=None):
	_gate()
	return shopping.new_list(company, cost_center, list_date)


@frappe.whitelist()
def get_list(list_name):
	"""The list as the screen shows it: one block per supplier, with its lines, and the estimate."""
	_gate()
	return shopping.grouped(list_name)


@frappe.whitelist()
def add_article_line(list_name, item, qty=1, supplier=None, uom=None):
	_gate()
	return shopping.add_article_line(list_name, item, qty, supplier or None, uom or None)


@frappe.whitelist()
def add_article_lines(list_name, lines):
	"""The articles ticked in the picker, with their quantities: a JSON list of {item, qty, supplier, uom}."""
	_gate()
	return shopping.add_article_lines(list_name, json.loads(lines) if isinstance(lines, str) else lines)


@frappe.whitelist()
def propose_list_from_words(items):
	"""What Nora understood of what the owner said, and nothing written: a JSON list of {text, qty, unit}.

	Answers, for each thing said, the article it understood and its packaging, or the articles it could be, or nothing known
	(which would go on as a free line). Nora reads it back to the owner before `add_proposed_lines`."""
	_gate()
	return spoken_list.propose(json.loads(items) if isinstance(items, str) else items)


@frappe.whitelist()
def add_proposed_lines(lines, list_name=None):
	"""Write what the owner confirmed, as `propose_list_from_words` answered it (its `line` of each thing, a JSON list), to the
	list in progress or to `list_name`; the list is made when there is none."""
	_gate()
	return spoken_list.add(json.loads(lines) if isinstance(lines, str) else lines, list_name or None)


@frappe.whitelist()
def read_list_in_progress():
	"""The list in progress, line by line, as Nora reads it to the owner (nothing is written)."""
	_gate()
	return spoken_changes.read()


@frappe.whitelist()
def propose_changes_from_words(changes):
	"""What Nora understood of the changes the owner said, and nothing written: a JSON list of {action, text, qty, state, every}.

	Answers, for each change, the line of the list it names, or the several lines it could be, or none. Nora reads it back to the
	owner before `apply_changes`."""
	_gate()
	return spoken_changes.propose(json.loads(changes) if isinstance(changes, str) else changes)


@frappe.whitelist()
def apply_changes(edits, list_name=None):
	"""Carry out what the owner confirmed, as `propose_changes_from_words` answered it (its `edits`, a JSON list), to the list in
	progress or to `list_name`: all of it, or none."""
	_gate()
	return spoken_changes.apply(json.loads(edits) if isinstance(edits, str) else edits, list_name or None)


@frappe.whitelist()
def add_free_line(list_name, text, qty=1, unit_text=None, supplier=None):
	_gate()
	return shopping.add_free_line(list_name, text, qty, unit_text, supplier or None)


@frappe.whitelist()
def change_supplier(list_name, row_name, supplier=None):
	_gate()
	shopping.change_supplier(list_name, row_name, supplier or None)


@frappe.whitelist()
def set_state(list_name, row_name, state, taken_qty=None, paid_rate=None):
	_gate()
	shopping.set_state(list_name, row_name, state, taken_qty, paid_rate)


@frappe.whitelist()
def set_quantity(list_name, row_name, qty):
	_gate()
	shopping.set_quantity(list_name, row_name, qty)


@frappe.whitelist()
def remove_line(list_name, row_name):
	_gate()
	shopping.remove_line(list_name, row_name)


@frappe.whitelist()
def get_dish_ingredients(dish):
	"""What a dish needs, from the articles the restaurant buys."""
	_gate()
	return dishes.dish_ingredients(dish)


@frappe.whitelist()
def set_dish_ingredients(dish, ingredients):
	"""Replace what a dish needs: `[{"item": ..., "qty_per_portion": ... or None}, ...]`."""
	_gate()
	if isinstance(ingredients, str):
		ingredients = json.loads(ingredients or "[]")
	dishes.set_dish_ingredients(dish, ingredients)


@frappe.whitelist()
def add_dish(list_name, dish, portions=1):
	"""Put the ingredients of a dish on the list; answers, for each, what was put and how it was worked out."""
	_gate()
	return dishes.add_dish_to_list(list_name, dish, portions)


@frappe.whitelist()
def round_answer(list_name, item, answer):
	"""One answer of the stores round: `order` or `enough`."""
	_gate()
	return shopping.round_answer(list_name, item, answer)


@frappe.whitelist()
def get_supplier_order(list_name, supplier, delivery_date=None):
	"""What the list still has to order from a supplier, and the text of the order (see supplier_order.sheet)."""
	_gate()
	return supplier_order.sheet(list_name, supplier, delivery_date or None)


@frappe.whitelist(methods=["POST"])
def make_supplier_order(list_name, supplier, delivery_date, mode, email=None):
	"""Make the draft Purchase Order of a supplier from the list (see supplier_order.make)."""
	_gate()
	return supplier_order.make(list_name, supplier, delivery_date, mode, email)


@frappe.whitelist(methods=["POST"])
def mark_supplier_ordered(list_name, supplier):
	"""The order was placed outside of the ERP: its lines say so (see supplier_order.mark_ordered)."""
	_gate()
	return supplier_order.mark_ordered(list_name, supplier)
