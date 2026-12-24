# //// Neoffice — added file (no upstream equivalent). The gift cards already sold lose the code in their name (24.12.2026).
"""The gift cards made before `pos_next.gift_card_names` hold their whole code in their name, and in the title of their Pricing
Rule. Each one is renamed. Frappe takes the new name to every link field, and to nothing else: the two fields that hold a card as
plain text follow here, in the same commit as the rename. The till reads its own before the link, so a sale left with the old name
would no longer take its amount off the card, nor give it back.

It moves no balance, and the card is found by the code typed as before. Each card is whole at its commit: a patch cut short and run
again goes on with the cards that are left, and one more run finds nothing to do.
"""

import json

import frappe
from frappe.model.rename_doc import get_link_fields, rename_doc
from frappe.utils import cstr

from pos_next.api.gift_cards import is_gift_card
from pos_next.gift_card_names import get_code_end, get_name_without_code, replace_code

# A card as plain text: its name or the code typed at the till, its name in a cart of the shop
TEXT_FIELDS = (("Sales Invoice", "posa_coupon_code"), ("Quotation", "temp_coupon_code"))


def execute():
	rename_cards()


def rename_cards(filters=None):
	fields = ["name", "coupon_code", "coupon_type", "pricing_rule"]
	if frappe.db.has_column("Coupon Code", "pos_next_gift_card"):
		fields.append("pos_next_gift_card")
	cards = [
		row for row in frappe.get_all("Coupon Code", filters=filters, fields=fields) if is_gift_card(row)
	]
	if not cards:
		return
	# Frappe 15 follows a link field whose column is gone, and would stop the migration there. It keeps this very list for the renames.
	links = get_link_fields("Coupon Code")
	links[:] = [
		field for field in links if field["issingle"] or has_field(field["parent"], field["fieldname"])
	]

	clean_history(cards, links)
	for card in cards:
		rename_card(card)
		frappe.db.commit()  # nosemgrep: frappe-manual-commit -- one card at a time: no till waits for all of them
	frappe.enqueue(
		"frappe.utils.global_search.rebuild_for_doctype", doctype="Coupon Code", enqueue_after_commit=True
	)


def has_field(doctype, field):
	return frappe.db.table_exists(doctype) and frappe.db.has_column(doctype, field)


def rename_card(card):
	title = card.pricing_rule and frappe.db.get_value("Pricing Rule", card.pricing_rule, "title")
	title = get_name_without_code(title, card.coupon_code)
	if title:
		frappe.db.set_value("Pricing Rule", card.pricing_rule, "title", title, update_modified=False)

	new = get_name_without_code(card.name, card.coupon_code)
	if new:
		rename_doc(
			"Coupon Code",
			card.name,
			new,
			force=True,
			ignore_permissions=True,
			show_alert=False,
			rebuild_search=False,
		)
		# The rename leaves a note on the card that says its old name
		note = {"reference_doctype": "Coupon Code", "reference_name": new, "comment_type": "Edit"}
		frappe.db.delete("Comment", {**note, "content": ["like", f"%{card.coupon_code}%"]})

	said = [card.name]
	if card.coupon_code and not frappe.db.exists("Coupon Code", card.coupon_code):
		said.append(card.coupon_code)
	for doctype, field in TEXT_FIELDS:
		if has_field(doctype, field):
			frappe.db.set_value(
				doctype, {field: ["in", said]}, field, new or card.name, update_modified=False
			)


def clean_history(cards, links):
	"""The history of a document says each card it had, one taken off since included. Only what a card field held is rewritten: a
	short code can also be an amount or a number."""
	neutral = {}
	for card in cards:
		for text in (card.name, card.coupon_code):
			end = replace_code(text, card.coupon_code, get_code_end(cstr(card.coupon_code)))
			if end:
				neutral[text.upper()] = end
	card_fields = {field["fieldname"] for field in links} | {field for _doctype, field in TEXT_FIELDS}
	doctypes = {field["parent"] for field in links} | {doctype for doctype, _field in TEXT_FIELDS}
	for row in frappe.get_all(
		"Version",
		filters={"ref_doctype": ["in", sorted(doctypes)]},
		# As a changed field is written: a line added or removed says every field it has, and a till keeps thousands of those
		or_filters=[["data", "like", f'%["{field}",%'] for field in sorted(card_fields)],
		fields=["name", "data"],
	):
		data = json.loads(row.data)
		found = False
		for change in data.get("changed") or []:
			if change[0] in card_fields:
				now = [neutral.get(cstr(value).upper(), value) for value in change[1:]]
				found, change[1:] = found or now != change[1:], now
		if found:
			data = frappe.as_json(data, indent=None, separators=(",", ":"))
			frappe.db.set_value("Version", row.name, "data", data, update_modified=False)
