# Copyright (c) 2025, BrainWise and contributors
# For license information, please see license.txt

# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone

import json
# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
import re

# //// Neoffice — the lines of each draft sale, counted in Python
from collections import Counter

# //// Neoffice — kept (upstream v3.0.0 dropped this import): the caches of our own functions below use it.
from functools import lru_cache

import frappe
# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
from erpnext.stock.doctype.batch.batch import get_batch_no, get_batch_qty
from frappe import _
# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
from frappe.utils import cint, cstr, flt, get_datetime, nowdate, nowtime

# //// Neoffice — the till's door to the shop's discounts (see the file)
from pos_next import collected_elsewhere, coupon_uses, her_discount_or_the_houses, line_discount_limit, shop_discounts, total_in_currency

# //// Neoffice — the price announced at booking is the most a line costs (see the file)
from pos_next.announced_price import at_most

# //// Neoffice — the card and TWINT payments of a sale, and what its returns give back of them (see the file)
from pos_next.api.card_payments import give_back_for, link_to_the_sale, said_of

# //// Neoffice — an offer on the whole ticket and a gift card add up (see the function)
from pos_next.api.gift_cards import what_a_gift_card_took

# //// Neoffice — a payment in another currency than the company's (asked on 2026-12-21, see the file)
from pos_next.currency_payments import carried, in_the_company_s_money, of_the_refund
from pos_next.db_errors import is_lock_error, reraise_if_lock_error
from pos_next.diagnostics import log_lock_failure
from pos_next.perf import StepTimer
# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone

# ==========================================
# Constants for field names (avoid typos and enable refactoring)
# ==========================================
FIELD_IS_RATE_MANUALLY_EDITED = "is_rate_manually_edited"
FIELD_ORIGINAL_RATE = "original_rate"
FIELD_PRICE_LIST_RATE = "price_list_rate"
FIELD_RATE = "rate"
FIELD_ITEM_CODE = "item_code"
FIELD_DISCOUNT_PERCENTAGE = "discount_percentage"
FIELD_ALLOW_USER_TO_EDIT_RATE = "allow_user_to_edit_rate"
FIELD_MAX_DISCOUNT_ALLOWED = "max_discount_allowed"
# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone

# Doctypes
DOCTYPE_SALES_INVOICE = "Sales Invoice"
# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
DOCTYPE_POS_SETTINGS = "POS Settings"
# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
DOCTYPE_COMMENT = "Comment"
# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone


# //// Neoffice — upstream v3.0.0 imports the pricing-rule helpers plainly, without the `try` our fork put around them: they exist on every ERPNext we run.
from erpnext.accounts.doctype.pricing_rule.pricing_rule import (
	apply_pricing_rule as erpnext_apply_pricing_rule,
)
# //// Neoffice — two offers ERPNext cannot choose between: see its use in _apply_the_erp_offers
from erpnext.accounts.doctype.pricing_rule.utils import MultiplePricingRuleConflict
from erpnext.accounts.doctype.pricing_rule.utils import (
	apply_pricing_rule_on_transaction as erpnext_apply_pricing_rule_on_transaction,
)
from erpnext.accounts.doctype.pricing_rule.utils import (
	get_applied_pricing_rules as erpnext_get_applied_pricing_rules,
)

# ==========================================
# Helper Functions
# ==========================================


def calculate_price_list_rate(item_rate, discount_pct, current_price_list_rate):
	"""
	Calculate price_list_rate from discounted rate and discount percentage.

	Formula: rate = price_list_rate * (1 - discount_percentage/100)
	Reverse: price_list_rate = rate / (1 - discount_percentage/100)

	Args:
	    item_rate: The current item rate (after discount)
	    discount_pct: The discount percentage (0-100)
	    current_price_list_rate: The existing price_list_rate if any

	Returns:
	    float: The calculated price_list_rate
	"""
	# Early exit: no discount applied
	if discount_pct <= 0 or discount_pct >= 100:
		return current_price_list_rate if current_price_list_rate else item_rate

	# Reverse-calculate price_list_rate from discounted rate
	if item_rate > 0:
		discount_multiplier = 1 - discount_pct / 100
		return item_rate / discount_multiplier

	return current_price_list_rate if current_price_list_rate else item_rate


# //// Neoffice — added function (no upstream equivalent). Whether a line whose price the cashier typed is the price of an item
# //// that has none in the till's price list: a gift card, a generic « Boisson » or « Cuisine » key, a dish of the day. The till
# //// already lets such an item take an amount when the profile forbids editing prices (EditItemDialog.canEditRate, 85f05bb9);
# //// the server did not, and answered « Rate editing is not allowed for this POS Profile » at the save (asked on 19.12.2026).
# //// Both sides must agree: the line says it started from no price (the numpad sends no original rate), and the site finds
# //// no positive price for the item in the profile's price list, so a client cannot call a priced item open.
def is_open_price_line(item, pos_profile=None):
	if flt(item.get(FIELD_ORIGINAL_RATE) or 0) > 0:
		return False
	filters = {FIELD_ITEM_CODE: item.get(FIELD_ITEM_CODE), FIELD_PRICE_LIST_RATE: [">", 0]}
	price_list = frappe.get_cached_value("POS Profile", pos_profile, "selling_price_list") if pos_profile else None
	if price_list:
		filters["price_list"] = price_list
	return not frappe.db.exists("Item Price", filters)


def validate_manual_rate_edit(item, pos_profile=None, pos_settings_cache=None):
	"""
	Validate manually edited item rates against POS Settings business rules.

	This function enforces:
	1. Rate must be positive
	2. Rate editing must be enabled in POS Settings
	3. Rate reduction must not exceed max_discount_allowed (if configured)

	Args:
	    item: The item dict/object with rate information. Must contain:
	        - is_rate_manually_edited: Flag indicating manual edit (1 or 0)
	        - item_code: The item code for error messages
	        - rate: The edited rate
	        - original_rate or price_list_rate: The original catalog price
	    pos_profile: POS Profile name for settings lookup. Required for manual edits.
	    pos_settings_cache: Optional pre-fetched POS Settings dict to avoid repeated DB queries.
	        Should contain: allow_user_to_edit_rate, max_discount_allowed

	Returns:
	    dict with 'valid' boolean and 'message' string if invalid
	"""
	is_manual_edit = cint(item.get(FIELD_IS_RATE_MANUALLY_EDITED) or 0)

	# Skip validation if not a manual edit
	if not is_manual_edit:
		return {"valid": True}

	item_code = item.get(FIELD_ITEM_CODE)
	item_rate = flt(item.get(FIELD_RATE) or 0)
	original_rate = flt(item.get(FIELD_ORIGINAL_RATE) or item.get(FIELD_PRICE_LIST_RATE) or 0)

	# Validate rate is positive
	if item_rate <= 0:
		return {"valid": False, "message": _("Rate for item {0} must be greater than zero").format(item_code)}

	# POS Profile is required for manual rate edit validation
	if not pos_profile:
		return {
			"valid": False,
			"message": _("POS Profile is required to validate rate edit for item {0}").format(item_code),
		}

	# Use cached POS Settings if provided, otherwise fetch from DB
	pos_settings = pos_settings_cache
	if pos_settings is None:
		pos_settings = frappe.db.get_value(
			DOCTYPE_POS_SETTINGS,
			{"pos_profile": pos_profile},
			[FIELD_ALLOW_USER_TO_EDIT_RATE, FIELD_MAX_DISCOUNT_ALLOWED],
			as_dict=True,
		)

	# Check if POS Settings exists
	if not pos_settings:
		return {
			"valid": False,
			"message": _("POS Settings not found for profile {0}. Cannot validate rate edit.").format(
				pos_profile
			),
		}

	# Check if rate editing is allowed
	# //// Neoffice — an item with no price is priced at the till whatever the profile says (is_open_price_line)
	if not cint(pos_settings.get(FIELD_ALLOW_USER_TO_EDIT_RATE)) and not is_open_price_line(item, pos_profile):
		return {"valid": False, "message": _("Rate editing is not allowed for this POS Profile")}

	# Validate against max discount if configured and rate is reduced
	max_discount = flt(pos_settings.get(FIELD_MAX_DISCOUNT_ALLOWED) or 0)
	if max_discount > 0 and original_rate > 0 and item_rate < original_rate:
		# Calculate effective discount percentage
		discount_pct = round(((original_rate - item_rate) / original_rate) * 100, 2)
		if discount_pct > max_discount:
			return {
				"valid": False,
				"message": _(
					"Rate reduction for item {0} is {1}% which exceeds the maximum allowed discount of {2}%"
				).format(item_code, discount_pct, max_discount),
			}

	return {"valid": True}


def log_manual_rate_edit(item, invoice_name, user=None):
	"""
	Create an audit log entry for manual rate edits.

	This function creates a Comment on the Sales Invoice documenting the rate change.
	It should only be called ONCE per item, after the invoice is successfully submitted.

	Args:
	    item: The item dict/object with rate information. Must contain:
	        - is_rate_manually_edited: Flag indicating manual edit (1 or 0)
	        - item_code: The item code
	        - rate: The new/edited rate
	        - original_rate: The original price before edit (or price_list_rate as fallback)
	    invoice_name: The Sales Invoice document name
	    user: Optional user who made the edit (defaults to session user)

	Returns:
	    None
	"""
	# Only log if rate was manually edited
	if not cint(item.get(FIELD_IS_RATE_MANUALLY_EDITED)):
		return

	user = user or frappe.session.user
	item_code = item.get(FIELD_ITEM_CODE)
	original_rate = flt(item.get(FIELD_ORIGINAL_RATE) or item.get(FIELD_PRICE_LIST_RATE) or 0)
	new_rate = flt(item.get(FIELD_RATE) or 0)

	# Skip logging if rates are the same (no actual change)
	if original_rate == new_rate:
		return

	# Calculate discount/markup percentage for logging
	change_pct = 0
	change_type = "reduction"
	if original_rate > 0:
		change_pct = round(abs((original_rate - new_rate) / original_rate) * 100, 2)
		if new_rate > original_rate:
			change_type = "increase"

	# Create audit comment on the invoice
	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	# Audit entry written by the system on the cashier's behalf: the cashier needs no Comment permission
	frappe.get_doc(
		{
			"doctype": DOCTYPE_COMMENT,
			"comment_type": "Comment",
			"reference_doctype": DOCTYPE_SALES_INVOICE,
			"reference_name": invoice_name,
			"content": _(
				"Manual rate edit by {user}: Item {item_code} rate changed from {original} to {new} ({change_pct}% {change_type})"
			).format(
				user=user,
				item_code=item_code,
				original=frappe.format_value(original_rate, {"fieldtype": "Currency"}),
				new=frappe.format_value(new_rate, {"fieldtype": "Currency"}),
				change_pct=change_pct,
				change_type=change_type,
			),
		}
	).insert(ignore_permissions=True)


def _leaf_default(doctype: str, setting: str) -> str | None:
	"""The Selling Settings default for a Customer Group / Territory, if it is a leaf: ERPNext refuses a
	group node for a customer. Otherwise the first leaf there is."""
	default = frappe.db.get_single_value("Selling Settings", setting)
	if default and not frappe.db.get_value(doctype, default, "is_group"):
		return default
	return frappe.db.get_value(doctype, {"is_group": 0}, "name")


def _json_arg(value):
	"""A parameter that arrives as a JSON string, or already parsed; None when it is empty."""
	if isinstance(value, str):
		return json.loads(value) if value.strip() else None
	return value


# //// Neoffice — kept (upstream v3.0.0 deleted this function): our callers may still send pricing_rules as a list (see _save_draft).
def standardize_pricing_rules(items):
	"""
	Standardize pricing_rules field on invoice items.
	ERPNext expects a comma-separated string, but frontend/offline may send:
	- Python list: ["PRLE-0001", "PRLE-0002"]
	- JSON string: '["PRLE-0001"]' or '[\\n "PRLE-0001"\\n]'

	Args:
	    items: List of item dicts to standardize (modified in place)
	"""
	for item in items or []:
		pricing_rules = item.get("pricing_rules")
		if not pricing_rules:
			continue

		item["pricing_rules"] = _pricing_rule_to_string(pricing_rules)


# //// Neoffice — kept (upstream v3.0.0 deleted this function): used by standardize_pricing_rules.
def _pricing_rule_to_string(value):
	"""
	Convert pricing_rules value to comma-separated string.
	Returns empty string if value is invalid/unparseable.
	"""
	if not value:
		return ""

	# Already a list - join it
	if isinstance(value, list):
		return ",".join(str(r) for r in value if r)

	# Must be a string at this point
	if not isinstance(value, str):
		return ""

	stripped = value.strip()

	# Not JSON-like - return as-is (already a string like "PRLE-0001,PRLE-0002")
	if not stripped.startswith("["):
		return stripped

	# Try to parse JSON array
	try:
		parsed = json.loads(stripped)
		if isinstance(parsed, list):
			return ",".join(str(r) for r in parsed if r)
	except (json.JSONDecodeError, TypeError, ValueError):
		# Malformed JSON that looks like array - clear it to prevent issues
		frappe.log_error(f"Invalid pricing_rules JSON: {stripped[:100]}", "Pricing Rules Normalization")
		return ""

	return ""


# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
def _strip_server_managed_fields(payload):
	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	"""Remove fields that are derived server-side and should not be replayed."""
	if not isinstance(payload, dict):
		return payload

	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	cleaned = dict(payload)
	# Packed Items are regenerated from Product Bundle definitions during save.
	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	# Accepting client-side packed rows can reintroduce duplicates on re-save.
	cleaned.pop("packed_items", None)
	# //// Neoffice — the ticket number of a restaurant order is the server's: counted by the restaurant at the order's
	# //// first save (pos_next.restaurant.tickets), never taken from a till (NeoResto lot 1, task 38b, rulings 122, 124).
	cleaned.pop("posa_ticket_no", None)
	cleaned.pop("posa_ticket_day", None)
	# //// Neoffice — it writes off whatever a sale leaves unpaid, whatever the till's limit: the till never
	# //// sends it (maintenance#2296).
	cleaned.pop("write_off_outstanding_amount_automatically", None)
	# //// Neoffice — asked at the gate (_made_in_this_shift), and no field of the sale (24.12.2026)
	cleaned.pop("shift_proof", None)
	# //// Neoffice — where a dish is on the way of its stations is the kitchen's word, never a till's (25.12.2026)
	from pos_next.restaurant.dish_way import FIELDS as OF_THE_KITCHEN

	for line in cleaned.get("items") or []:
		if isinstance(line, dict):
			for field in OF_THE_KITCHEN:
				line.pop(field, None)
	return cleaned

# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone

# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
def _apply_pos_sales_team(invoice_doc, sales_team_data=None, pos_profile=None):
	"""
	Resolve item-level + invoice-level Sales Persons into Sales Invoice.sales_team.

	- Lines with ``sales_person`` keep that SP at 100% of the line.
	- Uncovered lines fall back to ``sales_team_data`` (invoice-level team).
	//// Neoffice — as upstream; its recomputed prices, which stood here, are not taken.
	- Rebuilds allocated_percentage / incentives using Item / Item Group / Brand rates.

	``sales_team_data`` must be the cashier / payment-screen team (or ``[]`` / ``None``).
	Never pass the rebuilt aggregate from a draft invoice — that would treat item-level
	//// Neoffice — as upstream; its recomputed prices, which stood here, are not taken.
	SPs as invoice-level fallbacks. ``None`` means no invoice-level team (``[]``).

	Offline sync (``invoice_doc.flags.pos_offline_sync``): the sale already happened
	on the till, where the POS lets cashiers finish without a Sales Person. Never
	reject it here, or the invoice would be stuck in the offline queue forever.
	The required / allowlist checks are skipped, Sales Persons deleted since are
	dropped, and disabled ones are kept so commission lands on whoever made the sale.
	"""
	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	from pos_next.pos_next.utils.sales_person_commission import (
		apply_return_sales_person_from_original,
		apply_sales_team_to_invoice,
		build_sales_team_from_items,
		clear_sales_person_fields,
		drop_missing_sales_persons,
		original_has_sales_attribution,
		persist_invoice_level_sales_team,
		sales_persons_enabled,
		validate_sales_person_assignments,
		validate_sales_person_coverage,
	)

	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	profile = pos_profile or invoice_doc.get("pos_profile")
	is_return = bool(invoice_doc.get("is_return") and invoice_doc.get("return_against"))

	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	# Feature disabled → strip any client-supplied SP fields (do not build commission).
	# Exception: a return whose original sale carried sales persons still mirrors
	# them, so the commission earned on the sale is reversed.
	if not sales_persons_enabled(profile) and not (
		is_return and original_has_sales_attribution(invoice_doc.return_against)
	):
		clear_sales_person_fields(invoice_doc)
		return

	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	if is_return:
		# Returns: lock sales_person (and invoice-level team) to the original sale.
		# No "Sales Person is required" check: a reversal mirrors whatever the
		# original had — including nothing (sold before the feature was enabled,
		# while it was Disabled, or offline without a Sales Person). Deleted SPs
		# are dropped; disabled ones are kept so their commission is reversed.
		apply_return_sales_person_from_original(invoice_doc)
		invoice_level = drop_missing_sales_persons(
			invoice_doc,
			getattr(invoice_doc.flags, "pos_invoice_level_sales_team", None) or [],
		)
		invoice_doc.flags.pos_allow_disabled_sales_persons = True
	else:
		# Explicit cashier team only — never fall back to rebuilt doc.sales_team
		invoice_level = sales_team_data if sales_team_data is not None else []

		# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
		if getattr(invoice_doc.flags, "pos_offline_sync", False):
			invoice_level = drop_missing_sales_persons(invoice_doc, invoice_level)
			invoice_doc.flags.pos_allow_disabled_sales_persons = True
		else:
			# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
			validate_sales_person_coverage(
				invoice_doc,
				pos_profile=profile,
				invoice_level_team=invoice_level,
			)
			validate_sales_person_assignments(
				invoice_doc,
				pos_profile=profile,
				invoice_level_team=invoice_level,
			)

	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	# Remember invoice-level fallback so calculate_contribution can rebuild correctly
	invoice_doc.flags.pos_invoice_level_sales_team = invoice_level
	# Persist cashier team (not the rebuilt aggregate) for accurate return reversal
	if not is_return:
		persist_invoice_level_sales_team(invoice_doc, invoice_level)

	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	rows = build_sales_team_from_items(invoice_doc, invoice_level_team=invoice_level)
	apply_sales_team_to_invoice(invoice_doc, rows)

# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone

def _resolve_submit_invoice_level_team(invoice, data, invoice_name=None):
	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	"""Cashier invoice-level team for submit.

	Prefer ``data.sales_team`` (online flow). Offline sync stores the cashier team on
	the invoice payload and sends ``data: {}`` — accept ``invoice.sales_team`` only
	when ``offline_id`` is present (never for online drafts whose sales_team is the
	//// Neoffice — as upstream; its recomputed prices, which stood here, are not taken.
	rebuilt aggregate).

	Otherwise (older clients, or callers that submit a saved draft without resending
	the team) fall back to the cashier team persisted on the draft
	(``custom_pos_invoice_level_sales_team``). Without that fallback the invoice-level
	sales persons would be silently dropped, or the submit rejected as having none.
	"""
	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	from pos_next.pos_next.utils.sales_person_commission import load_stored_invoice_level_sales_team

	if isinstance(data, dict) and isinstance(data.get("sales_team"), list):
		return data.get("sales_team")
	if invoice.get("offline_id") and isinstance(invoice.get("sales_team"), list):
		return invoice.get("sales_team")
	stored = load_stored_invoice_level_sales_team(invoice_name or invoice.get("name"))
	return stored if stored is not None else []

# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone

# //// Neoffice — kept (upstream v3.0.0 deleted this function): used by _set_payment_accounts.
def get_payment_account(mode_of_payment, company):
	"""
	Get account for mode of payment.
	Tries multiple fallback methods to find a suitable account.
	"""
	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	# Try 1: Mode of Payment Account table
	account = frappe.db.get_value(
		"Mode of Payment Account",
		{"parent": mode_of_payment, "company": company},
		"default_account",
	)
	if account:
		return {"account": account}

	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	# Try 2: POS Payment Method from POS Profile
	account = frappe.db.sql(
		"""
		SELECT ppm.default_account
		FROM `tabPOS Payment Method` ppm
		INNER JOIN `tabPOS Profile` pp ON ppm.parent = pp.name
		WHERE ppm.mode_of_payment = %s
		AND pp.company = %s
		AND ppm.default_account IS NOT NULL
		LIMIT 1
	""",
		(mode_of_payment, company),
		as_dict=1,
	)

	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	if account and account[0].default_account:
		return {"account": account[0].default_account}

	# Try 3: Company default cash account (for cash payments)
	if "cash" in mode_of_payment.lower():
		account = frappe.get_value("Company", company, "default_cash_account")
		if account:
			return {"account": account}

	# Try 4: Company default bank account
	account = frappe.get_value("Company", company, "default_bank_account")
	if account:
		return {"account": account}

	# Try 5: Any Cash/Bank account for the company
	account = frappe.db.get_value(
		"Account",
		{"company": company, "account_type": ["in", ["Cash", "Bank"]], "is_group": 0},
		"name",
	)
	if account:
		return {"account": account}

	# No account found - throw error
	frappe.throw(
		_(
			"Please set default Cash or Bank account in Mode of Payment {0} or set default accounts in Company {1}"
		).format(mode_of_payment, company),
		title=_("Missing Account"),
	)


# //// Neoffice — no upstream equivalent. The rate ERPNext computes for a line under a Pricing Rule once the payment puts its
# //// pricing_rules back (neoffice-maintenance#2081). update_invoice clears pricing_rules on the draft and keeps the rate the
# //// till sent, so the draft read 949.00 for a 999.00 item under a fixed 50.00 offer, while the payment (calculate_item_values:
# //// rate = price_list_rate x (1 - discount_percentage / 100) with the percentage rounded to the Percent field's two decimals,
# //// 50.00 / 999.00 = 5.005005 % -> 5.01 %) invoices 948.95. The draft now carries the figure the payment computes, which is the
# //// one the till's screen already shows (invoiceTaxes.js).
def _settle_offer_line_like_the_payment(item):
	"""Give an offer line the rate, percentage and discount that the payment will compute for it.

	Only a line under a pricing rule with a percentage between 0 and 100 and a price list rate. A line whose rate was set by hand,
	an offered line (100 %), a rate rule or a line under a fixed amount alone (no percentage) is left as the till sent it.
	"""
	list_rate = flt(item.get("price_list_rate"))
	percentage = flt(item.get("discount_percentage"))
	if not (list_rate > 0 and 0 < percentage < 100):
		return
	percentage = flt(percentage, item.precision("discount_percentage"))
	rate = flt(list_rate * (1 - percentage / 100), item.precision("rate"))
	item.discount_percentage = percentage
	item.rate = rate
	item.discount_amount = flt(list_rate - rate, item.precision("discount_amount"))


# //// Neoffice — no upstream equivalent. The draft of a line discounted by hand holds the rate the till shows (neoffice-maintenance#2076). « Valider » sends the cart line as it is: `rate`
# //// is the LIST price (the cart keeps the discount apart, in `discount_percentage` and `amount`), where the payment sends the discounted rate. With no pricing rule ERPNext keeps the
# //// rate it is given and calculates nothing from the percentage, so a table's draft read 9.50 for a line the till showed at 8.55: the tile's total, the closing's settlement, the
# //// kitchen ticket's price and, once the table was opened again (the cart is rebuilt from the rate alone), the cashier's own total all lost the discount. A line that comes at its
# //// list rate with a percentage between 0 and 100 gets the rate the till computes: the list price less the percentage, as the cart works it out. A line already discounted (the
# //// payment's shape, or a table read back: rate below the list price) is left as it came, so a discount is never taken twice; an offered line (100 %) is ERPNext's already.
def _price_a_hand_discounted_line_like_the_till(item):
	"""Give a line sent at its list price with a discount percentage the discounted rate and discount amount the till shows.

	Only a line whose rate is its list price (to the rate's decimals) and whose list price and percentage are those of a discount (0 < percentage <= 100). The percentage is used as
	sent, never rounded: a fixed amount comes as the percentage it makes (1.00 of 4.20 is 23.8095 %) and is a cent away from the till's figure once rounded to two decimals.
	An offered line (100 %) is priced here too: ERPNext 15 puts it at nothing by itself, ERPNext 16 trusts the rate sent and would bill it in full.
	"""
	list_rate = flt(item.get("price_list_rate"))
	percentage = flt(item.get("discount_percentage"))
	if not (list_rate > 0 and 0 < percentage <= 100):  # //// Neoffice — an offered line too, see above
		return
	precision = item.precision("rate")
	if flt(item.get("rate"), precision) != flt(list_rate, precision):
		return
	rate = flt(list_rate * (1 - percentage / 100), precision)
	item.rate = rate
	item.discount_amount = flt(list_rate - rate, item.precision("discount_amount"))


# //// Neoffice — no upstream equivalent. ERPNext lists `pricing_rules` in force_item_fields, so
# //// set_missing_item_details() overwrites it from get_item_details(); under
# //// ignore_pricing_rule=1 that comes back empty and calculate_item_values() then drops the
# //// discount, posting GL entries at the undiscounted amount. Disabling the method outright left
# //// warehouse / income_account unset, so it is wrapped instead: the discount fields are saved
# //// and restored around the original call (e62e69e5 and fea7cddc 2026-04-06, then 6a3664ba /
# //// 26942a3b 2026-04-07).
# //// preserve pricing rule discounts on submitted invoices — e62e69e + 26942a3 (+1 more)
def _patch_set_missing_item_details(invoice_doc):
	"""Wrap set_missing_item_details to preserve POS discount fields.

	ERPNext's set_missing_item_details() has 'pricing_rules' in force_item_fields,
	so it always overwrites it with the value from get_item_details(). When
	ignore_pricing_rule=1, that returns empty pricing_rules, which makes
	calculate_item_values() skip the discount calculation.

	This wrapper saves discount fields before the call and restores them after.
	"""
	original_method = (
		invoice_doc.set_missing_item_details.__func__
		if hasattr(invoice_doc.set_missing_item_details, "__func__")
		else None
	)

	def patched_set_missing_item_details(self_doc, *args, **kwargs):
		# Save discount fields before ERPNext overwrites them
		saved = {}
		for item in self_doc.get("items", []):
			disc_pct = flt(item.discount_percentage or 0)
			disc_amt = flt(item.discount_amount or 0)
			if disc_pct > 0 or disc_amt > 0:
				saved[item.idx] = {
					"discount_percentage": disc_pct,
					"discount_amount": disc_amt,
					"pricing_rules": item.get("pricing_rules") or "",
					# //// Neoffice — the price the discount is taken off, kept too (maintenance#2228): since ERPNext
					# //// v15.124.5, a row whose rule is "removed" under ignore_pricing_rule gets the price list's rate
					# //// back, and an item priced by the till or the restaurant's card (no Item Price) fell to 0.
					"price_list_rate": flt(item.price_list_rate),
					# //// Neoffice — the discounted rate too: since ERPNext v15.129.0 a row whose rule is "removed" under
					# //// ignore_pricing_rule gets its rate back as the price list's, and the restored discount fields were then
					# //// taken as already applied (a guest's order paid at the price shown was submitted at the full price).
					# //// To remove when the fleet runs ERPNext v15.129.0 or later everywhere and the restore below is not needed.
					"rate": flt(item.rate),
				}

		# Call original method (sets missing fields like warehouse, income_account, etc.)
		if original_method:
			original_method(self_doc, *args, **kwargs)

		# Restore discount fields that force_item_fields overwrote
		if saved:
			for item in self_doc.get("items", []):
				if item.idx in saved:
					s = saved[item.idx]
					item.discount_percentage = s["discount_percentage"]
					item.discount_amount = s["discount_amount"]
					item.pricing_rules = s["pricing_rules"]
					# //// Neoffice — restores the saved price list rate too, not just the discount (#2228 fix(invoices)):
					# //// without this, a line under an offer fell back to set_missing_item_details' rate (0 with no Item Price).
					if s["price_list_rate"] > 0:
						item.price_list_rate = s["price_list_rate"]
					if s["rate"] > 0:
						item.rate = s["rate"]

	import types

	invoice_doc.set_missing_item_details = types.MethodType(patched_set_missing_item_details, invoice_doc)


# //// Neoffice — added (no upstream equivalent): the restore half of _patch_set_missing_item_details.
def _restore_item_discounts(invoice_doc, frontend_items):
	"""Restore POS item discounts that ERPNext's validate() stripped.

	ERPNext's set_missing_item_details() lists 'pricing_rules' in
	force_item_fields, so it always overwrites the field with the value
	returned by get_item_details(). When ignore_pricing_rule=1, that
	value is empty, which causes calculate_item_values() to skip the
	discount calculation entirely.

	This function patches the submitted invoice items directly in the DB.
	"""
	if not frontend_items:
		return

	# Build a lookup of discount data from the frontend items
	discount_map = {}
	for fi in frontend_items:
		disc_pct = flt(fi.get("discount_percentage") or 0)
		disc_amt = flt(fi.get("discount_amount") or 0)
		if disc_pct > 0 or disc_amt > 0:
			discount_map[fi.get("item_code")] = {
				"discount_percentage": disc_pct,
				"discount_amount": disc_amt,
				"pricing_rules": fi.get("pricing_rules") or "",
				"price_list_rate": flt(fi.get("price_list_rate") or 0),
				"rate": flt(fi.get("rate") or 0),
			}

	if not discount_map:
		return

	invoice_doc.reload()
	needs_total_update = False
	for item in invoice_doc.items:
		saved = discount_map.get(item.item_code)
		if saved and flt(item.discount_percentage) != saved["discount_percentage"]:
			needs_total_update = True
			qty = flt(item.qty or 1)
			amount = flt(saved["rate"] * qty)
			frappe.db.set_value(
				"Sales Invoice Item",
				item.name,
				{
					"discount_percentage": saved["discount_percentage"],
					"discount_amount": saved["discount_amount"],
					"pricing_rules": saved["pricing_rules"],
					"price_list_rate": saved["price_list_rate"]
					if saved["price_list_rate"] > 0
					else item.price_list_rate,
					"rate": saved["rate"],
					"base_rate": saved["rate"],
					"amount": amount,
					"base_amount": amount,
					"net_rate": saved["rate"],
					"base_net_rate": saved["rate"],
					"net_amount": amount,
					"base_net_amount": amount,
				},
				update_modified=False,
			)

	if needs_total_update:
		# Recalculate all totals (taxes, rounding, outstanding) from corrected items
		# using db_update() to persist without re-triggering validate()
		invoice_doc.reload()
		invoice_doc.ignore_pricing_rule = 1
		invoice_doc.flags.ignore_pricing_rule = True
		invoice_doc.calculate_taxes_and_totals()

		# Recalculate outstanding based on corrected grand_total
		paid = flt(invoice_doc.paid_amount or 0)
		rounded = flt(invoice_doc.rounded_total or invoice_doc.grand_total)
		invoice_doc.outstanding_amount = (
			flt(rounded - paid) if rounded else flt(invoice_doc.grand_total - paid)
		)

		# db_update persists without calling validate() (which would strip discounts again)
		invoice_doc.db_update()
		for item in invoice_doc.items:
			item.db_update()
		if invoice_doc.get("taxes"):
			for tax in invoice_doc.taxes:
				tax.db_update()
		if invoice_doc.get("payments"):
			for payment in invoice_doc.payments:
				payment.db_update()


def _validate_receivable_account(account, company, pos_profile):
	"""Validate a cashier-selected receivable account for "Pay on Receivable Account".

	Ensures the account is a real, enabled, non-group Receivable account belonging to the
	POS company, and that credit sales are enabled for the profile (the same gate that
	governs the existing "Pay on Account" button). Raises on any violation so a tampered
	client cannot force an arbitrary debit_to.
	"""
	if not account:
		return

	if not company:
		frappe.throw(_("Company is required to set a receivable account"))

	acc = frappe.db.get_value(
		"Account",
		account,
		["company", "account_type", "is_group", "disabled"],
		as_dict=True,
	)
	if not acc:
		frappe.throw(_("Receivable account {0} does not exist").format(account))
	if acc.company != company:
		frappe.throw(_("Receivable account {0} does not belong to company {1}").format(account, company))
	if acc.account_type != "Receivable":
		frappe.throw(_("Account {0} is not a Receivable account").format(account))
	if cint(acc.is_group):
		frappe.throw(_("Receivable account {0} is a group account").format(account))
	if cint(acc.disabled):
		frappe.throw(_("Receivable account {0} is disabled").format(account))

	allow_credit_sale = cint(
		frappe.db.get_value(DOCTYPE_POS_SETTINGS, {"pos_profile": pos_profile}, "allow_credit_sale")
	)
	if not allow_credit_sale:
		frappe.throw(_("Credit sales are not enabled for this POS Profile."))


def _set_payment_accounts(payments, company):
	"""Set the account for each payment entry that is missing one.

	Handles both Document objects (from invoice_doc.payments) and plain dicts
	(from frontend data).  Document objects use BaseDocument.set() which writes
	directly to __dict__, while plain dicts use normal key assignment.
	"""
	if not payments or not company:
		return

	for payment in payments:
		mode_of_payment = payment.get("mode_of_payment")
		if not mode_of_payment or payment.get("account"):
			continue
		try:
			account_info = get_payment_account(mode_of_payment, company)
			if account_info:
				account = account_info.get("account")
				if hasattr(payment, "set") and callable(payment.set):
					payment.set("account", account)
				else:
					payment["account"] = account
		except Exception as e:
			# //// Neoffice — upstream #449: a deadlock or a wait timeout is never swallowed (manifest, "Taken from upstream develop, 2026-12-11")
			reraise_if_lock_error(e)
			frappe.log_error(
				f"Failed to get payment account for {mode_of_payment}: {e}",
				"Payment Account Lookup",
			)


# //// Neoffice — kept (upstream v3.0.0 deleted this function): our tests read it (test_pos_sales_team_resolution) and the draft and the submit call it.
def _validate_payment_account_not_debit_to(invoice_doc):
	"""Reject payment modes mapped to the same account as the invoice receivable."""
	if not invoice_doc.get("payments"):
		return

	debit_to = invoice_doc.get("debit_to")
	if not debit_to and invoice_doc.get("customer") and invoice_doc.get("company"):
		from erpnext.accounts.party import get_party_account

		debit_to = get_party_account("Customer", invoice_doc.customer, invoice_doc.company)

	if not debit_to:
		return

	for payment in invoice_doc.payments:
		if not payment.get("account") or not flt(payment.get("amount")):
			continue
		if payment.account == debit_to:
			frappe.throw(
				_(
					"Mode of Payment {0} uses account {1}, which is the same as the invoice receivable account. "
					"Please set a Cash or Bank account on the Mode of Payment."
				).format(payment.mode_of_payment, debit_to),
				title=_("Invalid Payment Account"),
			)


def _ensure_invoice_customer(invoice_doc, pos_profile=None):
	"""Ensure POS Sales Invoice has a customer for Receivable GL entries (debit_to).

	Falls back to the POS Profile default customer when the cashier did not
	select one explicitly.
	"""
	from pos_next.overrides.sales_invoice import _resolve_pos_customer

	customer = _resolve_pos_customer(invoice_doc)
	if customer:
		invoice_doc.customer = customer
		if not invoice_doc.get("customer_name"):
			invoice_doc.customer_name = frappe.db.get_value("Customer", customer, "customer_name")
		return

	frappe.throw(
		_("Customer is required. Please select a customer or configure a default customer in POS Profile."),
		title=_("Customer Required"),
	)


# //// Neoffice — kept (upstream v3.0.0 deleted this function): our tests read it (test_pos_sales_team_resolution) and the draft and the submit call it.
def _apply_pos_item_accounting_dimensions(invoice_doc):
	"""Stamp the invoice customer on every Sales Invoice Item row of a POS invoice.

	Always overwrite (not only blank rows): a draft re-saved with a different
	customer would otherwise keep the previous customer on existing rows, and
	that stale value would flow into item-level GL entries when a Customer
	accounting dimension is configured.
	"""
	if invoice_doc.doctype != "Sales Invoice" or not cint(invoice_doc.get("is_pos")):
		return

	item_meta = frappe.get_meta("Sales Invoice Item", cached=True)
	if not item_meta.has_field("customer"):
		return

	customer = invoice_doc.get("customer")
	if not customer:
		return

	for item in invoice_doc.get("items") or []:
		if item.get("customer") != customer:
			item.customer = customer


# //// Neoffice — kept (upstream v3.0.0 deleted this function): our tests read it (test_pos_sales_team_resolution) and the draft and the submit call it.
def _validate_customer_for_receivable_payments(invoice_doc):
	"""Require a customer when any payment mode uses a Receivable account."""
	if not invoice_doc.get("payments") or invoice_doc.get("customer"):
		return

	company = invoice_doc.get("company")
	for payment in invoice_doc.payments:
		account = payment.get("account")
		if not account and payment.get("mode_of_payment") and company:
			try:
				account_info = get_payment_account(payment.mode_of_payment, company)
				account = account_info.get("account") if account_info else None
			except Exception:
				continue

		if not account:
			continue

		account_type = frappe.get_cached_value("Account", account, "account_type")
		if account_type == "Receivable":
			frappe.throw(
				_("Customer is required when paying with {0}").format(payment.get("mode_of_payment")),
				title=_("Customer Required"),
			)


# ==========================================
# Stock Validation Functions
# ==========================================
# //// Neoffice — kept (upstream v3.0.0 deleted this function): the till's stock check before the payment (_should_block, ruling 82); test_invoices_stock reads it.
def _get_available_stock(item):
	"""Return available stock qty for an item row."""
	warehouse = item.get("warehouse")
	batch_no = item.get("batch_no")
	item_code = item.get("item_code")

	if not item_code or not warehouse:
		return 0

	if batch_no:
		return get_batch_qty(batch_no, warehouse) or 0

	# Get stock from Bin
	bin_qty = frappe.db.get_value("Bin", {"item_code": item_code, "warehouse": warehouse}, "actual_qty")
	return flt(bin_qty) or 0


