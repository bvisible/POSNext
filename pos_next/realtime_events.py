# Copyright (c) 2024, POS Next and contributors
# For license information, please see license.txt

"""
Real-time event handlers for POS Next.
Emits Socket.IO events when stock-affecting transactions occur.
"""

import frappe
from frappe import _

# //// Neoffice — in_process_item_reads: the scope emit_stock_update_event reads the stock in.
from pos_next.api.items import get_stock_quantities, in_process_item_reads


# //// Neoffice — added (no upstream equivalent). An event with no user goes to room `all`, every desk account
# //// of the site: the name, mobile and e-mail of each customer changed, and the customer and total of each
# //// POS sale, reached accounts that read neither (maintenance#2296). The till is the only reader of these
# //// events, and a till runs under an open shift: each account with one is told in its own room, which needs
# //// nothing of the page.
def _tell_the_tills(event, message):
	users = frappe.get_all(
		"POS Opening Shift", filters={"status": "Open", "docstatus": 1}, pluck="user", distinct=True
	)
	for user in users:
		frappe.publish_realtime(event=event, message=message, user=user, after_commit=True)


def emit_stock_update_event(doc, method=None):
	"""
	Emit real-time stock update event when Sales Invoice is submitted.

	This event notifies all connected POS terminals about stock changes,
	allowing them to update their cached item quantities in real-time.

	Args:
		doc: Sales Invoice document
		method: Hook method name (on_submit, on_cancel, etc.)
	"""
	if not doc.update_stock:
		return

	# Skip if not a POS invoice (check if field exists first)
	if hasattr(doc, "is_pos") and not doc.is_pos:
		return

	try:
		# Collect unique item codes per warehouse to avoid redundant queries
		item_codes_by_warehouse = {}
		for item in doc.items:
			item_code = getattr(item, "item_code", None)
			warehouse = getattr(item, "warehouse", None)

			# Skip rows that don't affect stock
			if not item_code or not warehouse:
				continue

			if hasattr(item, "is_stock_item") and item.is_stock_item is not None:
				if not int(item.is_stock_item):
					continue
			elif hasattr(item, "stock_qty") and not frappe.utils.flt(item.stock_qty):
				continue

			item_codes_by_warehouse.setdefault(warehouse, set()).add(item_code)

		if not item_codes_by_warehouse:
			return

		# Build stock updates with current quantities
		stock_updates = []
		warehouses = set()
		for warehouse, codes in item_codes_by_warehouse.items():
			warehouses.add(warehouse)
			# Use shared stock utility to keep logic consistent with API responses
			# //// Neoffice — inside the item endpoints' in-process scope (items._till_only): this hook runs
			# //// as whoever submitted or cancelled the invoice, a till user or not.
			with in_process_item_reads():
				warehouse_updates = get_stock_quantities(list(codes), warehouse)

			# Ensure events always have numeric qty fields, even if API returns None
			for update in warehouse_updates:
				actual_qty = frappe.utils.flt(update.get("actual_qty"))
				update["actual_qty"] = actual_qty
				update["stock_qty"] = actual_qty if update.get("stock_qty") is None else update["stock_qty"]
				update["warehouse"] = update.get("warehouse") or warehouse

			stock_updates.extend(warehouse_updates)

		if not stock_updates:
			return

		# Prepare event data
		event_data = {
			"invoice_name": doc.name,
			"warehouses": list(warehouses),
			"stock_updates": stock_updates,
			"timestamp": frappe.utils.now(),
			"event_type": "cancel" if method == "on_cancel" else "submit",
		}

		# Emit event to all connected clients
		# Event name: pos_stock_update
		# Clients can subscribe to this event and filter by warehouse
		# //// Neoffice — to the tills, not to every desk account (see _tell_the_tills); only after a
		# //// successful commit
		_tell_the_tills("pos_stock_update", event_data)

	except Exception as e:
		# Log error but don't fail the transaction
		frappe.log_error(
			title=_("Real-time Stock Update Event Error"),
			message=f"Failed to emit stock update event for {doc.name}: {e!s}",
		)


def emit_invoice_created_event(doc, method=None):
	"""
	Emit real-time event when invoice is created.

	This can be used to notify other terminals about new sales,
	update dashboards, or trigger other real-time UI updates.

	Args:
		doc: Sales Invoice document
		method: Hook method name
	"""
	if not doc.is_pos:
		return

	try:
		event_data = {
			"invoice_name": doc.name,
			"grand_total": doc.grand_total,
			"customer": doc.customer,
			"pos_profile": doc.pos_profile,
			"timestamp": frappe.utils.now(),
		}

		# //// Neoffice — to the tills, not to every desk account (see _tell_the_tills)
		_tell_the_tills("pos_invoice_created", event_data)

	except Exception as e:
		frappe.log_error(
			title=_("Real-time Invoice Created Event Error"),
			message=f"Failed to emit invoice created event for {doc.name}: {e!s}",
		)


