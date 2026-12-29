# -*- coding: utf-8 -*-
# //// Neoffice — added file (no upstream equivalent). Gift cards built on ERPNext's native
# //// Coupon Code + Pricing Rule instead of upstream's own `POS Coupon` doctype, so the till
# //// and the ERP describe one object: a card sold at the POS is visible, reportable and usable
# //// from the desk. Covers creation from the selling invoice, balance tracking, splitting when
# //// the card is worth more than the sale, usage counting, and balance restoration on a return
# //// / credit note (ce505902 2026-01-12, then 6bd16a1b 2026-01-13 "remove POS Coupon
# //// dependency, use ERPNext Coupon Code directly", then 5ce2d88d, a49beaf9, 3be1f124,
# //// 56c00619, 7520d103, 56877dce, afef70fe, 7a6fc6d3, 3ad004aa, da050055).
# Copyright (c) 2025, BrainWise and contributors
# For license information, please see license.txt

"""
Gift Card API for POS Next

Handles:
- Gift card creation from Invoice (when selling gift card items)
- Gift card validation and application
- Gift card splitting (when amount > invoice total)
- Direct ERPNext Coupon Code integration (no POS Coupon)
"""

import frappe
from frappe import _
from frappe.utils import flt, fmt_money, nowdate, add_months, getdate

from pos_next import coupon_uses  # //// Neoffice — see the file (29.12.2026)
from pos_next.db_errors import reraise_if_lock_error

import random
import string


# ==========================================
# Gift Card Code Generation
# ==========================================

def generate_gift_card_code():
	"""
	Generate unique gift card code in format GC-XXXX-XXXX

	Returns:
		str: Unique gift card code
	"""
	def segment():
		return ''.join(random.choices(string.ascii_uppercase + string.digits, k=4))

	max_attempts = 100
	for _ in range(max_attempts):
		code = f"GC-{segment()}-{segment()}"

		# Check uniqueness in ERPNext Coupon Code only
		if not frappe.db.exists("Coupon Code", {"coupon_code": code}):
			return code

	# Fallback: use hash-based code
	return f"GC-{frappe.generate_hash()[:8].upper()}"


# ==========================================
# Gift Card Settings
# ==========================================

def get_gift_card_settings(pos_profile):
	"""
	Get gift card settings for a POS Profile.

	Args:
		pos_profile: Name of the POS Profile

	Returns:
		dict: Gift card settings or None if not enabled
	"""
	if not pos_profile:
		return None

	# Get POS Settings for this profile
	pos_settings = frappe.db.get_value(
		"POS Settings",
		{"pos_profile": pos_profile, "enabled": 1},
		[
			"enable_gift_cards",
			"gift_card_item",
			"enable_gift_card_splitting",
			"gift_card_validity_months",
			"gift_card_notification",
		],
		as_dict=True
	)

	if not pos_settings or not pos_settings.get("enable_gift_cards"):
		return None

	return pos_settings


def is_gift_card_item(item_code, pos_profile):
	"""
	Check if an item is the designated gift card item.

	Args:
		item_code: Item code to check
		pos_profile: POS Profile name

	Returns:
		bool: True if item is the gift card item
	"""
	settings = get_gift_card_settings(pos_profile)
	if not settings:
		return False

	return settings.get("gift_card_item") == item_code


# ==========================================
# Gift Card Creation (Direct to ERPNext Coupon Code)
# ==========================================

# //// Neoffice — a document hook (hooks.py doc_events of Sales Invoice and POS Invoice), run in-process
# //// as whoever submits or cancels the invoice: not a web endpoint, so not whitelisted.
def create_gift_card_from_invoice(doc, method=None):
	"""
	Create gift card(s) when a gift card item is sold.
	Called after POS Invoice or Sales Invoice submission.
	Creates ERPNext Coupon Code directly (no POS Coupon).

	Args:
		doc: Invoice document or invoice name
		method: Hook method name (optional)

	Returns:
		dict: Created gift card details or None
	"""
	if not doc:
		return None

	if isinstance(doc, str):
		# Try Sales Invoice first, then POS Invoice
		if frappe.db.exists("Sales Invoice", doc):
			invoice = frappe.get_doc("Sales Invoice", doc)
		else:
			invoice = frappe.get_doc("POS Invoice", doc)
	else:
		invoice = doc

	# Check if invoice is submitted
	if invoice.docstatus != 1:
		return None

	# Get POS profile
	pos_profile = getattr(invoice, 'pos_profile', None)
	if not pos_profile and invoice.doctype == "Sales Invoice":
		pos_profile = frappe.db.get_value(
			"POS Opening Entry",
			{"name": invoice.get("posa_pos_opening_shift")},
			"pos_profile"
		) if invoice.get("posa_pos_opening_shift") else None

	# Get gift card settings
	settings = get_gift_card_settings(pos_profile)
	if not settings:
		return None

	gift_card_item = settings.get("gift_card_item")
	if not gift_card_item:
		return None

	created_gift_cards = []

	# Find gift card items in the invoice
	for item in invoice.items:
		if item.item_code != gift_card_item:
			continue

		# Create gift card for each quantity
		qty = int(item.qty)
		for i in range(qty):
			gift_card = _create_gift_card(
				amount=flt(item.rate),
				customer=invoice.customer,
				company=invoice.company,
				source_invoice=invoice.name,
				settings=settings
			)
			if gift_card:
				created_gift_cards.append(gift_card)

	# Send notifications if configured
	if created_gift_cards and settings.get("gift_card_notification"):
		for gc in created_gift_cards:
			_send_gift_card_notification(gc, settings.get("gift_card_notification"))

	return {
		"success": True,
		"gift_cards": created_gift_cards
	} if created_gift_cards else None