# //// Neoffice — kept (upstream v3.0.0 deleted this function): the till's stock check before the payment (_should_block, ruling 82); test_invoices_stock reads it.
def _collect_stock_errors(items):
	"""Return list of items exceeding available stock.

	Sums qty per (item_code, warehouse, batch_no) so:
	- paid + free rows of the same SKU (and same batch) are checked together
	- different products are never combined
	- different batches of the same SKU are checked against their own batch qty
	  (aggregating only by item+warehouse would compare total demand to one
	  sample batch and allow overselling other batches)

	Respects per-item allow_negative_stock if the field exists on Item.
	"""
	allowed_items = _get_item_negative_stock_allow_set(items)
	requested_by_key = {}
	sample_by_key = {}
	for d in items:
		if flt(d.get("qty")) < 0:
			continue
		item_code = d.get("item_code")
		warehouse = d.get("warehouse")
		if not item_code or not warehouse:
			continue
		requested = flt(d.get("stock_qty") or (flt(d.get("qty")) * flt(d.get("conversion_factor") or 1)))
		batch_no = d.get("batch_no") or ""
		key = (item_code, warehouse, batch_no)
		requested_by_key[key] = requested_by_key.get(key, 0) + requested
		sample_by_key[key] = d

	errors = []
	for key, requested in requested_by_key.items():
		item_code, warehouse, batch_no = key
		if item_code in allowed_items:
			continue
		sample = sample_by_key[key]
		available = _get_available_stock(sample)
		if requested > available:
			error = {
				"item_code": item_code,
				"warehouse": warehouse,
				"requested_qty": requested,
				"available_qty": available,
			}
			if batch_no:
				error["batch_no"] = batch_no
			errors.append(error)

	return errors


# //// Neoffice — kept (upstream v3.0.0 deleted this function): the till's stock check before the payment (_should_block, ruling 82).
@lru_cache(maxsize=1)
def _item_has_allow_negative_stock_field():
	"""Check whether Item doctype has an allow_negative_stock field."""
	try:
		return frappe.get_meta("Item").has_field("allow_negative_stock")
	except Exception:
		return False


# //// Neoffice — kept (upstream v3.0.0 deleted this function): the till's stock check before the payment (_should_block, ruling 82); test_invoices_stock reads it.
def _get_item_negative_stock_allow_set(items):
	"""Return set of item codes that allow negative stock at Item level."""
	if not items or not _item_has_allow_negative_stock_field():
		return set()

	item_codes = list({d.get("item_code") for d in items if d.get("item_code")})
	if not item_codes:
		return set()

	return set(
		frappe.get_all(
			"Item",
			filters={"name": ["in", item_codes], "allow_negative_stock": 1},
			pluck="name",
		)
		or []
	)


def _should_block(pos_profile):
	"""Check if sale should be blocked for insufficient stock."""
	# //// Neoffice — « Block a sale beyond the stock » means what it says (NeoResto lot 1, task 13, ruling
	# //// 82). Where the site refuses negative stock, the till blocks whatever its box says: ERPNext would
	# //// refuse to book the sale. Where the site allows it, the box decides, read as it is ticked (no value:
	# //// blocks, the field's default); no till named, the site decides, as upstream. Upstream let every sale
	# //// go where the site allowed negative stock, before reading the box, and read the box `or 1` (an
	# //// unticked box still blocked). The till's POS Settings.allow_negative_stock is the site's setting
	# //// (pos_settings._site_allows_negative_stock).
	if not cint(frappe.db.get_single_value("Stock Settings", "allow_negative_stock") or 0):
		return True
	if not pos_profile:
		return False
	# //// Neoffice — the box as it is ticked; no value: blocks (see above).
	block_sale = frappe.db.get_value("POS Profile", pos_profile, "posa_block_sale_beyond_available_qty")
	return True if block_sale is None else bool(cint(block_sale))

# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone

# //// Neoffice — added (no upstream equivalent): the refusal of a sale that goes beyond the stock, with the list the till shows. It is the error ERPNext itself raises for a
# //// negative stock (NegativeStockError, a ValidationError), so that what reads the refusal (the till, and upstream's own tests of the checkout) reads the same whoever refused it.
def _refuse_the_sale_beyond_the_stock(errors):
	from erpnext.stock.stock_ledger import NegativeStockError

	# //// Neoffice — ours: the stock check is a function of its own, asked again at the payment
	frappe.throw(frappe.as_json({"errors": errors}), NegativeStockError)


# //// Neoffice — kept (upstream v3.0.0 deleted this function): the till's stock check before the payment (_should_block, ruling 82).
def _validate_stock_on_invoice(invoice_doc):
	"""Validate stock availability before submission."""
	if invoice_doc.doctype == "Sales Invoice" and not cint(getattr(invoice_doc, "update_stock", 0)):
		return

	# Collect all stock items to check
	items_to_check = [d.as_dict() for d in invoice_doc.items if d.get("is_stock_item")]

	# Include packed items if present
	if hasattr(invoice_doc, "packed_items"):
		items_to_check.extend([d.as_dict() for d in invoice_doc.packed_items])

	# Check for stock errors
	errors = _collect_stock_errors(items_to_check)

	# Throw error if stock insufficient and blocking is enabled
	if errors and _should_block(invoice_doc.pos_profile):
		# //// Neoffice — refused with ERPNext's own error for a stock below zero, carrying the list of lines the till shows
		_refuse_the_sale_beyond_the_stock(errors)


def _auto_set_return_batches(invoice_doc):
	"""Assign batch numbers for return invoices without a source invoice.

	When an item requires a batch number, this function allocates the first
	available batch in FIFO order. If no batches exist in the selected
	warehouse, an informative error is raised.
	"""
	if not invoice_doc.get("is_return") or invoice_doc.get("return_against"):
		return

	for d in invoice_doc.items:
		if not d.get("item_code") or not d.get("warehouse"):
			continue

		has_batch = frappe.db.get_value("Item", d.item_code, "has_batch_no")
		if has_batch and not d.get("batch_no"):
			batch_list = get_batch_qty(item_code=d.item_code, warehouse=d.warehouse) or []
			batch_list = [b for b in batch_list if flt(b.get("qty")) > 0]

			if batch_list:
				# FIFO: batches are already sorted by posting/expiry in ERPNext
				d.batch_no = batch_list[0].get("batch_no")
			else:
				frappe.throw(_("No batches available in {0} for {1}.").format(d.warehouse, d.item_code))


# ==========================================
# Validation Functions
# ==========================================


# //// Neoffice — added function (no upstream equivalent): see the customer created for an unknown name below.
def _leaf_customer_group():
	"""The Customer Group of Selling Settings when it is not a group, else the first one that is not."""
	group = frappe.db.get_single_value("Selling Settings", "customer_group")
	if group and not frappe.db.get_value("Customer Group", group, "is_group"):
		return group
	return frappe.db.get_value("Customer Group", {"is_group": 0}, "name", order_by="name") or "All Customer Groups"


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def validate_cart_items(items, pos_profile: str | None = None):
	"""Validate cart items for available stock.

	Returns a list of item dicts where requested quantity exceeds availability.
	This can be used on the front-end for pre-submission checks.
	"""
	# //// Neoffice — stock and prices of the cart's items, for the till (useInvoice): only the till's
	# //// users may call it (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user(pos_profile)
	if isinstance(items, str):
		items = json.loads(items)

	if pos_profile and not frappe.db.exists("POS Profile", pos_profile):
		pos_profile = None

	if not _should_block(pos_profile):
		return []

	errors = _collect_stock_errors(items)
	if not errors:
		return []

	return errors


# //// Neoffice — added (no upstream equivalent). The doctype a till returns against. The two return endpoints
# //// took it from the request and read it with the query builder, which checks no right: a cashier read
# //// Delivery Notes and POS Invoices (maintenance#2296).
def _require_returnable_doctype(doctype):
	if doctype != "Sales Invoice":
		frappe.throw(_("Not permitted"), frappe.PermissionError)


# //// Neoffice — added (no upstream equivalent). The return search reads with the query builder, past the
# //// rows' permissions: it is kept here to what the caller may read at the till (maintenance#2296). A
# //// cashier finds a sale of another till of the company, which a shop with two tills needs; his User
# //// Permissions on Company, POS Profile and Customer cut in, as `/api/resource` cuts them in; and an
# //// account a POS Profile User row brings to the till, with no right on invoices, reads the invoices of its
# //// tills.
def _within_the_reach_of_the_till(query, si, pos_profile=None):
	from frappe.permissions import get_user_permissions

	from pos_next.api.cash_entry import is_till_manager, reads_sales_invoices

	user = frappe.session.user
	kept_to = get_user_permissions(user)
	columns = (("Company", si.company), ("POS Profile", si.pos_profile), ("Customer", si.customer))
	for doctype, column in columns:
		allowed = [
			row.doc for row in kept_to.get(doctype) or [] if row.applicable_for in (None, "", "Sales Invoice")
		]
		if allowed:
			query = query.where(column.isin(allowed))
	if pos_profile:
		query = query.where(si.company == frappe.db.get_value("POS Profile", pos_profile, "company"))
	if not is_till_manager() and not reads_sales_invoices():
		assigned = frappe.get_all("POS Profile User", filters={"user": user}, pluck="parent")
		query = query.where(si.pos_profile.isin(assigned or [""]))
	return query


# //// Neoffice — the most invoices one call lists: `limit` came straight from the request (maintenance#2296).
# //// The dialog asks for 50.
RETURNABLE_INVOICES_MAX = 500


def _currency_precision(currency):
	"""Decimal places for money in ``currency`` (from its number format, not System Settings)."""
	from frappe.utils import get_number_format_info

	number_format = (
		(currency and frappe.db.get_value("Currency", currency, "number_format", cache=True))
		or frappe.db.get_default("number_format")
		or "#,###.##"
	)
	return get_number_format_info(number_format)[2]


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296, #2838).
def validate_return_items(original_invoice_name: str | None, return_items, doctype="Sales Invoice"):
	"""Ensure that return items do not exceed the quantity from the original invoice.
	Also validates return time frame based on POS Settings.

	A plain read, for the screen to check a return before it is made. The check that guards the
	return being saved is ``_validate_return_items(..., lock=True)``.
	"""
	# //// Neoffice — the items an invoice sold, for the till (its update_invoice and submit_invoice):
	# //// only the till's users may call it (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	# //// Neoffice — the table is named by the code, not by the request: the query builder reads any table of
	# //// that shape (maintenance#2296)
	_require_returnable_doctype(doctype)
	# //// Neoffice — the invoice returned is of a company the caller is bound to, if he is (maintenance#2838)
	from pos_next.api.cash_entry import require_bound_company

	require_bound_company(frappe.db.get_value(doctype, original_invoice_name, "company"))
	return _validate_return_items(original_invoice_name, return_items, doctype)


def _validate_return_items(original_invoice_name, return_items, doctype="Sales Invoice", lock=False):
	# //// Neoffice — ours: a till returns Sales Invoices only (#2296), upstream's text also serves a POS Invoice
	"""Quantity and time-frame checks for a return.

	Uses query builder for parameterized queries. Fetches invoice details, original
	item quantities, and already-returned quantities in 3 queries total.

	``lock``: serialise returns of one original. Two returns made at the same time both read the
	quantities returned so far, both find room, and together return more than was sold. With
	``lock`` the original invoice row is locked first (a second return waits for the first to
	finish), and the already-returned quantities are then read so that they include every return
	committed so far: under REPEATABLE READ a plain read would still show the state from before the
	wait. (A locking read would, but it takes gap locks on the return_against index: two returns of
	neighbouring invoices then deadlock on their inserts, and the return dialog has no retry.)
	"""
	from frappe.query_builder.functions import Abs, Sum
	from frappe.utils import date_diff, getdate

	if isinstance(return_items, str):
		return_items = json.loads(return_items)

	# //// Neoffice — ours: a till returns Sales Invoices only (#2296), upstream's text also serves a POS Invoice
	if lock:
		# Lock order for every return: this row, then the rows read below, then the new return.
		frappe.db.get_value(doctype, original_invoice_name, "name", for_update=True)

	# //// Neoffice — ours: a till returns Sales Invoices only (#2296), upstream's text also serves a POS Invoice
	# Fetch invoice pos_profile and posting_date for validation
	si = frappe.qb.DocType(doctype)
	# //// Neoffice — ours: a till returns Sales Invoices only (#2296), upstream's text also serves a POS Invoice
	invoice_data = (
		frappe.qb.from_(si)
		.select(si.pos_profile, si.posting_date, si.currency)
		.where(si.name == original_invoice_name)
		# //// Neoffice — ours: a till returns Sales Invoices only (#2296), upstream's text also serves a POS Invoice
	).run(as_dict=True)

	if not invoice_data:
		return {"valid": False, "message": _("Invoice {0} not found").format(original_invoice_name)}

	invoice_info = invoice_data[0]

	# Check return validity period from POS Settings
	if invoice_info.pos_profile:
		return_validity_days = cint(
			frappe.db.get_value(
				"POS Settings", {"pos_profile": invoice_info.pos_profile}, "return_validity_days"
			)
			or 0
		)

		if return_validity_days > 0:
			days_since_invoice = date_diff(getdate(nowdate()), getdate(invoice_info.posting_date))
			if days_since_invoice > return_validity_days:
				return {
					"valid": False,
					"message": _(
						"Return period has expired. Invoice {0} was created {1} days ago. "
						"Returns are only allowed within {2} days of purchase."
					).format(original_invoice_name, days_since_invoice, return_validity_days),
				}

	# Aggregate original item quantities by item_code and by row name
	si_item = frappe.qb.DocType(f"{doctype} Item")
	original_items = (
		frappe.qb.from_(si_item)
		.select(si_item.name, si_item.item_code, si_item.qty, si_item.rate)
		.where(si_item.parent == original_invoice_name)
	).run(as_dict=True)

	# Aggregate quantities already returned from previous return invoices
	ret_si = frappe.qb.DocType(doctype)
	ret_item = frappe.qb.DocType(f"{doctype} Item")

	# //// Neoffice — ours: a till returns Sales Invoices only (#2296), upstream's text also serves a POS Invoice
	returned_qty_query = (
		frappe.qb.from_(ret_si)
		.inner_join(ret_item)
		.on(ret_item.parent == ret_si.name)
		.select(
			ret_item.item_code,
			# //// Neoffice — ours: a till returns Sales Invoices only (#2296), upstream's text also serves a POS Invoice
			ret_item.sales_invoice_item,
			Sum(Abs(ret_item.qty)).as_("returned_qty"),
		)
		.where(
			(ret_si.return_against == original_invoice_name)
			& (ret_si.docstatus == 1)
			& (ret_si.is_return == 1)
		)
		# //// Neoffice — ours: a till returns Sales Invoices only (#2296), upstream's text also serves a POS Invoice
		.groupby(ret_item.item_code, ret_item.sales_invoice_item)
	)
	if lock and frappe.db.db_type == "mariadb":
		returned_qty_data = _read_committed(returned_qty_query)
	else:
		# (Other databases read the latest committed data on every statement, once the row lock is held.)
		returned_qty_data = returned_qty_query.run(as_dict=True)

	return _check_return_quantities(
		original_invoice_name,
		original_items,
		returned_qty_data,
		return_items,
		# //// Neoffice — ours: a till returns Sales Invoices only (#2296), upstream's text also serves a POS Invoice
		precision=_currency_precision(invoice_info.currency),
	)


def _read_committed(query):
	"""Run a SELECT on a short-lived second connection: it sees everything committed so far.

	Used only after the original invoice row is locked, so no other return of it can commit while
	this runs. The connection takes no locks and holds none of this request's transaction.
	"""
	sql, params = query.walk()  # frappe's query builder: the statement and its bound values
	connection = frappe.db.get_connection()
	try:
		connection.autocommit(True)
		with connection.cursor() as cursor:
			cursor.execute(sql, params)
			columns = [column[0] for column in cursor.description]
			return [frappe._dict(zip(columns, row)) for row in cursor.fetchall()]
	finally:
		connection.close()


# //// Neoffice — added (no upstream equivalent): what a quantity is rounded to before it is compared, the six decimals upstream's window rounds to
QUANTITY_PRECISION = 6


def _check_return_quantities(
	original_invoice_name,
	original_items,
	returned_qty_data,
	return_items,
	link_field="sales_invoice_item",
	precision=2,
):
	"""Pure row / item quantity and rate checks for ``validate_return_items`` (no DB access).

	``original_items``: rows of the original invoice (name, item_code, qty, rate).
	``returned_qty_data``: already-returned qty grouped by (item_code, ``link_field``).
	``return_items``: the new return's rows (item_code, qty, rate, ``link_field``).
	``precision``: money precision of the invoice currency, used for the rate check.
	"""
	original_item_qty = {}
	original_row_qty = {}
	original_row_item = {}
	original_row_rate = {}
	for item in original_items:
		original_item_qty[item.item_code] = original_item_qty.get(item.item_code, 0) + flt(item.qty)
		original_row_qty[item.name] = flt(item.qty)
		original_row_item[item.name] = item.item_code
		original_row_rate[item.name] = flt(item.get("rate"))

	# Subtract returned quantities (by row when linked, else by item_code)
	for row in returned_qty_data:
		qty = flt(row.returned_qty)
		linked_row = row.get(link_field)
		if linked_row and linked_row in original_row_qty:
			original_row_qty[linked_row] -= qty
		if row.item_code in original_item_qty:
			original_item_qty[row.item_code] -= qty

	# Validate new return items
	for position, item in enumerate(return_items, start=1):
		item_code = item.get("item_code")
		return_qty = abs(flt(item.get("qty", 0), QUANTITY_PRECISION))  # //// Neoffice — see remaining_row
		row_ref = item.get(link_field)
		row_no = item.get("idx") or position

		# Every return row must point at the original row it refunds: the row
		# fixes both the quantity left and the rate the customer actually paid.
		if not row_ref:
			return {
				"valid": False,
				"message": _("Row #{0}: return item {1} is not linked to a row of invoice {2}").format(
					row_no, item_code, original_invoice_name
				),
			}

		if row_ref not in original_row_item:
			return {
				"valid": False,
				"message": _("Return item link {0} does not belong to invoice {1}").format(
					row_ref, original_invoice_name
				),
			}
		if item_code and original_row_item[row_ref] != item_code:
			return {
				"valid": False,
				"message": _("Return item {0} does not match original row {1} ({2})").format(
					item_code, row_ref, original_row_item[row_ref]
				),
			}
		# ERPNext skips its own rate check for Moving Average items, so the
		# POS checks every row here, whatever the valuation method.
		return_rate = flt(abs(flt(item.get("rate"))), precision)
		# //// Neoffice — both as amounts: a line sold at a negative price (a deposit taken off a bill) goes back at that price
		original_rate = flt(abs(original_row_rate[row_ref]), precision)
		if return_rate > original_rate:
			return {
				"valid": False,
				"message": _(
					"Row #{0}: return rate {1} for item {2} is higher than the rate {3} it was sold at"
				).format(row_no, return_rate, item_code, original_rate),
			}

		# //// Neoffice — what is left, as a quantity: 1.02 + 0.43 - 1.02 is 0.4299999999999999, and the whole return of two pieces of one cheese was
		# //// refused, a time in four. Upstream compares the bare sums (its develop bd837996 too); goes when it rounds what is left (29.12.2026).
		remaining_row = flt(original_row_qty.get(row_ref, 0), QUANTITY_PRECISION)
		if return_qty > remaining_row:
			return {
				"valid": False,
				"message": _(
					"You are trying to return more quantity for item {0} than remains on that line."
				).format(item_code),
			}
		original_row_qty[row_ref] = remaining_row - return_qty

		remaining = flt(original_item_qty.get(item_code, 0), QUANTITY_PRECISION)  # //// Neoffice — see remaining_row
		if return_qty > remaining:
			return {
				"valid": False,
				"message": _("You are trying to return more quantity for item {0} than was sold.").format(
					item_code
				),
			}
		original_item_qty[item_code] = remaining - return_qty

	return {"valid": True}


# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
# ==========================================
# Invoice Management (Two-Step Flow)
# ==========================================


# //// Neoffice — added (no upstream equivalent). update_invoice and submit_invoice save and submit with
# //// permissions off, on the document type, till and draft their payload names, so only the till writes:
# //// a desk account with access to the POS Profile the payload carries (without one, to the profile of
# //// the draft it names; both when they differ), on the two document types the till sends. A portal
# //// account is refused before anything is read.
_TILL_DOCTYPES = ("Sales Invoice", "Sales Order")


# //// Neoffice — added (no upstream equivalent): the till-write check described above.
# //// Neoffice — « Returns are allowed » (POS Settings.allow_return) is the till's own switch: unticked, the till offers no
# //// return and the server takes none (bvisible/neoffice-maintenance#3063, decision of 01.12.2026). Upstream read it nowhere, and every till took returns whatever it said;
# //// its default is 1 now and the patch the_tills_keep_their_returns ticked it on the tills that existed. A till with no
# //// POS Settings of its own takes returns, as the till's own defaults say (constants.DEFAULT_POS_SETTINGS).
def returns_allowed(pos_profile) -> bool:
	if not pos_profile:
		return True
	value = frappe.db.get_value("POS Settings", {"pos_profile": pos_profile}, "allow_return")
	return value is None or bool(cint(value))

# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone

def _refuse_a_return_the_till_does_not_take(pos_profile) -> None:
	if not returns_allowed(pos_profile):
		frappe.throw(
			# //// Neoffice — the switch named by its own words, « Les retours sont autorisés » (maintenance#3063)
			_("Returns are not allowed at this till: tick « Returns are allowed » in its settings."),
			title=_("Returns not allowed"),
		)  # //// Neoffice — ours, see above


# //// Neoffice — `a_vanished_draft_is_not_found`: the payment of a draft that no longer exists is answered DoesNotExistError (see the check below)
def _require_till_document(payload, a_vanished_draft_is_not_found=False):
	from pos_next.api.cash_entry import require_system_user, require_till_access

	require_system_user()
	payload = payload if isinstance(payload, dict) else {}
	doctype = payload.get("doctype", "Sales Invoice")
	if doctype not in _TILL_DOCTYPES:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	pos_profile = payload.get("pos_profile")
	# //// Neoffice — the order a payment settles is named too, and asked the same right (24.12.2026). A sale that names two documents would have one of them pass unseen
	name = payload.get("name") or payload.get("pays_order")
	if payload.get("name") and payload.get("pays_order"):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	# //// Neoffice — a document is named by a text: a list would be a filter of the lookups below
	# //// (maintenance#2296).
	if name and not isinstance(name, str):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	stored_profile = None
	if name and isinstance(name, str) and frappe.get_meta(doctype).has_field("pos_profile"):
		stored_profile = frappe.db.get_value(doctype, name, "pos_profile")
	# //// Neoffice — the till pays a draft by its name alone, and when that draft was deleted since (old drafts are cleaned up) it makes it again from the cart on the
	# //// DoesNotExistError the answer carries (useInvoice.js). The gate below, which has no till to read from a name that is no more, said « Not permitted »
	# //// instead, and the cashier could not pay. A name nobody holds is answered as such (a document that exists is gated as before).
	if (
		a_vanished_draft_is_not_found
		and name
		and not payload.get("items")
		and not pos_profile
		and not stored_profile
		and not frappe.db.exists(doctype, name)
	):
		frappe.throw(  # //// Neoffice — ours, see above
			_("{0} {1} no longer exists. Send the cart again.").format(doctype, name),
			exc=frappe.DoesNotExistError,
			title="DRAFT_NOT_FOUND",
		)
	# //// Neoffice — the till shows the reason beside the sale it keeps: « Not permitted » told nobody what to do with it (26.12.2026)
	try:
		require_till_access(pos_profile or stored_profile)
	except frappe.PermissionError:
		if not payload.get("offline_id"):
			raise
		_refuse_the_sale_of_another_till()
	if pos_profile and stored_profile and stored_profile != pos_profile:
		require_till_access(stored_profile)
	# //// Neoffice — what no till made is no till's: the gate read the POS Profile of the PAYLOAD, so a till
	# //// user rewrote and submitted, with permissions off, a draft of the desk, a Sales Order or an invoice,
	# //// with no right on it. Such a document asks its own right, and a till's own stays the till's
	# //// (maintenance#2296).
	if name and not stored_profile and frappe.db.exists(doctype, name):
		frappe.has_permission(doctype, "write", doc=name, throw=True)
	# //// Neoffice — and a till takes a return only where its settings allow returns (returns_allowed above,
	# //// bvisible/neoffice-maintenance#3063, decision of 01.12.2026): the payload says it is one, or the draft it names is one.
	is_return = cint(payload.get("is_return"))
	if not is_return and name and stored_profile and frappe.get_meta(doctype).has_field("is_return"):
		is_return = cint(frappe.db.get_value(doctype, name, "is_return"))
	if is_return:
		_refuse_a_return_the_till_does_not_take(pos_profile or stored_profile)
	# //// Neoffice — and a till takes Sales Orders where its settings say so (the cart's choice shows on that
	# //// setting), or from whoever may write them anyway (maintenance#2296).
	till = {"pos_profile": pos_profile or stored_profile}
	if doctype == "Sales Order" and not cint(
		frappe.db.get_value(DOCTYPE_POS_SETTINGS, till, "allow_sales_order")
	):
		frappe.has_permission("Sales Order", "write", throw=True)
	# //// Neoffice — a sale is rung up in the shift of the person who rings it up (13.12.2026). The payload names the shift, and nothing
	# //// checked whose it was: a cashier could put a sale in a colleague's shift, whose closing then counted money the colleague never took
	# //// (8.00 in a colleague's expected cash, in a trial). A shift of another user is refused; a till manager may still name any shift.
	shift = payload.get("posa_pos_opening_shift")
	if shift:
		from pos_next.api.cash_entry import is_till_manager

		if (
			not is_till_manager()
			# //// Neoffice — one made without the network was rung up by him, and stayed on a tablet a colleague has signed in on since: he only sends it (24.12.2026, shifts.proves_a_sale_of_the_shift)
			and not _made_in_this_shift(payload, shift, pos_profile)
			and (
				not isinstance(shift, str)
				or frappe.db.get_value("POS Opening Shift", shift, "user") != frappe.session.user
			)
		):
			# //// Neoffice — the till shows the reason beside the sale it keeps
			if payload.get("offline_id"):
				frappe.throw(
					_("This sale was made in a colleague's session. Sign in with that account, or have a till manager send it."),
					frappe.PermissionError,
				)
			frappe.throw(_("Not permitted"), frappe.PermissionError)


# //// Neoffice — added (no upstream equivalent), see the check above
def _made_in_this_shift(payload, shift, pos_profile) -> bool:
	from pos_next.api.shifts import proves_a_sale_of_the_shift

	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	return bool(payload.get("offline_id")) and proves_a_sale_of_the_shift(payload.get("shift_proof"), shift, pos_profile)


# //// Neoffice — added (no upstream equivalent), 14.12.2026. Cash in and out, expenses and payments on an invoice were refused on
# //// a closed session; a sale was not: a screen left open after « close all sessions » kept selling into a session that no closing
# //// and no recap would ever count. The till reads the error's name and takes the cashier to a new session.
class ShiftClosedError(frappe.ValidationError):
	pass


# //// Neoffice — added (no upstream equivalent), see _reusable_draft (24.12.2026)
class CheckoutAlreadyCompletedError(frappe.ValidationError):
	pass


def _refuse_a_sale_on_a_closed_session(shift):
	"""Refuse a new sale on a closed session. The callers never ask it for money already received: a sale made offline and
	synced late, or a sale already submitted that the till asks about again."""
	if not (shift and isinstance(shift, str)):
		return
	# //// Neoffice — added function of ours (see above it); upstream's return guards that stand here are not taken, ours are elsewhere
	opening = frappe.db.get_value(
		"POS Opening Shift", shift, ["docstatus", "status", "pos_closing_shift"], as_dict=True
	)
	# //// Neoffice — added function of ours (see above it); upstream's return guards that stand here are not taken, ours are elsewhere
	if opening and (opening.docstatus == 2 or opening.status == "Closed" or opening.pos_closing_shift):
		frappe.throw(
			_("This session is closed. Open a new session to keep selling."),
			exc=ShiftClosedError,
		)  # //// Neoffice — ours, see above


# //// Neoffice — added (no upstream equivalent), 25.12.2026. The draft step of a payment says it (POS/src/composables/useInvoice.js, restaurant/settlement.py): the money comes with the booking.
# //// Upstream writes the payment on the draft, then books the draft by its name. The order of a table is that draft and it outlives a payment that fails: refused by the site, or left between
# //// the two steps by the network, its money stayed on it, the table said « already paid » of a sale nobody had booked, and it could be neither paid, cancelled nor settled at the closing.
PAYMENTS_AT_THE_BOOKING = "payments_at_the_booking"


def _put_the_payments_on(invoice_doc, payments):
	"""Write the money of an order in the transaction that books it: the payments of the till (none for a sale on the customer's account), beside what a guest has paid from a phone."""
	if not isinstance(payments, list) or not all(isinstance(row, dict) for row in payments):
		frappe.throw(_("Invalid invoice format"))
	invoice_doc.set("payments", [*payments, *_guest_payments_to_keep(invoice_doc, payments)])


# //// Neoffice — added (no upstream equivalent), 25.12.2026. ERPNext books a change only on a sale that has a cash payment. The bill of a table its guests paid from a phone has none: when a dish
# //// is taken off afterwards, the till gives the difference back from its drawer. The customer's account kept it as a credit, and the drawer was short of it at the closing.
def _let_the_drawer_give_the_change(invoice_doc):
	"""Write a cash payment of nothing on a table's bill paid beyond its total, when it has no cash payment."""
	from pos_next.restaurant.settlement import cash_mode_of

	if not invoice_doc.get("restaurant_table") or cint(invoice_doc.get("is_return")):
		return
	total = flt(invoice_doc.rounded_total) or flt(invoice_doc.grand_total)  # //// Neoffice — ours, see above
	if sum(flt(row.amount) for row in invoice_doc.payments) <= total:
		return
	cash = cash_mode_of(invoice_doc.pos_profile)
	if cash and not any(row.mode_of_payment == cash or row.get("type") == "Cash" for row in invoice_doc.payments):
		invoice_doc.append("payments", {"mode_of_payment": cash, "type": "Cash", "amount": 0})
		_set_payment_accounts(invoice_doc.payments, invoice_doc.company)


# //// Neoffice — added (no upstream equivalent). The payment rows a guest or a phone already paid, kept across the till's
# //// save and submit, which replace the whole `payments` table with the till's rows (8bf46a28): a row of a mode the till
# //// does not pay with, as before; and, since the phone pays its cart in the shop (lot 4), a row a guest's settled Payment
# //// Intent of this invoice booked, whatever its mode. The phone's card money is booked under the mode the till pays the
# //// rest by card with (« Carte de crédit » on a Wallee site), and the till's row of that mode dropped it: the sale lost
# //// what the customer had paid. A guest's intent carries the session's token; the till's own terminal payments carry
# //// none and keep the old rule, so that they are never counted twice.
def _guest_payments_to_keep(invoice_doc, incoming_payments):
	incoming_payments = incoming_payments or []
	pos_payment_modes = {p.get("mode_of_payment") for p in incoming_payments if p.get("mode_of_payment")}
	incoming_references = {p.get("reference_no") for p in incoming_payments if p.get("reference_no")}
	settled = _guest_settled_references(invoice_doc.name)
	kept = []
	for row in invoice_doc.payments:
		if flt(row.amount) <= 0:
			continue
		by_a_guest = (
			bool(row.reference_no)
			and row.reference_no in settled
			and row.reference_no not in incoming_references
		)
		if row.mode_of_payment not in pos_payment_modes or by_a_guest:
			kept.append(
				{
					"mode_of_payment": row.mode_of_payment,
					"amount": row.amount,
					"account": row.account,
					**({"reference_no": row.reference_no} if row.reference_no else {}),
					# //// Neoffice — and the notes of another currency it was paid with (asked on 2026-12-21)
					**carried(row),
				}
			)
	return kept


def _guest_settled_references(invoice_name):
	"""The references a guest's settled Payment Intents of the invoice are booked under (the provider's id, else the intent's name)."""
	# //// Neoffice — the rule lives in pos_next.paid_online, which the closing reads for all the sales of a shift at once (maintenance#2485)
	from pos_next.paid_online import guest_settled_references

	return guest_settled_references([invoice_name]).get(invoice_name, set())

# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone

# //// Neoffice — POST only: a write that commits, and a GET is not checked against CSRF, so a link followed
# //// from another site wrote with the session of whoever opened it. The till posts (frappe-ui's `call` and
# //// `createResource`) (maintenance#2296).
@frappe.whitelist(methods=["POST"])
def update_invoice(data: str | dict):
	"""Create or update the invoice draft of a cart (checkout step 1).

	Returns the draft's name and totals only. The client sends just the name to ``submit_invoice``, which
	loads the draft itself: the whole document is neither useful to the client nor trusted when it comes back.
	"""
	cart = _json_arg(data)
	if not isinstance(cart, dict):
		frappe.throw(_("Invalid invoice format"))
	# //// Neoffice — only the till writes (_require_till_document, above): checked before the draft is built, so a refusal is not logged as an "Update Invoice Error".
	_require_till_document(cart)
	# //// Neoffice — a send of a table's order that was written before, whose answer the till never had (the network was cut), is not written a second time (24.12.2026). Asked before
	# //// the session: what is written already asks for no open session.
	from pos_next.restaurant import orders_for_a_cut, shared_orders

	table, pos_profile = cart.get("restaurant_table"), cart.get("pos_profile")
	# //// Neoffice — a till that joins what it saves also keeps the orders of its tables on its device: the one it saves goes back with the answer. A payment closes it (24.12.2026)
	keeps_the_order = shared_orders.READ in cart and "payments" not in cart
	send = shared_orders.clean_send(cart.pop(shared_orders.SEND, None))
	if send and shared_orders.already_written(send, pos_profile):
		order = shared_orders.order_of_the_send(cart)
		return {
			"already_written": True,
			**({"name": order} if order else {}),
			**(orders_for_a_cut.with_the_answer(order, table, pos_profile) if keeps_the_order else {}),
		}
	# //// Neoffice — and no order is saved on a closed session (_refuse_a_sale_on_a_closed_session, above)
	_refuse_a_sale_on_a_closed_session(cart.get("posa_pos_opening_shift"))
	saved = _save_draft(cart)
	# //// Neoffice — nothing is left of an order whose last dish was taken off (see `shared_orders.join` in _save_draft)
	if not saved:
		return {"cancelled": True}
	return {
		**_draft_summary(saved),
		**(orders_for_a_cut.with_the_answer(saved.name, saved.get("restaurant_table"), pos_profile) if keeps_the_order else {}),
	}


# //// Neoffice — added (no upstream equivalent). An order validated without the network waits on the device, and the waiter may give it up (24.12.2026). When it was sent and nobody answered, the
# //// till cannot tell him that the kitchen will never have it: the site says whether it does, and never writes it otherwise.
@frappe.whitelist(methods=["POST"])
def give_up_order(data: str | dict):
	"""Give up an order that waits on a till: ``{"written": bool, "name"?}``, whether one of its sends had been written, and the order it went to."""
	cart = _json_arg(data)
	if not isinstance(cart, dict):
		frappe.throw(_("Invalid invoice format"))
	_require_till_document(cart)
	from pos_next.restaurant import shared_orders

	return shared_orders.given_up(cart)


# //// Neoffice — added (no upstream equivalent): asked by the till just before it takes the money of an appointment or of a phone's cart (pos_next/collected_elsewhere.py, 28.12.2026)
@frappe.whitelist()
def sale_to_collect(name: str, pos_profile: str) -> dict:
	"""Where a sale prepared before its payment stands: still to collect, with what was paid on it, or collected since, and by whom."""
	_require_till_document({"name": name, "pos_profile": pos_profile})
	return collected_elsewhere.state_of(name)


def _draft_summary(invoice_doc) -> dict:
	return {
		"name": invoice_doc.name,
		"doctype": invoice_doc.doctype,
		"docstatus": invoice_doc.docstatus,
		"total": invoice_doc.total,
		"net_total": invoice_doc.net_total,
		"grand_total": invoice_doc.grand_total,
		"paid_amount": invoice_doc.get("paid_amount") or 0,
		"outstanding_amount": invoice_doc.get("outstanding_amount") or 0,
		# //// Neoffice — what another device had changed of the order, joined to this save (24.12.2026)
		**({"changed_elsewhere": changed} if (changed := invoice_doc.flags.get("changed_elsewhere")) else {}),
	}