def emit_pos_profile_updated_event(doc, method=None):
	"""
	Emit real-time event when POS Profile is updated.

	This event notifies all connected POS terminals about configuration changes,
	particularly item group filters, allowing them to clear their cache and reload
	items automatically without manual intervention.

	Args:
		doc: POS Profile document
		method: Hook method name (on_update, validate, etc.)
	"""
	try:
		# Check if item_groups have changed by comparing with the original doc
		if doc.has_value_changed("item_groups"):
			# Extract current item groups
			current_item_groups = [{"item_group": ig.item_group} for ig in doc.get("item_groups", [])]

			# Prepare event data
			event_data = {
				"pos_profile": doc.name,
				"item_groups": current_item_groups,
				"timestamp": frappe.utils.now(),
				"change_type": "item_groups_updated",
			}

			# Emit event to all connected clients
			# Event name: pos_profile_updated
			# Clients can subscribe to this event and invalidate their cache
			frappe.publish_realtime(
				event="pos_profile_updated",
				message=event_data,
				user=None,  # Broadcast to all users
				after_commit=True,  # Only emit after successful DB commit
			)

			frappe.logger().info(f"Emitted pos_profile_updated event for {doc.name} - item groups changed")

	except Exception as e:
		# Log error but don't fail the transaction
		frappe.log_error(
			title=_("Real-time POS Profile Update Event Error"),
			message=f"Failed to emit POS profile update event for {doc.name}: {e!s}",
		)


def emit_customer_event(doc, method=None):
	"""
	Emit real-time customer update event.

	This event notifies all connected POS terminals about customer changes,
	allowing them to update their local cache immediately.

	Args:
		doc: Customer document
		method: Hook method name (after_insert, on_update, on_trash)
	"""
	try:
		action = "update"
		if method == "after_insert":
			action = "create"
		elif method == "on_trash":
			action = "delete"

		event_data = {
			"name": doc.name,
			"customer_name": doc.customer_name,
			"mobile_no": doc.mobile_no or "",
			"email_id": doc.email_id or "",
			"disabled": doc.disabled,
			"custom_email_verified": doc.get("custom_email_verified") or 0,
			"custom_verified_email": doc.get("custom_verified_email") or "",
			"custom_email_verified_on": str(doc.get("custom_email_verified_on") or ""),
			# //// Neoffice — the group and the territory go with it: a till without the network reads them to keep a reserved discount to its customers (24.12.2026)
			"customer_group": doc.get("customer_group"),
			"territory": doc.get("territory"),
			"action": action,
			"timestamp": frappe.utils.now(),
		}

		# //// Neoffice — to the tills, not to every desk account (see _tell_the_tills); only after a
		# //// successful commit
		_tell_the_tills("pos_customer_changed", event_data)

	except Exception as e:
		frappe.log_error(
			title=_("Real-time Customer Update Event Error"),
			message=f"Failed to emit customer update event for {doc.name}: {e!s}",
		)


# //// merge all restaurant enhancements - station groups, realtime cards, s… — 34ee11a


# //// Neoffice — restaurant mode: the Restaurant Card is ours (the opening hours and the other settings are a
# //// Restaurant's now, pushed by the function below). A menu is made at the desk but read by every till and by the
# //// public menu page, so it is pushed instead of waited for on the next reload (34ee11a8, 2026-03-25 "merge all
# //// restaurant enhancements — station groups, realtime cards, shift closing").
def emit_card_updated_event(doc, method=None, *renamed):
	"""Emit realtime event when a Restaurant Card is saved/updated."""
	# //// Neoffice — `renamed`: what Frappe adds for a record given another name (its old name, the new one, whether two were merged): 25.12.2026
	try:
		frappe.publish_realtime(
			"pos_card_updated",
			{"card": doc.name, "is_active": getattr(doc, "is_active", 0)},
			after_commit=True,
		)
	except Exception:
		pass


# //// Neoffice — added (no upstream equivalent): a dish changed is a card changed, for a till that shows it (asked on 23.12.2026).
def emit_dish_updated_event(doc, method=None):
	"""Tell the tills to read their cards again when an article one of them shows is saved (its colour, picture, name, badges)."""
	try:
		if frappe.db.exists("Restaurant Card Item", {"item": doc.name}):
			frappe.publish_realtime("pos_card_updated", {"item": doc.name}, after_commit=True)
	except Exception:
		pass


# //// Neoffice — added (no upstream equivalent): an opening-hours change pushed like a card change.
def emit_restaurant_settings_updated_event(doc, method=None):
	"""Emit realtime event when a Restaurant is saved (its settings, opening hours included)."""
	try:
		frappe.publish_realtime(
			"pos_restaurant_settings_updated",
			{},
			after_commit=True,
		)
	except Exception:
		pass