def _create_gift_card(amount, customer, company, source_invoice, settings):
	"""
	Create a gift card directly as ERPNext Coupon Code + Pricing Rule.

	Args:
		amount: Gift card value
		customer: Customer name (can be None for anonymous)
		company: Company name
		source_invoice: Source Invoice name
		settings: Gift card settings dict

	Returns:
		dict: Created gift card info
	"""
	from pos_next import gift_card_vat

	try:
		code = generate_gift_card_code()
		validity_months = settings.get("gift_card_validity_months") or 12

		# Calculate validity dates
		valid_from = nowdate()
		valid_upto = None
		if validity_months > 0:
			valid_upto = add_months(valid_from, validity_months)

		# Create Pricing Rule first
		pricing_rule = _create_pricing_rule_for_gift_card(
			amount=flt(amount),
			coupon_code=code,
			company=company,
			valid_from=valid_from,
			valid_upto=valid_upto
		)

		if not pricing_rule:
			frappe.log_error(
				"Gift Card Creation Failed",
				f"Failed to create pricing rule for gift card {code}"
			)
			return None

		# //// Neoffice — how the sale of the card was taxed (pos_next.gift_card_vat, 16.11.2026)
		origin, sale_account = gift_card_vat.the_sale_of_a_card(
			source_invoice, settings.get("gift_card_item"), amount
		)

		# Create ERPNext Coupon Code directly
		coupon = frappe.get_doc({
			"doctype": "Coupon Code",
			"coupon_name": f"Gift Card {code}",
			"coupon_type": "Promotional",
			"coupon_code": code,
			"pricing_rule": pricing_rule,
			"valid_from": valid_from,
			"valid_upto": valid_upto,
			"maximum_use": 0,  # Unlimited uses until balance is exhausted
			"used": 0,
			# Custom fields for POS Next
			"pos_next_gift_card": 1,
			"gift_card_amount": flt(amount),
			"original_gift_card_amount": flt(amount),
			"source_invoice": source_invoice,
			# //// Neoffice — where the card comes from, read on the line of its sale (pos_next.gift_card_vat, 16.11.2026): taxed when it was sold, or sold by an item at 0 %
			# //// (then with the account that sale credited). A card made without a sale takes the field's default (offered). Every origin is spent as a discount at the till.
			"pos_next_origin": origin,
			"pos_next_sale_account": sale_account,
		})
		coupon.insert(ignore_permissions=True)

		return {
			"name": coupon.name,
			"coupon_code": code,
			"amount": flt(amount),
			"valid_from": valid_from,
			"valid_upto": valid_upto,
			"customer": customer
		}

	except Exception as e:
		# //// Neoffice — a lock error (deadlock, wait timeout) is never swallowed here: InnoDB has rolled the whole sale back (see db_errors.py).
		reraise_if_lock_error(e)
		frappe.log_error(
			"Gift Card Creation Failed",
			f"Failed to create gift card for invoice {source_invoice}: {str(e)}"
		)
		return None


def _create_pricing_rule_for_gift_card(amount, coupon_code, company, valid_from=None, valid_upto=None):
	"""
	Create Pricing Rule for gift card discount.

	Args:
		amount: Discount amount
		coupon_code: Coupon code string
		company: Company name
		valid_from: Start date
		valid_upto: End date

	Returns:
		str: Name of created Pricing Rule or None
	"""
	try:
		pricing_rule_data = {
			"doctype": "Pricing Rule",
			# //// Neoffice — the amount, as the rules of the shop say it: the title said the whole code to whoever reads the rules (24.12.2026)
			"title": f"Gift Card {flt(amount):.2f}",
			"apply_on": "Transaction",
			"price_or_product_discount": "Price",
			"rate_or_discount": "Discount Amount",
			"discount_amount": flt(amount),
			"selling": 1,
			"buying": 0,
			"applicable_for": "",
			"company": company,
			"currency": frappe.get_cached_value("Company", company, "default_currency"),
			"valid_from": valid_from or nowdate(),
			"coupon_code_based": 1,
			"priority": "1"
		}

		# Only set valid_upto and is_cumulative if we have an end date
		# ERPNext requires valid_upto when is_cumulative=1
		if valid_upto:
			pricing_rule_data["valid_upto"] = valid_upto
			pricing_rule_data["is_cumulative"] = 1

		pricing_rule = frappe.get_doc(pricing_rule_data)
		pricing_rule.insert(ignore_permissions=True)

		return pricing_rule.name

	except Exception as e:
		frappe.log_error(
			"Pricing Rule Creation Failed",
			f"Failed to create pricing rule for gift card {coupon_code}: {str(e)}"
		)
		return None


def _send_gift_card_notification(gift_card_info, notification_name):
	"""
	Send notification for a created gift card.

	Args:
		gift_card_info: Dict with gift card details
		notification_name: Name of the Notification template
	"""
	try:
		if not frappe.db.exists("Notification", notification_name):
			return

		coupon = frappe.get_doc("Coupon Code", gift_card_info.get("name"))

		from frappe.email.doctype.notification.notification import evaluate_alert
		notification = frappe.get_doc("Notification", notification_name)
		evaluate_alert(coupon, notification.event, notification.name)

	except Exception as e:
		frappe.log_error(
			"Gift Card Notification Failed",
			f"Failed to send notification for gift card {gift_card_info.get('coupon_code')}: {str(e)}"
		)


# ==========================================
# Manual Gift Card Creation (for ERPNext UI button)
# ==========================================

