# Copyright (c) 2024, POS Next and contributors
# For license information, please see license.txt

"""
Bootstrap API - POS Application Startup Data

This module provides a single API endpoint that fetches all data needed
to initialize the POS application. Instead of making 5+ sequential API calls,
the frontend fetches everything in one request.

Data Returned:
    - can_switch_to_desk: True if user has role "POSNext Manager" (desk link in POS)
    - locale: User's language preference (e.g., "en", "ar")
    - precision: Number formatting settings from System Settings
        - currency: Decimal places for totals (default: 2)
        - float: Decimal places for rates/quantities (default: 3)
        - rounding_method: "Banker's Rounding" or "Commercial Rounding"
        - number_format: Pattern like "#,###.##"
    - shift: Current open POS Opening Shift (if any)
    - pos_profile: POS Profile configuration
    - pos_settings: POS-specific settings
    - payment_methods: Available payment methods

Performance: ~300-500ms faster than multiple API calls
"""

import frappe
from frappe import _
from frappe.query_builder import DocType
from frappe.query_builder.functions import Coalesce
from frappe.utils import get_system_timezone

# //// Neoffice — no DEFAULT_POS_SETTINGS here any more: the fallback comes from the restaurant's mode (default_settings).
from pos_next.api.constants import POS_SETTINGS_FIELDS, merge_pos_settings

# //// Neoffice — where the desk's agenda is, for a till that takes appointments (the way back from the till)
from pos_next.integrations.registry import agenda_url
from pos_next.api.security import ensure_desk_user


@frappe.whitelist()
def get_initial_data():
	"""
	Fetch all initial data needed for POS application startup.

	This is the main bootstrap endpoint called when the POS app loads.
	It combines multiple data sources into a single response.

	Returns:
		dict: {
			success: bool,
			site_name: str,
			locale: str,
			precision: dict,
			can_switch_to_desk: bool,
			agenda_url: str | None,
			shift: dict | None,
			pos_profile: dict | None,
			pos_settings: dict | None,
			payment_methods: list
		}

	Raises:
		AuthenticationError: If user is not logged in (Guest)
	"""
	ensure_desk_user()
	if frappe.session.user == "Guest":
		frappe.throw(_("Authentication required"), frappe.AuthenticationError)

	result = {
		"success": True,
		"site_name": frappe.local.site,
		"locale": _get_user_language(),
		"precision": _get_precision_settings(),
		"system_timezone": get_system_timezone(),
		# //// Neoffice — the till manager role is POSNext Manager here, named otherwise upstream (NEOFFICE_FORK_MARKERS.md, « Role names »)
		"can_switch_to_desk": "POSNext Manager" in frappe.get_roles(),
		# //// Neoffice — the desk's agenda, when the site keeps one for this account: told before a till is open too, whoever leaves the opening window goes back there
		"agenda_url": agenda_url(),
		"shift": None,
		"pos_profile": None,
		"pos_settings": None,
		"payment_methods": [],
	}

	# Get open shift - if no shift, return early with defaults
	shift = _get_open_shift()
	if not shift:
		return result

	pos_profile = shift["pos_profile_doc"]
	pos_profile_name = pos_profile.name

	result["shift"] = {
		"name": shift["name"],
		"pos_profile": pos_profile_name,
		"period_start_date": str(shift["period_start_date"]),
		"status": shift["status"],
	}

	result["pos_profile"] = {
		"name": pos_profile.name,
		"company": pos_profile.company,
		"currency": pos_profile.currency,
		"warehouse": pos_profile.warehouse,
		"selling_price_list": pos_profile.selling_price_list,
		"customer": pos_profile.customer,
		"write_off_account": pos_profile.write_off_account,
		"write_off_cost_center": pos_profile.write_off_cost_center,
		"write_off_limit": pos_profile.write_off_limit or 0,
		"print_format": pos_profile.get("print_format"),
		"auto_print": pos_profile.get("print_receipt_on_order_complete", 0),
		"country": pos_profile.get("country"),
		"ignore_pricing_rule": pos_profile.ignore_pricing_rule or 0,
		# //// Neoffice — Swiss cash has no coin below 0.05, so a grand total must be rounded to
		# //// the currency's smallest fraction, not to 2 decimals. That value lives on the
		# //// Currency doctype and was never sent, so the cart had no way to round; the bootstrap
		# //// now ships it with the profile (4fdb5df4, 2026-04-04 "rounding total, tips
		# //// visibility, cash quick amounts").
		# //// rounding total, tips visibility, cash quick amounts — 4fdb5df
		"smallest_currency_fraction_value": _get_smallest_currency_fraction(pos_profile.currency),
		"posa_allow_pos_expense": pos_profile.get("posa_allow_pos_expense") or 0,
		"posa_maximum_expense_amount": pos_profile.get("posa_maximum_expense_amount") or 0,
		# POS Profile "Allow F&F" (custom field owned by posnext_promotions). Missing
		# (field not installed) or blank counts as allowed; only an explicit 0 turns
		# Friends & Family off for the profile.
		"allow_friends_family": _allow_friends_family(pos_profile),
	}

	result["pos_settings"] = _get_pos_settings(pos_profile)
	result["payment_methods"] = _get_payment_methods(pos_profile_name)
	result["authorization_policy"] = _get_authorization_policy(pos_profile_name)
	result["authorization_pin_length"] = _get_authorization_pin_length()

	return result