# //// Neoffice — with_its_booking: the draft of a sale that is booked in the same request (submit_invoice with a whole cart, the sale a device kept while the network was cut), 25.12.2026
def _save_draft(data: dict, with_its_booking=False):
	"""Build, validate and save the draft of a cart. Returns the saved document."""
	# //// Neoffice — the people seated at a table (NeoResto lot 1, covers): the till may send `restaurant_covers` with the order. It is checked here, before the
	# //// try, like the till's gate: a number nobody can seat (-1, 100, "abc", 2.5) is refused and not logged as an "Update Invoice Error". A payload without the
	# //// key leaves the stored number alone; one with it stores it (0 or nothing: none), after the save below.
	from pos_next.restaurant import covers as covers_module
	from pos_next.restaurant import direct_service
	from pos_next.restaurant import notes as notes_module

	covers_sent = isinstance(data, dict) and covers_module.FIELD in data
	covers_to_store = covers_module.clean_covers(data.get(covers_module.FIELD)) if covers_sent else None
	# //// Neoffice — the beeper handed to the guest (NeoResto, beepers layer 1): the till may send `restaurant_beeper` with the order, checked here like the covers (a number nobody owns
	# //// is refused before the try). A payload without the key leaves the stored number alone; one with it stores it (0 or nothing: none), after the save below, once the restaurant has agreed.
	from pos_next.restaurant import beepers as beepers_module

	beeper_sent = isinstance(data, dict) and beepers_module.FIELD in data
	beeper_to_store = beepers_module.clean(data.get(beepers_module.FIELD)) if beeper_sent else None
	# //// Neoffice — the notes of a table (NeoResto lot 1, notes): a table may hold several open orders, one per party (.0, .1, .2). The till may send the order's rank
	# //// (`restaurant_note`, a whole number from 1 to 99) and its party's name (`restaurant_note_name`, absent = leave alone, empty or null = clear). Checked here, before the try, like the
	# //// covers: a rank nobody can open is refused and not logged as an "Update Invoice Error". Both are written after the save below, never through the document.
	note_asked = notes_module.clean_rank(data.get(notes_module.FIELD)) if isinstance(data, dict) else None
	note_name_sent = isinstance(data, dict) and notes_module.NAME_FIELD in data
	note_name_to_store = notes_module.clean_name(data.get(notes_module.NAME_FIELD)) if note_name_sent else None
	# //// Neoffice — an order of a table has several hands on it (asked on 24.12.2026): the till says what it had read of the order, and the save joins its changes to what
	# //// the others did since instead of putting the whole order back as this cart has it (pos_next/restaurant/shared_orders.py). None: a cart that says nothing, saved as ever.
	from pos_next.restaurant import shared_orders

	reading = shared_orders.take_the_reading(data)
	stored_order, changed_elsewhere = None, None
	timer = StepTimer("update_invoice")
	try:
		data = _strip_server_managed_fields(data)
		# //// Neoffice — the number of people, the rank and the party's name of the note are written after the save (below), never through the document: they are worked out once, above.
		# //// `data` is a copy here, so the caller's own payload keeps its keys.
		data.pop(covers_module.FIELD, None)
		data.pop(beepers_module.FIELD, None)
		data.pop(notes_module.FIELD, None)
		data.pop(notes_module.NAME_FIELD, None)
		# //// Neoffice — what the till says of the shop's discounts (pos_next/shop_discounts.py) is no field of the invoice: taken out of the payload here.
		shop_asked = shop_discounts.take_the_payload_keys(data)

		pos_profile = data.get("pos_profile")
		doctype = data.get("doctype", "Sales Invoice")

		# Ensure the document type is set
		data.setdefault("doctype", doctype)

		# The per-cart draft slot: first lock of this request, before anything is read or built. A
		# repeat of the same cart (a lost answer, a late request) updates the draft it already has
		# instead of making another one. Always removed from the payload: it is not a field.
		draft_key = _clean_draft_key(data.pop("draft_key", None))
		draft_row = None
		existing_draft = None
		reused_draft = False
		if draft_key and doctype == "Sales Invoice" and not data.get("name"):
			draft_row, existing_draft = _claim_draft_key(draft_key, pos_profile)
			# //// Neoffice — `of_a_cut`: a payment the network left in the middle, sent by the device it stayed on (24.12.2026)
			if existing_draft and _reusable_draft(existing_draft, pos_profile, of_a_cut=bool(data.get("offline_id"))):
				data["name"] = existing_draft
				reused_draft = True
		# //// Neoffice — the order this payment settles, named by the till that had it open (24.12.2026): found by its table alone, an order moved since was not found, and a sale made while
		# //// the network was cut was booked beside the open order, which stayed to be paid a second time
		# //// Neoffice — unless it is the second try of a sale whose draft was already written: that draft is its order (24.12.2026)
		pays_order = data.pop("pays_order", None)
		if doctype == "Sales Invoice" and not data.get("name"):
			if reading and reading.own_draft:
				data["name"] = reading.own_draft
			elif pays_order:
				data["name"] = shared_orders.still_open(pays_order)
		# //// Neoffice — collected at another till since this one took it: said in words, never saved over (pos_next/collected_elsewhere.py, 28.12.2026). An order of a table has its own
		# //// answer (shared_orders.join, below)
		elif doctype == "Sales Invoice" and not (reused_draft or reading or data.get("restaurant_table")):
			collected_elsewhere.refuse_what_is_collected(data["name"])

		# //// Neoffice — our callers may still send `pricing_rules` as a list (the restaurant settlement, a sale queued offline before the upgrade): it is put in the text
		# //// ERPNext stores before the check below. Upstream v3.0.0 deleted standardize_pricing_rules and refuses a list.
		standardize_pricing_rules(data.get("items"))

		# //// Neoffice — restaurant mode: kds_status is a Custom Field the fork adds to Sales
		# //// Invoice Item. Revalidating a table re-sends the cart and the incoming rows carry no
		# //// status, so a dish already Preparing / Delivered fell back to Pending on the kitchen
		# //// screen. The status is read back from BOTH the stored document and the payload before
		# //// the update (db5f4ead 2026-03-22, hardened by a5c19a43 2026-03-23).
		# Build a map of item_code -> kds_status from BOTH DB and frontend data
		existing_item_kds = {}
		has_kds_field = frappe.db.has_column("Sales Invoice Item", "kds_status")
		if has_kds_field:
			# From DB (most reliable source)
			if data.get("name"):
				for row in frappe.get_all(
					"Sales Invoice Item", filters={"parent": data["name"]}, fields=["item_code", "kds_status"]
				):
					if row.kds_status and row.kds_status != "Pending":
						existing_item_kds[row.item_code] = row.kds_status
			# From frontend data (in case cart items have kds_status set)
			for item_data in data.get("items", []):
				status = item_data.get("kds_status")
				if status and status != "Pending":
					existing_item_kds[item_data.get("item_code")] = status

		# //// Neoffice — restaurant mode: for restaurant tables, the existing draft is found when the name is missing
		if not data.get("name"):
			restaurant_table = data.get("restaurant_table")
			if restaurant_table:
				# //// Neoffice — the draft of THIS NOTE, not any draft of the table (NeoResto lot 1, notes): a table may hold several open orders and a save of one must never
				# //// land on, or overwrite, another. The note is the payload's rank, else the first; the table's row is locked while it is looked for, so that two tills opening
				# //// the same note at the same moment are served one after the other and the second finds the draft the first made.
				if doctype == "Sales Invoice":
					notes_module.lock_table(restaurant_table)
					table_draft = notes_module.draft_of_note(restaurant_table, note_asked or 1, lock=True)
					# //// Neoffice — the bill of guests who have left, paid while the network was cut, goes beside the order of those seated there since (24.12.2026)
					if table_draft and reading and shared_orders.is_of_other_guests(table_draft, data, reading):
						table_draft = None
						open_notes = notes_module.ranks_of_open_notes([restaurant_table]).get(restaurant_table, [])
						note_asked = notes_module.next_free_rank([rank for _name, rank in open_notes])
				else:
					# //// Neoffice — a Sales Order of the till has no notes: its table holds one open order, the latest saved
					table_draft = frappe.db.get_value(
						doctype,
						{"docstatus": 0, "restaurant_table": restaurant_table},
						"name",
						order_by="modified desc",
					)
				# //// Neoffice — the table's open note is the draft this save lands on, whatever the till sent as its name
				if table_draft:
					data["name"] = table_draft

		# //// Neoffice — what the others did of this order since the till read it (24.12.2026): their dishes stay, the ones they took off do not come back, and a value this cart
		# //// only repeats (the covers, the beeper, the group) is not written over theirs. A payment of an order that changed is refused: the guest was shown another bill.
		if reading:
			stored_order, changed_elsewhere = shared_orders.join(data, reading)
			# //// Neoffice — a bill already paid, none of whose dishes is left on its order: a sale of its own, on a free group of the table
			if changed_elsewhere and not stored_order:
				open_notes = notes_module.ranks_of_open_notes([data["restaurant_table"]]).get(data["restaurant_table"], [])
				note_asked = notes_module.next_free_rank([rank for _name, rank in open_notes])
			shared_orders.refuse_a_payment_of_a_changed_order(data, changed_elsewhere, reading)
			if not data.get("items"):
				# //// Neoffice — the waiter took off the last dish and nobody added one: the order is cancelled, with the checks of the till's own « cancel » (one that holds money stays).
				# //// One that was taken and emptied without the network never reached the site: there is nothing to cancel, nor to write.
				from pos_next.api.restaurant import cancel_table_order

				if stored_order:
					cancel_table_order(stored_order.name)
				return None
			if stored_order:
				covers_sent = covers_sent and not reading.repeats(covers_module.FIELD, covers_to_store)
				beeper_sent = beeper_sent and not reading.repeats(beepers_module.FIELD, beeper_to_store)
				if reading.repeats(notes_module.FIELD, note_asked):
					note_asked = None

		# //// Neoffice — the save of a note that already exists may change its rank (or its table): refused, translated, when another open order of the target table holds that
		# //// rank. A save that leaves the rank and the table as they are is never refused, whatever older data the table holds (NeoResto lot 1, notes).
		creating_a_draft = not data.get("name")
		note_table = data.get("restaurant_table")
		stored_note = None
		if doctype == "Sales Invoice" and notes_module.has_columns() and data.get("name"):
			stored_note = frappe.db.get_value(
				doctype, data["name"], ["restaurant_table", notes_module.FIELD], as_dict=True
			)
			note_table = note_table or (stored_note and stored_note.restaurant_table)
			if stored_note and note_table:
				stored_rank = notes_module.effective_rank(stored_note.get(notes_module.FIELD))
				target_rank = note_asked or stored_rank
				if note_table != stored_note.restaurant_table or target_rank != stored_rank:
					notes_module.refuse_a_rank_that_is_taken(note_table, target_rank, data["name"])

		# //// Neoffice — restaurant mode: the units of each line the kitchen has cooked and the runner has delivered (kitchen test of
		# //// 01.11, a line of six marked ready for four) are Custom Fields of the fork, like kds_status. The table's draft is rebuilt from
		# //// the cart at each save, so they are read back from the stored lines before the update and given to the new lines after it,
		# //// in the order of the lines and within each line's quantity (see the restore below). Without it, the waiter adding a drink
		# //// to a table would forget the four dishes the kitchen has already sent.
		cooked_before = _kds_unit_counters_of(data.get("name")) if has_kds_field else {}

		# //// Neoffice — the service families (NeoResto lot 1): a line the till sent with no decision is decided here, by the
		# //// one rule of pos_next.restaurant.service_families, against what the stored order already sent. A table's order goes
		# //// in the rhythm of the meal (drinks and the first food family now, the rest held); a takeaway, a counter order and
		# //// a site that sets no family send every line, as before. A line the till decided (the kitchen dialog's choice) is
		# //// kept. Each line leaves here with its family, which the document writes with the row. After the draft is found
		# //// (the stored order is read by its name) and before the document is built from the payload.
		from pos_next.restaurant import dish_way, served_on_the_spot, service_families

		# The lines of the stored draft as they are before this save rewrites them: what already left, and in which send
		# //// Neoffice — read FOR UPDATE: the room's call of a course (`restaurant.call_next_course`, the service rhythm) is not in the payload.
		# //// `decide_new_lines` gives it, and the mark of a line sent ahead, back to the lines the document is rebuilt from, so a call made
		# //// while this save runs must be seen, not lost (NeoResto lot 1, Daniel, 01.11)
		stored_lines = (
			service_families.stored_lines(data.get("name"), lock=True) if doctype == "Sales Invoice" else []
		)
		service_families.decide_new_lines(data, stored_lines)
		# //// Neoffice — what is typed at the counter and its station does not see there is served now: delivered, at no station (asked on 25.12.2026)
		served_there = served_on_the_spot.decide(data, stored_lines)

		# pricing_rules is the comma-separated text ERPNext stores. Both cashier screens (online and
		# offline sync) already send it that way: anything else is a client bug, so say so.
		for row in data.get("items") or []:
			if not isinstance(row.get("pricing_rules") or "", str):
				frappe.throw(
					_("Item {0}: pricing_rules must be text (comma-separated Pricing Rule names).").format(
						row.get("item_code")
					)
				)

		# //// Neoffice — the money comes with the booking (PAYMENTS_AT_THE_BOOKING, above): for every check before this line the payload is the payment it is, and the draft is saved without it
		if data.pop(PAYMENTS_AT_THE_BOOKING, None) and doctype == "Sales Invoice":
			data.pop("payments", None)

		# Create or update invoice
		# //// Neoffice — ours: `_save_draft` builds the draft; not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
		if data.get("name"):
			# for_update when the draft came from the slot: load the latest committed version, not
			# the snapshot from before the request that made it finished
			# //// Neoffice — or the order the cart was joined to, read under its lock already (24.12.2026)
			invoice_doc = stored_order or frappe.get_doc(doctype, data.get("name"), for_update=reused_draft)
			# //// Neoffice — guest ordering is ours: the customer may already have paid their own
			# //// order from their phone. invoice_doc.update() replaces the whole `payments` table
			# //// with the cashier's rows, which silently dropped that payment; the non-POS rows
			# //// are kept here and put back after the update (8bf46a28, 2026-04-01). Sales Order
			# //// has no `payments` child table (accessing it would AttributeError).
			guest_payments = []
			# //// Neoffice — only when the payload names payments, which update() then writes over the rows. « Validate » says nothing of them and
			# //// leaves them where they are: put back as well, what a guest had paid was counted twice at each round the waiter added (24.12.2026)
			if doctype == "Sales Invoice" and "payments" in data:
				# //// Neoffice — kept by _guest_payments_to_keep (a phone's payment under a mode the till also pays with; lot 4)
				guest_payments = _guest_payments_to_keep(invoice_doc, data.get("payments", []))

			# //// Neoffice — the TIP items (e.g. a guest's tip paid with Wallee) are kept the same way before the POS overwrites the items
			saved_tip_items = _extract_tip_items(invoice_doc)

			invoice_doc.update(data)
			# //// Neoffice — the till says what is taken off the whole sale as an amount, never as a percentage. A draft the server wrote (an appointment's, a phone's cart) holds an offer of 10 %
			# //// as one, and ERPNext works the amount out of it again: 10 % and a gift card of 40.00 off 190.00 were saved as 19.00, and the payment of the 131.00 shown was refused (neoffice-maintenance#4340, 30.12.2026)
			if "discount_amount" in data and "additional_discount_percentage" not in data:
				invoice_doc.additional_discount_percentage = 0

			# //// Neoffice — guest payments and TIP items put back after update(); see the marker above (8bf46a28).
			for gp in guest_payments:
				invoice_doc.append("payments", gp)
			for tip_item in saved_tip_items:
				invoice_doc.append("items", tip_item)
		else:
			invoice_doc = frappe.get_doc(data)

		timer.mark("build_doc")

		# //// Neoffice — set before set_missing_values()/pricing/validation paths that may read linked docs (e.g., Customer) and trigger controller permission checks:
		# //// the till's gate (_require_till_document) is what decides who may write here, as upstream v3.0.0 has the Sales Invoice permissions decide.
		invoice_doc.flags.ignore_permissions = True
		# Its rule tags are the server's own: sales_invoice_hooks.blank_rule_tags_of_desk_copy blanks only a Desk copy's
		invoice_doc.flags.pos_next_api = True
		frappe.flags.ignore_account_permission = True

		# //// Neoffice — a Sales Order sold at the POS has no date picker in the till, but ERPNext's
		# //// validate_delivery_date() rejects an empty delivery_date even on a draft, so the save came
		# //// back 417 and the cashier was stuck. Default both dates to today
		# //// (0eb9c8a4, 2026-05-28 "step B: re-apply backend invoices.py (bug E + G fix)").
		if invoice_doc.doctype == "Sales Order":
			today = frappe.utils.nowdate()
			if not invoice_doc.get("transaction_date"):
				invoice_doc.transaction_date = today
			if not invoice_doc.get("delivery_date"):
				invoice_doc.delivery_date = invoice_doc.get("transaction_date") or today

		# Offline-queued sale being synced (see _apply_pos_sales_team)
		invoice_doc.flags.pos_offline_sync = bool(data.get("offline_id"))
		# //// Neoffice — ours: `_save_draft` builds the draft; not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone

		pos_profile_doc = None
		if pos_profile:
			try:
				pos_profile_doc = frappe.get_cached_doc("POS Profile", pos_profile)
			# //// Neoffice — ours: `_save_draft` builds the draft; not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
			except Exception as exc:
				reraise_if_lock_error(exc)
				frappe.throw(_("Unable to load POS Profile {0}").format(pos_profile))

			invoice_doc.pos_profile = pos_profile

			if pos_profile_doc:
				if pos_profile_doc.company and not invoice_doc.get("company"):
					invoice_doc.company = pos_profile_doc.company
				if pos_profile_doc.currency and not invoice_doc.get("currency"):
					invoice_doc.currency = pos_profile_doc.currency

				# Copy accounting dimensions from POS Profile
				if hasattr(pos_profile_doc, "branch") and pos_profile_doc.branch:
					invoice_doc.branch = pos_profile_doc.branch
					# Also set branch on all items for GL entries
					for item in invoice_doc.get("items", []):
						item.branch = pos_profile_doc.branch

		# //// Neoffice — the accounts of the modes of payment are set before the save (kept from our code: guest ordering and the shop's scan use _set_payment_accounts too)
		company = invoice_doc.get("company") or (pos_profile_doc.company if pos_profile_doc else None)
		if company and invoice_doc.get("payments") and doctype == "Sales Invoice":
			_set_payment_accounts(invoice_doc.payments, company)

		# //// Neoffice — ours: `_save_draft` builds the draft; not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
		# Validate return items if this is a return invoice
		if invoice_doc.get("is_return") and invoice_doc.get("return_against"):
			validation = _validate_return_items(
				invoice_doc.return_against,
				[d.as_dict() for d in invoice_doc.items],
				doctype=invoice_doc.doctype,
				lock=True,
			)
			if not validation.get("valid"):
				frappe.throw(validation.get("message"))

		# A customer typed at the till that does not exist yet is created (a failure is the real
		# error, not a swallowed one that later reads "customer does not exist")
		customer_name = invoice_doc.get("customer")
		if customer_name and not frappe.db.exists("Customer", customer_name):
			customer = frappe.get_doc(
				{
					"doctype": "Customer",
					"customer_name": customer_name,
					# //// Neoffice — _leaf_customer_group() is the same rule as upstream's _leaf_default, which our tests call by this name
					"customer_group": _leaf_customer_group(),
					"territory": _leaf_default("Territory", "territory"),
					"customer_type": "Individual",
				}
			)
			# //// Neoffice — a till user does not create customers on the desk: the customer typed at the till is created by the till's own gate
			customer.flags.ignore_permissions = True
			customer.insert()
			invoice_doc.customer = customer.name
			invoice_doc.customer_name = customer.customer_name

		# //// Neoffice — ours: `_save_draft` builds the draft; not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
		# The default customer is resolved only after the auto-create above, so a customer typed at the
		# till (not yet in the system) is created rather than rejected. It must be set before
		# set_missing_values below, which reads it for debit_to. (The invoice controller validates
		# and stamps the rows again on save.)
		if doctype == "Sales Invoice":
			_ensure_invoice_customer(invoice_doc, pos_profile)
			# //// Neoffice — the accounting dimensions of the till's items and the checks of a receivable payment (kept: our tests read them, see test_pos_sales_team_resolution)
			_apply_pos_item_accounting_dimensions(invoice_doc)
			if company and invoice_doc.get("payments"):
				_validate_customer_for_receivable_payments(invoice_doc)
				_validate_payment_account_not_debit_to(invoice_doc)

		# //// Neoffice — ours: `_save_draft` builds the draft; not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
		timer.mark("prepare_customer_payments")

		# Disable automatic pricing rules (we handle discounts manually from POS)
		invoice_doc.ignore_pricing_rule = 1
		# //// Neoffice — the flag form too, so that ERPNext's own recalculation on save leaves the till's manual discounts alone (fea7cddc)
		invoice_doc.flags.ignore_pricing_rule = True
		# //// Neoffice — a sale the till priced with the shop's discounts is priced again by the shop's own hooks on every save (pos_next/shop_discounts.py); the
		# //// total the till showed is checked after the save.
		shop_expected = shop_discounts.prepare_the_draft(invoice_doc, shop_asked, pos_profile_doc)

		# POS Settings are needed only to validate a manually edited rate: read once, on the first one
		manual_edit_settings = None

		# ========================================================================
		# DISCOUNT CALCULATION - CRITICAL LOGIC
		# ========================================================================
		# Frontend sends: rate (discounted), price_list_rate (original), discount_percentage
		# Priority: Trust frontend's price_list_rate if provided (avoids rounding errors)
		# Fallback: Reverse-calculate price_list_rate from rate and discount_percentage
		#
		# Formula: rate = price_list_rate * (1 - discount_percentage/100)
		# Reverse: price_list_rate = rate / (1 - discount_percentage/100)
		# ========================================================================
		# //// Neoffice — ours: `_save_draft` builds the draft; not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
		# Collect applied pricing rule names before we clear item.pricing_rules
		applied_rule_names_seen = set()
		manual_edits = []
		# //// Neoffice — the lines whose discount nothing but the cashier explains, held to the limit of the till once their rate is settled (pos_next/line_discount_limit.py)
		discounted_by_hand = []
		for item in invoice_doc.get("items", []):
			item_rate = flt(item.rate or 0)
			discount_pct = flt(item.discount_percentage or 0)
			frontend_price_list_rate = flt(item.get("price_list_rate") or 0)
			is_manual_edit = cint(item.get(FIELD_IS_RATE_MANUALLY_EDITED) or 0)

			if is_manual_edit:
				# MANUAL RATE EDIT: preserve original price_list_rate for audit
				original_rate = flt(item.get(FIELD_ORIGINAL_RATE) or item.get(FIELD_PRICE_LIST_RATE) or 0)
				if original_rate > 0:
					item.price_list_rate = original_rate
				# //// Neoffice — ours: `_save_draft` builds the draft; not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
				manual_edits.append(
					{
						FIELD_ITEM_CODE: item.item_code,
						"item_name": item.item_name,
						FIELD_RATE: item_rate,
						FIELD_ORIGINAL_RATE: original_rate,
					}
				)

				# Validate manual rate edit against business rules
				if manual_edit_settings is None:
					manual_edit_settings = (
						frappe.db.get_value(
							DOCTYPE_POS_SETTINGS,
							{"pos_profile": pos_profile},
							[FIELD_ALLOW_USER_TO_EDIT_RATE, FIELD_MAX_DISCOUNT_ALLOWED],
							as_dict=True,
						)
						or {}
					)
				validation = validate_manual_rate_edit(item, pos_profile, manual_edit_settings)
				if not validation.get("valid"):
					frappe.throw(validation.get("message"))
			else:
				# NORMAL FLOW: Trust frontend's price_list_rate if provided and valid
				if frontend_price_list_rate > 0:
					item.price_list_rate = frontend_price_list_rate
				# Fallback: reverse-calculate if discount exists but no price_list_rate
				elif discount_pct > 0 and discount_pct < 100 and item_rate > 0:
					item.price_list_rate = calculate_price_list_rate(
						item_rate, discount_pct, frontend_price_list_rate
					)
				else:
					# No discount or price_list_rate - use rate as is
					item.price_list_rate = item_rate

				# Ensure price_list_rate is never less than rate (data integrity)
				if flt(item.price_list_rate) < item_rate:
					item.price_list_rate = item_rate

			# IMPORTANT: Keep the rate from frontend (do NOT set to 0)
			# ERPNext will recalculate if needed, but preserving frontend rate
			# prevents rounding issues and ensures UI matches invoice

			# POS Next computes offers itself (via apply_offers) and sends each
			# item with discount_percentage / discount_amount / rate already set.
			# We pair that with invoice_doc.ignore_pricing_rule = 1 so ERPNext's
			# own pricing engine stays out of the way.
			#
			# However, ERPNext's get_pricing_rule_for_item() has a branch that
			# fires when ignore_pricing_rule=1 AND the doc already exists in DB
			# AND item.pricing_rules is non-empty — it interprets that as the
			# user disabling pricing rules on an invoice that previously had
			# them, calls remove_pricing_rule_for_item(), and silently zeroes
			# discount_percentage / discount_amount / rate on the next save.
			# That branch fires on the 2nd save (submit step), producing
			# "Partly Paid" invoices where the cashier collected the discounted
			# amount but the saved grand_total reverted to the pre-discount
			# price. See erpnext/accounts/doctype/pricing_rule/pricing_rule.py
			# around line 421.
			#
			# Clearing item.pricing_rules here avoids that branch entirely. The
			# discount itself is preserved via the discount_percentage /
			# discount_amount fields we already set above.
			# //// Neoffice — a line the shop discounted is saved as an amount off its list price, whatever else is on it (shop_discounts.settle_line): the shop's hooks take their share off and price it again.
			shop_line = bool(shop_asked["shop_priced"]) and shop_discounts.has_a_shop_share(item)
			# //// Neoffice — read here: the names of its offers leave the line just below
			if not line_discount_limit.is_given_by_the_house(item):
				discounted_by_hand.append(item)
			if item.get("pricing_rules"):
				applied_rule_names_seen.update(erpnext_get_applied_pricing_rules(item.pricing_rules))
				# //// Neoffice — the draft keeps the figure the payment will compute for this line, not the rate the till sent
				# //// (a cent or a few away on a fixed-amount offer, 949.00 against 948.95), see the function (neoffice-maintenance#2081).
				if not is_manual_edit and not shop_line:
					_settle_offer_line_like_the_payment(item)
				item.pricing_rules = ""
			# //// Neoffice — a line discounted by hand and sent at its list price is saved at the rate the till shows (neoffice-maintenance#2076), see the function.
			elif not is_manual_edit and not shop_line:
				_price_a_hand_discounted_line_like_the_till(item)
			if shop_line and not is_manual_edit:
				shop_discounts.settle_line(item)
		# //// Neoffice — « Max Discount Percentage Allowed » holds the discount typed on a line too (27.12.2026)
		kept_beyond_the_limit = line_discount_limit.hold(invoice_doc, discounted_by_hand, pos_profile)

		# //// Neoffice — ours: `_save_draft` builds the draft; not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
		timer.mark("items_loop")

		if doctype == "Sales Invoice":
			# //// Neoffice — ours: `_save_draft` builds the draft; not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
			one_time_applied = (
				frappe.get_all(
					"Pricing Rule",
					filters={
						"name": ["in", list(applied_rule_names_seen)],
						"one_time_per_customer": 1,
					},
					pluck="name",
				)
				if applied_rule_names_seen
				else []
			)
			invoice_doc.pos_applied_one_time_rules = (
				json.dumps(sorted(one_time_applied)) if one_time_applied else ""
			)
			# The manual rate edits, for the audit log written when the sale is submitted: kept on the
			# draft, because the draft is all the submit step is given
			invoice_doc.pos_manual_rate_edits = json.dumps(manual_edits) if manual_edits else ""

		# Set invoice flags BEFORE calculations
		if doctype == "Sales Invoice":
			invoice_doc.is_pos = 1
			invoice_doc.update_stock = 1
			if pos_profile_doc and pos_profile_doc.warehouse:
				invoice_doc.set_warehouse = pos_profile_doc.warehouse

		# //// Neoffice — ours: `_save_draft` builds the draft; not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
		# Rounding follows the POS Profile; with no profile the exact amount is shown (no rounding)
		invoice_doc.disable_rounded_total = (
			cint(pos_profile_doc.disable_rounded_total) if pos_profile_doc else 1
		)

		# ========================================================================
		# POPULATE MISSING FIELDS — using for_validate=True intentionally
		# ========================================================================
		# ERPNext's set_missing_values() calls set_pos_fields() internally.
		#
		# With for_validate=False (the default):
		#   set_pos_fields() -> update_multi_mode_option() which does:
		#     1. doc.set("payments", [])          — wipes ALL payment rows
		#     2. Rebuilds payments from POS Profile template with amount=0
		#   Result: frontend payment amounts are destroyed before the invoice
		#   is saved, causing invoices to appear unpaid (outstanding = grand_total).
		#
		# With for_validate=True:
		#   set_pos_fields() skips update_multi_mode_option() entirely,
		#   and only fills in missing fields (debit_to, currency, write_off_account,
		#   cost_center, etc.) without overwriting values already set.
		# //// Neoffice — ours: `_save_draft` builds the draft; not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
		#   Payment accounts are set by ERPNext's own before_save (set_account_for_mode_of_payment).
		#
		# This is safe on all ERPNext versions because POS Next already sets
		# the fields that for_validate=True skips:
		#   - ignore_pricing_rule  → set above (line ~752)
		#   - customer             → sent from frontend
		#   - tax_category         → sent from frontend or not needed
		# ========================================================================
		invoice_doc.set_missing_values(for_validate=True)
		# //// Neoffice — ours: `_save_draft` builds the draft; not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
		# The save() below validates the same, unchanged items: let that validate skip
		# its repeat of this pass (see CustomSalesInvoice.set_missing_values).
		invoice_doc.flags.pos_missing_values_done = True
		timer.mark("set_missing_values")

		# //// Neoffice — ERPNext's set_pos_fields(), reached through set_missing_values(), resets
		# //// ignore_pricing_rule from the POS Profile (0 by default).
		# //// apply_pricing_rule_on_transaction() then re-ran and replaced the capped discount the
		# //// till had computed with the rule's full amount — a 500 CHF gift card on a 300 CHF
		# //// sale, and a validation error (e7535129, 2026-02-19).
		invoice_doc.ignore_pricing_rule = 1
		invoice_doc.flags.ignore_pricing_rule = True

		# //// Neoffice — a return takes the taxes of its sale BEFORE its first total (maintenance#2073): computed as the till's template has
		# //// it, a return at a till whose prices exclude the VAT came to its net, and ERPNext's POS return replaced the refund the till sent
		# //// with « the difference » on the default mode of payment (see copy_taxes_of_the_returned_sale). before_validate does it again, the same.
		if doctype == "Sales Invoice" and cint(invoice_doc.get("is_return")) and invoice_doc.get("return_against"):
			from pos_next.restaurant.takeaway_tax import copy_taxes_of_the_returned_sale

			# //// Neoffice — ours: `_save_draft` builds the draft; not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
			copy_taxes_of_the_returned_sale(invoice_doc)
			_mirror_return_free_rows(invoice_doc)
			# //// Neoffice — a return takes back its sale's discount in proportion to its lines: the till's dialog sent none, and a sale
			# //// paid 20.00 for goods of 21.62 (a gift card spent as a discount) was returned for 21.62, the card credited again.
			from pos_next.return_discount import carry_the_discount_of_the_returned_sale

			carry_the_discount_of_the_returned_sale(invoice_doc)

		# //// Neoffice — the totals are worked out within the advances the invoice carries (see _work_the_totals_out_within_the_advances above, voie 4, 19.11.2026)
		_work_the_totals_out_within_the_advances(invoice_doc)
		timer.mark("calculate_taxes_and_totals")
		if doctype == "Sales Invoice" and not cint(invoice_doc.get("is_return")):
			_stamp_one_time_transaction_rules(invoice_doc, pos_profile_doc)
		if invoice_doc.grand_total is None:
			invoice_doc.grand_total = 0.0
		if invoice_doc.base_grand_total is None:
			invoice_doc.base_grand_total = 0.0

		# //// Neoffice — the accounts of the modes of payment, set before the save (see the call above)
		_set_payment_accounts(invoice_doc.payments, invoice_doc.company)

		# //// Neoffice — for a return invoice the payments are made negative here, with the paid amount (upstream's CustomSalesInvoice does it again at validate: the same figures)
		if invoice_doc.get("is_return"):
			if doctype == "Sales Invoice" and invoice_doc.get("payments"):
				for payment in invoice_doc.payments:
					payment.amount = -abs(payment.amount)
					if payment.base_amount:
						payment.base_amount = -abs(payment.base_amount)

				invoice_doc.paid_amount = flt(sum(p.amount for p in invoice_doc.payments))
				invoice_doc.base_paid_amount = flt(sum(p.base_amount or 0 for p in invoice_doc.payments))

		# //// Neoffice — upstream tracks its own POS Coupon doctype (check_coupon_code), which is gone here: a coupon is an ERPNext Coupon Code document whose
		# //// counter ERPNext maintains from the invoice's native coupon_code link, and gift-card balances are moved by the gift_cards hooks
		# //// (5091779d, 2026-01-13 "refactor: complete Phase 8 cleanup - remove POS Coupon dependency").
		coupon_code = data.get("coupon_code")
		# //// Neoffice — a sale made without the network has happened: its coupon is named on it, never weighed again (pos_next/coupon_uses.py, 29.12.2026)
		if coupon_code and data.get("offline_id"):
			coupon_uses.name_it_on(invoice_doc, coupon_code)
		elif coupon_code:
			# Validate coupon exists using ERPNext Coupon Code
			# //// Neoffice — the ERP's coupon only: a code of the shop is priced by the shop's functions (shop_codes of the payload), never put in `coupon_code`
			from pos_next.api.offers import _validate_erp_coupon as validate_coupon

			# //// Neoffice — offers.validate_coupon (ERPNext Coupon Code, answers {valid, message}), not upstream's check_coupon_code on its own POS Coupon doctype (5091779d)
			coupon_result = validate_coupon(
				coupon_code, customer=invoice_doc.customer, company=invoice_doc.company
			)

			if not coupon_result or not coupon_result.get("valid"):
				error_msg = (
					coupon_result.get("message", _("Invalid coupon code"))
					if coupon_result
					else _("Invalid coupon code")
				)
				# //// Neoffice — ours: `_save_draft` builds the draft; not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
				frappe.throw(error_msg)

			# //// Neoffice — the coupon is stored in ERPNext's native `coupon_code` Link field, so
			# //// the value written has to be the Coupon Code document name, not the case the
			# //// cashier typed. posa_coupon_code is still filled for the gift-card code that reads it
			# //// (9bc096de, 2026-02-05).
			coupon_doc_name = coupon_result.get("coupon", {}).get("name") or coupon_code.upper()
			invoice_doc.coupon_code = coupon_doc_name
			# Also store in legacy field for backwards compatibility with gift cards
			invoice_doc.posa_coupon_code = coupon_doc_name

		# //// Neoffice — the stock is checked before the draft is saved, so that the cashier knows before the payment: « Block a sale beyond the stock » of the till's
		# //// POS Settings means what it says (NeoResto lot 1, task 13, ruling 82; see _should_block). Upstream v3.0.0 leaves the whole check to ERPNext's NegativeStockError
		# //// at the submit, which stays our backstop. is_stock_item may not be set on unsaved doc items (the till does not send it), so it is looked up from the Item master.
		if not invoice_doc.get("is_return") and _should_block(pos_profile):
			item_codes = list({d.item_code for d in invoice_doc.items if d.get("item_code")})
			if item_codes:
				stock_item_set = set(
					frappe.get_all(
						"Item", filters={"name": ["in", item_codes], "is_stock_item": 1}, pluck="name"
					)
				)
				stock_items = [d.as_dict() for d in invoice_doc.items if d.get("item_code") in stock_item_set]
				if stock_items:
					errors = _collect_stock_errors(stock_items)
					if errors:
						# //// Neoffice — refused with ERPNext's own error for a stock below zero, carrying the list of lines the till shows
						_refuse_the_sale_beyond_the_stock(errors)

		timer.mark("coupon_check")

		# Resolve item-level + invoice-level sales persons into sales_team.
		# Use only the cashier payload team — never the (possibly rebuilt) doc.sales_team.
		if doctype == "Sales Invoice":
			_apply_pos_sales_team(
				invoice_doc,
				sales_team_data=data.get("sales_team") if isinstance(data.get("sales_team"), list) else [],
				pos_profile=pos_profile,
				# //// Neoffice — ours: `_save_draft` builds the draft; not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
			)
		# //// Neoffice — ours: `_save_draft` builds the draft; not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
		timer.mark("sales_team")

		# Save as draft
		if doctype == "Sales Invoice":
			_ensure_invoice_customer(invoice_doc, pos_profile)
			_apply_pos_item_accounting_dimensions(invoice_doc)
		# //// Neoffice — call site of the wrapper documented at _patch_set_missing_item_details
		# //// above; without it ERPNext strips the POS discount fields during this very save
		# //// (6a3664ba then 26942a3b, 2026-04-07).
		_patch_set_missing_item_details(invoice_doc)

		invoice_doc.docstatus = 0
		# //// Neoffice — the lines of a table's new order keep the names the till gave them: the same order sent twice, because an answer never came back, finds them (24.12.2026)
		if reading and not invoice_doc.get("name"):
			invoice_doc.insert(set_child_names=False)
		else:
			invoice_doc.save()
		timer.mark("save")
		line_discount_limit.say_what_was_kept(invoice_doc, kept_beyond_the_limit)  # //// Neoffice
		# //// Neoffice — the shop priced the saved draft again: its discounts are the ones the till showed, or the sale is refused and the till prices it again.
		shop_discounts.require_the_expected_total(invoice_doc, shop_expected)

		# Only when the row changes. Rewriting it with the same value would make every request that
		# waited for the first one (each holds a shared lock on the row) ask for an exclusive lock
		# on it at once: a lock-upgrade deadlock.
		if draft_row and invoice_doc.name != existing_draft:
			_record_draft(draft_row, invoice_doc.name)

		# //// Neoffice — restaurant mode: restaurant_table / kds_status / is_takeaway are Custom
		# //// Fields of the fork, written with set_value AFTER the save rather than through the
		# //// document, because ERPNext's validation cycle rejected them. Writing them only once
		# //// the draft exists is also what stops a table showing Occupied with no invoice behind
		# //// it (e6c5d678 2026-03-21, c7f6932c 2026-03-23, takeaway tokens added by 07d0d493
		# //// 2026-03-29).
		# //// table only marked Occupied when draft invoice exists, not before — c7f6932 + 07d0d49 (+7 more)
		# Set restaurant fields via direct DB write AFTER save to avoid validation conflicts
		# //// Neoffice — and the people seated at the table (NeoResto lot 1, covers), in the same write, when the payload carried the key: a number, or none (0 or nothing)
		# //// to take it away. A Sales Order has no such field, and a site not migrated yet has no column: nothing to write there.
		store_covers = covers_sent and doctype == "Sales Invoice" and covers_module.has_covers_column()
		# //// Neoffice — and the beeper handed to the guest (NeoResto, beepers layer 1), in the same write, when the payload carried the key. A Sales Order has no such field, and a site not
		# //// migrated yet has no column. A number is checked against the restaurant of the order's till: one it does not own, or one another open order holds, is refused (nothing is written).
		store_beeper = beeper_sent and doctype == "Sales Invoice" and beepers_module.has_column()
		if store_beeper and beeper_to_store:
			from pos_next.restaurant import settings as restaurant_config

			beepers_module.ensure_free(
				restaurant_config.restaurant_for_profile(invoice_doc.get("pos_profile")),
				beeper_to_store,
				invoice_doc.name,
			)
		# //// Neoffice — and the note of the order (NeoResto lot 1, notes), in the same write: the rank of a draft made at a table (the payload's, else 1) or sent with the save of one that
		# //// exists, and the party's name when the payload carried the key. A Sales Order has no such field, and a site not migrated yet has no column.
		can_store_notes = doctype == "Sales Invoice" and bool(note_table) and notes_module.has_columns()
		store_note = can_store_notes and (creating_a_draft or note_asked is not None)
		store_note_name = can_store_notes and note_name_sent
		if (
			data.get("restaurant_table")
			or data.get("kds_status")
			or data.get("is_takeaway")
			or store_covers
			# //// Neoffice — and the beeper handed to the guest (NeoResto, beepers layer 1), written in the same update as the table and the covers.
			or store_beeper
			or store_note
			or store_note_name
		):
			update_data = {}
			if data.get("restaurant_table"):
				update_data["restaurant_table"] = data.get("restaurant_table")
			if data.get("kds_status"):
				update_data["kds_status"] = data.get("kds_status")
			if data.get("is_takeaway"):
				update_data["is_takeaway"] = 1
			if data.get("takeaway_number"):
				update_data["takeaway_number"] = data.get("takeaway_number")
			# //// Neoffice — the number of people (NeoResto lot 1, covers), written with the other restaurant fields: see `store_covers` above
			if store_covers:
				# An Int column is NOT NULL: none is stored as 0 and read back as None
				update_data[covers_module.FIELD] = covers_to_store or 0
			# //// Neoffice — the beeper (NeoResto, beepers layer 1): none is stored as 0 and read back as None, like the covers
			if store_beeper:
				update_data[beepers_module.FIELD] = beeper_to_store or 0
			# //// Neoffice — the rank and the party's name of the note (NeoResto lot 1, notes); an empty name is stored '' and read back as None
			if store_note:
				update_data[notes_module.FIELD] = note_asked or 1
			if store_note_name:
				update_data[notes_module.NAME_FIELD] = note_name_to_store or ""

			frappe.db.set_value(invoice_doc.doctype, invoice_doc.name, update_data, update_modified=False)

		# //// Neoffice — an order of a table, or a takeaway order of a restaurant till, takes its TICKET number at its first
		# //// save (a counter per restaurant and business day, locked in this transaction; none for a plain counter sale). The
		# //// draft's own FA number is not what the kitchen reads: it comes in an order nobody chose and leaves a gap for each
		# //// draft deleted. Before the reload below, so that the answer carries it (NeoResto lot 1, task 38b, rulings 122, 124).
		if doctype == "Sales Invoice":
			from pos_next.restaurant import tickets

			tickets.give_ticket_number(invoice_doc.name)

		# Restore item kds_status via direct DB write (Frappe save may strip custom fields)
		if has_kds_field:
			invoice_doc.reload()
			for item in invoice_doc.items:
				status = existing_item_kds.get(item.item_code, "Pending")
				frappe.db.set_value(
					"Sales Invoice Item", item.name, "kds_status", status, update_modified=False
				)
			# //// Neoffice — the units cooked and delivered of each line are given back to the rebuilt lines (see cooked_before above)
			_restore_kds_unit_counters(invoice_doc.items, cooked_before)

		# Persist NEW item-level kds_status from frontend (e.g. Waiting/Pending from SendToKitchenDialog)
		has_kds_batch = frappe.db.has_column("Sales Invoice Item", "kds_batch")
		has_sent_at = frappe.db.has_column("Sales Invoice Item", "kds_sent_at")
		# //// Neoffice — ONE time for every line that leaves in this save (see `kds_sent_at` below)
		sent_stamp = frappe.utils.now_datetime()
		if has_kds_field and data.get("items"):
			try:
				# Determine next batch number for items transitioning to Pending
				next_batch = 1
				if has_kds_batch:
					# //// Neoffice — the number of the next send is read from the lines as they were stored: the document is rewritten
					# //// from the payload, which carries no batch, so the rows read back here had none and every send was number 1
					# //// (service families, NeoResto lot 1: the next course must be a send of its own on the kitchen's screen).
					existing_batches = [frappe.utils.cint(row.get("kds_batch") or 0) for row in stored_lines]
					next_batch = max(existing_batches, default=0) + 1

				# //// Neoffice — whether this save has lines at the kitchen, read from what the till sent: the
				# //// match below needs the line's UOM, which a dish added from the card does not carry. The
				# //// kitchen-send listeners are called after the loop and act once per dish (maintenance#1935).
				# //// Neoffice — what was served at the counter never left for it (25.12.2026): the dish that follows is a first send, and no « addition » on its paper
				sent_to_kitchen = any(
					(item_data.get("kds_status") or "") not in ("", "Waiting") and not served_there(item_data)
					for item_data in data.get("items", [])
				)
				# //// Neoffice — each line of the payload is matched to ITS row (service families, NeoResto lot 1): the first
				# //// row with the same dish and unit took every line of that dish, so a dish ordered twice (the round the
				# //// kitchen has and the round that waits, or one starter and one main) kept one status for both. Rows are taken
				# //// once each, the row at the line's own position first (the document keeps the payload's order).
				taken_rows = set()
				taken_stored = set()
				# //// Neoffice — but those served at the counter (see above, 25.12.2026)
				any_sent_before = any(
					(row.get("kds_status") or "") not in ("", "Waiting") and not served_there(row) for row in stored_lines
				)
				for position, item_data in enumerate(data.get("items", [])):
					item_kds = item_data.get("kds_status")
					# //// Neoffice — the stored line this one stands for, found whatever its status: it tells whether the line was already
					# //// at the kitchen (service families, NeoResto lot 1).
					before = service_families.row_of_the_line(stored_lines, position, item_data, taken_stored)
					if before:
						taken_stored.add(before.name)
					if item_kds:
						doc_item = service_families.row_of_the_line(invoice_doc.items, position, item_data, taken_rows)
						if doc_item:
							taken_rows.add(doc_item.name)
							# //// Neoffice — on the document too, here and below (see `_write_on_the_line`, 25.12.2026)
							_write_on_the_line(doc_item, {"kds_status": item_kds})
							# //// Neoffice — the batch of a line at the kitchen (NeoResto lot 1, service families). A line that left in an earlier
							# //// send keeps its batch; a line that leaves in this save, after others have left, takes the number of this send (the
							# //// kitchen draws each send apart); the first send stays without one, as it always was; a line held back has none (a
							# //// held line with a batch is a guest's, which the waiter has to accept). Upstream gave a batch to a line whose stored
							# //// status was Waiting, read AFTER the save had written the payload's status over it: never.
							# //// Neoffice — the time a line LEFT for the kitchen (NeoResto lot 1, Daniel's test of 01.11: the timer of a ticket
							# //// counted from the order's last change, so a table that had eaten for three hours read « 3 h 03 » when its desserts were
							# //// sent). A line leaving in this save takes the time of the save; one that already left keeps its own, which the rebuilt row
							# //// lost with the rest of the payload; one that left before the field existed stays without (the ticket then falls back to
							# //// the order's last change); a line held back has none.
							if has_sent_at and item_kds not in ("", "Waiting"):
								# //// Neoffice — units split off a line the kitchen has (offered, or given an option afterwards, 24.12.2026) are that dish and no new
								# //// send: they keep its time, else the kitchen screen told a next course
								own = before or _line_it_was_split_from(stored_lines, item_data)
								left_before = own and (own.get("kds_status") or "") not in ("", "Waiting")
								sent_at = own.get("kds_sent_at") if left_before else sent_stamp
								if sent_at:
									# //// Neoffice — on the document too, as the state above (25.12.2026)
									_write_on_the_line(doc_item, {"kds_sent_at": sent_at})
								# //// Neoffice — and the time a kitchen screen first displayed it, which the rebuilt row lost too: without it a table the kitchen has
								# //// shown reads « not received » again at every save, until a screen names its lines anew (the kitchen's receipt, 15.12.2026)
								if left_before and own.get("kds_seen_at"):
									# //// Neoffice — `own`, see above (24.12.2026)
									_write_on_the_line(doc_item, {"kds_seen_at": own.get("kds_seen_at")})
								# //// Neoffice — and where the kitchen has it on the way of its stations (25.12.2026): the cart knows nothing of it
								if left_before and (way := dish_way.kept_of(own)):
									_write_on_the_line(doc_item, way)
							# Assign batch when item is sent to kitchen (Waiting→Pending)
							if has_kds_batch and item_kds not in ("", "Waiting"):
								already_sent = before and (before.get("kds_status") or "") not in ("", "Waiting")
								if already_sent:
									batch = cint(before.get("kds_batch"))
								# //// Neoffice — idem for units given an option afterwards (24.12.2026)
								elif sibling := _line_it_was_split_from(stored_lines, item_data):
									# //// Neoffice — an offered row split off a line the kitchen already has (« Offert », task 24) is that dish,
									# //// not a new send: it keeps the send of the line it comes from, so that no ticket of its own is drawn.
									batch = cint(sibling.get("kds_batch"))
								else:
									batch = next_batch if any_sent_before else 0
								if batch:
									# //// Neoffice — the batch worked out above for THIS line, not the send's number for every line.
									_write_on_the_line(doc_item, {"kds_batch": batch})
				# //// Neoffice — lines are at the kitchen: tell the kitchen-send listeners, which act once per line. Also when the order had
				# //// been at the kitchen and this save has nothing left at it: a printer that printed a dish cancels it on paper when it is
				# //// taken off (NeoResto lot 1, Daniel, 02.11.2026: a kitchen with tickets only).
				if sent_to_kitchen or any_sent_before:
					from pos_next.api.kitchen_events import kitchen_send

					# //// Neoffice — what this save ADDED to an order the kitchen already had (NeoResto lot 1, Daniel, 05.11): the printer's listener reads
					# //// it from the request's flags to head the ticket « Addition »; nothing is stored, and a request that added nothing carries none
					# //// Neoffice — of the dishes it saw: not those served at the counter (see above, 25.12.2026)
					frappe.flags.kitchen_additions = service_families.added_dishes(
						[row for row in stored_lines if not served_there(row)],
						[row for row in service_families.stored_lines(invoice_doc.name) if not served_there(row)],
					)
					try:
						kitchen_send(invoice_doc.name, next_batch)
					finally:
						frappe.flags.kitchen_additions = None
			except Exception as inner_e:
				# //// Neoffice — a lock error (deadlock, wait timeout) is never swallowed here: InnoDB has rolled the whole sale back (see db_errors.py).
				reraise_if_lock_error(inner_e)
				frappe.log_error("Failed to set item KDS status", str(inner_e))

		# Mark table as Occupied when a restaurant invoice is created/updated
		# //// Neoffice — except a table of direct service (a bar, a counter), which is never seated (the product owner, 08.11.2026)
		if data.get("restaurant_table") and not direct_service.is_direct(data["restaurant_table"]):
			frappe.db.set_value("Restaurant Table", data["restaurant_table"], "status", "Occupied")

		if data.get("restaurant_table") or data.get("kds_status") or has_kds_field:
			# //// Neoffice — committed only for a restaurant order (a table or a kitchen status in the payload), so that the kitchen's screen finds it. It was also
			# //// committed for every save on a site that has the kitchen columns, a sale made from a whole cart included: a commit in the middle of the submit of that
			# //// cart took the rest of the sale out of its transaction (upstream v3.0.0 tests it: "no commit inside submit").
			# //// Nor for a restaurant's order that is booked at once (25.12.2026): refused at its booking, the sale of a cut left its money on the order of the table, which said « already paid »,
			# //// and its key « being processed », which had the device wait five minutes before it could send it again.
			if not with_its_booking and (data.get("restaurant_table") or data.get("kds_status")):
				frappe.db.commit()
			# //// Neoffice — after the commit (upstream v3.0.0's checkout announces nothing of a request that is rolled back, and the screens that read the answer find it committed)
			frappe.publish_realtime("kds_update", after_commit=True)
			frappe.publish_realtime("table_update", after_commit=True)

		timer.finish(invoice=invoice_doc.name, items=len(invoice_doc.items), pos_profile=pos_profile)
		# //// Neoffice — read by `_draft_summary`: the till says what another device had added or taken off
		invoice_doc.flags.changed_elsewhere = changed_elsewhere
		return invoice_doc
	except Exception as exc:
		timer.finish(status="error")
		if is_lock_error(exc):
			existing_draft = bool((locals().get("data") or {}).get("name"))
			log_lock_failure(
				exc,
				"update_invoice:" + ("edit_draft" if existing_draft else "new_draft"),
				doc=locals().get("invoice_doc"),
				timer=timer,
			)
		# //// Neoffice — an order closed or changed at another device is an answer to the waiter, not an error of ours (24.12.2026)
		# //// Neoffice — nor is a sale a colleague has collected (28.12.2026)
		if isinstance(
			exc,
			shared_orders.OrderNoLongerOpenError
			| shared_orders.OrderChangedError
			| collected_elsewhere.SaleAlreadyCollectedError,
		):
			raise
		frappe.log_error(frappe.get_traceback(), "Update Invoice Error")
		raise