@frappe.whitelist()
def create_gift_card_manual(amount, company, customer=None, validity_months=12):
	"""
	Create a gift card manually (from ERPNext Coupon Code list button).

	Args:
		amount: Gift card value
		company: Company name
		customer: Optional customer assignment
		validity_months: Validity period in months

	Returns:
		dict: Created gift card info
	"""
	# //// Neoffice — it creates a spendable gift card of the amount given. It is the Coupon Code list
	# //// button's, so it needs the right to create a Coupon Code, which that button's users hold.
	frappe.has_permission("Coupon Code", "create", throw=True)
	try:
		code = generate_gift_card_code()

		valid_from = nowdate()
		valid_upto = None
		if int(validity_months) > 0:
			valid_upto = add_months(valid_from, int(validity_months))

		# Create Pricing Rule
		pricing_rule = _create_pricing_rule_for_gift_card(
			amount=flt(amount),
			coupon_code=code,
			company=company,
			valid_from=valid_from,
			valid_upto=valid_upto
		)

		if not pricing_rule:
			return {"success": False, "message": _("Failed to create pricing rule")}

		# Create Coupon Code
		coupon = frappe.get_doc({
			"doctype": "Coupon Code",
			"coupon_name": f"Gift Card {code}",
			"coupon_type": "Promotional",
			"coupon_code": code,
			"pricing_rule": pricing_rule,
			"valid_from": valid_from,
			"valid_upto": valid_upto,
			"maximum_use": 0,
			"used": 0,
			"pos_next_gift_card": 1,
			"gift_card_amount": flt(amount),
			"original_gift_card_amount": flt(amount),
			"customer": customer
		})
		coupon.insert(ignore_permissions=True)

		return {
			"success": True,
			"name": coupon.name,
			"coupon_code": code,
			"amount": flt(amount),
			# //// Neoffice — the dialog of the Coupon Code list reads `formatted_amount` (« Valeur : … », « un solde de … »): the call answered no such key and the manager read « Valeur : undefined »
			"formatted_amount": fmt_money(flt(amount), currency=frappe.get_cached_value("Company", company, "default_currency")),
			"valid_from": valid_from,
			"valid_upto": valid_upto
		}

	except Exception as e:
		frappe.log_error("Manual Gift Card Creation Failed", str(e))
		return {"success": False, "message": str(e)}


# ==========================================
# Gift Card Application
# ==========================================


# //// Neoffice - added. TWO families of gift card coexist on the same site and
# //// neither recognised the other. The POS issues coupon_type="Promotional" plus
# //// our custom flag pos_next_gift_card; the webshop issues the ERPNext-native
# //// coupon_type="Gift Card" with no flag. Every gate below tested the flag alone,
# //// so a card bought online and spent at the till was ACCEPTED and its balance was
# //// NEVER decremented - a permanent discount - and the return path never gave it
# //// back either. Measured on a retail instance: 126 such cards still carrying
# //// CHF 8 909.80, against 14 of the POS family (2026-09-22).
def is_gift_card(coupon):
	"""True for a gift card of either family - the POS one or the webshop one."""
	if not coupon:
		return False
	get = coupon.get if hasattr(coupon, "get") else (lambda k, d=None: getattr(coupon, k, d))
	return bool(get("pos_next_gift_card")) or get("coupon_type") == "Gift Card"


@frappe.whitelist()
def apply_gift_card(coupon_code, invoice_total, customer=None, company=None):
	"""
	Apply a gift card to an invoice.

	Args:
		coupon_code: Gift card code
		invoice_total: Total invoice amount
		customer: Optional customer for validation
		company: Company for validation

	Returns:
		dict: Discount amount and gift card info
	"""
	# //// Neoffice — its caller is the till (useGiftCard), so only the till's users pass
	# //// (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	coupon_code = (coupon_code or "").strip().upper()

	if not coupon_code:
		return {"success": False, "message": _("Please enter a gift card code")}

	# Get the Coupon Code from ERPNext
	coupon = frappe.db.get_value(
		"Coupon Code",
		{"coupon_code": coupon_code},
		[
			"name", "coupon_code", "coupon_type", "pricing_rule",
			"valid_from", "valid_upto", "maximum_use", "used",
			"pos_next_gift_card", "gift_card_amount", "original_gift_card_amount"
		],
		as_dict=True
	)

	if not coupon:
		return {"success": False, "message": _("Gift card not found")}

	# Check if it's a POS Next gift card
	# //// Neoffice - both gift card families, not just the POS one (see is_gift_card).
	if not is_gift_card(coupon):
		return {"success": False, "message": _("This is not a gift card")}

	# Check validity dates
	today = getdate(nowdate())
	if coupon.valid_from and getdate(coupon.valid_from) > today:
		return {"success": False, "message": _("Gift card is not yet valid")}
	if coupon.valid_upto and getdate(coupon.valid_upto) < today:
		return {"success": False, "message": _("Gift card has expired")}

	# Get available balance
	available_balance = flt(coupon.gift_card_amount)

	if available_balance <= 0:
		return {"success": False, "message": _("Gift card has no remaining balance")}

	# Calculate discount (minimum of balance and invoice total)
	discount_amount = min(available_balance, flt(invoice_total))

	# Check if splitting will be needed
	will_split = available_balance > flt(invoice_total)
	remaining_balance = available_balance - discount_amount if will_split else 0

	return {
		"success": True,
		"coupon_code": coupon.coupon_code,
		"coupon_name": coupon.name,
		"discount_amount": discount_amount,
		"available_balance": available_balance,
		"will_split": will_split,
		"remaining_balance": remaining_balance,
		"valid_upto": coupon.valid_upto
	}


@frappe.whitelist()
def get_gift_cards_with_balance(customer=None, company=None):
	"""
	Get all POS Next gift cards with available balance.

	Args:
		customer: Optional customer filter
		company: Company filter

	Returns:
		list: Gift cards with balance > 0
	"""
	# //// Neoffice — every gift card code with its balance, across every till: a till manager only
	# //// (cash_entry.require_till_manager). Nothing in the app calls it.
	from pos_next.api.cash_entry import require_till_manager

	require_till_manager()
	filters = {
		"coupon_type": "Promotional",
		"pos_next_gift_card": 1
	}

	# Get all POS Next gift cards
	gift_cards = frappe.get_all(
		"Coupon Code",
		filters=filters,
		fields=[
			"name", "coupon_code", "coupon_name",
			"gift_card_amount", "original_gift_card_amount",
			"valid_from", "valid_upto", "used", "maximum_use",
			"source_invoice"
		],
		order_by="creation desc"
	)

	# Filter by balance and validity
	today = getdate(nowdate())
	result = []

	for gc in gift_cards:
		# Check validity dates
		if gc.valid_from and getdate(gc.valid_from) > today:
			continue
		if gc.valid_upto and getdate(gc.valid_upto) < today:
			continue

		# Check balance
		balance = flt(gc.gift_card_amount)
		if balance <= 0:
			continue

		gc["balance"] = balance
		result.append(gc)

	return result