# =============================================================================
# Private Helper Functions
# =============================================================================


def _allow_friends_family(pos_profile) -> int:
	value = pos_profile.get("allow_friends_family")
	return 1 if value is None or value == "" else (1 if int(value or 0) else 0)


def _get_authorization_policy(pos_profile_name):
	try:
		from pos_next.api.authorization import get_authorization_policy

		return get_authorization_policy(pos_profile_name)
	except Exception:
		frappe.log_error(frappe.get_traceback(), "Get Authorization Policy Error")
		return {}


def _get_authorization_pin_length():
	try:
		from pos_next.authorization import pin as pin_store

		return pin_store.pin_length()
	except Exception:
		frappe.log_error(frappe.get_traceback(), "Get Authorization PIN Length Error")
		return 4


def _get_user_language():
	"""
	Get user's language preference from User doctype.

	Returns:
		str: Language code in lowercase (e.g., "en", "ar", "de")
	"""
	lang = frappe.db.get_value("User", frappe.session.user, "language")
	return (lang or "en").lower()


def _get_precision_settings():
	"""
	Get precision and formatting settings from System Settings.

	Fetches all settings in a single query for performance.
	These settings ensure frontend calculations match ERPNext exactly.

	Returns:
		dict: {
			currency: int - Decimal places for currency totals (default: 2)
			float: int - Decimal places for rates/quantities (default: 3)
			rounding_method: str - "Banker's Rounding" or "Commercial Rounding"
			number_format: str - Number format pattern (e.g., "#,###.##")
		}
	"""
	settings = frappe.db.get_value(
		"System Settings",
		"System Settings",
		["currency_precision", "float_precision", "rounding_method", "number_format"],
		as_dict=True,
	)

	return {
		"currency": int(settings.currency_precision) if settings.currency_precision else 2,
		"float": int(settings.float_precision) if settings.float_precision else 3,
		"rounding_method": settings.rounding_method,
		"number_format": settings.number_format,
		# //// Neoffice — how ERPNext rounds an invoice's tax rows (each line's share first, where it is set): the till
		# //// computes its taxes the way the invoice does, to the cent (NeoResto lot 1, Ruling 70; POS
		# //// utils/invoiceTaxes.js).
		"round_row_wise_tax": frappe.db.get_single_value("Accounts Settings", "round_row_wise_tax") or 0,
	}


# //// Neoffice — Swiss cash rounds to CHF 0.05. That step lives in Currency's
# //// smallest_currency_fraction_value, which upstream's bootstrap never exposed, so the POS
# //// could only round to 2 decimals and the grand total / cash quick amounts were off by a
# //// rappen at the till (4fdb5df4, 2026-04-04 "fix: rounding total, tips visibility, cash
# //// quick amounts").
def _get_smallest_currency_fraction(currency):
	"""Get the smallest currency fraction value (e.g. 0.05 for CHF)."""
	if not currency:
		return 0
	val = frappe.db.get_value("Currency", currency, "smallest_currency_fraction_value")
	return float(val) if val else 0