# //// Neoffice — added function (no upstream equivalent). The stored row of the same dish and unit that has already left for the
# //// kitchen, the first one: where an offered row split off a sent line finds the send it belongs to (task 24).
def _line_it_was_split_from(stored_lines, line):
	"""The stored line the kitchen has that units were taken out of, by an offer or for an option given afterwards; None for any other line."""
	if cint(line.get("posa_is_offered")) or cint(line.get("split_from_sent")):
		return _sent_row_of_the_dish(stored_lines, line)
	return None


def _sent_row_of_the_dish(stored_lines, line):
	# //// Neoffice — the line the till says the units leave, before the first one of that dish: a dish ordered in two rounds is two lines, and a beer of the second round
	# //// stood in the first at the bar, late by all the time between the two (25.12.2026)
	sent = [
		row
		for row in stored_lines
		if row.get("item_code") == line.get("item_code")
		and (row.get("uom") or "") == (line.get("uom") or "")
		and (row.get("kds_status") or "") not in ("", "Waiting")
	]
	return next((row for row in sent if row.name == line.get("split_from_row")), sent[0] if sent else None)


# //// Neoffice — the helpers of the units cooked and delivered of a restaurant line (kitchen test of 01.11): see cooked_before in update_invoice.
def _kds_unit_counters_of(invoice_name):
	"""The units cooked and delivered of the lines of a stored invoice, line by line: `[{name, item_code, kds_ready_qty, kds_delivered_qty}]`.

	Only the lines that have some. Nothing for a new invoice, or a site that has not the two counters yet (no `bench migrate` since).
	"""
	if (
		not invoice_name
		or not frappe.db.has_column("Sales Invoice Item", "kds_ready_qty")
		or not frappe.db.has_column("Sales Invoice Item", "kds_delivered_qty")
	):
		return []
	# //// Neoffice — line by line, not summed by dish: the same dish of two waiters is two lines (24.12.2026)
	return [
		row
		for row in frappe.get_all(
			"Sales Invoice Item",
			filters={"parent": invoice_name},
			fields=["name", "item_code", "kds_ready_qty", "kds_delivered_qty"],
			order_by="idx asc",
		)
		if flt(row.kds_ready_qty) or flt(row.kds_delivered_qty)
	]


# //// Neoffice — added function (no upstream equivalent, 25.12.2026)
def _write_on_the_line(row, values):
	"""Write what the kitchen says of a saved line, and say it on the document as well.

	A whole cart is written and booked in one request (a sale made while the network was cut, a takeaway paid at once): the booking saves that document again, every column
	from memory. Written beside it only, the time a line left, its units already cooked and the station it had gone on to were put back to nothing.
	"""
	frappe.db.set_value("Sales Invoice Item", row.name, values, update_modified=False)
	row.update(values)


def _restore_kds_unit_counters(lines, kept):
	"""Give the units cooked and delivered back to the lines of a saved invoice.

	A line that is still the row it was (it names it, pos_next.restaurant.shared_orders) takes its own back; what is left of an item goes to its other lines, in the
	order of the lines. A line takes what was cooked up to its own quantity, and what was delivered up to what it took (a unit is delivered only once it is
	cooked). A line whose quantity was lowered keeps no more than it has; one that is new keeps nothing.
	"""
	# //// Neoffice — each row its own first (24.12.2026): with the dishes of two waiters on one order, « the first line of that dish » was the wrong one
	own = {row.name: [flt(row.kds_ready_qty), flt(row.kds_delivered_qty)] for row in kept}
	still_there = {line.name for line in lines}
	pools = {}
	for row in kept:
		if row.name not in still_there:
			pool = pools.setdefault(row.item_code, [0.0, 0.0])
			pool[0] += own[row.name][0]
			pool[1] += own[row.name][1]
	for line in sorted(lines, key=lambda line: line.name not in own):
		pool = own.get(line.name) or pools.get(line.item_code)
		if not pool:
			continue
		qty = flt(line.qty)
		cooked = min(pool[0], qty)
		delivered = min(pool[1], cooked)
		pool[0] -= cooked
		pool[1] -= delivered
		if line.name in own:
			# //// Neoffice — what a line lowered no longer holds (units taken out of it, offered or given an option) goes to the other lines of that dish
			rest = pools.setdefault(line.item_code, [0.0, 0.0])
			rest[0] += pool[0]
			rest[1] += pool[1]
		if cooked or delivered:
			# //// Neoffice — on the document too (see `_write_on_the_line`, 25.12.2026)
			_write_on_the_line(line, {"kds_ready_qty": cooked, "kds_delivered_qty": delivered})


PENDING_TIMEOUT_MINUTES = 5  # Pending records older than this are considered stale
# The offline_id column holds 140 characters. A checkout key also names the draft-stage rows
# "<key>:d<n>" (n up to 3 digits), which need 5 more; 134 keeps both inside the column.
OFFLINE_ID_COLUMN_LENGTH = 140
# //// Neoffice — upstream #448/#449: idempotency by client_request_id, hardened sync-record lookup (manifest, "Taken from upstream develop, 2026-12-11")
CLIENT_REQUEST_ID_MAX_LENGTH = 134
# A draft-stage key: "<checkout key>:d<edit number>". The suffix keeps it from ever colliding with a
# submit row, which is looked up by the bare checkout key.
DRAFT_KEY_PATTERN = re.compile(r"^.+:d\d{1,3}$")
# A sync record in any other status (Cancelled: the checkout was settled as "never happened") is final
REUSABLE_SYNC_STATUSES = ("Pending", "Failed", "Synced")


def _clean_client_request_id(value) -> str | None:
	"""Return a usable idempotency key from the client, or None.

	A value that is not a non-empty string is ignored (no key, no protection, the sale proceeds).
	A string that is too long is REJECTED: ignoring it would silently switch duplicate protection off
	for a sale whose retry then creates a second invoice.
	"""
	if not isinstance(value, str):
		return None
	value = value.strip()
	if not value:
		return None
	if len(value) > CLIENT_REQUEST_ID_MAX_LENGTH:
		frappe.throw(
			_("The checkout key is longer than {0} characters.").format(CLIENT_REQUEST_ID_MAX_LENGTH),
			exc=frappe.ValidationError,
			title="INVALID_REQUEST_KEY",
		)
	return value


def _is_pending_expired(modified_time):
	"""Check if a pending record has expired based on modified time."""
	if not modified_time:
		return True  # No timestamp means treat as expired
	age_minutes = (frappe.utils.now_datetime() - modified_time).total_seconds() / 60
	return age_minutes > PENDING_TIMEOUT_MINUTES


def _reuse_sync_record(sync_record_name):
	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	"""Reset an existing sync record to Pending status for retry.

	``for_update`` makes this a current read: the record may have been committed by
	another request after this request's snapshot was taken, and a plain read would
	then raise DoesNotExistError ("Offline Invoice Sync ... not found").
	"""
	sync_doc = frappe.get_doc("Offline Invoice Sync", sync_record_name, for_update=True)
	if sync_doc.status not in REUSABLE_SYNC_STATUSES:
		# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
		# Never turn a final record back into Pending: a late request would then record a sale the
		# cashier was told did not happen.
		frappe.throw(
			_("This checkout was cancelled and can no longer be completed. Start a new sale."),
			exc=frappe.ValidationError,
			title="SYNC_CANCELLED",
		)
	sync_doc.status = "Pending"
	sync_doc.synced_at = None
	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	# Internal checkout bookkeeping, not data the caller asked for: any cashier may leave this trace
	sync_doc.flags.ignore_permissions = True
	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	sync_doc.save()
	return {"already_synced": False, "sync_record_name": sync_record_name}


# //// Neoffice — upstream #448/#449: idempotency by client_request_id, hardened sync-record lookup (manifest, "Taken from upstream develop, 2026-12-11")
SYNC_LOOKUP_ATTEMPTS = 3


def _clean_draft_key(value) -> str | None:
	"""Return a usable draft-stage key from the client, or None when there is none.

	Like ``_clean_client_request_id``, a key that is present but malformed is REJECTED, not ignored:
	ignoring it would silently switch the per-cart draft protection off.
	"""
	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	if not isinstance(value, str) or not value.strip():
		return None
	value = value.strip()
	if len(value) > OFFLINE_ID_COLUMN_LENGTH or not DRAFT_KEY_PATTERN.match(value):
		frappe.throw(
			_("The draft key is not valid."),
			exc=frappe.ValidationError,
			title="INVALID_REQUEST_KEY",
		)
	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	return value


# //// Neoffice — upstream #448/#449: idempotency by client_request_id, hardened sync-record lookup (manifest, "Taken from upstream develop, 2026-12-11")
def _read_sync_record(offline_id, lock=None):
	"""Read the sync record for a key.

	``lock``: None = plain (snapshot) read; "update" = ``FOR UPDATE``; "share" = shared
	lock. After our own insert collided with the first request's row, InnoDB leaves a
	shared lock on that row for this transaction; asking for ``FOR UPDATE`` then makes
	every waiting retry wait for the others' shared locks (deadlock), while a shared
	locking read is compatible with them. Both locking forms are current reads, so they
	see what the first request committed.
	"""
	if lock == "share":
		# frappe.qb has no shared-lock mode, so raw SQL with a bound parameter and two
		# literal statements (no string building).
		if frappe.db.db_type == "postgres":
			# //// Neoffice — `owner`, here and below: who sent it, for _require_a_sale_of_theirs
			rows = frappe.db.sql(
				"select name, sales_invoice, status, modified, owner from `tabOffline Invoice Sync` "
				"where offline_id = %s limit 1 for share",
				(offline_id,),
				as_dict=True,
			)
		else:
			# //// Neoffice — `owner`, see above
			rows = frappe.db.sql(
				"select name, sales_invoice, status, modified, owner from `tabOffline Invoice Sync` "
				"where offline_id = %s limit 1 lock in share mode",
				(offline_id,),
				as_dict=True,
			)
		return rows[0] if rows else None

	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	return frappe.db.get_value(
		"Offline Invoice Sync",
		{"offline_id": offline_id},
		["name", "sales_invoice", "status", "modified", "owner"],  # //// Neoffice — `owner`, see above
		as_dict=True,
		for_update=lock == "update",
	)
# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone

# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone

# //// Neoffice — added function (no upstream equivalent), 26.12.2026. The id of a sale is the key of whoever holds the device, and any cashier who gave one was told its invoice and its amounts, of
# //// whatever till. The refusal names nothing. It is a refusal, never « not booked »: told so, the till lets the sale be changed or deleted (POSSale.vue, mayBeBooked).
def _require_a_sale_of_theirs(sale, sent_by):
	"""What became of a sale is told to whoever works at its till, to the cashier whose session it is in, even once moved to another till, and to who sent it."""
	from pos_next.api.cash_entry import require_till_access

	if frappe.session.user == sent_by:
		return
	session = sale.posa_pos_opening_shift
	if session and frappe.db.get_value("POS Opening Shift", session, "user") == frappe.session.user:
		return
	try:
		require_till_access(sale.pos_profile)
	except frappe.PermissionError:
		_refuse_the_sale_of_another_till()


# //// Neoffice — added function (no upstream equivalent). The till shows these words beside the sale it keeps (26.12.2026)
def _refuse_the_sale_of_another_till():
	frappe.clear_last_message()
	frappe.throw(
		# //// Neoffice — not « a manager »: `_require_a_sale_of_theirs` asks for the till, no more (26.12.2026)
		_(
			"This sale was made at a till this account has no access to. Somebody who works at that till can send it from this device."
		),
		frappe.PermissionError,
	)


# //// Neoffice — upstream #448/#449: idempotency by client_request_id, hardened sync-record lookup (manifest, "Taken from upstream develop, 2026-12-11")
def _resolve_existing_sync(existing_sync, offline_id, retry_offline_id=None):
	"""Decide what to do with a sync record that already exists for this key.

	Every read here is a *current* read (``for_update``). Under REPEATABLE READ a plain
	read only sees what was committed before this request's first query, so a retry that
	waited for the first request to commit would not see that request's invoice or
	sync record and fail with "... not found" or wrongly treat the sale as missing.
	"""
	sync_status = existing_sync.get("status")
	sync_record_name = existing_sync.name

	# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table
	if sync_status not in REUSABLE_SYNC_STATUSES:
		# Cancelled (or any status this code does not know) is final. Falling through to a reset
		# would let a late request create the invoice anyway.
		frappe.throw(
			_("This checkout was cancelled and can no longer be completed. Start a new sale."),
			exc=frappe.ValidationError,
			title="SYNC_CANCELLED",
		)  # //// Neoffice — ours, see above

	if sync_status == "Pending":
		if _is_pending_expired(existing_sync.get("modified")):
			# Expired pending - allow retry
			return _reuse_sync_record(sync_record_name)
		# Active pending - reject with specific error code
		frappe.throw(
			_("This invoice is currently being processed. Please wait."),
			exc=frappe.ValidationError,
			title="SYNC_IN_PROGRESS",
		)

	# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table
	# Failed status - allow retry
	if sync_status == "Failed":
		return _reuse_sync_record(sync_record_name)

	# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table
	# Synced status - verify invoice still valid
	if sync_status == "Synced" and existing_sync.sales_invoice:
		invoice = frappe.db.get_value(
			"Sales Invoice",
			existing_sync.sales_invoice,
			[
				"name",
				"docstatus",
				"grand_total",
				"total",
				"net_total",
				"outstanding_amount",
				"paid_amount",
				"change_amount",
				"pos_profile",  # //// Neoffice — for _require_a_sale_of_theirs, this one and the next
				"posa_pos_opening_shift",
			],
			as_dict=True,
			for_update=True,
		)
		# //// Neoffice — upstream asked the right to read the invoice, once submitted, and its refusal named it
		if invoice:
			_require_a_sale_of_theirs(invoice, existing_sync.owner)
		if invoice and invoice.docstatus == 1:
			return {
				"already_synced": True,
				"invoice_data": {
					"name": invoice.name,
					"status": invoice.docstatus,
					"grand_total": invoice.grand_total,
					"total": invoice.total,
					"net_total": invoice.net_total,
					"outstanding_amount": invoice.outstanding_amount or 0,
					"paid_amount": invoice.paid_amount or 0,
					"change_amount": invoice.change_amount or 0,
					"duplicate_prevented": True,
					"offline_id": offline_id,
					**said_of(invoice.name),  # //// Neoffice — what the card or TWINT provider gave back of a return
					**collected_elsewhere.second_sale(invoice.name),  # //// Neoffice — an appointment paid twice (29.12.2026)
					**coupon_uses.said_of(invoice.name),  # //// Neoffice — what became of its coupon meanwhile (29.12.2026)
				},
			}

		# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table
		# Synced record points to deleted/invalid invoice - allow retry
		return _reuse_sync_record(sync_record_name)

	# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table
	# Synced but without an invoice - allow retry
	return _reuse_sync_record(sync_record_name)


# //// Neoffice — upstream #448/#449: idempotency by client_request_id, hardened sync-record lookup (manifest, "Taken from upstream develop, 2026-12-11")
def _ensure_offline_uniqueness(offline_id, pos_profile=None, customer=None):
	"""
	Ensure invoice uniqueness for a client key (offline_id or client_request_id)
	with race condition protection.

	Uses a reservation pattern:
	1. Read the sync record WITHOUT a lock. A locking read on a key that does not
	   exist yet takes an InnoDB gap lock, and several requests doing that at once
	   deadlock on the insert (QueryDeadlockError).
	2. If it exists, re-read it with a lock: the row exists, so this is a plain
	   record lock, and it is a current read that sees what the other request
	   committed.
	3. If synced with valid invoice, return existing invoice
	4. If synced but invoice deleted/invalid, allow retry
	5. If pending but expired (>5 min), allow retry
	6. If pending and active, reject (another request processing)
	7. If failed, allow retry
	8. If not exists, create the pending reservation. The unique index on
	   offline_id makes a concurrent request wait for the first one and then fail
	   with DuplicateEntryError, after which step 2 applies.
	//// Neoffice — ours: every sale is a Sales Invoice, there is no other document to name.

	Args:
	    offline_id: The unique key from the client
	    //// Neoffice — as upstream; its recomputed prices, which stood here, are not taken.
	    pos_profile: POS Profile name
	    customer: Customer name

	Returns:
	    dict with:
	    - already_synced (bool): True if invoice was already synced
	    - invoice_data (dict): Existing invoice data if already_synced
	    - sync_record_name (str): Name of the sync record for this attempt
	"""
	# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table
	for _attempt in range(SYNC_LOOKUP_ATTEMPTS):
		if _read_sync_record(offline_id):
			existing_sync = _read_sync_record(offline_id, lock="update")
			if existing_sync:
				return _resolve_existing_sync(existing_sync, offline_id)

		# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table
		try:
			pending_sync = frappe.get_doc(
				{
					"doctype": "Offline Invoice Sync",
					"offline_id": offline_id,
					"sales_invoice": "",
					"pos_profile": pos_profile,
					"customer": customer,
					"status": "Pending",
				}
			)
			# Internal checkout bookkeeping, not data the caller asked for: any cashier may leave this trace
			pending_sync.flags.ignore_permissions = True
			pending_sync.insert()
			return {"already_synced": False, "sync_record_name": pending_sync.name}
		except (frappe.DuplicateEntryError, frappe.UniqueValidationError):
			# Another request created the record (it has committed by now: the insert
			# waited on it). The unique index on offline_id raises UniqueValidationError
			# (DuplicateEntryError is only the primary-key case). Read it with a current read.
			existing_sync = _read_sync_record(offline_id, lock="share")
			if existing_sync:
				return _resolve_existing_sync(existing_sync, offline_id)

	# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table
	frappe.throw(
		_("This invoice is currently being processed. Please wait."),
		exc=frappe.ValidationError,
		title="SYNC_IN_PROGRESS",
	)
# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table

# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table

# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table
def _claim_draft_key(draft_key, pos_profile=None):
	"""Take the per-cart draft slot: the row that says "this cart already has draft X".

	Same pattern as ``_ensure_offline_uniqueness`` (plain read first, so no gap lock on a key that
	does not exist yet; locking read once the row exists; the unique index serialises two requests
	that insert at once, and the loser reads what the winner committed). It runs BEFORE the invoice
	is built, so it is the first lock the draft transaction takes (the series row comes later).

	Returns ``(row_name, draft_name)``: the row, and the draft it already points to (or None).
	"""
	for _attempt in range(SYNC_LOOKUP_ATTEMPTS):
		if _read_sync_record(draft_key):
			existing = _read_sync_record(draft_key, lock="update")
			if existing:
				return existing.name, existing.sales_invoice or None

		# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table
		try:
			row = frappe.get_doc(
				{
					"doctype": "Offline Invoice Sync",
					"offline_id": draft_key,
					"sales_invoice": "",
					"pos_profile": pos_profile,
					# Not "Pending": the health report would list every draft as awaiting sync
					"status": "Synced",
				}
			)
			# Internal checkout bookkeeping, not data the caller asked for: any cashier may leave this trace
			row.flags.ignore_permissions = True
			row.insert()
			return row.name, None
		except (frappe.DuplicateEntryError, frappe.UniqueValidationError):
			existing = _read_sync_record(draft_key, lock="share")
			if existing:
				return existing.name, existing.sales_invoice or None

	frappe.throw(
		_("This invoice is currently being processed. Please wait."),
		exc=frappe.ValidationError,
		title="SYNC_IN_PROGRESS",
	)
# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table

# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table

# //// Neoffice — `of_a_cut` is ours, see below (24.12.2026)
def _reusable_draft(draft_name, pos_profile=None, of_a_cut=False):
	"""The draft a cart's key already points to, if it may be updated again, else None.

	None means the draft is gone (deleted): the cart gets a new one. A draft that
	was already submitted, or belongs to someone else, is refused: creating another draft would
	let the same basket be sold twice or reach another cashier's document.

	//// Neoffice — `of_a_cut` (24.12.2026): the sale was made on a till cut off from the network, its money is in the drawer, and whoever opens that till next is the one who sends it. The
	draft of the colleague who had begun it is then theirs to pay, at that same till.
	"""
	# A current read (FOR UPDATE): this request may have waited for the one that made the draft, and a
	# snapshot read would not see what that request committed (it would look "gone" and a second
	# draft would be made). It also holds the draft against a concurrent update until we save.
	row = frappe.db.get_value(
		"Sales Invoice",
		draft_name,
		# //// Neoffice — the session too, for `_require_a_sale_of_theirs` below (26.12.2026)
		["docstatus", "owner", "pos_profile", "posa_pos_opening_shift"],
		as_dict=True,
		for_update=True,
	)
	if not row:
		return None
	if row.docstatus == 1:
		_require_a_sale_of_theirs(row, row.owner)  # //// Neoffice — the answer names the invoice (26.12.2026)
		frappe.throw(
			_("This checkout was already completed as invoice {0}.").format(draft_name),
			# //// Neoffice — a name of its own, for the till to tell it from a send that failed: the order is paid, and the payment that follows is not to be made (24.12.2026)
			exc=CheckoutAlreadyCompletedError,
			title="DRAFT_ALREADY_COMPLETED",
		)
	# //// Neoffice — see `of_a_cut` above
	of_this_till = of_a_cut and pos_profile and row.pos_profile == pos_profile
	if row.docstatus != 0 or (row.owner != frappe.session.user and not of_this_till):
		frappe.throw(
			_("This draft key belongs to another document."),
			exc=frappe.ValidationError,
			# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table
			title="DRAFT_KEY_CONFLICT",
		)
	if pos_profile and row.pos_profile and row.pos_profile != pos_profile:
		frappe.throw(
			_("This draft key belongs to another POS Profile."),
			exc=frappe.ValidationError,
			title="DRAFT_KEY_CONFLICT",
		)
	# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table
	return draft_name

# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table

# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table
def _record_draft(row_name, draft_name):
	"""Point the cart's draft row at its draft, in the same transaction as the draft itself."""
	table = frappe.qb.DocType("Offline Invoice Sync")
	# A plain UPDATE of our own bookkeeping row (already locked by this request): loading the
	# document would be a snapshot read, which cannot see a row another request just committed.
	frappe.qb.update(table).set(table.sales_invoice, draft_name).where(table.name == row_name).run()


# //// Neoffice — added (no upstream equivalent). The till offers a write-off only under its POS Profile's
# //// limit (PaymentDialog, `writeOffLimit > 0`): no limit, no write-off.
def _require_write_off_within_the_limit(invoice_doc):
	amount = flt(invoice_doc.get("write_off_amount"))
	if amount <= 0:
		return
	limit = flt(frappe.db.get_value("POS Profile", invoice_doc.get("pos_profile"), "write_off_limit"))
	if amount > limit:
		frappe.throw(_("Write-off amount {0} exceeds limit {1}").format(amount, limit))


# //// Neoffice — added (no upstream equivalent). The customer credit a sale redeems, from the rows the
# //// redemption will spend (redeem_customer_credit). The till's own number, `redeemed_customer_credit`, says
# //// nothing (maintenance#2296).
def _credit_named_by(customer_credit_dict):
	rows = customer_credit_dict
	if isinstance(rows, str):
		rows = frappe.parse_json(rows)
	return sum(flt(row.get("credit_to_redeem")) for row in rows or [])


# //// Neoffice — added (no upstream equivalent). A sale leaves the till paid, unless the till allows
# //// otherwise (maintenance#2296). ERPNext asks for one payment row, of any amount, and the till's rule was
# //// in the page alone: a row of 0, or of part of the total, handed goods out on a receivable on a till with
# //// credit sales off, on the walk-in customer too. What the sale still owes after its save is read on the
# //// server, ERPNext's own outstanding amount, so that change, a write-off, loyalty points and the rounding
# //// of the total all count; the margin is the smallest coin of a cash rounding (the till rounds a total its
# //// own way). A return owes nothing, and a till with no settings row has said nothing to hold it to.
SALE_PAID_MARGIN = 0.05