# ==========================================
# Gift Card Lookup Helper
# ==========================================

# //// Neoffice — `for_update`: the spending of a card reads its balance under the row's lock
# //// (process_gift_card_on_submit).
def _get_gift_card_coupon(coupon_ref, fields, for_update=False):
	"""
	Look up a Coupon Code document by either its document name or its coupon_code field value.

	The `coupon_code` column on Sales Invoice stores the Coupon Code *document name*
	(e.g. "Gift Card GC-MV2S-Y1G9"), while the `coupon_code` *field* on the Coupon
	Code doctype holds the short code (e.g. "GC-MV2S-Y1G9").  Both cases must be
	handled transparently.

	Args:
		coupon_ref: Document name OR coupon_code field value (case-insensitive).
		fields: List of fields to return.

	Returns:
		dict or None
	"""
	if not coupon_ref:
		return None

	# 1. Try by document name first (handles "Gift Card GC-…" style names).
	coupon = frappe.db.get_value("Coupon Code", coupon_ref, fields, as_dict=True, for_update=for_update)
	if coupon:
		return coupon

	# 2. Fall back to filtering by the coupon_code field value.
	coupon = frappe.db.get_value(
		"Coupon Code",
		{"coupon_code": coupon_ref},
		fields,
		for_update=for_update,
		as_dict=True
	)
	return coupon


# ==========================================
# Gift Card Processing on Invoice Submit
# ==========================================

# //// Neoffice — a document hook (hooks.py doc_events of Sales Invoice and POS Invoice), run in-process
# //// as whoever submits or cancels the invoice: not a web endpoint, so not whitelisted.
def process_gift_card_on_submit(doc, method=None):
	"""
	Process gift card after invoice submission.
	Updates the ERPNext Coupon Code balance.
	Handles splitting if gift card amount > invoice total.
	Also handles returns (Credit Notes) to restore gift card balance.

	Args:
		doc: Invoice document or invoice name
		method: Hook method name (optional)
	"""
	if not doc:
		return

	if isinstance(doc, str):
		if frappe.db.exists("Sales Invoice", doc):
			invoice = frappe.get_doc("Sales Invoice", doc)
		else:
			invoice = frappe.get_doc("POS Invoice", doc)
	else:
		invoice = doc

	# Handle returns (Credit Notes) - restore gift card balance
	if getattr(invoice, 'is_return', 0) and getattr(invoice, 'return_against', None):
		# //// Neoffice — a credit note that takes back the sale of a card takes the card back too (maintenance#2725)
		_take_back_the_cards_of_a_return(invoice)
		_process_gift_card_return(invoice)
		return

	# Get coupon code from invoice
	coupon_code = getattr(invoice, 'posa_coupon_code', None) or getattr(invoice, 'coupon_code', None)

	if not coupon_code:
		return

	coupon_code = coupon_code.strip()

	# Get the Coupon Code from ERPNext.
	# invoice.coupon_code stores the document *name* (e.g. "Gift Card GC-MV2S-Y1G9"),
	# so we must look up by name first, then fall back to the coupon_code field value.
	# //// Neoffice — under the row's lock: two tills read the same balance and each wrote its own result, the
	# //// second over the first, so a card paid more than it held (maintenance#2296).
	coupon = _get_gift_card_coupon(
		coupon_code,
		["name", "coupon_type", "pos_next_gift_card", "gift_card_amount", "pricing_rule"],
		for_update=True,
	)

	if not coupon:
		return

	# Only process POS Next gift cards
	# //// Neoffice - both gift card families, not just the POS one (see is_gift_card).
	if not is_gift_card(coupon):
		return

	# Get gift card settings for splitting option
	pos_profile = getattr(invoice, 'pos_profile', None)
	if not pos_profile and invoice.doctype == "Sales Invoice":
		pos_profile = frappe.db.get_value(
			"POS Opening Entry",
			{"name": invoice.get("posa_pos_opening_shift")},
			"pos_profile"
		) if invoice.get("posa_pos_opening_shift") else None

	settings = get_gift_card_settings(pos_profile)
	enable_splitting = settings.get("enable_gift_card_splitting") if settings else True

	# Calculate amounts
	gift_card_balance = flt(coupon.gift_card_amount)

	# Use posa_gift_card_amount_used if available (persisted field that ERPNext doesn't clear), else discount_amount
	# //// Neoffice — and never more than what came off the sale (neoffice-maintenance#4340, 29.12.2026): an offer on the whole ticket had taken the place of the card in the total, and the
	# //// till still said 40.00 of a sale 10.00 cheaper. A sale nothing came off takes nothing, where the whole card went « as a last resort ».
	taken_off = abs(flt(getattr(invoice, "discount_amount", 0)))
	used_amount = flt(getattr(invoice, 'posa_gift_card_amount_used', 0))
	if used_amount > taken_off + 0.005:
		used_amount = taken_off
		invoice.db_set("posa_gift_card_amount_used", used_amount, update_modified=False)
	used_amount = used_amount or taken_off
	if used_amount <= 0:
		return

	# //// Neoffice — a sale spends what the card holds. The till priced the discount when the card was read,
	# //// and another till may have spent it since: the invoice kept its whole discount and the card went to
	# //// zero (maintenance#2296). The sale is refused and the cashier takes the card off. A sale made
	# //// offline has already happened, its money taken: it goes through, and the card ends empty.
	# //// What the card lacked is said (pos_next/coupon_uses.py, 29.12.2026).
	if flt(getattr(invoice, "posa_gift_card_amount_used", 0)) > gift_card_balance + 0.01:
		if not getattr(getattr(invoice, "flags", None), "pos_offline_sync", False):
			frappe.throw(_("This gift card no longer holds {0}.").format(used_amount))
		coupon_uses.say_what_the_card_lacked(invoice, gift_card_balance, used_amount)
		invoice.db_set("posa_gift_card_amount_used", max(gift_card_balance, 0), update_modified=False)

	if gift_card_balance <= 0:
		return

	# Process based on splitting
	if gift_card_balance > used_amount and enable_splitting:
		# Partial usage - update balance
		remaining_amount = gift_card_balance - used_amount
		_update_gift_card_balance(coupon.name, remaining_amount, coupon.pricing_rule)
	else:
		# Full usage - mark as exhausted
		_update_gift_card_balance(coupon.name, 0, coupon.pricing_rule)