def _get_open_shift():
	"""
	Get user's currently open POS shift.

	Finds the most recent open shift for the current user and fetches
	the associated POS Profile document for reuse in other functions.

	Returns:
		dict | None: Shift data with 'pos_profile_doc' attached, or None if no open shift
			{
				name: str,
				pos_profile: str,
				period_start_date: datetime,
				status: str,
				pos_profile_doc: Document
			}
	"""
	shift = frappe.db.get_value(
		"POS Opening Shift",
		{
			"user": frappe.session.user,
			"pos_closing_shift": ["is", "not set"],
			"docstatus": 1,
			"status": "Open",
		},
		["name", "pos_profile", "period_start_date", "status"],
		as_dict=True,
		order_by="period_start_date desc",
	)

	if not shift:
		return None

	# Fetch POS Profile once, reuse throughout bootstrap
	shift["pos_profile_doc"] = frappe.get_doc("POS Profile", shift["pos_profile"])
	return shift


def _get_pos_settings(pos_profile_doc):
	"""
	Get POS Settings for the given POS Profile.

	Some settings are derived from POS Profile (single source of truth):
	- allow_write_off_change: Based on write_off_account and write_off_limit
	- disable_rounded_total: Directly from POS Profile

	Args:
		pos_profile_doc: POS Profile document object

	Returns:
		dict: POS Settings with derived values
	"""
	try:
		row = frappe.db.get_value(
			"POS Settings",
			{"pos_profile": pos_profile_doc.name, "enabled": 1},
			POS_SETTINGS_FIELDS,
			as_dict=True,
		)
		settings = merge_pos_settings(row)

		# Derive from POS Profile (single source of truth)
		settings["allow_write_off_change"] = (
			1 if (pos_profile_doc.write_off_account and (pos_profile_doc.write_off_limit or 0) > 0) else 0
		)
		settings["disable_rounded_total"] = pos_profile_doc.disable_rounded_total or 0
		# //// Neoffice — negative stock is the site's one setting (Stock Settings), not a copy per till: the till
		# //// sells below zero as the site allows it (pos_settings._site_allows_negative_stock, 13.10.2026).
		settings["allow_negative_stock"] = frappe.utils.cint(
			frappe.db.get_single_value("Stock Settings", "allow_negative_stock") or 0
		)
		# //// Neoffice — the till's « Block a sale beyond the stock » (its POS Profile's box), which its
		# //// stock guard reads where the site allows negative stock (NeoResto lot 1, task 13, ruling 82);
		# //// no value: blocks.
		block_sale = pos_profile_doc.get("posa_block_sale_beyond_available_qty")
		settings["posa_block_sale_beyond_available_qty"] = (
			1 if block_sale is None else frappe.utils.cint(block_sale)
		)

		from pos_next.integrations.registry import extend_bootstrap_settings

		extend_bootstrap_settings(settings, pos_profile_doc.name)

		return settings
	except Exception:
		frappe.log_error(frappe.get_traceback(), "Get POS Settings Error")
		# //// Neoffice — the defaults, told whether the site runs NeoResto like every other answer (NeoResto lot 1,
		# //// task 4, fix round 1).
		from pos_next.restaurant.mode import default_settings

		return default_settings()


def _get_payment_methods(pos_profile_name):
	"""
	Get available payment methods for the POS Profile.

	Uses a single JOIN query to fetch payment methods with their types
	from Mode of Payment, avoiding N+1 query problem.

	Args:
		pos_profile_name: Name of the POS Profile

	Returns:
		list[dict]: Payment methods with fields:
			- mode_of_payment: str
			- default: int (0 or 1)
			- allow_in_returns: int (0 or 1)
			- type: str ("Cash", "Bank", etc.)
	"""
	try:
		POSPaymentMethod = DocType("POS Payment Method")
		ModeOfPayment = DocType("Mode of Payment")

		# //// Neoffice — a method kept in another currency says it, with the rate of the session (asked on 2026-12-21)
		from pos_next.currency_payments import tell_the_methods

		return tell_the_methods(
			frappe.qb.from_(POSPaymentMethod)
			.left_join(ModeOfPayment)
			.on(POSPaymentMethod.mode_of_payment == ModeOfPayment.name)
			.select(
				POSPaymentMethod.mode_of_payment,
				POSPaymentMethod.default,
				POSPaymentMethod.allow_in_returns,
				Coalesce(ModeOfPayment.type, "Cash").as_("type"),
			)
			.where(POSPaymentMethod.parent == pos_profile_name)
			.orderby(POSPaymentMethod.idx)
			.run(as_dict=True),
			# //// Neoffice — the till they are of (see above)
			pos_profile_name,
		)
	except Exception:
		frappe.log_error(frappe.get_traceback(), "Get Payment Methods Error")
		return []