# //// Neoffice — added (no upstream equivalent): whether the cashier keeps what the customer paid online beyond the sale as her credit, because she asked (voie 4,
# //// 19.11.2026). The site decides what becomes of that surplus (the reservation app gives it back on her card by default) and tells the till through the flags of the
# //// invoice: `pos_next_keep_online_surplus_as_credit` in (this choice), `pos_next_online_surplus` out (`{amount, refunded, kept, to_refund}`, answered to the till).
def _keeps_the_online_surplus_as_a_credit(data, invoice):
	return bool(cint((data or {}).get("keep_online_surplus_as_credit") or (invoice or {}).get("keep_online_surplus_as_credit")))


# //// Neoffice — added (no upstream equivalent): a POS sale that an ADVANCE of the invoice covers (the down payment of an appointment, paid online, NeoSalon voie 4,
# //// 19.11.2026) has nothing to collect at the till, but ERPNext still wants one mode of payment on a POS invoice at submit (« At least one mode of payment is required »).
# //// It gets one line of the profile's default mode, of nothing: no money moves through it. Any other sale is left as it is.
def _a_line_for_a_sale_its_advances_cover(invoice_doc, pos_profile=None):
	if not cint(invoice_doc.get("is_pos")) or cint(invoice_doc.get("is_return")) or invoice_doc.get("payments"):
		return
	if not any(flt(row.get("allocated_amount")) > 0 for row in invoice_doc.get("advances") or []):
		return
	profile = invoice_doc.get("pos_profile") or pos_profile
	rows = (frappe.get_cached_doc("POS Profile", profile).get("payments") or []) if profile else []
	rows = [row for row in rows if row.get("mode_of_payment")]
	mode = next((row.mode_of_payment for row in rows if cint(row.get("default"))), None) or (
		rows[0].mode_of_payment if rows else None
	)
	if mode:
		invoice_doc.append("payments", {"mode_of_payment": mode, "amount": 0})


# //// Neoffice — added (no upstream equivalent): the totals of a sale that carries advance rows (the down payment of an appointment, paid online, NeoSalon voie 4,
# //// 19.11.2026). A sale at the till can shrink under what was paid ahead (a line taken off, a discount): ERPNext's totals then refuse the advance (« Advance amount cannot be
# //// greater than »), and the till could not save the sale. The advance rows are taken at nothing while the totals are worked out, then given back in their order at what the
# //// sale is worth, never more: what the sale does not take stays unallocated on the payment, which is the customer's account (the site decides what becomes of it).
def _work_the_totals_out_within_the_advances(invoice_doc):
	rows = [row for row in invoice_doc.get("advances") or [] if flt(row.get("allocated_amount")) > 0]
	wanted = [(row, flt(row.allocated_amount)) for row in rows]
	for row in rows:
		row.allocated_amount = 0
	invoice_doc.calculate_taxes_and_totals()
	if not wanted:
		return
	left = flt(invoice_doc.get("rounded_total") or invoice_doc.get("grand_total"))
	for row, amount in wanted:
		row.allocated_amount = flt(min(amount, max(left, 0.0)), row.precision("allocated_amount"))
		left -= flt(row.allocated_amount)
	invoice_doc.calculate_taxes_and_totals()


# //// Neoffice — added (no upstream equivalent): what a sale owes, as the answer of submit_invoice says it to the till. The customer credit it spent (redeem_customer_credit, an advance
# //// set against the invoice in the ledger) lowers it AFTER the document in memory was read: the dialog of the sale said « Remaining: 10.00 » for a sale the ledger had settled
# //// (the tester, voie 4, 19.11.2026). With a credit spent it is read again from the database; the document itself is not reloaded (its flags carry the outcome of an online surplus).
def _what_the_sale_owes(invoice_doc, credit_spent):
	if credit_spent:
		return flt(frappe.db.get_value("Sales Invoice", invoice_doc.name, "outstanding_amount"))
	return getattr(invoice_doc, "outstanding_amount", 0)


def _require_a_paid_sale(invoice_doc, credit):
	if not cint(invoice_doc.get("is_pos")) or cint(invoice_doc.get("is_return")):
		return
	still_owed = flt(invoice_doc.get("outstanding_amount")) - flt(credit)
	if still_owed <= SALE_PAID_MARGIN:
		return
	# A sale made offline has happened and its money was taken: priced by the till offline, its total may
	# differ from the server's,
	# and a refusal would leave it in the queue for ever (see _apply_pos_sales_team). It goes through, written
	# to the error log. A
	# sale with nothing paid is no such difference, whatever the request says it is.
	if invoice_doc.flags.pos_offline_sync and flt(invoice_doc.get("paid_amount")) > 0:
		frappe.log_error("Offline sale short of its total", f"{invoice_doc.name}: {still_owed} unpaid")
		return
	till = frappe.db.get_value(
		DOCTYPE_POS_SETTINGS,
		{"pos_profile": invoice_doc.get("pos_profile")},
		["allow_partial_payment", "allow_credit_sale"],
		as_dict=True,
	)
	# //// Neoffice — a sale put on a room is no credit of the till's: its customer is the stay's (set by the hotel app, see submit_invoice).
	if (
		till
		and not (cint(till.allow_partial_payment) or cint(till.allow_credit_sale))
		and not invoice_doc.flags.get("pos_next_room_charge")
	):
		frappe.throw(_("Credit sales are not enabled for this POS Profile."))


# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table
# The doctype's own link field: a row must link to a row of the same doctype.
RETURN_ROW_LINK_FIELD = {"Sales Invoice": "sales_invoice_item", "POS Invoice": "pos_invoice_item"}


def _mirror_return_free_rows(invoice_doc):
	# //// Neoffice — taken as it is from upstream; the diff shows it against another function that is not taken
	"""A return row takes ``is_free_item`` from the original row it returns (D-R3-05).

	The return dialog rebuilds its rows without the flag, so a returned free row was
	saved as a paid row at rate 0. The original row is the authority, both ways.
	"""
	link_field = RETURN_ROW_LINK_FIELD.get(invoice_doc.doctype)
	if not (link_field and invoice_doc.get("return_against")):
		return
	linked = [row.get(link_field) for row in invoice_doc.get("items", []) if row.get(link_field)]
	if not linked:
		return
	free = {
		row.name: cint(row.is_free_item)
		for row in frappe.get_all(
			f"{invoice_doc.doctype} Item",
			filters={
				"parent": invoice_doc.return_against,
				"parenttype": invoice_doc.doctype,
				"name": ["in", linked],
			},
			fields=["name", "is_free_item"],
		)
	}
	for row in invoice_doc.get("items", []):
		if row.get(link_field) in free:
			row.is_free_item = free[row.get(link_field)]


# //// Neoffice — added (no upstream equivalent): what submit_invoice answers a document already submitted,
# //// see there (maintenance#2296).
def _the_sale_as_submitted(invoice_doc, offline_id=None, client_request_id=None):
	answer = {
		"name": invoice_doc.name,
		"doctype": invoice_doc.doctype,
		"status": invoice_doc.docstatus,
		"grand_total": invoice_doc.grand_total,
		"total": invoice_doc.total,
		"net_total": invoice_doc.net_total,
		"outstanding_amount": getattr(invoice_doc, "outstanding_amount", 0),
		"paid_amount": getattr(invoice_doc, "paid_amount", 0),
		"change_amount": getattr(invoice_doc, "change_amount", 0),
		"duplicate_prevented": True,
	}
	if offline_id:
		answer["offline_id"] = offline_id
	# //// Neoffice — upstream v3.0.0 answers a retry by its checkout key too
	elif client_request_id:
		answer["client_request_id"] = client_request_id
	# //// Neoffice — a press sent again is told what became of the money, as the first one was
	return {
		**answer,
		**said_of(invoice_doc.name),
		**collected_elsewhere.second_sale(invoice_doc.name),
		**coupon_uses.said_of(invoice_doc.name),
	}


# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table
def _complete_offline_sync(sync_record_name, invoice_name):
	"""
	//// Neoffice — ours: how long an attempt is waited for is PENDING_TIMEOUT_MINUTES, never a number written here.
	Mark an offline sync record as completed after successful invoice submission.

	Any failure propagates, so the whole request rolls back with the invoice. Swallowing it would
	commit the submitted invoice next to a Pending record with no invoice; a retry after
	``PENDING_TIMEOUT_MINUTES`` would then reuse that record and create a second sale.

	Args:
	    sync_record_name: Name of the Offline Invoice Sync record
	    invoice_name: Name of the submitted Sales Invoice
	"""
	if not sync_record_name:
		return

	# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table
	sync_doc = frappe.get_doc("Offline Invoice Sync", sync_record_name)
	sync_doc.sales_invoice = invoice_name
	sync_doc.status = "Synced"
	sync_doc.synced_at = frappe.utils.now_datetime()
	# Internal checkout bookkeeping, not data the caller asked for: any cashier may leave this trace
	sync_doc.flags.ignore_permissions = True
	# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table
	sync_doc.save()


def _cleanup_failed_sync(sync_record_name):
	"""
	Mark a sync record as failed when invoice submission fails.

	Instead of deleting, we mark as 'failed' to:
	1. Preserve audit trail of sync attempts
	2. Allow manual investigation of failures
	3. Enable retry logic based on failure count

	Args:
	    sync_record_name: Name of the Offline Invoice Sync record
	"""
	if not sync_record_name:
		return

	try:
		sync_doc = frappe.get_doc("Offline Invoice Sync", sync_record_name)
		sync_doc.status = "Failed"
		sync_doc.synced_at = frappe.utils.now_datetime()
		# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table
		# Internal checkout bookkeeping, not data the caller asked for: any cashier may leave this trace
		sync_doc.flags.ignore_permissions = True
		# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table
		sync_doc.save()
	except Exception as error:
		frappe.log_error(
			title="Offline Sync Cleanup Error",
			message=f"Failed to mark sync record {sync_record_name} as failed: {error!s}",
		)


# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table
@frappe.whitelist()
def check_offline_invoice_synced(offline_id):
	"""
	Check if an offline invoice has already been synced.

	This endpoint is called by the frontend before attempting to sync
	an offline invoice, preventing duplicate submissions.

	Args:
	    offline_id: The unique offline ID to check

	Returns:
	    dict with 'synced' (bool) and 'sales_invoice' (str or None). When the
	    invoice is submitted and readable by the caller, also 'invoice': its
	    totals, in the same shape submit_invoice returns.
	"""
	# //// Neoffice — whether an offline sale was synced, and its invoice, for the till's offline sync,
	# //// run by desk accounts: a desk account is required (cash_entry.require_system_user).
	from pos_next.api.cash_entry import require_system_user

	require_system_user()
	from pos_next.pos_next.doctype.offline_invoice_sync.offline_invoice_sync import (
		OfflineInvoiceSync,
	)

	offline_id = cstr(offline_id)  # //// Neoffice — a list would be a filter of the lookup: « like % » is any sale
	result = OfflineInvoiceSync.is_synced(offline_id)

	# Defensive check - ensure result is a dict
	if not result or not isinstance(result, dict):
		return {"synced": False, "sales_invoice": None}

	# //// Neoffice — ours (#2296): an online payment and a draft have a key of their own; upstream keeps both as reserved rows of the sync table
	# Additionally verify the sales invoice still exists and is submitted
	if result.get("synced") and result.get("sales_invoice"):
		invoice_row = frappe.db.get_value(
			"Sales Invoice",
			result["sales_invoice"],
			[
				"docstatus",
				"grand_total",
				"total",
				"net_total",
				"outstanding_amount",
				"paid_amount",
				"change_amount",
				"pos_profile",  # //// Neoffice — for _require_a_sale_of_theirs, this one and the next
				"posa_pos_opening_shift",
			],
			as_dict=True,
		)
		# //// Neoffice — asked before anything is said of it. Upstream gave its name to anybody, and its totals to who may read the invoice
		if invoice_row:
			sent_by = frappe.db.get_value("Offline Invoice Sync", {"offline_id": offline_id}, "owner")
			_require_a_sale_of_theirs(invoice_row, sent_by)
		if invoice_row and invoice_row.docstatus == 1:  # Submitted
			# Totals let the client finish a checkout whose response it never
			# received (submit timed out client-side) without a second request.
			# //// Neoffice — the right is asked above, not here
			result["invoice"] = {
				"name": result["sales_invoice"],
				"status": invoice_row.docstatus,
				"grand_total": invoice_row.grand_total,
				"total": invoice_row.total,
				"net_total": invoice_row.net_total,
				"outstanding_amount": invoice_row.outstanding_amount,
				"paid_amount": invoice_row.paid_amount,
				"change_amount": invoice_row.change_amount,
				"client_request_id": offline_id,
				**collected_elsewhere.second_sale(result["sales_invoice"]),  # //// Neoffice — paid twice, told again to a till that never had the answer
				**coupon_uses.said_of(result["sales_invoice"]),  # //// Neoffice — idem, of its coupon
			}
			return result

		# Invoice was deleted or not submitted, clear the sync record
		return {"synced": False, "sales_invoice": None}

	return result


# //// Neoffice — POST only (maintenance#1721): submitting a return refunds its TWINT or card payment at the PSP
# //// (card_payments.give_back_for -> payments.api.refunds), and Frappe rolls a GET's transaction
# //// back: the money would go back and the invoice and the intent would not change. The till posts it (useInvoice,
# //// ReturnInvoiceDialog, offline sync: frappe-ui's createResource and call always post).
@frappe.whitelist(methods=["POST"])
def submit_invoice(invoice: str | dict | None = None, data: str | dict | None = None):
	# //// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back
	"""Submit the invoice (checkout step 2).

	``invoice`` is either the NAME of a draft saved by ``update_invoice`` (``{"doctype", "name"}``: the
	draft is loaded here and nothing else in the payload is read) or a whole cart (offline sync, returns:
	the draft is built from it first). ``data``: what the submit adds (the cashier's sales team, write-off,
	customer credit, the checkout key). Both arrive as JSON.
	"""
	# //// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back
	timer = StepTimer("submit_invoice")
	invoice, data = _json_arg(invoice), _json_arg(data)
	if invoice is None and isinstance(data, dict):
		# The offline sync (utils/offline/sync.js) sends both parameters nested in ``data``
		invoice, data = _json_arg(data.get("invoice")), _json_arg(data.get("data"))
	if not isinstance(invoice, dict):
		frappe.throw(_("Invalid invoice format"))
	# //// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back
	if not isinstance(data, dict):
		data = {}

	# //// Neoffice — only the till submits (_require_till_document, above update_invoice), checked before the coupon lookup, the draft lookup and the
	# //// offline reservation below, so a refused call writes nothing.
	_require_till_document(invoice, a_vanished_draft_is_not_found=True)
	# //// Neoffice — the note a payment is of (NeoResto lot 1, notes): the payload's rank finds the draft of the note again when the till lost its id (below), and is checked before
	# //// anything is written. A payment never rewrites the rank or the party's name of an order that exists (see the pops below), as it never rewrites the covers.
	from pos_next.restaurant import covers as covers_module
	from pos_next.restaurant import direct_service, paid_orders, shared_orders
	from pos_next.restaurant import notes as notes_module

	# //// Neoffice — 0 is "no note" here, at the payment only: `restaurant_note` is an Int, so a draft read back (as_dict, the answer
	# //// of update_invoice) carries 0 when no note is set, and the server refused the default its own draft carries, so that every
	# //// caller sending the draft back instead of the cart saw its payment refused (neoffice-maintenance#2329). update_invoice keeps
	# //// clean_rank, where the key means "set the rank".
	note_asked = notes_module.rank_asked(invoice.get(notes_module.FIELD))
	# //// Neoffice — the sale of an appointment of a salon (NeoSalon, lot G4): the till names the appointment (`appointment`, in the sale a replayed offline sale
	# //// carries, or in the data of an online payment). It is no field of the invoice: it is read and removed here, and used once the sale is submitted (below).
	appointment = invoice.pop("appointment", None) or data.get("appointment")
	# The day the appointment is on (the agenda's day it was taken from): the right to close it is read in that day's view
	appointment_date = invoice.pop("appointment_date", None) or data.get("appointment_date")

	# //// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back
	doctype = invoice.get("doctype", "Sales Invoice")
	# //// Neoffice — only a sale has an appointment
	appointment = appointment if doctype == "Sales Invoice" else None
	draft_name = invoice.get("name")
	# //// Neoffice — what a payment carries that is no field of the draft, read BEFORE the payload is reduced to the draft's name (below): a takeaway order's flag and number,
	# //// which the till sends with the name of its draft (useInvoice.js: paymentFields) and the draft step never carries.
	payload_takeaway = {key: invoice[key] for key in ("is_takeaway", "takeaway_number") if invoice.get(key)}
	payload_keys = {}
	# //// Neoffice — a Sales Order has no POS Profile column (the till's Sales Order path is ours): its till is the payload's.
	payload_profile = invoice.get("pos_profile")
	draft = (
		frappe.db.get_value(
			doctype,
			draft_name,
			# //// Neoffice — the docstatus of the named document is read too: a sale already submitted that is sent again keeps its retry keys (payload_keys below)
			["customer", "docstatus", "pos_profile"]
			if frappe.get_meta(doctype).has_field("pos_profile")
			else ["customer", "docstatus"],
			as_dict=True,
		)
		if draft_name
		else None
	)
	if draft:
		# //// Neoffice — a sale ALREADY submitted that is sent again under a key of its own (an offline sale resent, maintenance#2296) is recorded on it under that key, and answered:
		# //// the keys of the payload are read for it. For a draft still to pay they are not (upstream v3.0.0: the keys come with the data of the payment only, a client cannot name its own).
		payload_keys = (
			{key: invoice.get(key) for key in ("offline_id", "client_request_id")} if draft.docstatus == 1 else {}
		)
		# A saved draft: the invoice is what the server saved. The client's copy of it, if it sent one, is
		# not read: fields such as totals, payments, customer or docstatus are the draft's own.
		invoice = {"doctype": doctype, "name": draft_name}
		# //// Neoffice — a Sales Order draft has no pos_profile field: the payload's stands in (payload_profile); the takeaway fields only come with a whole cart
		pos_profile, customer = draft.get("pos_profile") or payload_profile, draft.customer
		takeaway = {}
	else:
		if draft_name and not invoice.get("items"):
			# A bare draft name, and no such draft (it was deleted): there is nothing to build from
			frappe.throw(
				_("{0} {1} no longer exists. Send the cart again.").format(doctype, draft_name),
				exc=frappe.DoesNotExistError,
				title="DRAFT_NOT_FOUND",
			)
		# A cart, possibly naming a draft that is gone: it is built from the cart
		invoice = {
			k: v
			for k, v in _strip_server_managed_fields(invoice).items()
			if k not in ("name", "modified", "creation")
		}
		pos_profile, customer = invoice.get("pos_profile"), invoice.get("customer")
		# //// Neoffice — the POS posts the coupon CODE, but `coupon_code` is a Link that holds the document NAME. `update_invoice` (the draft step) already
		# //// resolves it; a cart built here must too, or paying a gift card whose name differs from its code fails at submit on LinkValidationError.
		# //// See resolve_coupon_document_name for why this cannot be a document hook (2026-09-22).
		if invoice.get("coupon_code"):
			from pos_next.api.sales_invoice_hooks import resolve_coupon_document_name

			invoice["coupon_code"] = resolve_coupon_document_name(invoice["coupon_code"])
		# //// Neoffice — a takeaway sale (a sale made offline, replayed) is drafted without its takeaway flag and number, which the document takes right after,
		# //// before its save and submit: the draft is committed and told to the kitchen screen, where a takeaway draft is an order to cook. The flag gives the
		# //// paid invoice its takeaway tax category (pos_next.restaurant.takeaway_tax; NeoResto lot 1, task 11).
		# //// Neoffice — one that still has dishes to cook is that very order (24.12.2026): the kitchen's ticket names it from the start
		for_the_kitchen = bool(invoice.get("kds_status"))
		takeaway = {
			key: invoice.pop(key) for key in ("is_takeaway", "takeaway_number") if key in invoice and not for_the_kitchen
		}
		# //// Neoffice — the rank of the note a payment is of is the payload's, 0 meaning none (see note_asked above); the draft this cart lands on keeps its covers and
		# //// the party's name: a payment never rewrites them.
		invoice.pop(notes_module.FIELD, None)
		if note_asked:
			invoice[notes_module.FIELD] = note_asked
		if (
			doctype == "Sales Invoice"
			and invoice.get("restaurant_table")
			and notes_module.draft_of_note(invoice["restaurant_table"], note_asked or 1)
		):
			# //// Neoffice — a cart that says what it had read is joined: the covers the waiter corrected are written, the ones he only repeats are not (24.12.2026)
			if not invoice.get(shared_orders.READ):
				invoice.pop(covers_module.FIELD, None)
			invoice.pop(notes_module.NAME_FIELD, None)

	# ========================================================================
	# OFFLINE INVOICE DEDUPLICATION
	# ========================================================================
	# Prevents duplicate invoice creation when the same offline invoice is
	# submitted multiple times (e.g., network retry, multiple tabs).
	# Uses a reservation pattern: create a "pending" record first, then
	# update to "synced" after successful submission.
	# ========================================================================
	# //// Neoffice — the keys of a submitted sale sent again (payload_keys above), else those of the whole cart (an offline sale: the key rides in the cart, `invoice`
	# //// is then the cart built above; for a named draft it is only {doctype, name}, so a draft never reads a key from its payload), else the data of the payment's own
	# //// (a text: a list would be a filter of the lookups)
	offline_id = cstr(payload_keys.get("offline_id") or invoice.get("offline_id") or data.get("offline_id"))
	# Online checkout sends its own idempotency key so a retry after a client
	# timeout (the first request may still be running or already committed)
	# returns the invoice that was created instead of creating a second one.
	# Kept separate from offline_id: offline_id also relaxes the Sales Person
	# checks (flags.pos_offline_sync), which an online sale must never get.
	# //// Neoffice — the retry key of a whole cart or of a submitted sale sent again, else the payment's own (payload_keys above)
	client_request_id = _clean_client_request_id(
		data.get("client_request_id")
		or payload_keys.get("client_request_id")
		or invoice.get("client_request_id")
	)
	dedupe_key = offline_id or client_request_id
	sync_record_name = None
	# //// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back

	# //// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back
	if dedupe_key:
		dedup_result = _ensure_offline_uniqueness(
			# //// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back
			offline_id=dedupe_key,
			pos_profile=pos_profile,
			customer=customer,
		)

		if dedup_result and dedup_result.get("already_synced"):
			# Invoice was already synced - return the existing invoice details
			# //// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back
			existing_invoice_data = dedup_result.get("invoice_data", {})
			if not offline_id:
				existing_invoice_data.pop("offline_id", None)
				existing_invoice_data["client_request_id"] = client_request_id
			return existing_invoice_data

		# Store the sync record name for later update
		sync_record_name = dedup_result.get("sync_record_name") if dedup_result else None
	# //// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back

	timer.mark("parse_and_dedupe")

	# Track whether invoice was successfully submitted
	invoice_submitted = False
	# //// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back

	try:
		if draft:
			invoice_doc = frappe.get_doc(doctype, draft_name)
			# //// Neoffice — a submitted document is answered, never written again (maintenance#2296).
			# //// Nothing looked at its docstatus: the save below ran as an update after submit with
			# //// permissions off, so a till user moved the ledger accounts of a sale booked long ago, and a
			# //// replayed return refunded its PSP payment again, each time on another customer's payment
			# //// once the original was refunded. A till that lost the answer (a retry, an offline sale
			# //// resent under a new id) gets what it would have been told, and nothing runs twice. A
			# //// cancelled document is refused. Upstream v3.0.0 refuses a submitted one with DRAFT_NOT_OPEN.
			if invoice_doc.docstatus == 2:
				frappe.throw(_("Not permitted"))
			if invoice_doc.docstatus == 1:
				# //// Neoffice — another cashier's payment of the same sale was answered « booked » with the first one's, and her customer had paid twice (28.12.2026)
				if not offline_id:
					collected_elsewhere.refuse_what_a_colleague_collected(invoice_doc)
				invoice_submitted = True
				_complete_offline_sync(sync_record_name, invoice_doc.name)
				return _the_sale_as_submitted(invoice_doc, offline_id, client_request_id)
			# //// Neoffice — a draft that outlived its session (a table's order) is saved again from the new one before it is paid
			if not offline_id:
				_refuse_a_sale_on_a_closed_session(invoice_doc.get("posa_pos_opening_shift"))
			# //// Neoffice — nor is a table's order another device changed since this payment saved it (24.12.2026): its dish would be booked as unpaid
			shared_orders.refuse_a_draft_changed_since(invoice_doc, data.get("draft_total"))
			# //// Neoffice — the money of an order comes with its booking (PAYMENTS_AT_THE_BOOKING). A till that says nothing of it has written it on the draft, as upstream does
			if doctype == "Sales Invoice" and "payments" in data:
				_put_the_payments_on(invoice_doc, data["payments"])
		else:
			# //// Neoffice — asked before the draft is written (a draft is committed and told to the kitchen). A sale made offline
			# //// comes in whatever became of its session: its money was taken.
			if not offline_id:
				_refuse_a_sale_on_a_closed_session(invoice.get("posa_pos_opening_shift"))
			invoice_doc = _save_draft(invoice, with_its_booking=True)  # //// Neoffice — see _save_draft
			# //// Neoffice — the takeaway flag and number of the sale, on the document only (see above).
			invoice_doc.update(takeaway)

		# //// Neoffice — Sales Order and Sales Invoice alike are written here with the till's own right (see _save_draft)
		invoice_doc.flags.ignore_permissions = True
		frappe.flags.ignore_account_permission = True
		# //// Neoffice — what a payment carries that is no field of the cart: the takeaway flag and number of a restaurant till (a named draft has them since its own save).
		# //// They come with the payment in `data`, or beside the name of the draft in the payload (payload_takeaway): the till sends them there, and upstream v3.0.0 reads nothing
		# //// of a named draft but its name, so the paid invoice of a takeaway order lost its flag, its number and its takeaway VAT.
		for key in ("is_takeaway", "takeaway_number"):
			value = data.get(key) or payload_takeaway.get(key)
			if value and not invoice_doc.get(key):
				invoice_doc.set(key, value)

		timer.mark("load_doc")

		# Offline-queued sale being synced (see _apply_pos_sales_team)
		invoice_doc.flags.pos_offline_sync = bool(offline_id)
		# //// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back

		# //// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back
		if doctype == "Sales Invoice":
			invoice_doc.update_stock = 1
			# //// Neoffice — the customer, the accounting dimensions of the items, the accounts of the modes of payment and their checks, as before the save of the draft (see _save_draft)
			_ensure_invoice_customer(invoice_doc, pos_profile)
			_apply_pos_item_accounting_dimensions(invoice_doc)
			if hasattr(invoice_doc, "payments"):
				_set_payment_accounts(invoice_doc.payments, invoice_doc.company)
				_validate_customer_for_receivable_payments(invoice_doc)
				_validate_payment_account_not_debit_to(invoice_doc)

		# For return invoices, set update_outstanding_for_self = 0
		# This ensures the GL entry's against_voucher points to the original invoice,
		# which properly reduces the original invoice's outstanding amount and
		# sets its status to "Credit Note Issued"
		if invoice_doc.get("is_return") and invoice_doc.get("return_against"):
			invoice_doc.update_outstanding_for_self = 0

		# //// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back
		# Resolve item-level + invoice-level sales persons into sales_team.
		# Prefer cashier team from submit ``data``; offline uses invoice.sales_team
		# only when offline_id is set (never the rebuilt draft aggregate).
		if doctype == "Sales Invoice":
			_apply_pos_sales_team(
				invoice_doc,
				sales_team_data=_resolve_submit_invoice_level_team(
					invoice, data, invoice_name=invoice_doc.name
				),
				pos_profile=pos_profile,
			)

		# //// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back
		timer.mark("prepare_and_sales_team")

		# Auto-set batch numbers for returns
		_auto_set_return_batches(invoice_doc)

		# //// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back
		# Write-off: the amount the cashier lets go, capped by the POS Profile. ERPNext derives the
		# base amount itself when it calculates the totals.
		write_off_amount = flt(data.get("write_off_amount") or invoice.get("write_off_amount"))
		if write_off_amount > 0 and doctype == "Sales Invoice" and pos_profile:
			profile = frappe.get_cached_doc("POS Profile", pos_profile)
			write_off_limit = flt(profile.write_off_limit)
			if write_off_limit > 0 and write_off_amount > write_off_limit:
				frappe.throw(
					_("Write-off amount {0} exceeds limit {1}").format(write_off_amount, write_off_limit)
				)
			if profile.write_off_account:
				invoice_doc.write_off_account = profile.write_off_account
				invoice_doc.write_off_cost_center = profile.write_off_cost_center
				invoice_doc.write_off_amount = write_off_amount

		# //// Neoffice — the limit is read on the document too: the amount may already be on it, from the draft, with no write-off in this call, and
		# //// the sale was submitted with it (maintenance#2296).
		if doctype == "Sales Invoice":
			_require_write_off_within_the_limit(invoice_doc)

		# //// Neoffice — redeeming loyalty points from the payment dialog has no upstream
		# //// equivalent: the fields ERPNext needs (redeem_loyalty_points, loyalty_amount,
		# //// redemption account and cost center) are filled from what the cashier accepted on
		# //// screen. When the points cover the whole sale the payment rows are cleared, or an
		# //// empty default mode fails validation (104959e6 and 146da2fb, 2026-03-19).
		loyalty_data = data.get("loyalty") or invoice.get("loyalty") or {}
		if loyalty_data and flt(loyalty_data.get("loyalty_amount")):
			invoice_doc.redeem_loyalty_points = 1
			invoice_doc.loyalty_points = cint(loyalty_data.get("loyalty_points"))
			invoice_doc.loyalty_amount = flt(loyalty_data.get("loyalty_amount"))
			invoice_doc.loyalty_program = loyalty_data.get("loyalty_program")
			invoice_doc.loyalty_redemption_account = loyalty_data.get("loyalty_redemption_account")
			invoice_doc.loyalty_redemption_cost_center = loyalty_data.get("loyalty_redemption_cost_center")

			# If loyalty covers entire amount and no payments, clear payment entries
			# to avoid validation errors from empty/default payment modes (Sales Invoice only)
			# //// Neoffice — measured against the total the invoice will hold (_grand_total_as_saved): a takeaway sale
			# //// takes its takeaway VAT only at the save below (NeoResto lot 1, task 10).
			if doctype == "Sales Invoice" and flt(
				loyalty_data.get("loyalty_amount")
			) >= _grand_total_as_saved(invoice_doc):
				invoice_doc.payments = []

		# //// Neoffice — the tip: a TIP line item is added when the cashier's tip is above 0. The guest tips the draft
		# //// already holds (kept through update(), _extract_tip_items) are cumulated into the same single TIP line
		# //// (c1bdd807, after 3574de52, 2026-04-01).
		saved_tip_amount = sum(
			flt(tip.get("rate", 0)) * flt(tip.get("qty", 1)) for tip in _extract_tip_items(invoice_doc)
		)
		# //// Neoffice — read on the invoice too: a sale made offline holds its tip there, as its points (the queue sends the sales team only in `data`,
		# //// POS/src/utils/offline/sync.js). Without it the tip was booked as change given back (neoffice-maintenance#4252).
		pos_tip = flt(data.get("tip_amount") or invoice.get("tip_amount"))
		total_tip = pos_tip + saved_tip_amount
		if total_tip > 0:
			# Total tip for invoice item, POS-only tip for Restaurant Tip record
			_add_tip_to_invoice(invoice_doc, total_tip, data, record_amount=pos_tip)

		# //// Neoffice — the stock again before the submit (see _should_block): the lines of the document as it will be booked
		_validate_stock_on_invoice(invoice_doc)
		timer.mark("validate_stock")

		# Allow pure customer-credit POS sales to submit without a payment row.
		customer_credit_dict = data.get("customer_credit_dict") or invoice.get("customer_credit_dict")
		redeemed_customer_credit = data.get("redeemed_customer_credit") or invoice.get(
			"redeemed_customer_credit"
		)
		# //// Neoffice — the credit the rows name, not the till's number (_credit_named_by): the flag let a
		# //// sale past ERPNext's payment check on a number alone, with nothing to redeem (maintenance#2296).
		# //// Sales Order has no `payments` child table: the doctype guard (0eb9c8a4, 2026-05-28).
		credit_named = _credit_named_by(customer_credit_dict) if redeemed_customer_credit else 0
		if doctype == "Sales Invoice" and credit_named and not invoice_doc.payments:
			invoice_doc.flags.pos_next_redeemed_customer_credit = credit_named

		# //// Neoffice — « On the room »: the whole sale goes to the bill of a guest in house, through the hotel app declared in the hook
		# //// `pos_next_room_charge` (pos_next/room_charge.py). The hotel app refuses what cannot be put on that room and sets the customer of the
		# //// stay on the sale, which is then a credit sale to that one customer (below); the sale is put on the bill after its save, before
		# //// its submit (below), in this same request: a refusal takes the sale back and nothing was printed or opened for it. No hotel app,
		# //// or a hotel that is off: the payload's `room_charge` is refused, and nothing else changes.
		from pos_next import room_charge

		room_stay = room_charge.reservation_of(data.get("room_charge") or invoice.get("room_charge"))
		if room_stay:
			if offline_id:
				frappe.throw(_("A sale made offline cannot be put on a room."))
			if invoice_doc.get("payments"):
				frappe.throw(_("Put the whole sale on the room, or none of it."))
			room_charge.require_provider().prepare(invoice_doc, room_stay)

		# Allow intentional "Pay on Account" credit sales to submit without a
		# payment row. The frontend sends is_credit_sale=1 when the cashier puts
		# the full amount on the customer's account. Only honour it when the POS
		# Settings for this profile actually permit credit sales, so a tampered
		# client can't bypass the core payment-row requirement.
		# //// Neoffice — a sale put on a room is a credit sale (see the block above).
		is_credit_sale = cint(data.get("is_credit_sale") or invoice.get("is_credit_sale") or bool(room_stay))
		if is_credit_sale and not invoice_doc.payments and flt(invoice_doc.grand_total) > 0:
			allow_credit_sale = cint(
				frappe.db.get_value(DOCTYPE_POS_SETTINGS, {"pos_profile": pos_profile}, "allow_credit_sale")
			)
			# //// Neoffice — a room is a credit sale to one stay's customer, not the till's credit for any customer: it needs no setting of the till.
			if not allow_credit_sale and not room_stay:
				frappe.throw(_("Credit sales are not enabled for this POS Profile."))
			if not invoice_doc.get("customer"):
				frappe.throw(_("Customer is required for credit sales"), title=_("Customer Required"))
			invoice_doc.flags.pos_next_credit_sale = 1

		# //// Neoffice — upstream v3.0.0 has no separate save() here: submit() runs the same validate and writes the same fields in one pass. Ours keeps one, because
		# //// what a payment adds (a tip line, loyalty points, a write-off, the sale of a room, a line for the advances it is covered by) changes the totals, and the
		# //// checks below (_require_a_paid_sale, the room's bill) read the totals of a save.
		# //// ERPNext's set_pos_fields() (called from set_missing_values) resets ignore_pricing_rule from the POS Profile, default 0, so
		# //// apply_pricing_rule_on_transaction() ran on save and overwrote the discount the POS had already computed AND capped: a CHF 500
		# //// gift card was re-applied in full to a CHF 300 sale and the save failed validation. Re-set the flag (e7535129, 2026-02-19).
		invoice_doc.ignore_pricing_rule = 1
		invoice_doc.flags.ignore_pricing_rule = True
		if doctype == "Sales Invoice":
			_ensure_invoice_customer(invoice_doc, pos_profile)
			_apply_pos_item_accounting_dimensions(invoice_doc)
		# //// Neoffice — ERPNext's set_missing_item_details() lists `pricing_rules` in force_item_fields and overwrites it, which makes calculate_item_values()
		# //// skip the discount while ignore_pricing_rule=1: the wrapper saves and restores the discount fields around it (6a3664ba then 26942a3b, 2026-04-07).
		_patch_set_missing_item_details(invoice_doc)
		# //// Neoffice — a sale its advances cover gets its line of nothing (_a_line_for_a_sale_its_advances_cover above, voie 4, 19.11.2026).
		if doctype == "Sales Invoice":
			_a_line_for_a_sale_its_advances_cover(invoice_doc, pos_profile)
			_let_the_drawer_give_the_change(invoice_doc)  # //// Neoffice — a table's bill paid ahead beyond its total (above)
		invoice_doc.save()
		timer.mark("prepare_submit")

		# //// Neoffice — refused here, before the submit, with the totals of the save (_require_a_paid_sale, maintenance#2296).
		if doctype == "Sales Invoice":
			_require_a_paid_sale(invoice_doc, credit_named)

		# //// Neoffice — « On the room »: the saved sale (its name and its total are known) goes on the bill of the stay before it is submitted. What
		# //// Kamra and the hotel's books do after a posting waits for the commit, so a refusal here (a limit, a closed bill) or a submit that fails
		# //// afterwards takes everything back: no line on the bill, no receipt printed, no drawer opened for a sale that did not happen.
		if room_stay:
			room_charge.require_provider().post(invoice_doc, room_stay)

		# //// Neoffice — a sale made offline and synced now carries this flag, so that what reacts to a
		# //// POS sale being submitted (cloudprnt prints its receipt and opens the cash drawer) does not
		# //// act long after the customer has left (maintenance#1935).
		invoice_doc.flags.pos_next_offline_sync = bool(offline_id)
		# //// Neoffice — the choice for an online surplus travels on the invoice to the site (see _keeps_the_online_surplus_as_a_credit above).
		invoice_doc.flags.pos_next_keep_online_surplus_as_credit = _keeps_the_online_surplus_as_a_credit(data, invoice)

		from pos_next.authorization.gate import TOKEN_FLAG

		invoice_doc.flags[TOKEN_FLAG] = invoice.get("authorization_token") or data.get("authorization_token")

		# //// Neoffice — a return of the till takes the points out of the wallet below, not in its own on_submit (wallet.take_back_points_of_a_desk_return)
		invoice_doc.flags.pos_next_return_at_the_till = True

		# Submit invoice
		invoice_doc.submit()
		invoice_submitted = True
		timer.mark("submit")

		# //// Neoffice — upstream counts the use of its own POS Coupon doctype here. That doctype is gone: coupons are ERPNext Coupon Code documents whose
		# //// counter ERPNext maintains from the invoice's native coupon_code link, and gift-card balances are moved by the gift_cards hooks
		# //// (5091779d, 2026-01-13 "refactor: complete Phase 8 cleanup - remove POS Coupon dependency").

		# //// Neoffice — the sale of an appointment is submitted: a sale replayed from an offline till takes the place of the appointment's draft (the reservation deletes
		# //// the draft and links the sale), and an appointment nobody started is closed as « unmeasured » by the time lane. Never fails the sale, which is booked.
		if appointment:
			from pos_next.api import appointments as appointments_module

			appointments_module.after_a_sale(
				appointment, invoice_doc.name, pos_profile, bool(offline_id), appointment_date
			)

		# //// Neoffice — restaurant mode: the table is released by the SERVER once the invoice is
		# //// submitted. Doing it in the browser only left tables stuck Occupied whenever the till
		# //// crashed, went offline or was simply closed; the realtime event repaints the floor
		# //// plan (58e39d88, 2026-03-24; df6270eb 2026-03-29 sends it to Cleaning rather than
		# //// Empty).
		restaurant_table = frappe.db.get_value("Sales Invoice", invoice_doc.name, "restaurant_table")
		if restaurant_table and frappe.db.exists("Restaurant Table", restaurant_table):
			# //// Neoffice — paying one note of a table leaves it Occupied while another note of it is open; the last one paid sends it to Cleaning (NeoResto lot 1, notes)
			# //// Neoffice — and a bill settled while dishes or drinks are still to serve keeps the table Occupied too: it goes to Cleaning when the last one is delivered (the product owner, 08.11.2026)
			# //// A table of direct service (a bar, a counter) keeps its status: nobody is seated there, nothing to clean
			if not direct_service.is_direct(restaurant_table):
				frappe.db.set_value(
					"Restaurant Table", restaurant_table, "status", paid_orders.status_after_payment(restaurant_table, invoice_doc.name)
				)
			# //// Neoffice — the other tills' floor plans repaint at once, whatever status the table went to (restaurant mode)
			# //// Neoffice — after the commit, see the kitchen's announcement above
			frappe.publish_realtime("table_update", after_commit=True)
		# Handle wallet transaction reversal for returns
		wallet_reversal_ok = False
		if invoice_doc.get("is_return") and invoice_doc.get("return_against"):
			from pos_next.pos_next.doctype.wallet_transaction.wallet_transaction import (
				reverse_wallet_transactions_for_return,
			)

			try:
				reverse_wallet_transactions_for_return(
					original_invoice=invoice_doc.return_against, return_invoice=invoice_doc.name
				)
				wallet_reversal_ok = True
			except Exception as wallet_reversal_error:
				# //// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back
				reraise_if_lock_error(wallet_reversal_error)
				frappe.log_error(
					title="Wallet Reversal Error",
					message=(
						f"Return invoice: {invoice_doc.name}, "
						f"Original invoice: {invoice_doc.return_against}, "
						f"Error: {wallet_reversal_error!s}\n{frappe.get_traceback()}"
					),
				)
				frappe.msgprint(
					_(
						"Return invoice submitted successfully, but wallet reversal failed. Please contact administrator."
					),
					alert=True,
					indicator="orange",
				)

		# Credit return amount to customer wallet when "Add to Customer Credit Balance" is enabled.
		# Only proceed if the wallet reversal above succeeded (or was not needed) to
		# avoid double-crediting the customer when reversal fails.
		if invoice_doc.get("is_return"):
			add_to_customer_balance = invoice.get("add_to_customer_balance")
			has_return_against = bool(invoice_doc.get("return_against"))
			if add_to_customer_balance and (wallet_reversal_ok or not has_return_against):
				from pos_next.pos_next.doctype.wallet_transaction.wallet_transaction import (
					credit_return_to_wallet,
				)

				try:
					# //// Neoffice — what the return left open for her, and not its total as upstream passes here (see wallet_transaction.open_credit_of_return)
					credit_return_to_wallet(return_invoice=invoice_doc.name)
				except Exception as wallet_credit_error:
					reraise_if_lock_error(wallet_credit_error)
					frappe.log_error(
						title="Wallet Credit on Return Error",
						message=(
							f"Return invoice: {invoice_doc.name}, "
							f"Error: {wallet_credit_error!s}\n{frappe.get_traceback()}"
						),
					)
					frappe.msgprint(
						_("Return submitted but wallet credit failed. Please contact administrator."),
						alert=True,
						indicator="orange",
					)
		# //// PSP refund/link wiring (TWINT, Stripe) — Neoffice
		# On a sale: link the just-succeeded payment intent(s) to this invoice so
		# a later return can find and reverse them. On a return: trigger the real
		# PSP refund (TWINT reverseOrder / Stripe refund) for terminal payment
		# lines, driven by the refund mode the cashier chose. Best-effort — the
		# invoice is already submitted and must never be rolled back over a PSP
		# call; failures are logged and surfaced so the cashier can act.
		if doctype == DOCTYPE_SALES_INVOICE:
			try:
				if invoice_doc.get("is_return"):
					# //// Neoffice — what it did is kept for the answer
					invoice_doc.flags.card_refunds = give_back_for(invoice_doc)
				else:
					# //// Neoffice — see card_payments.py
					link_to_the_sale(invoice_doc)
			except Exception as exc:
				# //// Neoffice — a lock error (deadlock, wait timeout) is never swallowed here: InnoDB has rolled the whole sale back (see db_errors.py).
				reraise_if_lock_error(exc)
				frappe.log_error(
					"PSP refund/link wiring failed",
					f"{invoice_doc.name}: {frappe.get_traceback()}",
				)

		# Complete the offline sync record
		if sync_record_name:
			_complete_offline_sync(sync_record_name, invoice_doc.name)
		# //// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back

		# Handle credit redemption after successful submission
		if redeemed_customer_credit and customer_credit_dict:
			try:
				from pos_next.api.credit_sales import redeem_customer_credit

				redeem_customer_credit(invoice_doc.name, customer_credit_dict)
			except Exception as credit_error:
				frappe.log_error(
					title="Credit Redemption Error",
					message=f"Invoice: {invoice_doc.name}, Error: {credit_error!s}\n{frappe.get_traceback()}",
				)
				raise

		# //// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back
		# Log manual rate edits for audit trail (only after successful submission). They were recorded on
		# the draft when it was saved, from the cart that was validated then.
		if doctype == DOCTYPE_SALES_INVOICE:
			for edit in json.loads(invoice_doc.get("pos_manual_rate_edits") or "[]"):
				log_manual_rate_edit({**edit, FIELD_IS_RATE_MANUALLY_EDITED: 1}, invoice_doc.name)

		# //// Neoffice — ▼▼▼ upstream simply submitted the Sales Order and stopped there, so the
		# //// money never reached the books (see the comment below for the mechanism). We materialize
		# //// the Sales Invoice, carry the cashier's payment rows onto it, submit it, and return it as
		# //// `sales_invoice` so the POS can print it; a failure is logged and msgprint'ed but never
		# //// rolls the order back (be846d7e 2026-05-28 "feat(sales-order): auto-create+submit paid
		# //// Sales Invoice after SO at POS"; 3bc3feac 2026-05-29 sets update_stock=0 so billing the
		# //// order does not also mark it delivered).
		# Sales Order paid at POS: also create + submit the matching Sales Invoice
		# so the payment is actually recorded. ERPNext's Sales Order has no
		# `payments` child table, so the payment rows the cashier just collected
		# would otherwise be silently dropped on the floor.
		si_doc = None
		si_payments = invoice.get("payments") or []
		if (
			invoice_doc.doctype == "Sales Order"
			and si_payments
			and flt(sum(flt(p.get("amount")) for p in si_payments)) > 0
		):
			si_doc = _create_invoice_from_sales_order(
				so=invoice_doc,
				payments=si_payments,
				pos_profile=pos_profile,
				invoice_payload=invoice,
				source_data=data,
			)

		# Return complete invoice details
		result = {
			"name": invoice_doc.name,
			# //// Neoffice — part of the Sales Order → Sales Invoice block; see its header above (be846d7e).
			"doctype": invoice_doc.doctype,
			"status": invoice_doc.docstatus,
			"grand_total": invoice_doc.grand_total,
			"total": invoice_doc.total,
			"net_total": invoice_doc.net_total,
			# //// Neoffice — what it owes once the customer credit it spent is set against it (see _what_the_sale_owes above)
			"outstanding_amount": _what_the_sale_owes(invoice_doc, bool(redeemed_customer_credit and customer_credit_dict)),
			"paid_amount": getattr(invoice_doc, "paid_amount", 0),
			"change_amount": getattr(invoice_doc, "change_amount", 0),
		}

		if si_doc is not None:
			result["sales_invoice"] = {
				"name": si_doc.name,
				"status": si_doc.docstatus,
				"grand_total": si_doc.grand_total,
				"paid_amount": si_doc.paid_amount,
				"outstanding_amount": si_doc.outstanding_amount,
				"change_amount": getattr(si_doc, "change_amount", 0),
			}

		# //// Neoffice — ▲▲▲ end of the Sales-Order-paid-at-POS invoice creation.

		# //// Neoffice — what the site did with what the customer had paid online beyond the sale, for the till to say (see _keeps_the_online_surplus_as_a_credit above).
		if invoice_doc.flags.get("pos_next_online_surplus"):
			result["online_surplus"] = invoice_doc.flags.pos_next_online_surplus
		# //// Neoffice — a bill paid without the network: what others had ordered since is still to be paid on its table, and the waiter is told (24.12.2026)
		if invoice_doc.flags.get("changed_elsewhere"):
			result["changed_elsewhere"] = invoice_doc.flags.changed_elsewhere
		# //// Neoffice — what the card or TWINT provider gave back of this return, and what is left to give back by hand (26.12.2026)
		if invoice_doc.flags.get("card_refunds"):
			result["card_refunds"] = invoice_doc.flags.card_refunds
		# //// Neoffice — an appointment a colleague had collected while this till had no network: paid twice (pos_next/collected_elsewhere.py, 29.12.2026)
		if appointment and offline_id:
			result.update(collected_elsewhere.second_sale(invoice_doc.name))
		# //// Neoffice — the coupon of a sale made without the network had a life of its own meanwhile (pos_next/coupon_uses.py, 29.12.2026)
		if offline_id and invoice.get("coupon_code"):
			coupon_uses.say_it_is_gone(invoice_doc, invoice["coupon_code"])
			result.update(coupon_uses.said_of(invoice_doc.name))

		# Include offline_id in response for client-side tracking
		if offline_id:
			result["offline_id"] = offline_id
		# //// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back
		elif client_request_id:
			result["client_request_id"] = client_request_id

		# //// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back
		timer.mark("post_submit")
		timer.finish(invoice=invoice_doc.name, items=len(invoice_doc.items), pos_profile=pos_profile)
		return result

	except Exception as exc:
		timer.finish(status="error")
		if is_lock_error(exc):
			log_lock_failure(exc, "submit_invoice", doc=locals().get("invoice_doc"), timer=timer)
			_before_it_is_sent_again(locals().get("invoice_doc"))  # //// Neoffice — see it below
		# //// Neoffice — an order closed or changed at another device is an answer to the waiter, not an error of ours (24.12.2026)
		# //// Neoffice — nor is a sale a colleague has collected (28.12.2026)
		if not isinstance(
			exc,
			shared_orders.OrderNoLongerOpenError
			| shared_orders.OrderChangedError
			| collected_elsewhere.SaleAlreadyCollectedError,
		):
			frappe.log_error(frappe.get_traceback(), "Submit Invoice Error")
		raise

	finally:
		# Cleanup sync record if invoice was not successfully submitted
		if sync_record_name and not invoice_submitted:
			_cleanup_failed_sync(sync_record_name)