# //// Neoffice — added section (maintenance#3239). The balance of a card is the card's own row. It used to be fetched
# //// from the card's Pricing Rule at every save (`fetch_from = pricing_rule.discount_amount`) and written back into that
# //// rule at every spend, return and cancel. The cards the shop sells share ONE rule per amount, so a card spent
# //// rewrote the balance of all its sisters at their next save: refused (« no longer holds »), lowered without a word,
# //// or raised above what a spent card held. The fetch is gone (patches/gift_cards/the_balance_of_a_gift_card_is_its_own);
# //// the rule is written only when the card is the one card that names it, as the cards of the till are (one rule each).
def _owns_its_rule(card_name, pricing_rule):
	"""True when no other Coupon Code names this Pricing Rule."""
	if not pricing_rule:
		return False
	return not frappe.db.exists("Coupon Code", {"pricing_rule": pricing_rule, "name": ["!=", card_name]})


def _the_rule_follows_the_balance(card_name, pricing_rule, balance):
	"""Say the balance on the rule of a card that is its only user; leave a rule that sisters share as it is."""
	if _owns_its_rule(card_name, pricing_rule):
		frappe.db.set_value("Pricing Rule", pricing_rule, "discount_amount", flt(balance))


# //// Neoffice — a document hook (hooks.py doc_events of Coupon Code), run in-process as whoever creates the card:
# //// not a web endpoint, so not whitelisted. `fetch_from` used to give a card made without a balance the amount of its
# //// rule (a card typed at the desk). It does that once now, at the birth of the card, and never again.
def give_a_new_card_its_balance(doc, method=None):
	"""A gift card made without a balance holds the amount of its Pricing Rule; a balance given is kept as it is."""
	if not is_gift_card(doc) or flt(doc.get("gift_card_amount")) > 0 or not doc.get("pricing_rule"):
		return
	doc.gift_card_amount = flt(frappe.db.get_value("Pricing Rule", doc.pricing_rule, "discount_amount"))


def _update_gift_card_balance(coupon_name, new_balance, pricing_rule=None):
	"""
	Update gift card balance in Coupon Code and Pricing Rule.

	Args:
		coupon_name: Coupon Code name
		new_balance: New balance amount
		pricing_rule: Associated Pricing Rule name
	"""
	try:
		# Get current used count and increment it
		# //// Neoffice — under the row's lock, as the balance is read (maintenance#2296)
		current_used = frappe.db.get_value("Coupon Code", coupon_name, "used", for_update=True) or 0

		# Update Coupon Code
		frappe.db.set_value(
			"Coupon Code",
			coupon_name,
			{
				"gift_card_amount": flt(new_balance),
				"used": current_used + 1
			}
		)

		# Update Pricing Rule
		# //// Neoffice — only a rule that this card alone names follows its balance (maintenance#3239)
		_the_rule_follows_the_balance(coupon_name, pricing_rule, new_balance)

	except Exception as e:
		# //// Neoffice — a lock error (deadlock, wait timeout) is never swallowed here: InnoDB has rolled the whole sale back (see db_errors.py).
		reraise_if_lock_error(e)
		frappe.log_error(
			"Gift Card Balance Update Failed",
			f"Failed to update gift card {coupon_name}: {str(e)}"
		)


# ==========================================
# Gift Card Return/Cancel Handling
# ==========================================

# //// Neoffice — added (29.12.2026). An invoice that says nothing of its card is an old one, whose discount was the card's. A sale made without the network whose card
# //// held less than it took says so (pos_next/coupon_uses.py), and holds what the card gave: given back its whole discount, the card would have made money.
def _what_the_card_gave(invoice):
	gave = flt(getattr(invoice, "posa_gift_card_amount_used", 0))
	return gave if gave or coupon_uses.said_of(invoice.name) else flt(invoice.discount_amount)


# //// Neoffice — from here to `_take_back_what_a_return_gave`, ours (instead of the body `_process_gift_card_return` had; neoffice-maintenance#4340, 29.12.2026). The share of a return was read on the totals: a sale the card
# //// had paid whole has a total of nothing, and one article taken back gave the card everything. A return that was cancelled left its money on the card: the credit note names no card. The
# //// card paid in the form of a discount, which a return takes back with its lines (pos_next/return_discount.py): the card has the same part of what it gave. What it had is written on the
# //// credit note, below zero, in the field that says on a sale what the card paid.
def _card_that_paid(sale, for_update=True):
	"""The gift card a sale was paid with, under its row's lock unless it is only read; None when no card paid it."""
	code = (getattr(sale, "posa_coupon_code", None) or getattr(sale, "coupon_code", None) or "").strip()
	card = _get_gift_card_coupon(
		code,
		["name", "coupon_type", "pos_next_gift_card", "gift_card_amount", "original_gift_card_amount", "pricing_rule"],
		for_update=for_update,
	)
	return card if card and is_gift_card(card) else None


# //// Neoffice — added (neoffice-maintenance#4340, 29.12.2026): an offer on the whole ticket and a gift card add up, and an invoice has one discount. `discount_amount` is both together,
# //// `posa_gift_card_amount_used` is the card's part (on a credit note, below zero, what it had back), and what is left between the two is what the house took off. The papers and the screens ask it here.
def what_a_gift_card_took(doc) -> float:
	"""What a gift card paid of a sale, or had back from a return; 0 when none did. A till page opened before 30.12.2026 wrote in the same field what a promotional coupon took off."""
	if doc.get("is_return"):
		return max(-flt(doc.get("posa_gift_card_amount_used")), 0.0)
	if not flt(doc.get("discount_amount")) or not _card_that_paid(doc, for_update=False):
		return 0.0
	return min(flt(_what_the_card_gave(doc)), flt(doc.get("discount_amount")))


# //// Neoffice — added (neoffice-maintenance#4340, 29.12.2026): the two reports of the discounts a cashier or a shift gave counted the money of the gift cards among them.
def off_by_the_house_in_sql(sale: str) -> str:
	"""What the house took off a sale, as the SQL of a report reads it: its discount without what a gift card paid of it (`what_a_gift_card_took`). ``sale`` is the alias of the invoice's table."""
	card = f"""EXISTS (
		SELECT 1 FROM `tabCoupon Code` card
		WHERE (card.name = {sale}.coupon_code OR card.coupon_code = {sale}.posa_coupon_code)
		AND (card.pos_next_gift_card = 1 OR card.coupon_type = 'Gift Card')
	)"""
	paid = f"LEAST(COALESCE(NULLIF({sale}.posa_gift_card_amount_used, 0), {sale}.discount_amount), {sale}.discount_amount)"
	return f"({sale}.discount_amount - CASE WHEN {sale}.discount_amount <> 0 AND {card} THEN {paid} ELSE 0 END)"


def _to_give_back(credit_note, sale):
	"""What a credit note gives the card that paid its sale: with the returns before it, so that the last one gives all that is left, to the cent."""
	taken_off, back = abs(flt(sale.discount_amount)), abs(flt(credit_note.discount_amount))
	if not taken_off or not back:
		return 0.0
	others = _other_returns(credit_note)
	so_far = back + sum(abs(flt(other.discount_amount)) for other in others)
	share = flt(_what_the_card_gave(sale) * min(so_far / taken_off, 1.0), 2)
	return max(flt(share - sum(_given_by(other, sale) for other in others), 2), 0.0)


def _what_the_card_then_holds(card, credit_note, sale):
	"""The balance of the card once a credit note is booked: never more than it was sold for. The till says it beforehand (pos_next/api/return_card.py)."""
	held, most = flt(card.gift_card_amount), flt(card.original_gift_card_amount)
	balance = held + _to_give_back(credit_note, sale)
	return min(balance, max(most, held)) if most else balance


def _given_by(credit_note, sale):
	"""What a credit note gave the card: it is written on it. One made before 29.12.2026 says nothing: the card had its share of the totals, and everything when it had paid the sale whole."""
	said = -flt(credit_note.get("posa_gift_card_amount_used"))
	if said > 0 or not flt(credit_note.discount_amount):
		return max(said, 0.0)
	share_of = "grand_total" if _says_what_the_card_paid(sale) else "discount_amount"
	whole = abs(flt(sale.get(share_of)))
	return flt(_what_the_card_gave(sale) * (min(abs(flt(credit_note.get(share_of))) / whole, 1.0) if whole else 1.0), 2)


def _given_back(credit_note, sale):
	"""What a credit note about to be cancelled gave: one that says nothing gave no more than the others of its sale had left."""
	given = _given_by(credit_note, sale)
	if given <= 0 or flt(credit_note.get("posa_gift_card_amount_used")):
		return given
	left = _what_the_card_gave(sale) - sum(_given_by(other, sale) for other in _other_returns(credit_note))
	return max(flt(min(given, left), 2), 0.0)


def _other_returns(credit_note):
	"""The other credit notes of the sale, those booked at another till while this one waited for the card included. One that has no name yet waits for nothing: the till only asks."""
	from pos_next.api.invoices import _read_committed

	note = frappe.qb.DocType(credit_note.doctype)
	said = [note.posa_gift_card_amount_used] if _says_what_the_card_paid(credit_note) else []
	query = (
		frappe.qb.from_(note)
		.select(note.name, note.discount_amount, note.grand_total, *said)
		.where(
			(note.return_against == credit_note.return_against)
			& (note.is_return == 1)
			& (note.docstatus == 1)
			& (note.name != (credit_note.name or ""))
		)
	)
	rows = {row.name: row for row in (_read_committed(query) if credit_note.name and frappe.db.db_type == "mariadb" else [])}
	return list({**rows, **{row.name: row for row in query.run(as_dict=True)}}.values())


def _says_what_the_card_paid(invoice):
	"""A Sales Invoice has the field, a POS Invoice does not."""
	return frappe.get_meta(invoice.doctype).has_field("posa_gift_card_amount_used")


def _the_card_now_holds(card, balance):
	# The count of its uses is left as it is
	frappe.db.set_value("Coupon Code", card.name, "gift_card_amount", flt(balance, 2))
	_the_rule_follows_the_balance(card.name, card.pricing_rule, balance)


def _process_gift_card_return(return_invoice):
	"""Give the card that paid the sale its part of a credit note."""
	try:
		# A credit note corrected after its cancel comes with what the first one gave
		if return_invoice.get("posa_gift_card_amount_used"):
			return_invoice.db_set("posa_gift_card_amount_used", 0, update_modified=False)
		sale = frappe.get_doc(return_invoice.doctype, return_invoice.return_against)
		card = _card_that_paid(sale)
		if not card:
			return
		held, balance = flt(card.gift_card_amount), _what_the_card_then_holds(card, return_invoice, sale)
		if balance <= held:
			return
		_the_card_now_holds(card, balance)
		if _says_what_the_card_paid(return_invoice):
			return_invoice.db_set("posa_gift_card_amount_used", -flt(balance - held, 2), update_modified=False)
	except Exception as e:
		# //// Neoffice — a lock error (deadlock, wait timeout) is never swallowed here: InnoDB has rolled the whole sale back (see db_errors.py).
		reraise_if_lock_error(e)
		frappe.log_error(
			"Gift Card Return Processing Failed",
			f"Failed to process gift card return for invoice {return_invoice.name}: {str(e)}"
		)