# //// Neoffice — added function (no upstream equivalent), 31.12.2026. The till sends again by itself what the database undid for another request's sake (retryOnDeadlock.js): a sale, and
# //// now a return. The approval a manager gave is of the document whose number is lost: it serves again. A return whose card was already asked for is not sent again by itself: the provider
# //// does not undo what it gave back, and not every one can say so afterwards. The cashier is told to look there first.
def _before_it_is_sent_again(invoice_doc):
	if not invoice_doc:
		return
	from pos_next.authorization import grants
	from pos_next.authorization.gate import TOKEN_FLAG

	grants.release(invoice_doc.flags.get(TOKEN_FLAG), invoice_doc.name)
	if provider := invoice_doc.flags.get("asked_a_provider"):
		frappe.throw(
			_(
				"The return was not saved, and {0} may already have given the money back. Check there before making this return again."
			).format(provider)
		)


# //// Neoffice — the card and TWINT payments of a sale, linked to it and given back by its returns: card_payments.py


# //// Neoffice — added function (no upstream equivalent), NeoResto lot 1, task 10. The grand total the invoice will
# //// hold once saved, read before the save: a takeaway sale at a restaurant till takes the restaurant's takeaway tax
# //// category in before_validate (pos_next.restaurant.takeaway_tax), and on a till pricing without tax its VAT moves the
# //// total. The draft the till saved first was computed on site; submit_invoice read that total for the « loyalty
# //// points cover the whole sale » check. Any other sale reads its total as it stands, as upstream did.
def _grand_total_as_saved(invoice_doc):
	from pos_next.restaurant.takeaway_tax import apply_takeaway_tax_category, takeaway_tax_category

	is_takeaway_sale = (
		cint(invoice_doc.get("is_pos"))
		and cint(invoice_doc.get("is_takeaway"))
		and not cint(invoice_doc.get("is_return"))
	)
	if is_takeaway_sale and takeaway_tax_category(invoice_doc.get("pos_profile")):
		apply_takeaway_tax_category(invoice_doc)
		invoice_doc.calculate_taxes_and_totals()
	return flt(invoice_doc.grand_total or 0)


# //// Neoffice — ours too: how a mode of payment finds its provider, and what a return gives back, is in card_payments.py
def _create_invoice_from_sales_order(so, payments, pos_profile, invoice_payload, source_data):
	"""Create + submit a paid Sales Invoice from a freshly-submitted Sales Order.

	ERPNext's Sales Order has no `payments` child table, so when the cashier
	collects payment on a Sales Order at the POS we have to materialize a
	matching Sales Invoice that references the SO. This is what an ERPNext
	user would otherwise do manually via "Create > Sales Invoice" on the SO.

	Args:
	    so: the already-submitted Sales Order document
	    payments: list of payment dicts (mode_of_payment, amount, account)
	    pos_profile: name of the POS Profile (used for SI POS fields)
	    invoice_payload: original `invoice` dict from the frontend
	    source_data: original `data` dict from the frontend (change_amount, etc.)

	Returns:
	    The submitted Sales Invoice document, or None if creation failed in a
	    non-fatal way (logged and surfaced via msgprint).
	"""
	try:
		from erpnext.selling.doctype.sales_order.sales_order import make_sales_invoice
	except Exception as e:
		frappe.log_error("Cannot import make_sales_invoice", str(e))
		return None

	try:
		# make_sales_invoice() copies items, customer, taxes, etc. from the SO
		# and pre-links each SI item back to the SO via `sales_order` / `so_detail`.
		si = make_sales_invoice(so.name, ignore_permissions=True)
	except Exception as e:
		frappe.log_error("make_sales_invoice failed", f"SO={so.name}: {str(e)}\n{frappe.get_traceback()}")
		frappe.msgprint(
			_(
				"Sales Order {0} was created but the matching Sales Invoice could not be generated: {1}"
			).format(so.name, str(e)),
			alert=True,
			indicator="orange",
		)
		return None

	# Mark the SI as a POS invoice so ERPNext's POS logic kicks in (mandatory
	# payments validation, etc.) and so the SI appears in the POS history.
	si.is_pos = 1
	# //// SO at POS is paid, not delivered: bill without stock/delivery move
	# Do NOT update stock here. This invoice only records the payment collected at
	# the till for the Sales Order; the goods are handed over later (a Sales Order is
	# fulfilled via a Delivery Note). With update_stock=1 the SI would mark the SO
	# items as delivered (per_delivered=100, "Fully Delivered"), which is wrong for a
	# paid-in-advance order.
	si.update_stock = 0
	if pos_profile:
		si.pos_profile = pos_profile
	if invoice_payload.get("posa_pos_opening_shift"):
		si.posa_pos_opening_shift = invoice_payload.get("posa_pos_opening_shift")
	if so.get("branch") and hasattr(si, "branch"):
		si.branch = so.branch

	# Copy the payment rows the cashier just collected.
	si.payments = []
	for p in payments:
		if not p.get("mode_of_payment"):
			continue
		si.append(
			"payments",
			{
				"mode_of_payment": p.get("mode_of_payment"),
				"amount": flt(p.get("amount")),
				"account": p.get("account") or None,
				# //// Neoffice — the notes of another currency it was paid with (asked on 2026-12-21)
				**carried(p),
			},
		)

	# Resolve any missing payment account from POS Profile / company defaults
	# (mirrors the regular POS Sales Invoice flow).
	if pos_profile:
		_set_payment_accounts(si.payments, si.company)

	# Optional: change_amount on the SI matches what the cashier saw on screen.
	change_amount = flt((source_data or {}).get("change_amount") or 0)
	if change_amount > 0:
		si.change_amount = change_amount

	si.flags.ignore_permissions = True
	si.flags.pos_next_api = True
	si.flags.ignore_pricing_rule = True
	frappe.flags.ignore_account_permission = True
	_patch_set_missing_item_details(si)

	try:
		si.save()
		si.submit()
	except Exception as e:
		# //// Neoffice — a lock error (deadlock, wait timeout) is never swallowed here: InnoDB has rolled the whole sale back (see db_errors.py).
		reraise_if_lock_error(e)
		frappe.log_error(
			title="POS SO->SI submit failed",
			message=f"SO={so.name}, SI={si.name if si.name else '?'}: {str(e)}\n{frappe.get_traceback()}",
		)
		frappe.msgprint(
			_("Sales Order {0} was created but the Sales Invoice failed to submit: {1}").format(
				so.name, str(e)
			),
			alert=True,
			indicator="orange",
		)
		return None

	return si


# //// Neoffice — added (no upstream equivalent): the tip settings are a restaurant's own since the
# //// site-wide single `Restaurant Settings` was split per restaurant (NeoResto lot 1, task 1); an
# //// invoice's restaurant is the one of its POS Profile.
def _restaurant_settings_of(invoice_doc):
	"""The settings of the restaurant an invoice was rung up in (empty when the site has no restaurant)."""
	from pos_next.restaurant.settings import get_restaurant_settings_for_profile

	return get_restaurant_settings_for_profile(invoice_doc.get("pos_profile"))


# //// Neoffice — added (no upstream equivalent): the tip settings of an invoice's till (tips at a shop till, NeoCoiffeur
# //// study, product owner, 09.11.2026). A restaurant till has its restaurant's, exactly as before; a shop till has its own
# //// POS Settings'. Both come in the same shape (`enable_tips`, `tip_item`, `tip_account`), so the tip line is the same.
def _tip_settings_of(invoice_doc):
	"""The tip settings of the till an invoice was rung up at (empty when it takes no tips)."""
	restaurant = _restaurant_settings_of(invoice_doc)
	if restaurant:
		return restaurant
	from pos_next import till_tips

	return till_tips.tip_settings_of_till(invoice_doc.get("pos_profile"))


# //// preserve and cumulate TIP items across POS update/submit cycles — 3574de5 + 3f9ee06 (+2 more)
def _extract_tip_items(invoice_doc):
	"""Extract and return TIP items from an invoice before it gets overwritten.

	Used to preserve guest-paid tips when the POS rebuilds the items array.
	Returns a list of dicts suitable for invoice_doc.append("items", ...).
	"""
	# //// Neoffice — the tip item is the one of the invoice's restaurant (NeoResto lot 1, task 1), or of its shop till.
	tip_item_code = _tip_settings_of(invoice_doc).get("tip_item")

	if not tip_item_code:
		return []

	tip_items = []
	for item in invoice_doc.items:
		if item.item_code == tip_item_code and flt(item.rate) > 0:
			tip_items.append(
				{
					"item_code": item.item_code,
					"item_name": item.item_name,
					"qty": item.qty,
					"rate": item.rate,
					"income_account": item.income_account,
					"cost_center": item.cost_center,
					"description": item.description,
				}
			)
	return tip_items


# //// Neoffice — added (no upstream equivalent): a tip line and its Restaurant Tip record.
def _add_tip_to_invoice(invoice_doc, tip_amount, data, record_amount=None):
	"""Add a TIP line item to the invoice and create a Restaurant Tip tracking record.

	Args:
	    tip_amount: Total tip for the invoice item (may include prior guest tips)
	    record_amount: Amount for the Restaurant Tip record (POS tip only, excludes prior guest tips).
	                   If None, uses tip_amount. Pass 0 to skip creating a record.
	"""
	# //// Neoffice — the tip settings are the ones of the invoice's restaurant (NeoResto lot 1, task 1), or of its shop till.
	settings = _tip_settings_of(invoice_doc)
	if not settings.get("enable_tips") or not settings.get("tip_item"):
		return

	tip_item_code = settings.tip_item
	tip_account = settings.tip_account

	# Remove any existing TIP items first — caller passes the full cumulated amount
	invoice_doc.items = [i for i in invoice_doc.items if i.item_code != tip_item_code]

	# Add fresh TIP item with the total tip amount
	invoice_doc.append(
		"items",
		{
			"item_code": tip_item_code,
			"item_name": _("Tip"),
			"qty": 1,
			"rate": tip_amount,
			"price_list_rate": tip_amount,
			"income_account": tip_account,
			"cost_center": invoice_doc.cost_center,
			# //// Neoffice — the msgid is English and has a context of its own, so HRMS's "Gratuity" keeps its translation.
			"description": _("Gratuity", context="Restaurant tip line"),
		},
	)

	# Recalculate totals
	invoice_doc.run_method("calculate_taxes_and_totals")

	# Create Restaurant Tip tracking record (only for the new POS tip, not prior guest tips)
	tip_for_record = flt(record_amount) if record_amount is not None else flt(tip_amount)
	if tip_for_record > 0:
		try:
			payment_method = "Cash"
			if invoice_doc.payments:
				max_payment = max(invoice_doc.payments, key=lambda p: flt(p.amount))
				payment_method = max_payment.mode_of_payment or "Cash"

			# //// Neoffice — one record per person the tip is for: a restaurant's is the user who rang it up (as always); at a
			# //// shop till it is the people of the sale, each for their part, or a common pot (pos_next.till_tips.shares_of).
			from pos_next import till_tips

			for share in till_tips.shares_of(invoice_doc, tip_for_record, settings):
				tip_record = frappe.get_doc(
					{
						"doctype": "Restaurant Tip",
						# //// Neoffice — the tip belongs to the restaurant whose settings priced it (NeoResto lot 1, task 2)
						"restaurant": settings.get("name"),
						"tip_date": frappe.utils.today(),
						"sales_invoice": invoice_doc.name,
						"restaurant_table": data.get("restaurant_table")
						or getattr(invoice_doc, "restaurant_table", None),
						"payment_method": payment_method,
						"status": "Collected",
						**share,
					}
				)
				tip_record.insert(ignore_permissions=True)
		except Exception as e:
			# //// Neoffice — a lock error (deadlock, wait timeout) is never swallowed here: InnoDB has rolled the whole sale back (see db_errors.py).
			reraise_if_lock_error(e)
			frappe.log_error("Tip tracking record creation failed", str(e))


# ==========================================
# Invoice History Management
# ==========================================


# //// Neoffice — ours: the payment books the draft by its name, with the payments the draft carries; upstream books the document the till sends back
@frappe.whitelist(methods=["GET", "POST"])
def get_invoice(invoice_name: str):
	"""A Sales Invoice with its items and payments, for the POS."""
	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	invoice = frappe.get_doc("Sales Invoice", invoice_name)
	invoice.check_permission("read")
	# //// Neoffice — with its total in the other currency its till takes, and how that currency is written (asked on 2026-12-25)
	said = total_in_currency.say([invoice.as_dict()], invoice.pos_profile)[0]
	# //// Neoffice — and what a gift card paid of it, which the window says on a line of its own (neoffice-maintenance#4340)
	return {**said, "paid_by_gift_card": what_a_gift_card_took(invoice)}


def _rows_by_parent(child_doctype: str, parents: list[str], fields: list[str]) -> dict[str, list[dict]]:
	"""The child rows of these Sales Invoices, grouped by invoice, in one query."""
	rows = frappe.get_list(
		child_doctype,
		parent_doctype="Sales Invoice",
		# //// Neoffice — the payments of a page the till's right lists (get_invoices) come with it, as before the merge of upstream v3.0.0 (one raw query, no permission):
		# //// an account of the till that reads no Sales Invoice gets the rows and their payments, never the lines (_readable_invoice_names)
		ignore_permissions=True,
		filters={"parent": ["in", parents]},
		fields=["parent", *fields],
		order_by="parent, idx",
		limit_page_length=0,
	)
	grouped: dict[str, list[dict]] = {}
	for row in rows:
		grouped.setdefault(row.pop("parent"), []).append(row)
	return grouped


# //// Neoffice — added constant (no upstream equivalent): lines of a ticket the invoice history previews.
INVOICE_PREVIEW_LINES = 3


# //// Neoffice — added function (no upstream equivalent). Of the invoices of one page of the history, the
# //// names the session user may read, by Frappe's own rules (role, User Permissions, if-owner, the
# //// permission_query_conditions hooks) and in ONE query for the whole page: the lines of a ticket go only to
# //// who may open the ticket. A user who reads no sales invoice at all gets none and no error message (a
# //// frappe.throw caught here would still leave its message for the browser to show).
def _readable_invoice_names(invoice_names):
	if not invoice_names or not frappe.has_permission("Sales Invoice", "read"):
		return set()
	return set(
		frappe.get_list(
			"Sales Invoice",
			filters={"name": ["in", list(invoice_names)]},
			pluck="name",
			limit_page_length=0,
		)
	)


# //// Neoffice — added function (no upstream equivalent). The lines of every invoice of the page in ONE query,
# //// by invoice, in the order of the ticket. Upstream read them one query per row (20 for the history dialog,
# //// 100 for the offline preload). Each line says whether its item is internal (Item.is_internal_item, a Custom
# //// Field of neoffice_theme: a site without it has no internal item): the preview leaves those out.
def _ticket_lines(invoice_names):
	if not invoice_names:
		return {}
	internal = "IFNULL(itm.is_internal_item, 0)" if frappe.db.has_column("Item", "is_internal_item") else "0"
	lines = frappe.db.sql(
		f"""
		SELECT
			sii.parent,
			sii.item_code,
			sii.item_name,
			sii.qty,
			sii.rate,
			sii.amount,
			sii.uom,
			sii.stock_uom,
			{internal} AS is_internal_item
		FROM
			`tabSales Invoice Item` sii
		LEFT JOIN
			`tabItem` itm ON itm.name = sii.item_code
		WHERE
			sii.parent IN %(invoice_names)s
		ORDER BY
			sii.parent,
			sii.idx
	""",
		{"invoice_names": tuple(invoice_names)},
		as_dict=True,
	)
	by_invoice = {}
	for line in lines:
		by_invoice.setdefault(line.parent, []).append(line)
	return by_invoice


# //// Neoffice — added function (no upstream equivalent). The item the restaurant of a till adds its tips as
# //// (the tip line goes after the dishes: update_invoice appends it), None when the till has no restaurant.
def _tip_item_of(pos_profile):
	from pos_next.restaurant.settings import get_restaurant_settings_for_profile

	return get_restaurant_settings_for_profile(pos_profile).get("tip_item")


# //// Neoffice — added function (no upstream equivalent). A line of a ticket the preview names: a dish, not the
# //// tip line nor an internal item (three dishes and a tip must not read « +1 article »).
def _is_a_dish(line, tip_item):
	return not line.is_internal_item and not (tip_item and line.item_code == tip_item)


@frappe.whitelist(methods=["GET", "POST"])
def get_invoices(
	pos_profile: str,
	search: str | None = None,
	limit: int = 20,
	offset: int = 0,
	from_date: str | None = None,
	to_date: str | None = None,
	# //// Neoffice — ours: the history reads what the caller may read at the till (#2296) and pages in one order
	docstatus: int | list[int] | None = None,
	# //// Neoffice — ours: the history reads what the caller may read at the till (#2296) and pages in one order
) -> list[dict]:
	"""A page of the POS invoices of a POS Profile, newest first, each with its payments and items.

	``search`` matches the invoice name, customer or customer name. ``docstatus`` is one status or a list
	(default: everything but cancelled). ``limit`` is kept between 1 and 100. What the caller may see is
	decided by their Sales Invoice permissions.
	"""
	# //// Neoffice — ours: the history reads what the caller may read at the till (#2296) and pages in one order
	if not pos_profile:
		frappe.throw(_("POS Profile is required"))

	# //// Neoffice — the one rule of the till's reads, as its neighbours have it (neoffice-maintenance#2082): a desk account, then the
	# //// till's own user table or a role that reads sales invoices, and the User Permissions. Upstream leaves it to the Sales Invoice permissions alone.
	from pos_next.api.cash_entry import require_till_access

	require_till_access(pos_profile)

	filters = [["pos_profile", "=", pos_profile], ["is_pos", "=", 1]]
	if docstatus is None:
		filters.append(["docstatus", "<", 2])
	else:
		# //// Neoffice — ours: the history reads what the caller may read at the till (#2296) and pages in one order
		filters.append(["docstatus", "in", docstatus if isinstance(docstatus, list) else [docstatus]])
	if from_date:
		filters.append(["posting_date", ">=", from_date])
	if to_date:
		filters.append(["posting_date", "<=", to_date])
	# //// Neoffice — ours: the history reads what the caller may read at the till (#2296) and pages in one order
	or_filters = (
		[[field, "like", f"%{search}%"] for field in ("name", "customer_name", "customer")]
		if search
		else None
	)

	# //// Neoffice — the till's own right, asked above (require_till_access), decides who lists the rows of a till; upstream v3.0.0 hands the list to the caller's Sales Invoice
	# //// permissions, so that a cashier of the till with no read right on invoices, or one a User Permission cuts, got a refusal or lost rows of her own till's history. The lines
	# //// stay the readable invoices' only (_readable_invoice_names below), as before.
	invoice_list = frappe.get_list(
		"Sales Invoice",
		ignore_permissions=True,
		filters=filters,
		or_filters=or_filters,
		fields=[
			"name",
			"customer",
			"customer_name",
			"posting_date",
			"posting_time",
			"grand_total",
			"paid_amount",
			"outstanding_amount",
			"status",
			"docstatus",
			"is_return",
			"return_against",
		],
		# //// Neoffice — ours: the history reads what the caller may read at the till (#2296) and pages in one order
		# name last: invoices with the same date and time keep one order, so pages neither repeat nor skip
		order_by="posting_date desc, posting_time desc, name desc",
		limit_start=max(0, offset),
		limit_page_length=max(1, min(limit, 100)),
	)

	# //// Neoffice — what follows the list in upstream is a function of its own: the search of the till's tickets gives its rows the same (pos_next/api/ticket_history.py, 28.12.2026)
	return tell_of_the_page(invoice_list, pos_profile)


# //// Neoffice — added function: the end of upstream's get_invoices, moved here so that the search of the till's tickets reads a page the same way (28.12.2026)
def tell_of_the_page(invoice_list, pos_profile):
	"""Give each invoice of a page its payments, its lines and the first dishes of its ticket. ``pos_profile`` is the till that reads them."""
	if invoice_list:
		names = [invoice.name for invoice in invoice_list]
		# //// Neoffice — and the notes of another currency they were made with (asked on 2026-12-25)
		payments = _rows_by_parent(
			"Sales Invoice Payment",
			names,
			# //// Neoffice — the type says which one is cash, whose change comes off (28.12.2026)
			["mode_of_payment", "amount", "type", *total_in_currency.fields_of_the_notes()],
		)
		# //// Neoffice — upstream reads the lines of the page with a query of their own, for the lines alone. The till's invoice history also wants, for each
		# //// invoice, how many dishes its ticket has and the first three: both come from ONE query for the whole page, only for the invoices the user may read.
		lines_by_invoice = _ticket_lines(_readable_invoice_names(names))
		tip_item = _tip_item_of(pos_profile) if lines_by_invoice else None
		for invoice in invoice_list:
			invoice.payments = payments.get(invoice.name, [])
			# //// Neoffice — this invoice's lines, taken from the page's one query above (none when unreadable).
			lines = lines_by_invoice.get(invoice.name, [])
			invoice.items = [
				{key: line[key] for key in ("item_code", "item_name", "qty", "rate", "amount")} for line in lines
			]
			# The preview and its count speak of the dishes only; `items` above keeps every line
			dishes = [line for line in lines if _is_a_dish(line, tip_item)]
			invoice.items_count = len(dishes)
			invoice.items_preview = [
				{
					"item_name": line.item_name or line.item_code,
					"qty": line.qty,
					# The unit only when it is not the item's own, as the cart says it
					"uom": line.uom if line.uom and line.uom != line.stock_uom else None,
				}
				for line in dishes[:INVOICE_PREVIEW_LINES]
			]

	# //// Neoffice — each says its total in the other currency the till takes (asked on 2026-12-25)
	return total_in_currency.say(invoice_list, pos_profile)


# //// Neoffice — added function (no upstream equivalent). The drafts kept on purpose, as the filters
# //// cleanup_old_drafts leaves them out by: a restaurant table's order (a guest's QR order too), a
# //// takeaway order (its flag, or its number), and a printed draft, which the shift's closing submits
# //// (pos_closing_shift.submit_printed_invoices). Each is a field the fork adds, read where the site has
# //// it. Held carts are not here: the till keeps them in the browser (utils/draftManager.js), not on
# //// the server. Nor is the kitchen's status: every Sales Invoice is born kds_status "Pending" (the
# //// field's default) and update_invoice writes "Pending" on each line it saves, so it marks nothing.
def _kept_draft_exclusions():
	exclusions = {
		"restaurant_table": ["is", "not set"],
		"is_takeaway": 0,
		"takeaway_number": ["is", "not set"],
		"posa_is_printed": 0,
	}
	return {
		column: condition
		for column, condition in exclusions.items()
		if frappe.db.has_column("Sales Invoice", column)
	}

# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone

# //// Neoffice — added functions (no upstream equivalent). The drafts a till leaves behind, shown instead of purged (NeoResto lot 1, the product owner, 08.11.2026:
# //// « actuellement on a une suppression de tickets brouillon de manière discrète […] on devrait afficher toujours les brouillons ouverts […] s'il y a un brouillon, il
# //// faut en faire quelque chose »). They are the ones `cleanup_old_drafts` used to delete an hour after the till saved them, with no age to wait for: the caller's own POS
# //// drafts, saved at a till shift, none of them a draft kept on purpose (a table's order, a takeaway order, a printed draft). The closing of a shift lists them and the
# //// cashier deletes the ones he does not want.
def _loose_draft_filters(pos_profile=None):
	filters = {
		"docstatus": 0,
		"is_pos": 1,
		# //// Neoffice — ours: the loose drafts are the caller's own, without those a table or an order holds
		"owner": frappe.session.user,
		"posa_pos_opening_shift": ["is", "set"],
		**_kept_draft_exclusions(),
	}
	# //// Neoffice — ours: the loose drafts are the caller's own, without those a table or an order holds
	if pos_profile:
		filters["pos_profile"] = pos_profile
	return filters

# //// Neoffice — ours: the loose drafts are the caller's own, without those a table or an order holds

@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_loose_drafts(pos_profile: str | None = None):
	"""The caller's own drafts the till left on the server (not a table's order, a takeaway order or a printed draft), newest first, with what the cashier needs to
	decide: the customer, the total, the number of lines and when it was last saved. Nothing is changed by the call."""
	from pos_next.api.cash_entry import require_till_user

	# //// Neoffice — ours: the loose drafts are the caller's own, without those a table or an order holds
	require_till_user(pos_profile)
	rows = frappe.get_all(
		"Sales Invoice",
		filters=_loose_draft_filters(pos_profile),
		fields=["name", "customer", "customer_name", "grand_total", "creation", "modified", "pos_profile"],
		order_by="modified desc",
		# //// Neoffice — ours: the loose drafts are the caller's own, without those a table or an order holds
		limit_page_length=100,
	)
	counts = {}
	if rows:
		# //// Neoffice — counted here: Frappe 16 refuses a SQL function written as text in `fields`, and Frappe 15 refuses 16's form of it.
		counts = Counter(
			frappe.get_all(
				"Sales Invoice Item",
				filters={"parent": ["in", [row.name for row in rows]], "parenttype": "Sales Invoice"},
				pluck="parent",  # //// Neoffice — one name per line, counted by the Counter
				limit_page_length=0,
			)
		)
	for row in rows:
		row["lines"] = cint(counts.get(row.name))
	return {"drafts": rows}

# //// Neoffice — ours: the loose drafts are the caller's own, without those a table or an order holds

@frappe.whitelist(methods=["POST"])
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def delete_loose_draft(invoice: str | None, pos_profile: str | None = None):
	"""Delete one of the caller's own loose drafts (see `get_loose_drafts`), by his own hand: another draft, a table's order, a submitted invoice or a colleague's draft is
	refused."""
	from pos_next.api.cash_entry import require_till_user

	# //// Neoffice — ours: the loose drafts are the caller's own, without those a table or an order holds
	require_till_user(pos_profile)
	if not isinstance(invoice, str) or not frappe.db.exists(
		"Sales Invoice", {"name": invoice, **_loose_draft_filters(pos_profile)}
	):
		frappe.throw(_("Invoice {0} does not exist").format(invoice))
	# //// Neoffice — ours: the loose drafts are the caller's own, without those a table or an order holds
	frappe.delete_doc("Sales Invoice", invoice, force=1, ignore_permissions=True)
	return {"deleted": invoice}