def _take_back_what_a_return_gave(credit_note):
	"""A credit note that is cancelled takes back from the card what it had put on it. Spent since, the credit note stands, as the sale of a card that was used does."""
	sale = frappe.get_doc(credit_note.doctype, credit_note.return_against)
	card = _card_that_paid(sale)
	given = _given_back(credit_note, sale) if card else 0
	if given <= 0:
		return
	held = flt(card.gift_card_amount)
	if held < given - 0.005:
		frappe.throw(
			_("The return {0} gave {1} back to the gift card {2}, which now holds {3}: the rest is already spent. First cancel what was paid with it, or enter a new sale of what was brought back.").format(
				credit_note.name,
				fmt_money(given, currency=credit_note.currency),
				card.name,
				fmt_money(held, currency=credit_note.currency),
			),
			title=_("Return already spent"),
		)
	_the_card_now_holds(card, max(held - given, 0))


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_gift_cards_from_invoice(invoice_name: str | None):
	"""
	Get gift cards created from a specific invoice.

	Args:
		invoice_name: Name of the source invoice

	Returns:
		list: Gift cards created from this invoice
	"""
	# //// Neoffice — its caller is the till (useGiftCard): whoever may work at the invoice's till passes
	# //// (cash_entry.require_document_till).
	from pos_next.api.cash_entry import require_document_till

	require_document_till("Sales Invoice", invoice_name)
	if not invoice_name:
		return []

	gift_cards = frappe.get_all(
		"Coupon Code",
		filters={
			"pos_next_gift_card": 1,
			"source_invoice": invoice_name
		},
		fields=[
			"name", "coupon_code", "coupon_name",
			"gift_card_amount", "original_gift_card_amount",
			"valid_from", "valid_upto"
		],
		order_by="creation asc"
	)

	return gift_cards


# //// Neoffice — a document hook (hooks.py doc_events of Sales Invoice and POS Invoice), run in-process
# //// as whoever submits or cancels the invoice: not a web endpoint, so not whitelisted.
def process_gift_card_on_cancel(doc, method=None):
	"""
	Process gift card when invoice is cancelled.
	Restores gift card balance.

	Args:
		doc: Invoice document or invoice name
		method: Hook method name (optional)
	"""
	if not doc:
		return

	if isinstance(doc, str):
		if frappe.db.exists("Sales Invoice", doc):
			invoice = frappe.get_doc("Sales Invoice", doc)
		else:
			invoice = frappe.get_doc("POS Invoice", doc)
	else:
		invoice = doc

	# //// Neoffice — the cards this invoice created go with it: a cancelled sale takes them back, a cancelled
	# //// credit note gives back the ones it had taken (maintenance#2725, see the section at the end of the file).
	if getattr(invoice, "is_return", 0) and getattr(invoice, "return_against", None):
		_give_back_the_cards_of_a_cancelled_return(invoice)
		# //// Neoffice — and what it had put back on the card that paid the sale (neoffice-maintenance#4340, 29.12.2026)
		_take_back_what_a_return_gave(invoice)
		return
	_take_back_the_cards_of_a_cancelled_sale(invoice)

	# Get coupon code from invoice
	coupon_code = getattr(invoice, 'posa_coupon_code', None) or getattr(invoice, 'coupon_code', None)

	if not coupon_code:
		return

	coupon_code = coupon_code.strip()

	# Get the Coupon Code (invoice stores the doc *name*, not just the code value).
	coupon = _get_gift_card_coupon(
		coupon_code,
		["name", "coupon_type", "pos_next_gift_card", "gift_card_amount",
		 "original_gift_card_amount", "pricing_rule"],
		for_update=True,  # //// Neoffice — its balance is written from what is read here
	)

	if not coupon:
		return

	# Only process POS Next gift cards
	# //// Neoffice - both gift card families, not just the POS one (see is_gift_card).
	if not is_gift_card(coupon):
		return

	try:
		# Calculate restored balance
		# Use posa_gift_card_amount_used if available (persisted field that ERPNext doesn't clear)
		refund_amount = _what_the_card_gave(invoice)  # //// Neoffice — see the function

		current_balance = flt(coupon.gift_card_amount)
		original_amount = flt(coupon.original_gift_card_amount)

		new_balance = current_balance + refund_amount

		# Cap at original amount
		if original_amount and new_balance > original_amount:
			new_balance = original_amount

		# Update balance
		_update_gift_card_balance(coupon.name, new_balance, coupon.pricing_rule)

	except Exception as e:
		frappe.log_error(
			"Gift Card Cancel Processing Failed",
			f"Failed to process gift card cancel for invoice {invoice.name}: {str(e)}"
		)


# ==========================================
# The cards a sale created, when the sale is undone
# ==========================================

# //// Neoffice — added section (maintenance#2725). The cards a sale creates (create_gift_card_from_invoice, on
# //// submit) were left as they were when the sale was cancelled or taken back by a credit note: the customer
# //// had the money back and a full card to spend. Now a card nobody has spent goes with its sale: its balance
# //// to 0 and its pricing rule disabled, a comment on the card saying why. A card already spent, even in part,
# //// stops the cancel or the return: part of what it held is gone, and what to give back for the rest is a
# //// decision of the business, not of the till. A credit note that is cancelled gives its cards back. A return
# //// the till made offline has already been paid out: it goes through, and a spent card is left for review.
_CARD_FIELDS = ["name", "coupon_code", "gift_card_amount", "original_gift_card_amount", "pricing_rule"]