# ==========================================
# Return Invoice Management
# ==========================================


def _filter_fully_returned(invoices):
	"""Remove invoices where all items have already been returned.

	Uses two targeted queries instead of a 4-table LEFT JOIN to avoid
	cartesian explosion (SI x SI_Item x Ret_SI x Ret_Item).
	Only touches the small candidate set passed in.
	"""
	if not invoices:
		return []

	from frappe.query_builder.functions import Abs, Sum

	invoice_names = [inv["name"] for inv in invoices]

	# Original qty per invoice
	si_item = frappe.qb.DocType("Sales Invoice Item")
	orig_rows = (
		frappe.qb.from_(si_item)
		.select(si_item.parent, Sum(si_item.qty).as_("total_original_qty"))
		.where(si_item.parent.isin(invoice_names))
		.groupby(si_item.parent)
	).run(as_dict=True)
	orig_map = {r["parent"]: flt(r["total_original_qty"]) for r in orig_rows}

	# Returned qty per original invoice
	ret_si = frappe.qb.DocType("Sales Invoice")
	ret_item = frappe.qb.DocType("Sales Invoice Item")
	ret_rows = (
		frappe.qb.from_(ret_si)
		.inner_join(ret_item)
		.on(ret_item.parent == ret_si.name)
		.select(ret_si.return_against, Sum(Abs(ret_item.qty)).as_("total_returned_qty"))
		.where(
			(ret_si.return_against.isin(invoice_names)) & (ret_si.docstatus == 1) & (ret_si.is_return == 1)
		)
		.groupby(ret_si.return_against)
	).run(as_dict=True)
	ret_map = {r["return_against"]: flt(r["total_returned_qty"]) for r in ret_rows}

	for inv in invoices:
		inv["total_original_qty"] = orig_map.get(inv["name"], 0)
		inv["total_returned_qty"] = ret_map.get(inv["name"], 0)

	return [inv for inv in invoices if inv["total_original_qty"] > inv["total_returned_qty"]]


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_returnable_invoices(limit=50, pos_profile: str | None = None):
	"""Get list of invoices that have items available for return.
	Filters by return validity period if configured in POS Settings.

	Two-step approach for performance:
	1. Fetch recent POS invoices (fast indexed query, no JOINs)
	2. Filter out fully-returned ones via _filter_fully_returned
	"""
	# //// Neoffice — invoices with their customers and amounts, for the till (ReturnInvoiceDialog): only
	# //// the till's users may call it (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user(pos_profile)
	from frappe.utils import add_days, today

	# Check return validity days from POS Settings
	return_validity_days = 0
	if pos_profile:
		return_validity_days = cint(
			frappe.db.get_value("POS Settings", {"pos_profile": pos_profile}, "return_validity_days") or 0
		)

	si = frappe.qb.DocType("Sales Invoice")

	# Over-fetch to compensate for fully-returned invoices removed in step 2
	# //// Neoffice — capped: see RETURNABLE_INVOICES_MAX
	limit = min(cint(limit) or 50, RETURNABLE_INVOICES_MAX)
	fetch_limit = cint(limit) * 2

	# Step 1: fetch candidates (lightweight, no JOINs)
	query = (
		frappe.qb.from_(si)
		.select(
			si.name,
			si.customer,
			si.customer_name,
			si.contact_mobile,
			si.posting_date,
			si.grand_total,
			# //// Neoffice — ours kept: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
			# What the customer paid: the dialog lists it (returnListAmount)
			si.rounded_total,
			si.paid_amount,
			si.change_amount,
			si.status,
		)
		.where((si.docstatus == 1) & (si.is_return == 0) & (si.is_pos == 1))
		.orderby(si.posting_date, order=frappe.qb.desc)
		.orderby(si.creation, order=frappe.qb.desc)
		.limit(fetch_limit)
	)

	if return_validity_days > 0:
		cutoff_date = add_days(today(), -return_validity_days)
		query = query.where(si.posting_date >= cutoff_date)

	# //// Neoffice — see _within_the_reach_of_the_till
	candidates = _within_the_reach_of_the_till(query, si, pos_profile).run(as_dict=True)

	# Step 2: filter out fully-returned invoices, then trim to requested limit
	# //// Neoffice — ours kept: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
	return _filter_fully_returned(candidates)[: cint(limit)]


@frappe.whitelist()
def search_invoice_by_number(search_term, pos_profile=None):
	"""Search for invoices by invoice number across the entire database.
	No date restrictions - searches all returnable invoices matching the term.

	Two-step approach for performance:
	1. Find matching POS invoices by name (fast indexed LIKE query)
	2. Filter out fully-returned ones via _filter_fully_returned

	Args:
	    search_term: Invoice number or partial number to search for (min 3 chars)
	    pos_profile: Optional POS profile for context (reserved for future use)

	Returns:
	    List of matching invoices with return availability info (max 10 results)
	"""
	# //// Neoffice — invoices with their customers and amounts, for the till (ReturnInvoiceDialog): only
	# //// the till's users may call it (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user(pos_profile)
	if not search_term or len(search_term) < 3:
		return []

	# Escape LIKE wildcards in user input to prevent pattern abuse.
	# frappe.db.escape() returns a quoted string for raw SQL — not usable with
	# frappe.qb's .like() which parameterizes internally. Manual escaping needed.
	search_term = cstr(search_term).strip().replace("%", r"\%").replace("_", r"\_")
	si = frappe.qb.DocType("Sales Invoice")

	# Step 1: find matching invoices (lightweight, no JOINs)
	# //// Neoffice — see _within_the_reach_of_the_till
	candidates = _within_the_reach_of_the_till(
		frappe.qb.from_(si)
		.select(
			si.name,
			si.customer,
			si.customer_name,
			si.contact_mobile,
			si.posting_date,
			si.grand_total,
			# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
			# What the customer paid: the dialog lists it (returnListAmount)
			si.rounded_total,
			si.paid_amount,
			si.change_amount,
			si.status,
		)
		.where(
			(si.docstatus == 1) & (si.is_return == 0) & (si.is_pos == 1) & (si.name.like(f"%{search_term}%"))
		)
		.orderby(si.posting_date, order=frappe.qb.desc)
		.orderby(si.creation, order=frappe.qb.desc)
		.limit(10),
		# //// Neoffice — see _within_the_reach_of_the_till
		si,
		pos_profile,
	).run(as_dict=True)

	# Step 2: filter out fully-returned invoices
	return _filter_fully_returned(candidates)


@frappe.whitelist()
def check_invoice_return_validity(invoice_name):
	"""Check if an invoice is within the return validity period.

	Returns detailed information for the UI to display, including:
	- valid: Boolean indicating if return is allowed
	- error_type: 'not_found' or 'return_period_expired' if invalid
	- Additional context (invoice_date, days_since, allowed_days) for expired returns
	"""
	# //// Neoffice — an invoice's return status, for the till (ReturnInvoiceDialog): whoever may work at
	# //// the invoice's till passes (cash_entry.require_document_till).
	from pos_next.api.cash_entry import require_document_till

	require_document_till("Sales Invoice", invoice_name)
	from frappe.utils import date_diff, formatdate, getdate

	# Fetch only the fields needed for validation
	si = frappe.qb.DocType("Sales Invoice")
	invoice_data = (
		frappe.qb.from_(si).select(si.pos_profile, si.posting_date).where(si.name == invoice_name)
	).run(as_dict=True)

	if not invoice_data:
		return {
			"valid": False,
			"error_type": "not_found",
			"message": _("Invoice {0} does not exist").format(invoice_name),
		}

	invoice_info = invoice_data[0]

	# Check return validity period from POS Settings
	if invoice_info.pos_profile:
		return_validity_days = cint(
			frappe.db.get_value(
				"POS Settings", {"pos_profile": invoice_info.pos_profile}, "return_validity_days"
			)
			or 0
		)

		if return_validity_days > 0:
			days_since_invoice = date_diff(getdate(nowdate()), getdate(invoice_info.posting_date))
			if days_since_invoice > return_validity_days:
				return {
					"valid": False,
					"error_type": "return_period_expired",
					"invoice_name": invoice_name,
					"invoice_date": formatdate(invoice_info.posting_date),
					"days_since": days_since_invoice,
					"allowed_days": return_validity_days,
					"message": _("Return period has expired"),
				}

	return {"valid": True}


# //// Neoffice — added function (no upstream equivalent). What the earlier returns of a sale came to, as they were paid (28.12.2026).
def _given_back_already(invoice_name):
	return flt(
		frappe.db.sql(
			"""SELECT SUM(ABS(COALESCE(NULLIF(rounded_total, 0), grand_total))) FROM `tabSales Invoice`
			WHERE return_against = %s AND docstatus = 1 AND is_return = 1""",
			invoice_name,
		)[0][0],
		2,
	)


# //// Neoffice — the function read the JSON ERPNext 15 writes on each tax row (`item_wise_tax_detail`). ERPNext 16 took that
# //// field out: the detail is in a table of the document, or in memory while it is not saved, as here. Read on 16 the old way,
# //// a return showed no tax per unit, and a till whose prices exclude the tax offered a refund short of the tax.
def _build_item_tax_map(doc) -> dict:
	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	"""{item code: the tax of the document on this item, as a positive amount in the document's currency}.

	`doc` is a sale or the return being prepared from it (its amounts are then negative, hence abs()).
	"""
	from collections import defaultdict

	tax_map = defaultdict(float)
	# //// Neoffice — ERPNext 16: in memory first, a prepared return has no saved row yet
	in_memory = doc.get("_item_wise_tax_details") or []
	saved = doc.get("item_wise_tax_details") or []
	if in_memory or saved:
		company_currency = flt(doc.get("conversion_rate")) or 1.0
		codes = {row.name: row.item_code for row in doc.get("items") or []}
		for row in in_memory or saved:
			code = row.item.item_code if in_memory else codes.get(row.item_row)
			tax_map[code] += abs(flt(row.amount)) / company_currency
		return dict(tax_map)

	for tax_row in doc.get("taxes") or []:
		# //// Neoffice — ERPNext 15: {item code: [rate, tax]}, as JSON or as read
		try:
			details = tax_row.get("item_wise_tax_detail") or {}
			details = json.loads(details) if isinstance(details, str) else details
			for item_code, (_, tax_amount) in details.items():
				# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
				tax_map[item_code] += abs(flt(tax_amount))
		except (json.JSONDecodeError, TypeError, ValueError, KeyError):
			continue

	return dict(tax_map)


def _payments_net_of_change(payments, change_amount, base_change_amount=None):
	"""The original payment rows as the customer kept them paid: change given back
	comes off the cash row (else the largest row), and empty rows are dropped.
	The return dialog starts its refund rows from these (D-R2-16)."""
	payments = [frappe._dict(p) for p in payments]
	change = flt(change_amount)
	if change and payments:
		cash = _refund_cash_row(payments)
		cash.amount = max(flt(cash.amount) - change, 0)
		if cash.get("base_amount") is not None:
			base_change = change if base_change_amount is None else flt(base_change_amount)
			cash.base_amount = max(flt(cash.base_amount) - base_change, 0)
	# //// Neoffice — « or payments »: a sale its down payment covered whole has one row of 0 (_a_line_for_a_sale_its_advances_cover). With no row left the dialog took it for a sale on
	# //// account and offered nothing to give back, as if nobody had paid
	return [p for p in payments if flt(p.amount) > 0] or payments


# //// Neoffice — ours kept: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
def _set_refunded_by_mode(payments, original_name):
	"""Set ``refunded`` on each original payment row: what earlier submitted returns
	refunded through its mode (D-R3-03).

	The return dialog shares a refund over the modes by what each still has to
	refund, so the last return lands every mode on its exact remainder. A mode on
	several rows is taken from them in order. Refunds through a mode the original
	did not use (a cross-branch remap) are not matched to any row.
	"""
	returns = frappe.get_all(
		DOCTYPE_SALES_INVOICE,
		filters={"return_against": original_name, "is_return": 1, "docstatus": 1},
		pluck="name",
	)
	left = {}
	if returns:
		for row in frappe.get_all(
			"Sales Invoice Payment",
			filters={"parent": ["in", returns], "parenttype": DOCTYPE_SALES_INVOICE},
			fields=["mode_of_payment", "amount"],
		):
			left[row.mode_of_payment] = left.get(row.mode_of_payment, 0) + abs(flt(row.amount))
	precision = frappe.get_precision("Sales Invoice Payment", "amount") or 2
	for row in payments:
		refunded = flt(min(flt(row.amount), left.get(row.mode_of_payment, 0)), precision)
		row["refunded"] = refunded
		if row.mode_of_payment in left:
			left[row.mode_of_payment] -= refunded


# //// Neoffice — ours kept: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
def _refund_cash_row(rows):
	"""The row a refund's rounding (or a sale's change) goes on: the first Cash
	row, else the largest one."""
	for row in rows:
		if frappe.get_cached_value("Mode of Payment", row.get("mode_of_payment"), "type") == "Cash":
			return row
	return max(rows, key=lambda row: abs(flt(row.get("amount"))))


def _return_row_tax(items: list, item_tax: dict) -> dict:
	# //// Neoffice — ours: ERPNext 16 keeps the tax of each line on the document, no longer on the tax row
	"""Row idx -> the row's tax (absolute value), from the tax of each item code.

	The tax detail is kept per item code, so an item on several rows (a paid row and
	its free row, or two paid rows) has its tax shared by the rows' net amounts: a
	free row carries none.
	"""
	# //// Neoffice — upstream reads item_wise_tax_detail here; ours is read by _build_item_tax_map, for ERPNext 16 as for ERPNext 15
	weights = {}
	for item in items:
		weights.setdefault(item.get("item_code"), []).append(
			(item.get("idx"), abs(flt(item.get("net_amount"))))
		)

	row_tax = {}
	for item_code, rows in weights.items():
		total = sum(weight for _, weight in rows)
		for idx, weight in rows:
			row_tax[idx] = item_tax.get(item_code, 0) * weight / total if total else 0
	return row_tax


def _remap_foreign_payment_modes(payments_data, current_profile, original_profile):
	"""Remap payment modes that don't belong to the current POS profile.

	Cross-branch returns problem:
	    Each POS branch has its own cash Mode of Payment that maps to a
	    dedicated GL cash account (e.g. "Boulaq Cash" -> account 12114,
	    "Cash lebanon" -> account 12123). When a customer returns an invoice
	    that was originally sold at a different branch, ERPNext's
	    make_sales_return() copies the *original* branch's payment modes.

	    If we don't remap, two things go wrong:
	    1. GL entries: the refund is posted against the wrong branch's cash
	       account (e.g. crediting Lebanon's cash instead of Boulaq's).
	    2. Shift closing: the foreign mode creates an orphan payment row
	       that doesn't exist in the current profile's opening balance,
	       blocking reconciliation.

	Remapping strategy:
	    Modes are matched by their Mode of Payment *type* field:
	    - Cash -> Cash  (e.g. "Cash lebanon" -> "Boulaq Cash")
	    - Bank -> Bank  (e.g. "Lebanon Visa" -> "Visa")
	    - General -> first available in profile, or cash fallback

	    This ensures the GL account matches the physical cash drawer or
	    bank account at the branch where the return is processed.

	Fallback chain for default mode:
	    1. POS Profile.posa_cash_mode_of_payment (explicit cash mode config)
	    2. First mode with type "Cash" in the profile
	    3. First mode in the profile (any type)

	When remapping is skipped (no-op):
	    - Same profile (current == original)
	    - No current_profile provided
	    - All original modes already exist in the current profile
	    - No default_mode could be determined (empty profile)

	Args:
	    payments_data: list of frappe._dict with mode_of_payment, amount, etc.
	                   (from Sales Invoice Payment child table of original invoice)
	    current_profile: POS Profile name where the return is being processed
	    original_profile: POS Profile name where the original sale happened

	Returns:
	    The same payments_data list with mode_of_payment remapped in-place.
	    Shared modes (e.g. "Visa" exists in both profiles) are left unchanged.

	Example:
	    Original invoice (profile "2- Lebanon"):
	        payments = [{"mode_of_payment": "Cash lebanon", "amount": 3240}]

	    Current profile "4- Boulaq" has modes:
	        [{"mode_of_payment": "Boulaq Cash", type: "Cash"},
	         {"mode_of_payment": "Visa",        type: "Bank"}]

	    After remap:
	        payments = [{"mode_of_payment": "Boulaq Cash", "amount": 3240}]

	    "Cash lebanon" (type=Cash) -> "Boulaq Cash" (type=Cash)
	"""
	if not current_profile or current_profile == original_profile:
		return payments_data

	# Get current profile's payment modes
	current_modes = {
		row.mode_of_payment
		for row in frappe.get_all(
			"POS Payment Method",
			filters={"parent": current_profile, "parenttype": "POS Profile"},
			fields=["mode_of_payment"],
		)
	}

	# Check if any payment needs remapping
	needs_remap = any(p.mode_of_payment not in current_modes for p in payments_data)
	if not needs_remap:
		return payments_data

	# Build type->mode map for the current profile.
	# Uses setdefault so the first mode of each type wins (matches profile order).
	mop = frappe.qb.DocType("Mode of Payment")
	ppm = frappe.qb.DocType("POS Payment Method")
	current_type_map = {}
	rows = (
		frappe.qb.from_(ppm)
		.inner_join(mop)
		.on(mop.name == ppm.mode_of_payment)
		.select(ppm.mode_of_payment, mop.type)
		.where((ppm.parent == current_profile) & (ppm.parenttype == "POS Profile"))
	).run(as_dict=True)

	for row in rows:
		current_type_map.setdefault(row.type, row.mode_of_payment)

	# Default fallback: posa_cash_mode_of_payment > first Cash type > first mode
	default_mode = (
		frappe.db.get_value("POS Profile", current_profile, "posa_cash_mode_of_payment")
		or current_type_map.get("Cash")
		or (rows[0].mode_of_payment if rows else None)
	)

	if not default_mode:
		return payments_data

	# Fetch the type for each foreign mode in a single query
	foreign_modes = [p.mode_of_payment for p in payments_data if p.mode_of_payment not in current_modes]
	foreign_types = {}
	if foreign_modes:
		type_rows = frappe.get_all(
			"Mode of Payment",
			filters={"name": ["in", foreign_modes]},
			fields=["name", "type"],
		)
		foreign_types = {r.name: r.type for r in type_rows}

	# Remap: foreign Cash -> current Cash, foreign Bank -> current Bank, etc.
	# If no type match in current profile, fall back to default_mode.
	for payment in payments_data:
		if payment.mode_of_payment in current_modes:
			continue
		foreign_type = foreign_types.get(payment.mode_of_payment)
		payment.mode_of_payment = current_type_map.get(foreign_type, default_mode)

	return payments_data


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def prepare_return_invoice(invoice_name, pos_opening_shift: str | None = None):
	"""Prepare a return invoice using ERPNext's make_sales_return.

	This uses ERPNext's standard return document creation which properly copies
	all child tables including:
	- sales_team: For correct commission reversal on returned items
	- taxes: For correct tax reversal
	- Other child tables maintained by ERPNext

	The function validates:
	- Invoice exists and is submitted (docstatus = 1)
	- Invoice is not already a return
	- Return is within the validity period (if configured in POS Settings)

	Args:
	    invoice_name: The original Sales Invoice name to create return against
	    pos_opening_shift: The current POS Opening Shift name

	Returns:
	    dict: The prepared return invoice document with:
	        - items: Only items with remaining_qty > 0 (not fully returned)
	        - _original_invoice: Reference data from original invoice (payments, amounts)
	        - Each item includes original_qty, already_returned, and remaining_qty
	"""
	# //// Neoffice — a whole invoice as a return draft, for the till (ReturnInvoiceDialog): whoever may
	# //// work at the invoice's till passes (cash_entry.require_document_till).
	from pos_next.api.cash_entry import require_document_till

	require_document_till("Sales Invoice", invoice_name)
	from erpnext.accounts.doctype.sales_invoice.sales_invoice import make_sales_return
	from frappe.query_builder.functions import Abs, Coalesce, Sum
	from frappe.utils import date_diff, getdate

	from pos_next.api.return_card import what_a_card_paid  # //// Neoffice — see `paid_with_card`
	from pos_next.api.return_points import points_that_paid  # //// Neoffice — see `paid_with_points`

	# Validate invoice and get fields needed for return period check
	si = frappe.qb.DocType("Sales Invoice")
	invoice_check = (
		frappe.qb.from_(si)
		.select(
			si.docstatus,
			si.is_return,
			si.pos_profile,
			si.posting_date,
			si.is_pos,
			# //// Neoffice — ours kept: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
			si.status,
			si.grand_total,
			si.rounded_total,  # //// Neoffice — the refund window says what the ticket came to, what comes off it and what the customer keeps (28.12.2026)
			si.paid_amount,
			si.outstanding_amount,
			si.customer,
			si.customer_name,
			si.net_total,
			si.total_taxes_and_charges,
			si.change_amount,  # //// Neoffice — taken off a payment in another currency, below (asked on 2026-12-24)
			# //// Neoffice — what the points paid is given back as points (pos_next/api/return_points.py)
			si.redeem_loyalty_points,
			si.loyalty_amount,
			si.conversion_rate,
		)
		.where(si.name == invoice_name)
	).run(as_dict=True)

	if not invoice_check:
		frappe.throw(_("Invoice {0} does not exist").format(invoice_name))

	invoice_info = invoice_check[0]

	# Validate docstatus
	if invoice_info.docstatus != 1:
		frappe.throw(_("Invoice must be submitted to create a return"))

	# Check if it's already a return
	if invoice_info.is_return:
		frappe.throw(_("Cannot create return against a return invoice"))

	# //// Neoffice — the till that takes the return back (the shift's, else the sale's) allows returns
	# //// (returns_allowed, bvisible/neoffice-maintenance#3063, decision of 01.12.2026)
	shift_profile = (
		frappe.db.get_value("POS Opening Shift", pos_opening_shift, "pos_profile") if pos_opening_shift else None
	)
	# //// Neoffice — ours kept: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
	_refuse_a_return_the_till_does_not_take(shift_profile or invoice_info.pos_profile)

	# Check return validity period from POS Settings
	if invoice_info.pos_profile:
		return_validity_days = cint(
			frappe.db.get_value(
				"POS Settings", {"pos_profile": invoice_info.pos_profile}, "return_validity_days"
			)
			or 0
		)

		if return_validity_days > 0:
			days_since_invoice = date_diff(getdate(nowdate()), getdate(invoice_info.posting_date))
			if days_since_invoice > return_validity_days:
				frappe.throw(
					_(
						"Return period has expired. Invoice {0} was created {1} days ago. "
						"Returns are only allowed within {2} days of purchase."
					).format(invoice_name, days_since_invoice, return_validity_days)
				)

	# Use ERPNext's make_sales_return to create properly mapped return document
	# This automatically copies sales_team, taxes, and other child tables
	return_doc = make_sales_return(invoice_name)

	# Set POS-specific fields
	if pos_opening_shift:
		return_doc.posa_pos_opening_shift = pos_opening_shift

	# Ensure POS flags are set
	return_doc.is_pos = invoice_info.is_pos
	return_doc.pos_profile = invoice_info.pos_profile

	# Aggregate quantities already returned from previous return invoices
	ret_si = frappe.qb.DocType("Sales Invoice")
	ret_item = frappe.qb.DocType("Sales Invoice Item")

	returned_qty_results = (
		frappe.qb.from_(ret_si)
		.inner_join(ret_item)
		.on(ret_item.parent == ret_si.name)
		.select(
			Coalesce(ret_item.sales_invoice_item, ret_item.item_code).as_("key_field"),
			Sum(Abs(ret_item.qty)).as_("returned_qty"),
		)
		.where((ret_si.return_against == invoice_name) & (ret_si.docstatus == 1) & (ret_si.is_return == 1))
		.groupby(Coalesce(ret_item.sales_invoice_item, ret_item.item_code))
	).run(as_dict=True)

	returned_qty_map = {row["key_field"]: flt(row["returned_qty"]) for row in returned_qty_results}

	# Convert to dict and update items with remaining quantities
	return_dict = return_doc.as_dict()

	# Fetch original invoice payments for refund handling in frontend
	si_payment = frappe.qb.DocType("Sales Invoice Payment")
	payments_data = (
		frappe.qb.from_(si_payment)
		.select(si_payment.mode_of_payment, si_payment.amount, si_payment.base_amount, si_payment.account)
		.where(si_payment.parent == invoice_name)
	).run(as_dict=True)
	# //// Neoffice — ours kept: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken

	# Cross-branch return: remap foreign payment modes to the current profile.
	#
	# When the original invoice's POS profile differs from the current shift's
	# profile, the original payment modes (e.g. "Cash lebanon") won't exist in
	# the current profile ("4- Boulaq"). _remap_foreign_payment_modes matches
	# by Mode of Payment type (Cash->Cash, Bank->Bank) so the frontend
	# pre-fills the correct refund method and the resulting GL entries debit
	# the correct branch cash/bank account.
	#
	# This is the primary fix point (Layer 1). The frontend and closing shift
	# code have additional safety nets for cases where this remap doesn't run
	# (e.g. no pos_opening_shift provided) or for already-submitted invoices
	# with the wrong payment mode.
	if pos_opening_shift:
		current_profile = frappe.db.get_value("POS Opening Shift", pos_opening_shift, "pos_profile")
		if current_profile:
			payments_data = _remap_foreign_payment_modes(
				payments_data, current_profile, invoice_info.pos_profile
			)

	# //// Neoffice — what was paid in another currency is refunded in the company's money, from the till's cash (asked on 2026-12-21)
	in_home_money = in_the_company_s_money(
		payments_data,
		(pos_opening_shift and frappe.db.get_value("POS Opening Shift", pos_opening_shift, "pos_profile"))
		or invoice_info.pos_profile,
		change=invoice_info.change_amount,  # //// Neoffice — given back in francs already (asked on 2026-12-24)
	)
	# //// Neoffice — the change is off the rows of a sale paid in another currency already (line above); every other sale takes it off here, with
	# //// upstream's rule (develop 74d22c81, inside _remap_foreign_payment_modes there)
	payments_data = (
		_payments_net_of_change(payments_data, invoice_info.change_amount)
		if in_home_money is payments_data
		else in_home_money
	)
	_set_refunded_by_mode(payments_data, invoice_name)

	# Include original invoice data for reference (payments, amounts, etc.)
	return_dict["_original_invoice"] = {
		"name": invoice_name,
		# The return dialog's status pill (D-R4-09 d)
		"status": invoice_info.status,
		"grand_total": invoice_info.grand_total,
		# //// Neoffice — the ticket as it was paid, and what earlier returns gave back of it: the window tells the refund as a sum (28.12.2026)
		"rounded_total": invoice_info.rounded_total,
		"already_refunded": _given_back_already(invoice_name),
		"paid_amount": invoice_info.paid_amount,
		"change_amount": invoice_info.change_amount,
		"outstanding_amount": invoice_info.outstanding_amount,
		"customer": invoice_info.customer,
		"customer_name": invoice_info.customer_name,
		"posting_date": invoice_info.posting_date,
		"payments": payments_data,
		# //// Neoffice — or in the currency it was paid in: what of it may go back, and whether the till starts from it (asked on 2026-12-24)
		"in_currency": of_the_refund(invoice_name, pos_opening_shift),
		# //// Neoffice — ERPNext counts the points in `paid_amount`: the window needs the money apart
		"paid_with_points": points_that_paid(invoice_info),
		# //// Neoffice — a gift card pays as a discount: the total of a sale it paid whole is nothing, as if nobody had paid (neoffice-maintenance#4340, 29.12.2026)
		"paid_with_card": what_a_card_paid(invoice_name),
		"net_total": invoice_info.net_total,
		"total_taxes_and_charges": invoice_info.total_taxes_and_charges,
		# //// Neoffice — ours kept: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
	}

	# //// Neoffice — the document: ERPNext 16 keeps the detail there
	row_tax = _return_row_tax(return_dict.get("items", []), _build_item_tax_map(return_doc))

	# Check if taxes are inclusive by inspecting the tax rows copied from the original
	# invoice (immutable after submission, unlike POS Settings which can change later).
	# Only consider percentage-based taxes (On Net Total, etc.) — Actual charge types
	# are never inclusive (same logic as sales_invoice_hooks.apply_tax_inclusive).
	applicable_taxes = [tax for tax in return_dict.get("taxes", []) if tax.get("charge_type") != "Actual"]
	tax_inclusive = bool(applicable_taxes) and all(
		tax.get("included_in_print_rate") for tax in applicable_taxes
	)

	precision = cint(frappe.get_cached_value("System Settings", None, "currency_precision")) or 2
	# //// Neoffice — see its use in process_return_item
	sale_has_a_discount = bool(flt(return_doc.discount_amount))

	# //// Neoffice — ERPNext gives the return what is LEFT of each line, and upstream takes the earlier returns off it a second time: of 2 sold and 1
	# //// returned nothing was left, of 3 only 1 (2026-12-24). The quantity sold is read on the sale; the tax of the line is the one of the return.
	sold = dict(
		frappe.get_all("Sales Invoice Item", {"parent": invoice_name}, ["name", "qty"], as_list=True, limit=0)
	)

	def process_return_item(item):
		"""Process single item for return, returns None if not returnable."""
		item_ref = item.get("sales_invoice_item") or item.get("item_code")
		left_qty = abs(flt(item.get("qty", 0)))  # //// Neoffice — see `sold`
		original_qty = abs(flt(sold.get(item_ref, left_qty)))
		# //// Neoffice — as a quantity, see _check_return_quantities: of 2.885 less 2.086 the window was offered 0.7989999999999999
		remaining_qty = flt(original_qty - returned_qty_map.get(item_ref, 0), QUANTITY_PRECISION)

		if remaining_qty <= 0:
			return None

		# Get rate breakdown for display
		price_list_rate = flt(item.get("price_list_rate") or item.get("rate"), precision)
		net_rate = flt(item.get("net_rate") or item.get("rate"), precision)
		# This row's tax for the qty left to return, unrounded so qty x rate_with_tax
		# gives the row's refund (a free row has none).
		# //// Neoffice — see `sold`
		exact_tax_per_unit = row_tax.get(item.get("idx"), 0) / left_qty if left_qty else 0
		net_amount = abs(flt(item.get("net_amount")))
		tax_on_net = row_tax.get(item.get("idx"), 0) / net_amount if net_amount else 0

		# For inclusive taxes, use the original rate (already includes tax) to prevent
		# ERPNext from back-calculating and double-reducing the tax.
		# //// Neoffice — ours kept: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
		# For exclusive taxes, use net_rate as before.
		if tax_inclusive:
			item_rate = flt(item.get("rate"), precision)
			# //// Neoffice — ours kept: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
			rate_with_tax = item_rate
			# Both price_list_rate and rate are tax-inclusive, so discount is their difference
			discount_per_unit = flt(price_list_rate - item_rate, precision)
		elif sale_has_a_discount:
			# //// Neoffice — prices without the tax, and a discount on the whole sale: net_rate has that discount in it already, and the credit note takes it
			# //// once more (return_discount.py): the refund was short of it (seen with upstream's develop 74d22c81, which fixes the same). The line goes back at
			# //// the price it was sold at, its tax counted on that price; the discount stays the figure of its own, `invoice_discount_per_unit`.
			item_rate = flt(item.get("rate"), precision)
			exact_tax_per_unit = item_rate * tax_on_net
			rate_with_tax = item_rate + exact_tax_per_unit
			discount_per_unit = flt(price_list_rate - item_rate, precision)
		else:
			item_rate = net_rate
			rate_with_tax = net_rate + exact_tax_per_unit
			discount_per_unit = flt(price_list_rate - net_rate, precision)

		# //// Neoffice — ours kept: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
		return {
			**item,
			"original_qty": original_qty,
			"already_returned": original_qty - remaining_qty,
			"remaining_qty": remaining_qty,
			"qty": -remaining_qty,
			"price_list_rate": price_list_rate,
			"rate": item_rate,
			"discount_per_unit": discount_per_unit,
			"amount": flt(item_rate * -remaining_qty, precision),
			"tax_per_unit": flt(exact_tax_per_unit, precision),
			"tax_on_net": tax_on_net,  # //// Neoffice — for the share of the sale's discount, just below
			"rate_with_tax": rate_with_tax,
			"tax_included_in_rate": tax_inclusive,
			"comes_back_whole": _comes_back_whole(item),  # //// Neoffice — see the function
		}

	return_dict["items"] = [
		processed
		for item in return_dict.get("items", [])
		if (processed := process_return_item(item)) is not None
	]
	# //// Neoffice — each line carries the part of the sale's discount it takes back, so that the dialog offers the refund the credit note makes
	from pos_next.return_discount import attach_the_discount_per_unit

	attach_the_discount_per_unit(return_dict)

	# Check if all items have been fully returned
	if not return_dict["items"]:
		frappe.throw(_("All items from this invoice have already been returned"))

	# //// Neoffice — ours kept: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
	return return_dict


# //// Neoffice — added function (no upstream equivalent). ERPNext refuses a part of a unit that « must be a whole number », and says it in the words of its settings: the till's
# //// window offered 27.00 for half a dish, and the refund failed once asked for (seen on Frappe 16, 29.12.2026). The window is told, and keeps to whole ones.
def _comes_back_whole(item) -> bool:
	"""Whether the unit of a sold line cannot be cut."""
	units = {item.get("uom")}
	if flt(item.get("conversion_factor") or 1) == 1:
		units.add(item.get("stock_uom"))
	return any(cint(frappe.get_cached_value("UOM", unit, "must_be_whole_number")) for unit in units if unit)


# //// Neoffice — ours kept: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
# ==========================================
# Legacy/Helper Functions
# ==========================================


# //// Neoffice — ours kept: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
def _applied_one_time_transaction_rules(invoice_doc, default_customer=None):
	# //// Neoffice — upstream's text, against functions of its returns that are not taken: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
	"""One-time transaction-level rules behind this sale's header discount.

	The POS sends the header discount, not the rule that produced it. Run
	ERPNext's transaction engine on a throwaway copy (without the discount) and
	keep the one-time rules it applies whose discount matches the invoice.
	"""
	pct = flt(invoice_doc.get("additional_discount_percentage"))
	# //// Neoffice — less what a gift card paid: beside a card, an offer made once was not recognised, and was given again at the next sale (neoffice-maintenance#4340, 29.12.2026)
	amount = flt(invoice_doc.get("discount_amount")) - what_a_gift_card_took(invoice_doc)
	customer = invoice_doc.get("customer")
	if not (pct or amount) or not customer or customer == default_customer:
		return []
	# //// Neoffice — upstream's text, against functions of its returns that are not taken: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
	candidates = frappe.get_all(
		"Pricing Rule",
		filters={
			"disable": 0,
			"apply_on": "Transaction",
			"one_time_per_customer": 1,
			"selling": 1,
			"company": invoice_doc.company,
			"price_or_product_discount": "Price",
		},
		fields=["name", "discount_percentage", "discount_amount", "apply_discount_on"],
	)
	# //// Neoffice — upstream's text, against functions of its returns that are not taken: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
	if not candidates:
		return []

	# //// Neoffice — upstream's text, against functions of its returns that are not taken: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
	probe = frappe.copy_doc(invoice_doc)
	probe.additional_discount_percentage = 0
	probe.discount_amount = 0
	probe.set("pricing_rules", [])
	probe.flags.ignore_mandatory = True
	try:
		probe.calculate_taxes_and_totals()
		# Totals before any header discount: the base a percentage rule applies to
		base = {"Grand Total": flt(probe.grand_total), "Net Total": flt(probe.net_total)}
		erpnext_apply_pricing_rule_on_transaction(probe)
	except Exception:
		frappe.log_error(frappe.get_traceback(), "POS One-Time Transaction Rule Check")
		return []

	# //// Neoffice — upstream's text, against functions of its returns that are not taken: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
	precision = _currency_precision(invoice_doc.get("currency"))
	invoice_amount = flt(amount, precision)

	# //// Neoffice — upstream's text, against functions of its returns that are not taken: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
	def rule_amount(rule):
		if flt(rule.discount_amount):
			return flt(rule.discount_amount, precision)
		return flt(
			base[rule.apply_discount_on or "Grand Total"] * flt(rule.discount_percentage) / 100, precision
		)
	# //// Neoffice — upstream's text, against functions of its returns that are not taken: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken

	# //// Neoffice — upstream's text, against functions of its returns that are not taken: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
	# ponytail: NOTE heuristic ceiling. The POS sends only the header discount
	# amount, so a rule counts as used when the engine applies it and its
	# discount equals the invoice's. A manual header discount of the same value
	# would be recorded as that rule. Phase 4 sends the applied rule names.
	applied = set(_transaction_rules_applied(probe))
	return sorted(
		rule.name
		for rule in candidates
		if rule.name in applied
		and (
			(pct and flt(rule.discount_percentage) == pct)
			or (invoice_amount and rule_amount(rule) == invoice_amount)
		)
		# //// Neoffice — upstream's text, against functions of its returns that are not taken: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
	)
# //// Neoffice — upstream's text, against functions of its returns that are not taken: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken


# //// Neoffice — upstream's text, against functions of its returns that are not taken: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
def _stamp_one_time_transaction_rules(invoice_doc, pos_profile_doc=None) -> None:
	"""After totals: add the one-time transaction rules behind the header discount."""
	txn_one_time = _applied_one_time_transaction_rules(
		invoice_doc, pos_profile_doc.customer if pos_profile_doc else None
	)
	if txn_one_time:
		stamped = json.loads(invoice_doc.pos_applied_one_time_rules or "[]")
		invoice_doc.pos_applied_one_time_rules = json.dumps(sorted(set(stamped) | set(txn_one_time)))