def _cards_created_by(invoice_name):
	"""The gift cards a sale created, each under its row's lock, with whether it was voided already."""
	if not invoice_name:
		return []
	cards = []
	for name in frappe.get_all(
		"Coupon Code", filters={"source_invoice": invoice_name}, pluck="name", order_by="creation asc"
	):
		card = frappe.db.get_value("Coupon Code", name, _CARD_FIELDS, as_dict=True, for_update=True)
		card.voided = bool(
			card.pricing_rule and frappe.db.get_value("Pricing Rule", card.pricing_rule, "disable")
		)
		cards.append(card)
	return cards


def _value_of(card):
	return flt(card.original_gift_card_amount) or flt(card.gift_card_amount)


def _unspent(card):
	return flt(card.gift_card_amount) >= _value_of(card) - 0.005


def _the_card_item_of(invoice):
	"""The item that sells a gift card at the till of this invoice (None when its till sells none)."""
	pos_profile = invoice.get("pos_profile")
	if not pos_profile and invoice.get("posa_pos_opening_shift"):
		pos_profile = frappe.db.get_value(
			"POS Opening Entry", invoice.get("posa_pos_opening_shift"), "pos_profile"
		)
	settings = get_gift_card_settings(pos_profile)
	return settings.get("gift_card_item") if settings else None


def _card_units_returned(credit_note, original):
	"""The value of each card a credit note takes back, one entry per card (None: every card of the sale)."""
	card_item = _the_card_item_of(original) or _the_card_item_of(credit_note)
	if not card_item:
		# A till that no longer sells cards (or an invoice made outside a till): only a return of the whole
		# sale tells which cards it takes back, all of them
		whole = abs(flt(credit_note.grand_total)) >= abs(flt(original.grand_total)) - 0.005
		return None if whole else []
	units = []
	for row in credit_note.items:
		if row.item_code == card_item:
			units.extend([abs(flt(row.rate))] * int(abs(flt(row.qty))))
	return units


def _void(card, reason):
	frappe.db.set_value("Coupon Code", card.name, "gift_card_amount", 0)
	# //// Neoffice — never a rule that another card names too: disabling it would take their rule away (maintenance#3239)
	if card.pricing_rule and _owns_its_rule(card.name, card.pricing_rule):
		frappe.db.set_value("Pricing Rule", card.pricing_rule, {"discount_amount": 0, "disable": 1})
	frappe.get_doc("Coupon Code", card.name).add_comment("Info", reason)


def _restore(card, reason):
	value = _value_of(card)
	frappe.db.set_value("Coupon Code", card.name, "gift_card_amount", value)
	# //// Neoffice — same as _void (maintenance#3239)
	if card.pricing_rule and _owns_its_rule(card.name, card.pricing_rule):
		frappe.db.set_value("Pricing Rule", card.pricing_rule, {"discount_amount": value, "disable": 0})
	frappe.get_doc("Coupon Code", card.name).add_comment("Info", reason)


def _refuse_a_spent_card(card, invoice):
	currency = invoice.get("currency")
	frappe.throw(
		_(
			"Gift card {0} has already been used: {1} of {2} is left on it. The sale that created it cannot be"
			" cancelled or returned while the card holds less than it was sold for."
		).format(
			card.coupon_code or card.name,
			frappe.utils.fmt_money(card.gift_card_amount, currency=currency),
			frappe.utils.fmt_money(_value_of(card), currency=currency),
		),
		title=_("Gift card already used"),
	)


def _offline(invoice):
	return bool(getattr(getattr(invoice, "flags", None), "pos_offline_sync", False))


def _take_back_the_cards_of_a_cancelled_sale(invoice):
	cards = [card for card in _cards_created_by(invoice.name) if not card.voided]
	for card in cards:
		if not _unspent(card):
			_refuse_a_spent_card(card, invoice)
	for card in cards:
		_void(card, _("Voided: the sale {0} that created this gift card was cancelled.").format(invoice.name))


def _take_back_the_cards_of_a_return(credit_note):
	original = frappe.get_doc(credit_note.doctype, credit_note.return_against)
	units = _card_units_returned(credit_note, original)
	pool = [card for card in _cards_created_by(original.name) if not card.voided]
	if not pool or units == []:
		return
	if units is None:
		units = [_value_of(card) for card in pool]
	reason = _("Voided: the credit note {0} took back the sale {1} that created this gift card.").format(
		credit_note.name, original.name
	)
	for value in units:
		same = [card for card in pool if abs(_value_of(card) - value) < 0.01] or pool
		if not same:
			return
		unspent = [card for card in same if _unspent(card)]
		if unspent:
			card = unspent[0]
			pool.remove(card)
			_void(card, reason)
			continue
		if _offline(credit_note):
			# Paid out at a till that was offline: it has happened, the card is left for someone to settle
			pool.remove(same[0])
			frappe.log_error(
				"Gift card returned after it was used",
				f"Credit note {credit_note.name} (made offline) took back the sale {original.name} of gift card"
				f" {same[0].name}, which had already been used: the card was left as it is.",
			)
			continue
		_refuse_a_spent_card(same[0], credit_note)


def _give_back_the_cards_of_a_cancelled_return(credit_note):
	original = frappe.get_doc(credit_note.doctype, credit_note.return_against)
	units = _card_units_returned(credit_note, original)
	pool = [card for card in _cards_created_by(original.name) if card.voided]
	if not pool or units == []:
		return
	if units is None:
		units = [_value_of(card) for card in pool]
	reason = _("Given back: the credit note {0} that had voided this gift card was cancelled.").format(
		credit_note.name
	)
	for value in units:
		same = [card for card in pool if abs(_value_of(card) - value) < 0.01] or pool
		if not same:
			return
		pool.remove(same[0])
		_restore(same[0], reason)