# //// Neoffice — upstream's text, against functions of its returns that are not taken: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken

def _transaction_rules_applied(doc):
	# //// Neoffice — upstream's text, against functions of its returns that are not taken: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
	"""Transaction-level rules ERPNext applied to ``doc``, in order.

	ERPNext records them as ``pricing_rules`` rows without an item.
	"""
	# //// Neoffice — upstream's text, against functions of its returns that are not taken: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
	return list(
		dict.fromkeys(
			row.pricing_rule
			for row in doc.get("pricing_rules") or []
			if row.pricing_rule and not row.get("item_code") and not row.get("child_docname")
		)
		# //// Neoffice — upstream's text, against functions of its returns that are not taken: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
	)


def _replay_transaction_discount(doc, rule_names, addl_pct, discount_amt):
	# //// Neoffice — upstream's text, against functions of its returns that are not taken: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
	"""Header discount from Price-type transaction rules, set in order as ERPNext does.

	The fields are set on ``doc`` (the transient evaluation invoice) and its
	totals recalculated, so a percentage rule's amount is worked out by ERPNext
	on the right base (``apply_discount_on``). The POS reads only the amount.
	"""
	# //// Neoffice — upstream's text, against functions of its returns that are not taken: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
	apply_discount_on = None
	for name in rule_names:
		rule = frappe.db.get_value(
			"Pricing Rule",
			name,
			["price_or_product_discount", "apply_discount_on", "discount_percentage", "discount_amount"],
			as_dict=True,
		)
		# //// Neoffice — upstream's text, against functions of its returns that are not taken: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
		if not rule or rule.price_or_product_discount != "Price":
			continue
		if rule.apply_discount_on:
			apply_discount_on = rule.apply_discount_on
		if flt(rule.discount_percentage):
			addl_pct = flt(rule.discount_percentage)
		if flt(rule.discount_amount):
			discount_amt = flt(rule.discount_amount)

	# //// Neoffice — upstream's text, against functions of its returns that are not taken: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
	doc.additional_discount_percentage = addl_pct
	doc.discount_amount = discount_amt
	if apply_discount_on:
		doc.apply_discount_on = apply_discount_on
	doc.calculate_taxes_and_totals()
	return (
		flt(doc.additional_discount_percentage),
		flt(doc.discount_amount),
		doc.get("apply_discount_on") or None,
	)


def _evaluate_transaction_offers(
	invoice,
	profile,
	pricing_items,
	customer,
	customer_group,
	territory,
	posting_date,
	currency,
	price_list,
	rule_map,
	selected_offer_names,
	blocked_rules=frozenset(),
):
	"""Run ERPNext's transaction-level pricing engine and collect free items.

	``blocked_rules``: one-time rules this customer may not get. ERPNext's
	engine picks rules with its own query, so a header discount it set from a
	blocked rule is worked out again from the other rules it applied.

	ERPNext routes `apply_on = "Transaction"` rules through a different entry
	point (`apply_pricing_rule_on_transaction`) than the per-item engine. That
	function mutates a real Sales Invoice document in place — appending free
	item rows via `doc.append("items", ...)` — so we build a transient,
	never-saved Sales Invoice document for evaluation only.

	Returns {"free_items": dict keyed by (item_code, rule_name), "applied_rules": set}.
	"""
	# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
	if not pricing_items:
		return {"free_items": {}, "applied_rules": set()}

	total_qty = sum(flt(it.qty) for it in pricing_items)
	total = sum(flt(it.qty) * flt(it.rate) for it in pricing_items)
	if total <= 0:
		return {"free_items": {}, "applied_rules": set()}

	doc = frappe.new_doc("Sales Invoice")
	doc.update(
		{
			"is_pos": 1,
			"company": profile.company,
			"currency": currency,
			"conversion_rate": 1,
			"selling_price_list": price_list,
			"price_list_currency": currency,
			"plc_conversion_rate": 1,
			"customer": customer,
			"customer_group": customer_group,
			"territory": territory,
			"transaction_date": posting_date,
			"posting_date": posting_date,
			"pos_profile": invoice.get("pos_profile"),
			# //// Neoffice — never the coupon of the cart: the till prices its own coupon. With it, ERPNext's engine applied the
			# //// coupon's rule a second time and the cart took it for a rule's discount, which stayed after the coupon was
			# //// removed (maintenance#4038). Coupon rules are left out of the offers (rule_map) anyway.
			"coupon_code": None,
		}
	)
	doc.flags.ignore_mandatory = True

	for prep in pricing_items:
		doc.append(
			"items",
			{
				"item_code": prep.item_code,
				"item_name": prep.item_name,
				"item_group": prep.item_group,
				"brand": prep.brand,
				"qty": prep.qty,
				"stock_qty": prep.stock_qty,
				"conversion_factor": prep.conversion_factor,
				"uom": prep.uom,
				"stock_uom": prep.stock_uom,
				"rate": prep.rate,
				"price_list_rate": prep.price_list_rate,
				# //// Neoffice — a line that costs nothing (given by an offer, announced at 0.00): ERPNext takes a rate of 0 for one it has to fill in, from the list price
				"discount_percentage": 0 if flt(prep.rate) else 100,
				"base_rate": prep.base_rate,
				"base_price_list_rate": prep.base_price_list_rate,
				"amount": flt(prep.rate) * flt(prep.qty),
				"warehouse": prep.warehouse,
			},
		)

	# filter_pricing_rules_for_qty_amount reads these straight off the doc
	# (erpnext/accounts/doctype/pricing_rule/utils.py:572).
	doc.total_qty = total_qty
	doc.total = total

	initial_item_count = len(doc.items)
	# //// Neoffice — apply_on=Transaction pricing rules ("10% off the whole order") were harvested
	# //// for their free items only, so the cart showed the gift but never the rebate. The header
	# //// discount is measured as a delta against this snapshot because ERPNext writes
	# //// discount_amount / additional_discount_percentage onto the doc in place (648eeb9d,
	# //// 2026-07-09; the resolution itself is marked further down).
	# //// surface transaction-level header discount (apply_on=Transaction) — feature b
	# Snapshot header-discount fields before the engine runs so we report only the
	# delta the transaction rule introduced (fresh doc starts at 0, but be safe).
	pre_discount_amt = flt(doc.get("discount_amount") or 0)
	pre_addl_pct = flt(doc.get("additional_discount_percentage") or 0)
	# //// The response also carries upstream v2.0.0's key, additional_discount_percentage, so it stays a
	# //// superset of theirs.
	empty_header = {
		"discount_amount": 0,
		"discount_percentage": 0,
		"additional_discount_percentage": 0,
		"apply_discount_on": None,
	}
	try:
		erpnext_apply_pricing_rule_on_transaction(doc)
	except Exception:
		# A misconfigured transaction-scoped rule must not break the per-item
		# discounts that have already been computed by the caller.
		frappe.log_error(frappe.get_traceback(), "POS Apply Offers (Transaction Rules)")
		# //// Neoffice — transaction-scope header discount; see the marker above (648eeb9d).
		return {"free_items": {}, "applied_rules": set(), **empty_header}

	free_items = {}
	applied_rules = set()
	for row in doc.items[initial_item_count:]:
		if not getattr(row, "is_free_item", 0):
			continue
		# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
		rule_name = row.get("pricing_rules")
		if not rule_name or rule_name not in rule_map:
			continue
		if selected_offer_names and rule_name not in selected_offer_names:
			continue
		fid = frappe._dict(row.as_dict())
		fid.applied_promotional_scheme = rule_map[rule_name].promotional_scheme
		free_items[(row.item_code, rule_name)] = fid
		applied_rules.add(rule_name)

	# //// Neoffice — apply_on=Transaction pricing rules ("10% off the whole order") were harvested
	# //// for their free items only and their header discount was dropped, so the cart showed the
	# //// free gift but not the rebate. Resolve it to a concrete amount — ERPNext sets either
	# //// discount_amount or additional_discount_percentage, and leaves the amount unmaterialised
	# //// for a percentage rule — reported as a delta from the snapshot taken above
	# //// (648eeb9d, 2026-07-09 "feat(offers): surface transaction-level header discount from
	# //// apply_offers (backend)").
	# Header-level (transaction-scope) discount the rule introduced. ERPNext sets
	# either discount_amount directly or additional_discount_percentage; resolve
	# both to a concrete amount so the cart can mirror it. apply_discount_on tells
	# us the base ("Grand Total" or "Net Total").
	engine_applied = _transaction_rules_applied(doc)
	if blocked_rules and blocked_rules.intersection(engine_applied):
		_replay_transaction_discount(
			doc,
			[name for name in engine_applied if name not in blocked_rules],
			pre_addl_pct,
			pre_discount_amt,
		)
	apply_discount_on = doc.get("apply_discount_on") or "Grand Total"
	header_pct = flt(doc.get("additional_discount_percentage") or 0) - pre_addl_pct
	header_amt = flt(doc.get("discount_amount") or 0) - pre_discount_amt
	if header_amt <= 0 and header_pct > 0:
		# discount_amount not resolved yet (percentage rule): compute it from the
		# same base ERPNext would use. doc.total is the pre-tax net total here.
		base = flt(doc.get("grand_total") or doc.get("total") or total)
		header_amt = flt(base * header_pct / 100.0)
	if header_amt < 0:
		header_amt = 0

	# //// Upstream v2.0.0 resolves the same header discount but reports the raw doc fields, so a
	# //// percentage rule came back with discount_amount 0; the resolution above stays ours. Its rule
	# //// attribution is taken as is: the transaction-level Price rules that fired are reported as
	# //// applied, so the cart tracks them like any other offer.
	# Attribute the application to every selected, in-scope transaction-level Price rule.
	header_discount_changed = header_pct != 0 or flt(doc.get("discount_amount") or 0) != pre_discount_amt
	if header_discount_changed:
		for rule_name, details in rule_map.items():
			if selected_offer_names and rule_name not in selected_offer_names:
				continue
			if details.get("price_or_product_discount") != "Price":
				continue
			if frappe.db.get_value("Pricing Rule", rule_name, "apply_on") != "Transaction":
				continue
			applied_rules.add(rule_name)

	# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
	return {
		"free_items": free_items,
		"applied_rules": applied_rules,
		# //// Neoffice — feat(offers): surface transaction-level header discount from apply_offers (backend) (648eeb9d, 2026-07-09).
		"discount_amount": header_amt,
		"discount_percentage": header_pct if header_pct > 0 else 0,
		"additional_discount_percentage": header_pct if header_pct > 0 else 0,
		"apply_discount_on": apply_discount_on if header_amt > 0 else None,
	}

# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's

# //// Neoffice — added (no upstream equivalent; neoffice-maintenance#3187). The root of the site's Customer Group tree, whatever it is called (« All Customer Groups » on an English
# //// site, another name on a site set up in another language); None on a site with no group at all.
def _the_root_customer_group():
	roots = frappe.get_all(
		"Customer Group",
		filters={"is_group": 1, "parent_customer_group": ["is", "not set"]},
		pluck="name",
		order_by="lft",
		limit=1,
	)
	# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
	return roots[0] if roots else None

# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's

# //// Neoffice — added (no upstream equivalent; neoffice-maintenance#3187). The group a sale is priced in: the one asked for when the site has it, the root of its tree otherwise.
def _customer_group_the_engine_knows(customer_group):
	if customer_group and frappe.db.exists("Customer Group", customer_group):
		return customer_group
	return _the_root_customer_group()


# //// Neoffice — added (no upstream equivalent; 24.12.2026). Upstream answers a rule at a fixed price (« 60.00 instead of 85.00 ») by putting that price in the line's `price_list_rate`, with
# //// no discount: whoever reads the discount of a line (the till's cart, a shop's cart scanned on a phone) listed the offer as applied and asked the full price.
def _answer_a_fixed_price(line, fixed_rate, discount_percentage=0, per_unit_discount=0):
	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	"""The answer for a line under a rule at a fixed price: (list price, percentage the offer takes off it, unit price it leaves, 0 when it takes nothing off).

	`discount_percentage` / `per_unit_discount`: what other rules take off the fixed price. An offer never makes a line dearer than its list price. A line with no
	price of its own takes the fixed price as its list price, as upstream answers it.
	"""
	list_rate = flt(line.get("price_list_rate") or line.get("rate"))
	unit = max(fixed_rate - (per_unit_discount or fixed_rate * discount_percentage / 100), 0)
	if not list_rate:
		return fixed_rate, (fixed_rate - unit) / fixed_rate * 100, 0
	if unit >= list_rate:
		return list_rate, 0, 0
	return list_rate, (list_rate - unit) / list_rate * 100, unit


# //// Neoffice — added (no upstream equivalent; 24.12.2026). When no offer is this customer's, upstream answered the lines as the till had sent them, the discount of the customer before included: with
# //// one offer on the site, reserved to resellers, the passer-by named after a reseller paid the reseller's 10.00 instead of 12.50. A second offer running on whole sales hid it.
def _without_an_offer(sent, prepared):
	"""The lines of a cart no offer applies to: one that carries an offer loses it (`prepared` is the line with none), what the cashier gave by hand stays as it was sent."""
	return [dict(line) if shop_discounts.has_rules(row) else row for row, line in zip(sent, prepared, strict=True)]


# //// Neoffice — added (no upstream equivalent; 24.12.2026), see its call.
def _what_a_unit_costs(line, sent):
	"""What one unit of `line` (a row of the answer, its own offers taken off) is sold at before anything off the whole sale. `sent` is the row as the till sent it."""
	precision = frappe.get_precision("Sales Invoice Item", "rate")
	list_rate = flt(line.get("price_list_rate") or line.get("rate"))
	# The rate sent is the list price or the one the cashier typed, but for the fixed price of an offer, which comes with no discount beside it
	price = flt(sent.get("rate")) or list_rate
	had_offers = shop_discounts.has_rules(sent)
	if had_offers and not (flt(sent.get("discount_percentage")) or flt(sent.get("discount_amount"))):
		price = list_rate
	if flt(line.get("fixed_rate")):
		# a price typed by hand takes the place of the offer's, as at the till (utils/fixedOfferPrice.js)
		# //// Neoffice — `at_most`: never more than what was announced to her at booking (pos_next/announced_price.py, 28.12.2026)
		return flt(at_most(sent, line.fixed_rate if price == list_rate else price), precision)

	if shop_discounts.an_offer_priced(line):
		taken = line
	else:  # what the cashier gave by hand stays; what an offer gave leaves with it
		taken = {} if had_offers and sent.get("discount_source") != "manual_discount" else sent
	percentage = flt(taken.get("discount_percentage"))
	qty = flt(line.get("qty") or line.get("quantity")) or 1
	off = price * percentage / 100 if percentage else flt(taken.get("discount_amount")) / qty
	# //// Neoffice — `at_most`, as above
	return flt(at_most(sent, max(price - off, 0)), precision)


# permission-check: ok prices the cart the caller sends
# //// Neoffice — invoice_data type is now explicit (str | dict) to match get_cached_doc's contract (08667542 "fix(security): apply_offers says what its payload is").
@frappe.whitelist(methods=["POST"])
def apply_offers(invoice_data: str | dict, selected_offers: str | list | None = None):
	"""The ERP's offers for a cart, and, when the till asks (`price_shop_discounts`), what the shop's discounts take off the lines they leave (pos_next/shop_discounts.py)."""
	result = _apply_the_erp_offers(invoice_data, selected_offers)
	return shop_discounts.add_to_the_offers(result, _json_arg(invoice_data))


# //// Neoffice — the body of upstream's apply_offers, under another name so that the answer is completed above whatever way it returns.
def _apply_the_erp_offers(
	invoice_data: str | dict, selected_offers: str | list | None = None, for_everybody: bool = False
):
	"""Calculate promotional offers for a cart with ERPNext's Pricing Rule engine. Nothing is saved.

	``invoice_data``: the cart (JSON). ``selected_offers``: optional Pricing Rule names (a JSON list, or a
	single name); when given, only those rules are considered. ERPNext resolves conflicts by priority.
	``for_everybody``: without the rules made to this customer alone.
	"""
	# //// Neoffice — the till's reads answer to their caller (neoffice-maintenance#1971): a refusal comes before anything is read. The till is
	# //// named by the payload when it names one; otherwise a desk account that works at some till. The guest's and the shop's pricing call this as the system.
	till = _json_arg(invoice_data)
	till = till.get("pos_profile") if isinstance(till, dict) else None
	from pos_next.api.cash_entry import require_till_user

	# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
	require_till_user(till if isinstance(till, str) else None)

	# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
	invoice = frappe._dict(_json_arg(invoice_data) or {})
	items = invoice.get("items") or []

	# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
	if isinstance(selected_offers, str):
		try:
			selected_offers = json.loads(selected_offers)
		except ValueError:
			selected_offers = [selected_offers]  # a single rule name, not JSON
	selected_offer_names = {cstr(name) for name in selected_offers or [] if cstr(name)}

	if not items:  # //// Neoffice — ours, see above
		return {"items": []}

	# //// Neoffice — a till is named by a text: a dict would be a filter of `get_cached_doc` (maintenance#2296).
	if not isinstance(invoice.get("pos_profile"), str):
		return {"items": items}

	if not invoice.get("pos_profile"):  # //// Neoffice — ours, see above
		return {"items": items}

	profile = frappe.get_cached_doc("POS Profile", invoice.get("pos_profile"))

	# //// Neoffice — ours, see above. Respect POS Profile's ignore_pricing_rule setting
	if profile.ignore_pricing_rule:
		return {"items": items}

	# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
	# Batch fetch all item details in a single query (reduces N queries to 1)
	item_codes = list({item.get("item_code") for item in items if item.get("item_code")})
	item_details_map = {}
	if item_codes:
		item_records = frappe.get_all(
			"Item",
			filters={"name": ["in", item_codes]},
			fields=["name", "item_name", "item_group", "brand", "stock_uom"],
		)
		item_details_map = {r.name: r for r in item_records}

	# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
	pricing_items = []
	index_map = []
	prepared_items = [frappe._dict(row) for row in items]

	# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
	for idx, item in enumerate(prepared_items):
		item_code = item.get("item_code")
		qty = flt(item.get("qty") or item.get("quantity") or 0)

		# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
		if not item_code or qty <= 0:
			continue

		# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
		# Use batch-fetched item details
		cached = item_details_map.get(item_code)

		# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
		conversion_factor = flt(item.get("conversion_factor") or 1) or 1
		price_list_rate = flt(item.get("price_list_rate") or item.get("rate") or 0)

		# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
		pricing_items.append(
			frappe._dict(
				{
					"doctype": "Sales Invoice Item",
					"name": item.get("name") or f"POS-{idx}",
					"item_code": item_code,
					"item_name": (cached.item_name if cached else item.get("item_name")),
					"item_group": (cached.item_group if cached else item.get("item_group")),
					"brand": (cached.brand if cached else item.get("brand")),
					"qty": qty,
					"stock_qty": qty * conversion_factor,
					"conversion_factor": conversion_factor,
					"uom": item.get("uom") or item.get("stock_uom") or (cached.stock_uom if cached else None),
					"stock_uom": item.get("stock_uom") or (cached.stock_uom if cached else None),
					"price_list_rate": price_list_rate,
					"base_price_list_rate": price_list_rate,
					"rate": flt(item.get("rate") or price_list_rate),
					"base_rate": flt(item.get("rate") or price_list_rate),
					"discount_percentage": 0,
					"discount_amount": 0,
					"warehouse": item.get("warehouse") or profile.warehouse,
					"parenttype": invoice.get("doctype") or "Sales Invoice",
				}
			)
			# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
		)
		index_map.append(idx)

		# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
		# Clear previously applied promotional metadata if the
		# current quantity can no longer satisfy the rule.
		item.discount_percentage = 0
		item.discount_amount = 0
		item.pricing_rules = []
		item.applied_promotional_schemes = []

	# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
	if not pricing_items:
		return {"items": items}

	company_currency = frappe.get_cached_value("Company", profile.company, "default_currency")

	# Get customer details if customer is provided
	customer = invoice.get("customer")
	customer_group = invoice.get("customer_group")
	territory = invoice.get("territory")

	if customer and not customer_group:
		customer_data = frappe.get_cached_value(
			"Customer", customer, ["customer_group", "territory"], as_dict=1
		)
		if customer_data:
			customer_group = customer_data.get("customer_group")
			territory = territory or customer_data.get("territory")

	# //// Neoffice — a group the site does not have is no group (neoffice-maintenance#3187). Upstream priced a sale with no customer in the group named « All Customer Groups »: the
	# //// name of the root on an English site. The engine refuses a group that does not exist (« Invalid <name> »), so a till whose site has its root named otherwise
	# //// (« Tous les Groupes Client ») answered 417 to every sale with no customer. The default is the root of the site's own tree, whatever it is called.
	# //// A group or a territory the payload names and the site does not have is read the same way: as none. Remove if upstream stops naming the root.
	customer_group = _customer_group_the_engine_knows(customer_group)
	if territory and not frappe.db.exists("Territory", territory):
		territory = None

	# //// Neoffice — her group and her territory stay hers: what everybody of her kind has (her_discount_or_the_houses.py)
	priced_for = None if for_everybody else customer

	pricing_args = frappe._dict(
		{
			"doctype": invoice.get("doctype") or "Sales Invoice",
			"name": invoice.get("name") or "POS-INVOICE",
			"is_pos": 1,
			"company": profile.company,
			"transaction_date": invoice.get("posting_date") or nowdate(),
			"posting_date": invoice.get("posting_date") or nowdate(),
			"currency": invoice.get("currency") or profile.get("currency") or company_currency,
			"conversion_rate": flt(invoice.get("conversion_rate") or 1) or 1,
			"plc_conversion_rate": flt(invoice.get("plc_conversion_rate") or 1) or 1,
			"price_list": invoice.get("price_list") or profile.get("selling_price_list"),
			"customer": priced_for,  # //// Neoffice
			"customer_group": customer_group,
			"territory": territory,
			"items": pricing_items,
		}
	)

	# //// Neoffice — the offers left on this cart, for whoever chooses between a customer's own discount and a promotion (ERPNext's hook
	# //// `choose_pricing_rules`, the theme's booking/particulars.py): a promotion the cashier took off would be chosen, then dropped below
	# //// (`selected_offer_names`), and the customer would lose both. ERPNext itself does not read it.
	if selected_offer_names:
		pricing_args.only_rules = sorted(selected_offer_names)
	# //// Neoffice — nobody is named: an offer given once to each customer is dropped below, so it is not the one to choose of two offers of the same rank (the theme's equal_offers.py)
	if not customer or customer == profile.get("customer"):
		pricing_args.without_one_time_offers = 1

	# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
	# Call ERPNext pricing engine - it handles all conflicts based on priority
	#
	# Why we pass pricing_args twice:
	# - 1st param (args): ERPNext extracts and pops 'items' from this, then processes each item individually
	# - 2nd param (doc): Used by 'mixed_conditions' pricing rules to access the FULL items list
	#                    for quantity accumulation across different items in the same group
	#
	# Example: A rule "Buy 2 from Demo Item Group, get 10% off" with mixed_conditions=1
	# needs to see ALL items (1 Book + 1 Camera) to know total qty=2, not just each item's qty=1
	#
	# See: erpnext/accounts/doctype/pricing_rule/utils.py -> get_qty_and_rate_for_mixed_conditions()
	pricing_results = erpnext_apply_pricing_rule(pricing_args, doc=pricing_args) or []

	if not pricing_results:
		return {"items": _without_an_offer(items, prepared_items)}  # //// Neoffice

	raw_rule_names = set()
	for result in pricing_results:
		if not result:
			continue
		raw_rule_names.update(erpnext_get_applied_pricing_rules(result.get("pricing_rules")))

	# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
	# Build a map of applicable pricing rules from the ERPNext engine results.
	#
	# ERPNext has two types of pricing rules:
	#
	# 1. Promotional Scheme Rules (promotional_scheme is set):
	#    - Created automatically when a Promotional Scheme is saved
	#    - The scheme acts as a "template" that generates one or more Pricing Rules
	#    - Example: "Summer Sale" scheme creates "PRLE-0001", "PRLE-0002" rules
	#
	# 2. Standalone Pricing Rules (promotional_scheme is empty):
	#    - Created directly as Pricing Rule documents
	#    - Not linked to any Promotional Scheme
	#    - Example: A direct "10% off Item X" rule created in Pricing Rule doctype
	#
	# We include BOTH types for POS, but exclude coupon_code_based rules
	# (those require explicit coupon entry and are handled separately).
	#
	# Walk-in / default customer can't be tracked one-time, so one-time
	# rules never apply to anonymous sales (see the loop below).
	default_customer = profile.get("customer")

	rule_map = {}
	if raw_rule_names:
		# One query for every rule of these this customer already redeemed (not one per rule). By the
		# customer and pricing_rule fields, as every other reader does: the record's name is an
		# autoname detail.
		redeemed = set()
		if customer and customer != default_customer:
			redeemed = set(
				frappe.get_all(
					"One Time Customer Offer Usage",
					filters={"customer": customer, "pricing_rule": ["in", list(raw_rule_names)]},
					pluck="pricing_rule",
				)
			)
		# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
		rule_records = frappe.get_all(
			"Pricing Rule",
			filters={"name": ["in", list(raw_rule_names)]},
			fields=[
				"name",
				"promotional_scheme",
				"coupon_code_based",
				"one_time_per_customer",
				"promotional_scheme_id",
				"price_or_product_discount",
			],
		)
		for record in rule_records:
			# Skip coupon-based rules (require explicit coupon code entry)
			if record.coupon_code_based:
				continue

			# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
			# One-time-per-customer rules: skip for anonymous sales and for
			# customers who have already redeemed this rule. Dropping the rule
			# here keeps its discount out of the per-item loop below (which only
			# applies rules present in rule_map), mirroring the coupon skip above.
			if record.one_time_per_customer:
				if not customer or customer == default_customer:
					continue
				if record.name in redeemed:
					continue

			# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
			# Include both promotional scheme rules and standalone pricing rules
			rule_map[record.name] = record

	# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
	# Top up rule_map with transaction-scoped rules. The per-item engine
	# never surfaces apply_on="Transaction" rules, so without this they
	# would be dropped at the `if not rule_map: return` check below.
	# ERPNext's own SQL inside apply_pricing_rule_on_transaction handles
	# date/currency/pos_only filtering, so a broad superset is sufficient.
	txn_rule_records = frappe.get_all(
		"Pricing Rule",
		filters={
			"disable": 0,
			"apply_on": "Transaction",
			"company": profile.company,
			"selling": 1,
			"coupon_code_based": 0,
		},
		fields=[
			"name",
			"promotional_scheme",
			"coupon_code_based",
			"one_time_per_customer",
			"promotional_scheme_id",
			"price_or_product_discount",
		],
	)
	# A one-time rule on the whole sale is gated as the per-item ones above: never for the walk-in
	# customer, never twice for the same one.
	one_time_txn_rules = {record.name for record in txn_rule_records if cint(record.one_time_per_customer)}
	blocked_txn_rules = one_time_txn_rules
	if one_time_txn_rules and customer and customer != default_customer:
		blocked_txn_rules = set(
			frappe.get_all(
				"One Time Customer Offer Usage",
				filters={"customer": customer, "pricing_rule": ["in", list(one_time_txn_rules)]},
				pluck="pricing_rule",
			)
			# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
		)
	for record in txn_rule_records:
		if record.name not in blocked_txn_rules:
			rule_map.setdefault(record.name, record)

	# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
	if selected_offer_names:
		# Restrict available rules to the ones explicitly selected from the UI.
		rule_map = {name: details for name, details in rule_map.items() if name in selected_offer_names}

	if not rule_map:
		return {"items": _without_an_offer(items, prepared_items)}  # //// Neoffice

	applied_rules = set()
	# Deduplicate free items using a dict keyed by (item_code, pricing_rule).
	# ERPNext's apply_pricing_rule() returns one result per cart item and for
	# mixed_conditions rules attaches the same free_item_data to every matching
	# item's result. ERPNext's own apply_pricing_rule_for_free_items() deduplicates
	# the same way: {(item_code, pricing_rules): data for data in free_item_data}.
	free_items_map = {}

	# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
	for result, item_index in zip(pricing_results, index_map, strict=False):
		if not result:
			continue

		# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
		applicable_rule_names = [
			name
			for name in erpnext_get_applied_pricing_rules(result.get("pricing_rules"))
			if name in rule_map
		]

		# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
		if not applicable_rule_names:
			continue

		# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
		applied_rules.update(applicable_rule_names)

		# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
		item_doc = prepared_items[item_index]
		qty = flt(item_doc.get("qty") or item_doc.get("quantity") or 0)
		price_list_rate = flt(
			result.get("price_list_rate") or item_doc.get("price_list_rate") or item_doc.get("rate") or 0
		)

		# Get discount from result or fetch from pricing rule
		discount_percentage = flt(result.get("discount_percentage") or 0)
		per_unit_discount = flt(result.get("discount_amount") or 0)
		# //// Neoffice — the price of a rule at a fixed price (« Rate »), for the unit of the line: ERPNext works it out (see _answer_a_fixed_price)
		fixed_rate = flt(result.get("price_list_rate")) if result.get("has_pricing_rule_for_rate") else 0

		# If ERPNext didn't calculate discount (validate_applied_rule=1),
		# we need to fetch and apply it manually
		if not discount_percentage and not per_unit_discount and applicable_rule_names:
			for rule_name in applicable_rule_names:
				rule_doc = rule_map.get(rule_name)
				if not rule_doc:
					continue
				# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's

				# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
				# Fetch full pricing rule to get discount values
				full_rule = frappe.get_cached_doc("Pricing Rule", rule_name)

				# //// Neoffice — « A bought, B at a reduced price » is named on the line of A too, where ERPNext gives nothing: what it gives is
				# //// for the lines of B (neoffice-maintenance#4305). Upstream took it off A as well: 100.00 of coffee were sold at 45.00
				if full_rule.apply_rule_on_other and result.get("price_for_other_items"):
					continue

				if full_rule.rate_or_discount == "Discount Percentage" and full_rule.discount_percentage:
					discount_percentage += flt(full_rule.discount_percentage)
				elif full_rule.rate_or_discount == "Discount Amount" and full_rule.discount_amount:
					per_unit_discount += flt(full_rule.discount_amount)
				elif full_rule.rate_or_discount == "Rate" and full_rule.rate:
					# Apply fixed rate
					# //// Neoffice — for the unit of the line (a box of ten costs ten times), where upstream gave the box the price of one piece
					fixed_rate = fixed_rate or flt(full_rule.rate) * (flt(item_doc.get("conversion_factor")) or 1)

		# //// Neoffice — a fixed price is answered as the discount it makes, see the function
		if fixed_rate:
			price_list_rate, discount_percentage, item_doc.fixed_rate = _answer_a_fixed_price(
				item_doc, fixed_rate, discount_percentage, per_unit_discount
			)
			per_unit_discount = 0

		line_discount_amount = 0
		if discount_percentage and qty and price_list_rate:
			line_discount_amount = price_list_rate * qty * discount_percentage / 100
		elif per_unit_discount and qty:
			line_discount_amount = per_unit_discount * qty
		else:
			line_discount_amount = per_unit_discount

		# Several rules' discounts are summed above; they stop at the line's value
		# (100 %), never beyond it.
		discount_percentage = min(discount_percentage, 100.0)
		# //// Neoffice — « > 0 »: upstream capped a line of a negative price at that price, a discount of 100 % nobody gave it
		if flt(qty) * flt(price_list_rate) > 0:
			line_discount_amount = min(line_discount_amount, price_list_rate * qty)

		if not discount_percentage and line_discount_amount and qty and price_list_rate:
			base_amount = price_list_rate * qty
			if base_amount:
				discount_percentage = (line_discount_amount / base_amount) * 100

		item_doc.discount_percentage = discount_percentage
		item_doc.discount_amount = line_discount_amount
		item_doc.price_list_rate = price_list_rate
		item_doc.rate = flt(item_doc.get("rate") or price_list_rate)
		# ERPNext expects pricing_rules as comma-separated string, not a list
		item_doc.pricing_rules = ",".join(applicable_rule_names) if applicable_rule_names else ""

		item_doc.applied_promotional_schemes = list(
			{
				# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
				rule_map[name].promotional_scheme
				for name in applicable_rule_names
				if rule_map[name].promotional_scheme
			}
		)

		# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
		for free_item in result.get("free_item_data") or []:
			rule_name = free_item.get("pricing_rules")
			if not rule_name or rule_name not in rule_map:
				continue
			# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
			free_item_doc = frappe._dict(free_item)
			free_item_doc.applied_promotional_scheme = rule_map[rule_name].promotional_scheme
			free_items_map[(free_item.get("item_code"), rule_name)] = free_item_doc

	# //// Neoffice — an offer on the whole sale is earned by, and taken off, what the lines cost once their own offers are taken off, as ERPNext's invoice does it (24.12.2026). Upstream added up the
	# //// rates the till had sent, those of before this very answer: a cut brought to 60.00 beside a care at 40.00 had « 10 % off the whole sale » on 125.00, and « from 100.00 » was given to a sale of 80.00.
	for prep, item_index in zip(pricing_items, index_map, strict=True):
		prep.rate = prep.base_rate = _what_a_unit_costs(prepared_items[item_index], items[item_index])

	# Evaluate apply_on="Transaction" rules through ERPNext's separate
	# transaction-level engine. The per-item engine above does not see
	# them, so without this step "Entire Transaction" promotional schemes
	# (free product based on cart total) would never apply.
	txn_result = _evaluate_transaction_offers(
		invoice,
		profile,
		pricing_items,
		priced_for,  # //// Neoffice
		customer_group,
		territory,
		invoice.get("posting_date") or nowdate(),
		pricing_args.currency,
		pricing_args.price_list,
		rule_map,
		selected_offer_names,
		blocked_rules=blocked_txn_rules,
	)

	# //// Neoffice — a discount of the customer's own and what the house takes off the whole sale are never added up: the stronger counts (25.12.2026, her_discount_or_the_houses.py). A caller that
	# //// reads the lines alone (`lines_alone`, a guest's phone) is not told that a line left her discount for an offer it does not read.
	if not for_everybody and not cint(invoice.get("lines_alone")):

		def sold_as(lines):
			costs = {}
			for prep, item_index in zip(pricing_items, index_map, strict=True):
				prep.rate = prep.base_rate = _what_a_unit_costs(lines[item_index], items[item_index])
				costs[item_index] = prep.rate * flt(prep.qty)
			offer = _evaluate_transaction_offers(
				invoice,
				profile,
				pricing_items,
				customer,
				customer_group,
				territory,
				pricing_args.posting_date,
				pricing_args.currency,
				pricing_args.price_list,
				rule_map,
				selected_offer_names,
				blocked_rules=blocked_txn_rules,
			)
			# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
			return offer, costs

		# //// Neoffice — ours: the ERP's offers are one of the sources of the till's (the shop's and a customer's group come beside), so the body sits in its own function; the engine's calls are upstream's
		gifts = []

		# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
		def everybodys():
			try:
				answer = _apply_the_erp_offers(invoice_data, selected_offers, for_everybody=True)
			except MultiplePricingRuleConflict:  # two offers of the house ERPNext cannot choose between: hers counts
				frappe.clear_last_message()
				return None
			gifts.extend(answer.get("free_items") or [])
			return [frappe._dict(row) for row in answer["items"]]

		# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
		prices = [
			rule.name
			for rule in txn_rule_records
			if rule.price_or_product_discount == "Price" and rule.name in rule_map
		]
		way = her_discount_or_the_houses.the_stronger(prepared_items, customer, prices, everybodys, sold_as)
		if way:
			prepared_items, txn_result = way.lines, way.off_the_sale(prices)
			held = {name for line in prepared_items for name in her_discount_or_the_houses.rules_of(line)}
			for gift in gifts:  # of an offer a line has taken in place of hers
				if gift.get("pricing_rules") in held:
					free_items_map.setdefault((gift["item_code"], gift["pricing_rules"]), frappe._dict(gift))
			applied_rules = held | {rule for _item, rule in free_items_map}

	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	# Per-item results win on collisions because they already carry full
	# discount metadata from the per-item engine result.
	for key, free_item_doc in txn_result.get("free_items", {}).items():
		free_items_map.setdefault(key, free_item_doc)
	applied_rules.update(txn_result.get("applied_rules", set()))

	# //// Neoffice — not taken: upstream's server decides prices, free lines, discounts and one-time offers again at each save, from the price list alone
	# Surface every rule ERPNext stamped on a line so the frontend tracks it.
	for prepared_item in prepared_items:
		for pr_name in erpnext_get_applied_pricing_rules(prepared_item.get("pricing_rules")):
			if pr_name in rule_map:
				applied_rules.add(pr_name)

	return {
		"items": [dict(item) for item in prepared_items],
		# Free rows carry the item image so gifts not already in the cart show it
		"free_items": [
			dict(item, image=item.get("image") or frappe.get_cached_value("Item", item.item_code, "image"))
			for item in free_items_map.values()
		],
		"applied_pricing_rules": sorted(applied_rules),
		# Header-level (transaction-scope) discount surfaced from
		# _evaluate_transaction_offers. Frontend should apply these to the
		# invoice header (additionalDiscount + apply_discount_on) when
		# present. Both fields are zero when no transaction-level Price
		# rule fired.
		"additional_discount_percentage": flt(txn_result.get("additional_discount_percentage") or 0),
		"discount_amount": flt(txn_result.get("discount_amount") or 0),
		# //// Neoffice — the percentage the till reads next to the amount (648eeb9d, 2026-07-09: transaction-level header discount surfaced from apply_offers);
		# //// `additional_discount_percentage` above is upstream's name for the same figure.
		"discount_percentage": flt(txn_result.get("discount_percentage") or 0),
		"apply_discount_on": txn_result.get("apply_discount_on"),
	}
