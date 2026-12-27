# Copyright (c) 2025, POS Next and contributors
# For license information, please see license.txt

import re

import frappe
from frappe import _
from frappe.utils import cint, cstr, flt, getdate, nowdate

from pos_next.api.security import ensure_desk_user, ensure_pos_user

# //// Neoffice — an article is found in every way it is written, the best first (asked on 18.12.2026 and 25.12.2026)
from pos_next import article_search


def check_promotion_permissions(action="read"):
	"""
	Check if user has permissions for promotional scheme operations.

	Args:
		action: Type of action - "read", "write", "delete"

	Raises:
		frappe.PermissionError: If user doesn't have required permissions
	"""
	# Check if user has required permissions for Promotional Scheme doctype
	if action == "read":
		if not frappe.has_permission("Promotional Scheme", "read"):
			frappe.throw(_("You don't have permission to view promotions"), frappe.PermissionError)
	elif action == "write":
		if not frappe.has_permission("Promotional Scheme", "write"):
			frappe.throw(
				_("You don't have permission to create or modify promotions"), frappe.PermissionError
			)
	elif action == "delete":
		if not frappe.has_permission("Promotional Scheme", "delete"):
			frappe.throw(_("You don't have permission to delete promotions"), frappe.PermissionError)


# //// Neoffice — added (no upstream equivalent). A coupon is two documents, and its endpoints write both with
# //// permissions off on the sole right on Promotional Scheme: an accountant refused a Pricing Rule on a
# //// scheme's own save wrote the Pricing Rules behind coupons. Whoever writes a coupon writes both
# //// (maintenance#2296).
def check_coupon_permissions(ptype):
	for doctype in ("Coupon Code", "Pricing Rule"):
		if not frappe.has_permission(doctype, ptype):
			frappe.throw(
				_("You don't have permission to create or modify promotions"), frappe.PermissionError
			)


# //// Neoffice — added (no upstream equivalent). A gift card is a bearer instrument: its code spends its
# //// balance. The list of the cards with their balances is the till managers'
# //// (gift_cards.get_gift_cards_with_balance), and the promotion module read them to a cashier, who holds no
# //// right on Coupon Code (maintenance#2296). The promotions stay on his screen.
def reads_gift_cards():
	from pos_next.api.cash_entry import is_till_manager

	return is_till_manager() or bool(frappe.has_permission("Coupon Code", "read"))


# //// Neoffice — added (no upstream equivalent). The coupons and referral codes are read with raw SQL and
# //// `frappe.get_all`, which read no User Permission: a user kept to one company read the codes of every company
# //// (maintenance#2296). The companies a User Permission keeps the caller to, or None when none does (nearly
# //// every account): then nothing changes.
_COMPANY_RULES_FOR = (None, "", "Coupon Code", "Pricing Rule", "Referral Code")


def companies_kept_to():
	from frappe.permissions import get_user_permissions

	rows = get_user_permissions(frappe.session.user).get("Company") or []
	return [row.doc for row in rows if row.get("applicable_for") in _COMPANY_RULES_FOR] or None


def require_company(company):
	"""Refuse a company a User Permission keeps the caller from (a code of no company is everyone's)."""
	allowed = companies_kept_to()
	if company and allowed is not None and company not in allowed:
		frappe.throw(_("You don't have permission to view promotions"), frappe.PermissionError)


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_promotions(pos_profile: str | None = None, company: str | None = None, include_disabled=False):
	"""Get all promotional schemes AND standalone pricing rules for POS with simplified structure."""
	ensure_desk_user()
	if pos_profile:
		ensure_pos_user(pos_profile)
	check_promotion_permissions("read")

	filters = {}

	if company:
		filters["company"] = company
	elif pos_profile:
		profile = frappe.get_doc("POS Profile", pos_profile)
		filters["company"] = profile.company

	if not include_disabled:
		filters["disable"] = 0

	# Only fetch selling promotional schemes (not buying)
	filters["selling"] = 1

	# Get all promotional schemes
	schemes = frappe.get_all(
		"Promotional Scheme",
		filters=filters,
		fields=[
			"name",
			"apply_on",
			"disable",
			"selling",
			"buying",
			"applicable_for",
			"valid_from",
			"valid_upto",
			"company",
			"mixed_conditions",
			"is_cumulative",
		],
		order_by="modified desc",
	)

	# Enrich with pricing rules count and details
	today = getdate(nowdate())

	for scheme in schemes:
		# Mark as Promotional Scheme
		scheme["source"] = "Promotional Scheme"

		# Get pricing rules count
		scheme["pricing_rules_count"] = frappe.db.count("Pricing Rule", {"promotional_scheme": scheme.name})

		# Get discount slabs
		scheme_doc = frappe.get_doc("Promotional Scheme", scheme.name)
		scheme["price_slabs"] = len(scheme_doc.price_discount_slabs or [])
		scheme["product_slabs"] = len(scheme_doc.product_discount_slabs or [])

		# Get items/groups/brands count
		if scheme.apply_on == "Item Code":
			scheme["items_count"] = len(scheme_doc.items or [])
		elif scheme.apply_on == "Item Group":
			scheme["items_count"] = len(scheme_doc.item_groups or [])
		elif scheme.apply_on == "Brand":
			scheme["items_count"] = len(scheme_doc.brands or [])
		else:
			scheme["items_count"] = 0

		# Calculate status based on dates and disable flag
		if scheme.disable:
			scheme["status"] = "Disabled"
		elif scheme.valid_from and getdate(scheme.valid_from) > today:
			scheme["status"] = "Not Started"
		elif scheme.valid_upto and getdate(scheme.valid_upto) < today:
			scheme["status"] = "Expired"
		else:
			scheme["status"] = "Active"

	# Get standalone pricing rules (not associated with promotional schemes)
	pr_filters = filters.copy()
	pr_filters["promotional_scheme"] = ["is", "not set"]

	pricing_rules = frappe.get_all(
		"Pricing Rule",
		filters=pr_filters,
		fields=[
			"name",
			"title",
			"apply_on",
			"disable",
			"selling",
			"buying",
			"applicable_for",
			"valid_from",
			"valid_upto",
			"company",
			"rate_or_discount",
			"discount_percentage",
			"discount_amount",
			"min_qty",
			"max_qty",
			"min_amt",
			"max_amt",
			"priority",
		],
		order_by="modified desc",
	)

	# Transform pricing rules to match promotional scheme structure
	for pr in pricing_rules:
		# Mark as Pricing Rule
		pr["source"] = "Pricing Rule"
		pr["pricing_rules_count"] = 1  # Itself
		pr["price_slabs"] = 1
		pr["product_slabs"] = 0

		# Get items/groups/brands count
		pr_doc = frappe.get_doc("Pricing Rule", pr.name)
		if pr.apply_on == "Item Code":
			pr["items_count"] = len(pr_doc.items or [])
		elif pr.apply_on == "Item Group":
			pr["items_count"] = len(pr_doc.item_groups or [])
		elif pr.apply_on == "Brand":
			pr["items_count"] = len(pr_doc.brands or [])
		else:
			pr["items_count"] = 0

		# Calculate status
		if pr.disable:
			pr["status"] = "Disabled"
		elif pr.valid_from and getdate(pr.valid_from) > today:
			pr["status"] = "Not Started"
		elif pr.valid_upto and getdate(pr.valid_upto) < today:
			pr["status"] = "Expired"
		else:
			pr["status"] = "Active"

	# Combine both lists
	all_promotions = schemes + pricing_rules

	return all_promotions


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_promotion_details(scheme_name: str | None):
	"""Get detailed information about a promotional scheme OR standalone pricing rule."""
	ensure_desk_user()
	check_promotion_permissions("read")

	# Check if it's a Promotional Scheme
	if frappe.db.exists("Promotional Scheme", scheme_name):
		scheme = frappe.get_doc("Promotional Scheme", scheme_name)
		data = scheme.as_dict()
		data["source"] = "Promotional Scheme"

		# Get active pricing rules
		data["pricing_rules"] = frappe.get_all(
			"Pricing Rule",
			filters={"promotional_scheme": scheme_name, "disable": 0},
			fields=["name", "title", "priority", "valid_from", "valid_upto"],
		)

		return data

	# Check if it's a standalone Pricing Rule
	elif frappe.db.exists("Pricing Rule", scheme_name):
		pr = frappe.get_doc("Pricing Rule", scheme_name)
		data = pr.as_dict()
		data["source"] = "Pricing Rule"

		# Transform pricing rule to match promotional scheme structure for frontend
		# Map pricing rule fields to promotional scheme fields
		data["items_count"] = len(pr.items or []) + len(pr.item_groups or []) + len(pr.brands or [])

		# Create a synthetic price discount slab from pricing rule fields
		if pr.rate_or_discount in ["Discount Percentage", "Discount Amount"]:
			data["price_discount_slabs"] = [
				{
					"min_qty": pr.min_qty or 0,
					"max_qty": pr.max_qty or 0,
					"min_amount": pr.min_amt or 0,
					"max_amount": pr.max_amt or 0,
					"discount_percentage": pr.discount_percentage
					if pr.rate_or_discount == "Discount Percentage"
					else 0,
					"discount_amount": pr.discount_amount if pr.rate_or_discount == "Discount Amount" else 0,
					"rate_or_discount": pr.rate_or_discount,
				}
			]
		else:
			data["price_discount_slabs"] = []

		data["product_discount_slabs"] = []

		return data

	else:
		frappe.throw(_("Promotion or Pricing Rule {0} not found").format(scheme_name))


@frappe.whitelist()
def create_promotion(data):
	"""
	Create a promotional scheme.

	Simplified input format:
	{
		"name": "Summer Sale 2025",
		"company": "Company Name",
		"apply_on": "Item Group",  # Item Code, Item Group, Brand, Transaction
		"items": [{"item_code": "ITEM-001"}] or [{"item_group": "Electronics"}] or [{"brand": "Apple"}],
		"discount_type": "percentage",  # percentage, amount, or free_item
		"discount_value": 10,  # percentage value or amount
		"free_item": "ITEM-FREE",  # if discount_type is free_item
		"free_qty": 1,  # if discount_type is free_item
		"min_qty": 5,
		"min_amt": 1000,
		"valid_from": "2025-01-01",
		"valid_upto": "2025-12-31",
		"applicable_for": "Customer Group",  # optional
		"customer_group": "Retail"  # if applicable_for is set
	}
	"""
	ensure_desk_user()
	check_promotion_permissions("write")

	import json

	if isinstance(data, str):
		data = json.loads(data)

	# Validate required fields
	if not data.get("name"):
		frappe.throw(_("Promotion name is required"))
	if not data.get("company"):
		frappe.throw(_("Company is required"))
	if not data.get("apply_on"):
		frappe.throw(_("Apply On is required"))

	try:
		# Create promotional scheme
		scheme = frappe.new_doc("Promotional Scheme")
		scheme.update(
			{
				"name": data.get("name"),
				"company": data.get("company"),
				"apply_on": data.get("apply_on"),
				"selling": 1,  # Always enable selling for POS
				"buying": 0,
				"valid_from": data.get("valid_from") or nowdate(),
				"valid_upto": data.get("valid_upto"),
				"mixed_conditions": cint(data.get("mixed_conditions", 0)),
				"is_cumulative": cint(data.get("is_cumulative", 0)),
			}
		)

		# Set applicable for
		if data.get("applicable_for"):
			scheme.applicable_for = data["applicable_for"]
			applicable_key = frappe.scrub(data["applicable_for"])
			if data.get(applicable_key):
				# Handle both single value and list
				values = (
					data[applicable_key] if isinstance(data[applicable_key], list) else [data[applicable_key]]
				)
				for value in values:
					scheme.append(applicable_key, {applicable_key: value})

		# Add items/groups/brands based on apply_on
		items_data = data.get("items", [])

		if data["apply_on"] == "Item Code" and items_data:
			for item in items_data:
				scheme.append("items", {"item_code": item.get("item_code"), "uom": item.get("uom")})
		elif data["apply_on"] == "Item Group" and items_data:
			for item in items_data:
				scheme.append("item_groups", {"item_group": item.get("item_group"), "uom": item.get("uom")})
		elif data["apply_on"] == "Brand" and items_data:
			for item in items_data:
				scheme.append("brands", {"brand": item.get("brand"), "uom": item.get("uom")})

		# Add discount slab
		discount_type = data.get("discount_type", "percentage")

		if discount_type in ["percentage", "amount"]:
			# Price discount
			slab = scheme.append("price_discount_slabs", {})
			slab.rule_description = data.get("rule_description") or _("Discount Rule")
			slab.min_qty = flt(data.get("min_qty", 0))
			slab.max_qty = flt(data.get("max_qty", 0))
			slab.min_amount = flt(data.get("min_amt", 0))
			slab.max_amount = flt(data.get("max_amt", 0))

			if discount_type == "percentage":
				slab.rate_or_discount = "Discount Percentage"
				slab.discount_percentage = flt(data.get("discount_value", 0))
			else:
				slab.rate_or_discount = "Discount Amount"
				slab.discount_amount = flt(data.get("discount_value", 0))

			if data.get("priority"):
				slab.priority = cstr(data["priority"])

		elif discount_type == "free_item":
			# Product discount
			slab = scheme.append("product_discount_slabs", {})
			slab.rule_description = data.get("rule_description") or _("Free Item Rule")
			slab.min_qty = flt(data.get("min_qty", 0))
			slab.max_qty = flt(data.get("max_qty", 0))
			slab.min_amount = flt(data.get("min_amt", 0))
			slab.max_amount = flt(data.get("max_amt", 0))
			slab.free_item = data.get("free_item")
			slab.free_qty = flt(data.get("free_qty", 1))
			slab.free_item_uom = data.get("free_item_uom")
			slab.same_item = cint(data.get("same_item", 0))

			if data.get("priority"):
				slab.priority = cstr(data["priority"])

		# Save the scheme (this will auto-generate pricing rules)
		scheme.insert()

		return {
			"success": True,
			"message": _("Promotion {0} created successfully").format(scheme.name),
			"scheme_name": scheme.name,
		}

	except Exception as e:
		frappe.db.rollback()
		frappe.log_error(title=_("Promotion Creation Failed"), message=frappe.get_traceback())
		frappe.throw(_("Failed to create promotion: {0}").format(str(e)))


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def update_promotion(scheme_name: str | None, data):
	"""
	Update an existing promotional scheme.
	Supports updating validity dates, discount values, and slab conditions.
	"""
	ensure_desk_user()
	check_promotion_permissions("write")

	import json

	if isinstance(data, str):
		data = json.loads(data)

	if not frappe.db.exists("Promotional Scheme", scheme_name):
		frappe.throw(_("Promotional Scheme {0} not found").format(scheme_name))

	try:
		scheme = frappe.get_doc("Promotional Scheme", scheme_name)

		# Update basic fields
		if "valid_from" in data:
			scheme.valid_from = data["valid_from"]
		if "valid_upto" in data:
			scheme.valid_upto = data["valid_upto"]
		if "disable" in data:
			scheme.disable = cint(data["disable"])

		# Update discount values in slabs
		if (
			"discount_value" in data
			or "min_qty" in data
			or "max_qty" in data
			or "min_amt" in data
			or "max_amt" in data
		):
			# Update price discount slabs
			if scheme.price_discount_slabs and len(scheme.price_discount_slabs) > 0:
				slab = scheme.price_discount_slabs[0]
				if "min_qty" in data:
					slab.min_qty = flt(data["min_qty"])
				if "max_qty" in data:
					slab.max_qty = flt(data["max_qty"])
				if "min_amt" in data:
					slab.min_amount = flt(data["min_amt"])
				if "max_amt" in data:
					slab.max_amount = flt(data["max_amt"])
				if "discount_value" in data:
					if slab.rate_or_discount == "Discount Percentage":
						slab.discount_percentage = flt(data["discount_value"])
					elif slab.rate_or_discount == "Discount Amount":
						slab.discount_amount = flt(data["discount_value"])

		# Update free item slabs
		if (
			"free_item" in data
			or "free_qty" in data
			or "min_qty" in data
			or "max_qty" in data
			or "min_amt" in data
			or "max_amt" in data
		):
			if scheme.product_discount_slabs and len(scheme.product_discount_slabs) > 0:
				slab = scheme.product_discount_slabs[0]
				if "free_item" in data:
					slab.free_item = data["free_item"]
				if "free_qty" in data:
					slab.free_qty = flt(data["free_qty"])
				if "min_qty" in data:
					slab.min_qty = flt(data["min_qty"])
				if "max_qty" in data:
					slab.max_qty = flt(data["max_qty"])
				if "min_amt" in data:
					slab.min_amount = flt(data["min_amt"])
				if "max_amt" in data:
					slab.max_amount = flt(data["max_amt"])

		# Save
		scheme.save()

		return {"success": True, "message": _("Promotion {0} updated successfully").format(scheme_name)}

	except Exception as e:
		frappe.db.rollback()
		frappe.log_error(title=_("Promotion Update Failed"), message=frappe.get_traceback())
		frappe.throw(_("Failed to update promotion: {0}").format(str(e)))


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def toggle_promotion(scheme_name: str | None, disable=None):
	"""Enable or disable a promotional scheme."""
	ensure_desk_user()
	check_promotion_permissions("write")

	if not frappe.db.exists("Promotional Scheme", scheme_name):
		frappe.throw(_("Promotional Scheme {0} not found").format(scheme_name))

	try:
		scheme = frappe.get_doc("Promotional Scheme", scheme_name)

		if disable is not None:
			scheme.disable = cint(disable)
		else:
			scheme.disable = 0 if scheme.disable else 1

		scheme.save()

		status = "disabled" if scheme.disable else "enabled"
		return {
			"success": True,
			"message": _("Promotion {0} {1}").format(scheme_name, status),
			"disabled": scheme.disable,
		}

	except Exception as e:
		frappe.db.rollback()
		frappe.log_error(title=_("Promotion Toggle Failed"), message=frappe.get_traceback())
		frappe.throw(_("Failed to toggle promotion: {0}").format(str(e)))


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def delete_promotion(scheme_name: str | None):
	"""Delete a promotional scheme and its pricing rules."""
	ensure_desk_user()
	check_promotion_permissions("delete")

	if not frappe.db.exists("Promotional Scheme", scheme_name):
		frappe.throw(_("Promotional Scheme {0} not found").format(scheme_name))

	try:
		# This will automatically delete associated pricing rules via on_trash
		frappe.delete_doc("Promotional Scheme", scheme_name)

		return {"success": True, "message": _("Promotion {0} deleted successfully").format(scheme_name)}

	except Exception as e:
		frappe.db.rollback()
		frappe.log_error(title=_("Promotion Deletion Failed"), message=frappe.get_traceback())
		frappe.throw(_("Failed to delete promotion: {0}").format(str(e)))


# //// Neoffice — the three catalogue helpers of the promotion screen follow the module's rule, from a desk
# //// account: they served the whole catalogue to any signed-in account, a portal customer's included
# //// (maintenance#2296).
def _require_promotion_reader():
	from pos_next.api.cash_entry import require_system_user

	require_system_user()
	check_promotion_permissions("read")


@frappe.whitelist()
def get_item_groups(company=None):
	"""Get all item groups."""
	ensure_desk_user()
	# //// Neoffice — see _require_promotion_reader
	_require_promotion_reader()
	# Item Group is a global doctype, not company-specific
	# Return all item groups (both parent groups and leaf nodes)
	return frappe.get_all("Item Group", fields=["name", "parent_item_group", "is_group"], order_by="name")


@frappe.whitelist()
def get_brands():
	"""Get all brands."""
	ensure_desk_user()
	# //// Neoffice — see _require_promotion_reader
	_require_promotion_reader()
	return frappe.get_all("Brand", fields=["name"], order_by="name")


# //// Neoffice — added (no upstream equivalent; neoffice-maintenance#3186). The coupon form lists the campaigns a coupon can belong to. The screen read the doctype
# //// itself (`frappe.client.get_list` on Campaign, filtered on a `disabled` field that Campaign does not have), which answered 417 to everybody and, for a cashier who
# //// holds no right on Campaign, 403 at best. Like the item groups and the brands next to it, the campaigns are a catalogue of the promotion screen: read by the till after
# //// the module's own rule, the names only, and no right is given to the role.
@frappe.whitelist()
def get_campaigns():
	"""Get the names of the campaigns a coupon can be tied to."""
	_require_promotion_reader()
	return frappe.get_all("Campaign", fields=["name"], order_by="name", limit_page_length=999)


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def search_items(search_term, pos_profile: str | None = None, limit=20):
	"""Search for items."""
	ensure_desk_user()
	# //// Neoffice — see _require_promotion_reader
	_require_promotion_reader()
	if pos_profile:
		ensure_pos_user(pos_profile)
	# Rate limiting: Track API calls per user
	cache_key = f"search_items_rate_limit:{frappe.session.user}"
	call_count_raw = frappe.cache().get(cache_key)
	call_count = int(call_count_raw) if call_count_raw else 0

	if call_count > 50:  # Max 50 searches per minute
		frappe.throw(_("Too many search requests. Please wait a moment."))

	frappe.cache().setex(cache_key, 60, call_count + 1)

	# Sanitize search term to prevent SQL injection
	if not search_term or not isinstance(search_term, str):
		return []

	# Remove any special SQL characters and limit length
	search_term = re.sub(r"[^\w\s-]", "", search_term)[:100]

	if len(search_term) < 2:
		return []

	# //// Neoffice — an underscore is a character: left as it was, `__` matched every code of two characters
	# //// or more (maintenance#2296; the search escapes it itself since 25.12.2026).
	filters = [["disabled", "=", 0]]

	if pos_profile:
		profile = frappe.get_doc("POS Profile", pos_profile)
		if profile.item_groups:
			item_groups = [d.item_group for d in profile.item_groups]
			# //// Neoffice — the filters are a list for article_search (upstream: a dict)
			filters.append(["item_group", "in", item_groups])

	# Limit results
	# //// Neoffice — `or 20` on the number: the text "0" passed the test and asked for every row
	# //// (maintenance#2296).
	limit = min(cint(limit) or 20, 50)  # Max 50 results

	# //// Neoffice — upstream: the letters as typed, the first by name. In every way the word is written, the best first (« roe » and « rosti » find « Rœsti »), asked on
	# //// 18.12.2026 and 25.12.2026
	fields = ["item_code", "item_name", "item_group", "brand", "stock_uom"]
	return article_search.best(search_term, ("item_name", "name"), fields, filters, limit, read=frappe.get_all)


# ==================== COUPON MANAGEMENT ====================
# //// complete Phase 8 cleanup - remove POS Coupon dependency — 5091779
# Uses ERPNext Coupon Code directly for native integration


# //// Neoffice — ▼▼▼ the whole coupon-management section that follows (get_coupons,
# //// get_coupon_details, create_coupon, update_coupon, toggle_coupon_status, delete_coupon)
# //// was rewritten against ERPNext's native Coupon Code + Pricing Rule. Upstream kept coupons
# //// in its own `POS Coupon` doctype, invisible to the ERP: the same promotion had to be
# //// maintained twice and nothing the till consumed ever showed up in accounting. Each
# //// function now reads and writes Coupon Code joined to its Pricing Rule — which is also
# //// where `company` and the enabled/disabled state live, hence the SQL joins and the
# //// pr.disable toggling — and customer_name is looked up because Coupon Code has no such
# //// field. Upstream's "a Gift Card needs a customer" check went with it: our gift cards are
# //// bearer cards created as Promotional coupons (see api/gift_cards.py).
# //// One marker for the section; all its hunks share this single cause
# //// (5091779d 2026-01-13 "refactor: complete Phase 8 cleanup - remove POS Coupon
# //// dependency"; 56c00619 and 3be1f124, 2026-01-14).
@frappe.whitelist()
def get_coupons(company=None, include_disabled=False, coupon_type=None):
	"""Get all coupons for the company with enhanced filtering.

	Uses ERPNext Coupon Code doctype directly for native integration.
	"""
	ensure_desk_user()
	check_promotion_permissions("read")
	# //// Implement referral code management with validation and coupon generat… — f02a815
	# //// Neoffice — the user's companies only (companies_kept_to, maintenance#2296)
	require_company(company)
	kept_to = companies_kept_to()

	# //// Neoffice — the list is read by the SQL below (Coupon Code joined to its Pricing Rule), not by upstream's filters dict
	today = getdate(nowdate())

	# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
	# Query ERPNext Coupon Code with Pricing Rule join for company filter
	coupons = frappe.db.sql(
		"""
		SELECT
			cc.name,
			cc.coupon_name,
			cc.coupon_code,
			cc.coupon_type,
			cc.customer,
			cc.valid_from,
			cc.valid_upto,
			cc.maximum_use,
			cc.used,
			cc.pos_next_gift_card,
			cc.gift_card_amount,
			pr.company,
			pr.disable as disabled
		FROM `tabCoupon Code` cc
		LEFT JOIN `tabPricing Rule` pr ON cc.pricing_rule = pr.name
		WHERE
			(pr.company = %(company)s OR pr.company IS NULL OR %(company)s IS NULL)
			AND (%(include_disabled)s = 1 OR pr.disable = 0 OR pr.disable IS NULL)
			AND (%(coupon_type)s IS NULL OR cc.coupon_type = %(coupon_type)s)
			-- //// Neoffice — the companies of the user only (companies_kept_to, maintenance#2296)
			AND (%(kept_to_none)s = 1 OR pr.company IS NULL OR pr.company IN %(kept_to)s)
		ORDER BY cc.modified DESC
	""",
		{
			"company": company,
			"include_disabled": 1 if include_disabled else 0,
			"coupon_type": coupon_type,
			# //// Neoffice — see companies_kept_to
			"kept_to_none": 0 if kept_to else 1,
			"kept_to": tuple(kept_to or [""]),
		},
		as_dict=True,
	)

	# //// Neoffice — the cards are the managers' (reads_gift_cards)
	if not reads_gift_cards():
		from pos_next.api.gift_cards import is_gift_card

		# //// Neoffice — the SQL above replaces the filters, the field list and the get_all that stood here
		coupons = [coupon for coupon in coupons if not is_gift_card(coupon)]

	# Enrich with status and customer name
	for coupon in coupons:
		# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
		# Get customer name
		if coupon.customer:
			coupon["customer_name"] = frappe.db.get_value("Customer", coupon.customer, "customer_name")
		else:
			coupon["customer_name"] = None

		# Set disabled default
		coupon["disabled"] = coupon.get("disabled") or 0

		# Calculate status - disabled takes precedence
		if coupon.get("disabled"):
			coupon["status"] = "Disabled"
		elif coupon.valid_from and getdate(coupon.valid_from) > today:
			coupon["status"] = "Not Started"
		elif coupon.valid_upto and getdate(coupon.valid_upto) < today:
			coupon["status"] = "Expired"
		elif coupon.maximum_use and coupon.used >= coupon.maximum_use:
			coupon["status"] = "Exhausted"
		else:
			coupon["status"] = "Active"

		# Add usage percentage
		if coupon.maximum_use:
			coupon["usage_percent"] = (coupon.used / coupon.maximum_use) * 100
		else:
			coupon["usage_percent"] = 0

	return coupons


# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_coupon_details(coupon_name: str | None):
	"""Get detailed information about a specific coupon.

	Uses ERPNext Coupon Code doctype directly.
	"""
	ensure_desk_user()
	check_promotion_permissions("read")

	# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
	if not frappe.db.exists("Coupon Code", coupon_name):
		frappe.throw(_("Coupon {0} not found").format(coupon_name))

	# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
	coupon = frappe.get_doc("Coupon Code", coupon_name)
	# //// Neoffice — the cards are the managers' (reads_gift_cards)
	from pos_next.api.gift_cards import is_gift_card

	if is_gift_card(coupon) and not reads_gift_cards():
		frappe.throw(_("You don't have permission to view promotions"), frappe.PermissionError)
	# //// Neoffice — the user's companies only (companies_kept_to, maintenance#2296)
	if coupon.pricing_rule:
		require_company(frappe.db.get_value("Pricing Rule", coupon.pricing_rule, "company"))
	data = coupon.as_dict()

	# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
	# Add company from linked Pricing Rule
	if coupon.pricing_rule:
		data["company"] = frappe.db.get_value("Pricing Rule", coupon.pricing_rule, "company")

	# Add customer name
	if coupon.customer:
		data["customer_name"] = frappe.db.get_value("Customer", coupon.customer, "customer_name")

	# Add discount info from Pricing Rule
	if coupon.pricing_rule:
		pr = frappe.db.get_value(
			"Pricing Rule",
			coupon.pricing_rule,
			# //// Neoffice — apply_discount_on: the coupon's own base (maintenance#4038)
			["rate_or_discount", "discount_percentage", "discount_amount", "min_amt", "max_amt", "apply_discount_on"],
			as_dict=True,
		)
		if pr:
			data["discount_type"] = "Percentage" if pr.rate_or_discount == "Discount Percentage" else "Amount"
			data["discount_percentage"] = pr.discount_percentage or 0
			data["discount_amount"] = pr.discount_amount or 0
			data["min_amount"] = pr.min_amt or 0
			data["max_amount"] = pr.max_amt or 0
			data["apply_on"] = pr.apply_discount_on or "Grand Total"  # //// Neoffice — was always « Grand Total » (#4038)

	return data


# //// Neoffice — what the manager reads when a coupon is refused before it is stored: the code taken, and the two limits that
# //// ERPNext keeps in one pair of fields (min_amt / max_amt) and refuses with its own field labels (maintenance#4040).
def _refuse_a_coupon_that_cannot_be_stored(coupon_code, min_amount, max_amount):
	if coupon_code and frappe.db.exists("Coupon Code", {"coupon_code": coupon_code}):
		frappe.throw(_("A coupon with the code {0} already exists").format(coupon_code))
	if flt(min_amount) and flt(max_amount) and flt(min_amount) > flt(max_amount):
		frappe.throw(
			_("The maximum discount ({0}) cannot be lower than the minimum purchase ({1})").format(
				flt(max_amount), flt(min_amount)
			)
		)


@frappe.whitelist()
def create_coupon(data):
	# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
	"""
	Create a new coupon using ERPNext Coupon Code + Pricing Rule.

	Input format:
	{
		"coupon_name": "Summer Sale Coupon",
		"coupon_type": "Promotional",  # Promotional or Gift Card
		"coupon_code": "SAVE20",  # Optional, auto-generated if not provided
		"discount_type": "Percentage",  # Percentage or Amount
		"discount_percentage": 20,  # Required if discount_type is Percentage
		"discount_amount": 100,  # Required if discount_type is Amount
		"min_amount": 500,  # Optional - Minimum cart amount
		"max_amount": 200,  # Optional - Maximum discount cap
		"apply_on": "Grand Total",  # Grand Total or Net Total
		"company": "Company Name",
		"customer": "CUST-001",  # Optional for Gift Card
		"valid_from": "2025-01-01",
		"valid_upto": "2025-12-31",
		"maximum_use": 100,  # Optional
		"one_use": 0,  # 0 or 1
		"campaign": "Campaign Name"  # Optional
	}
	"""
	ensure_desk_user()
	check_promotion_permissions("write")
	# //// Neoffice — both documents (check_coupon_permissions)
	check_coupon_permissions("create")

	import json

	if isinstance(data, str):
		data = json.loads(data)

	# Validate required fields
	if not data.get("coupon_name"):
		frappe.throw(_("Coupon name is required"))
	if not data.get("coupon_type"):
		frappe.throw(_("Coupon type is required"))
	if not data.get("discount_type"):
		frappe.throw(_("Discount type is required"))
	if not data.get("company"):
		frappe.throw(_("Company is required"))

	# Validate discount configuration
	if data.get("discount_type") == "Percentage":
		if not data.get("discount_percentage"):
			frappe.throw(_("Discount percentage is required when discount type is Percentage"))
		if flt(data.get("discount_percentage")) <= 0 or flt(data.get("discount_percentage")) > 100:
			frappe.throw(_("Discount percentage must be between 0 and 100"))
	elif data.get("discount_type") == "Amount":
		if not data.get("discount_amount"):
			frappe.throw(_("Discount amount is required when discount type is Amount"))
		if flt(data.get("discount_amount")) <= 0:
			frappe.throw(_("Discount amount must be greater than 0"))

	# //// Neoffice — said in clear words before anything is stored (maintenance#4040)
	_refuse_a_coupon_that_cannot_be_stored(data.get("coupon_code"), data.get("min_amount"), data.get("max_amount"))
	# //// Neoffice — upstream's "Gift Card needs a customer" check stood here; see that block header.
	try:
		# Generate coupon code if not provided
		coupon_code = data.get("coupon_code")
		if not coupon_code:
			import random
			import string

			coupon_code = "".join(random.choices(string.ascii_uppercase + string.digits, k=8))

		# Create Pricing Rule first
		pricing_rule = frappe.get_doc(
			{
				# //// Neoffice — refactor: complete Phase 8 cleanup - remove POS Coupon dependency (5091779d, 2026-02-18).
				"doctype": "Pricing Rule",
				"title": f"Coupon - {coupon_code}",
				"apply_on": "Transaction",
				"price_or_product_discount": "Price",
				# //// Neoffice — the base chosen in the till's coupon form was dropped (maintenance#4038)
				"apply_discount_on": data.get("apply_on") or "Grand Total",
				"rate_or_discount": "Discount Percentage"
				if data.get("discount_type") == "Percentage"
				else "Discount Amount",
				# //// Neoffice — 0, not None: these keys feed an ERPNext Pricing Rule in our Coupon Code
				# //// rewrite (see this section's block header, 5091779d).
				"discount_percentage": flt(data.get("discount_percentage"))
				if data.get("discount_type") == "Percentage"
				else 0,
				"discount_amount": flt(data.get("discount_amount"))
				if data.get("discount_type") == "Amount"
				# //// Neoffice — refactor: complete Phase 8 cleanup - remove POS Coupon dependency (5091779d, 2026-02-18).
				else 0,
				"min_amt": flt(data.get("min_amount")) if data.get("min_amount") else 0,
				"max_amt": flt(data.get("max_amount")) if data.get("max_amount") else 0,
				"selling": 1,
				"buying": 0,
				"company": data.get("company"),
				# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
				"coupon_code_based": 1,
				"valid_from": data.get("valid_from") or nowdate(),
				"valid_upto": data.get("valid_upto"),
				# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
				"priority": 1,
				"disable": 0,
			}
		)
		# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
		pricing_rule.insert(ignore_permissions=True)

		# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
		# Create Coupon Code
		coupon = frappe.get_doc(
			{
				"doctype": "Coupon Code",
				"coupon_name": data.get("coupon_name"),
				"coupon_code": coupon_code,
				"coupon_type": data.get("coupon_type"),
				"pricing_rule": pricing_rule.name,
				"valid_from": data.get("valid_from") or nowdate(),
				"valid_upto": data.get("valid_upto"),
				"maximum_use": cint(data.get("maximum_use", 0)) or 0,
				"used": 0,
				"customer": data.get("customer"),
				# Gift card custom fields
				"pos_next_gift_card": 1 if data.get("coupon_type") == "Gift Card" else 0,
				"gift_card_amount": flt(data.get("discount_amount"))
				if data.get("coupon_type") == "Gift Card"
				else 0,
				"original_gift_card_amount": flt(data.get("discount_amount"))
				if data.get("coupon_type") == "Gift Card"
				else 0,
			}
		)
		coupon.insert(ignore_permissions=True)

		return {
			"success": True,
			"message": _("Coupon {0} created successfully").format(coupon.coupon_code),
			# //// add customer field and use unique hash for coupon names — 56c0061
			"name": coupon.name,
			"coupon_code": coupon.coupon_code,
		}

	except Exception as e:
		frappe.db.rollback()
		# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
		frappe.log_error("Coupon Creation Failed", frappe.get_traceback())
		frappe.throw(_("Failed to create coupon: {0}").format(str(e)))


@frappe.whitelist()
# //// update_coupon signature and pricing rule is_cumulative — 3be1f12 + 5091779
# //// Neoffice — coupon_name too: the till's form sends the name beside `data`, and every « Update » was refused with
# //// « Coupon name is required » (maintenance#4040).
def update_coupon(data, coupon_name: str | None = None):
	"""
	Update an existing coupon (ERPNext Coupon Code + Pricing Rule).
	Can update validity dates, usage limits, disabled status, and discount configuration.

	Args:
		data: JSON string or dict containing 'name' and fields to update
	"""
	ensure_desk_user()
	check_promotion_permissions("write")
	# //// Neoffice — both documents (check_coupon_permissions)
	check_coupon_permissions("write")

	import json

	if isinstance(data, str):
		data = json.loads(data)

	# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
	coupon_name = data.get("name") or coupon_name  # //// Neoffice — see the signature (maintenance#4040)
	# //// Neoffice — a coupon is named by a text (maintenance#2296).
	if not isinstance(coupon_name, str):
		frappe.throw(_("Coupon name is required"))
	if not coupon_name:
		frappe.throw(_("Coupon name is required"))

	if not frappe.db.exists("Coupon Code", coupon_name):
		frappe.throw(_("Coupon {0} not found").format(coupon_name))

	# //// Neoffice — the limits as they will be stored: the ones sent, else the ones the rule has (maintenance#4040)
	rule = frappe.db.get_value(
		"Pricing Rule", frappe.db.get_value("Coupon Code", coupon_name, "pricing_rule"), ["min_amt", "max_amt"]
	) or (0, 0)
	_refuse_a_coupon_that_cannot_be_stored(
		None,
		data["min_amount"] if "min_amount" in data else rule[0],
		data["max_amount"] if "max_amount" in data else rule[1],
	)

	try:
		# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
		coupon = frappe.get_doc("Coupon Code", coupon_name)

		# Update Coupon Code fields
		if "valid_from" in data:
			coupon.valid_from = data["valid_from"]
		if "valid_upto" in data:
			coupon.valid_upto = data["valid_upto"]
		if "maximum_use" in data:
			# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
			coupon.maximum_use = cint(data["maximum_use"]) or 0

		coupon.save(ignore_permissions=True)

		# //// Neoffice — refactor: complete Phase 8 cleanup - remove POS Coupon dependency (5091779d, 2026-02-18).
		# Update linked Pricing Rule for discount fields
		if coupon.pricing_rule:
			pr = frappe.get_doc("Pricing Rule", coupon.pricing_rule)

			if "discount_type" in data:
				pr.rate_or_discount = (
					"Discount Percentage" if data["discount_type"] == "Percentage" else "Discount Amount"
				)
			if "discount_percentage" in data:
				pr.discount_percentage = (
					flt(data["discount_percentage"]) if data["discount_percentage"] else 0
				)
			if "discount_amount" in data:
				pr.discount_amount = flt(data["discount_amount"]) if data["discount_amount"] else 0
			if data.get("apply_on"):  # //// Neoffice — the base chosen in the form (maintenance#4038)
				pr.apply_discount_on = data["apply_on"]
			if "min_amount" in data:
				pr.min_amt = flt(data["min_amount"]) if data["min_amount"] else 0
			if "max_amount" in data:
				pr.max_amt = flt(data["max_amount"]) if data["max_amount"] else 0
			if "valid_from" in data:
				pr.valid_from = data["valid_from"]
			if "valid_upto" in data:
				pr.valid_upto = data["valid_upto"]

			pr.save(ignore_permissions=True)

		return {"success": True, "message": _("Coupon {0} updated successfully").format(coupon.coupon_code)}

	except Exception as e:
		frappe.db.rollback()
		# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
		frappe.log_error("Coupon Update Failed", frappe.get_traceback())
		frappe.throw(_("Failed to update coupon: {0}").format(str(e)))


# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def toggle_coupon(coupon_name: str | None, disabled=None):
	"""Enable or disable a coupon by toggling its linked Pricing Rule."""
	ensure_desk_user()
	check_promotion_permissions("write")
	# //// Neoffice — both documents (check_coupon_permissions)
	check_coupon_permissions("write")

	# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
	if not frappe.db.exists("Coupon Code", coupon_name):
		frappe.throw(_("Coupon {0} not found").format(coupon_name))

	try:
		# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
		coupon = frappe.get_doc("Coupon Code", coupon_name)

		if not coupon.pricing_rule:
			frappe.throw(_("Coupon {0} has no linked Pricing Rule").format(coupon_name))

		# Toggle the Pricing Rule disable status
		pr = frappe.get_doc("Pricing Rule", coupon.pricing_rule)

		if disabled is not None:
			# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
			pr.disable = cint(disabled)
		else:
			# Toggle current state
			# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
			pr.disable = 0 if pr.disable else 1

		# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
		pr.save(ignore_permissions=True)

		# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
		status = "disabled" if pr.disable else "enabled"
		return {
			"success": True,
			"message": _("Coupon {0} {1}").format(coupon.coupon_code, status),
			# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
			"disabled": pr.disable,
		}

	except Exception as e:
		frappe.db.rollback()
		# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
		frappe.log_error("Coupon Toggle Failed", frappe.get_traceback())
		frappe.throw(_("Failed to toggle coupon: {0}").format(str(e)))


# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def delete_coupon(coupon_name: str | None):
	"""Delete a coupon (ERPNext Coupon Code and its linked Pricing Rule)."""
	ensure_desk_user()
	check_promotion_permissions("delete")
	# //// Neoffice — both documents (check_coupon_permissions)
	check_coupon_permissions("delete")

	# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
	if not frappe.db.exists("Coupon Code", coupon_name):
		frappe.throw(_("Coupon {0} not found").format(coupon_name))

	try:
		# Check if coupon has been used
		# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
		coupon = frappe.get_doc("Coupon Code", coupon_name)
		if coupon.used > 0:
			frappe.throw(
				_("Cannot delete coupon {0} as it has been used {1} times").format(
					coupon.coupon_code, coupon.used
				)
			)

		# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
		# Store pricing rule name before deletion
		pricing_rule_name = coupon.pricing_rule

		# Delete Coupon Code first
		frappe.delete_doc("Coupon Code", coupon_name, ignore_permissions=True)

		# Delete linked Pricing Rule
		if pricing_rule_name and frappe.db.exists("Pricing Rule", pricing_rule_name):
			frappe.delete_doc("Pricing Rule", pricing_rule_name, ignore_permissions=True)

		return {"success": True, "message": _("Coupon deleted successfully")}

	except Exception as e:
		frappe.db.rollback()
		# //// Neoffice — POS Coupon → ERPNext Coupon Code; see this section's block header (5091779d).
		frappe.log_error("Coupon Deletion Failed", frappe.get_traceback())
		frappe.throw(_("Failed to delete coupon: {0}").format(str(e)))


# //// Neoffice — ▲▲▲ end of the ERPNext-Coupon-Code coupon-management section.
# =============================================================================
# REFERRAL CODE APIs
# =============================================================================


# //// Neoffice — POST only: a write that commits, and a GET is not checked against CSRF, so a link followed
# //// from another site wrote with the session of whoever opened it. The till posts (frappe-ui's `call` and
# //// `createResource`) (maintenance#2296).
@frappe.whitelist(methods=["POST"])
def apply_referral_code(referral_code, customer):
	"""
	Apply a referral code for a customer - generates coupons for both referrer and referee

	Args:
		referral_code: The referral code to apply
		customer: The customer (referee) using the referral code

	Returns:
		dict with generated coupon information
	"""
	ensure_desk_user()
	if not customer:
		frappe.throw(_("Customer is required"))
	frappe.has_permission("Customer", "write", customer, throw=True)
	# //// Neoffice — applying a referral code creates coupons with permissions off: it asks what the module's other
	# //// promotion writes ask.
	check_promotion_permissions("write")
	from pos_next.pos_next.doctype.referral_code.referral_code import apply_referral_code as apply_code

	try:
		result = apply_code(referral_code, customer)
		return {
			"success": True,
			"message": _("Referral code applied successfully! You've received a welcome coupon."),
			"referrer_coupon": result.get("referrer_coupon"),
			"referee_coupon": result.get("referee_coupon"),
		}
	except frappe.PermissionError:
		raise
	except Exception as e:
		frappe.db.rollback()
		frappe.log_error(title=_("Apply Referral Code Failed"), message=frappe.get_traceback())
		frappe.throw(_("Failed to apply referral code: {0}").format(str(e)))


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_referral_codes(company: str | None = None, include_disabled=False):
	"""Get all referral codes with optional filters."""
	ensure_desk_user()
	check_promotion_permissions("read")
	filters = {}

	if company:
		filters["company"] = company
	# //// Neoffice — the user's companies only (companies_kept_to, maintenance#2296)
	require_company(company)
	kept_to = companies_kept_to()
	if kept_to and not company:
		filters["company"] = ["in", kept_to]

	if not include_disabled:
		filters["disabled"] = 0

	referrals = frappe.get_all(
		"Referral Code",
		filters=filters,
		fields=[
			"name",
			"referral_name",
			"referral_code",
			"customer",
			"customer_name",
			"company",
			"campaign",
			"disabled",
			"referrals_count",
			"referrer_discount_type",
			"referrer_discount_percentage",
			"referrer_discount_amount",
			"referee_discount_type",
			"referee_discount_percentage",
			"referee_discount_amount",
		],
		order_by="creation desc",
	)

	return referrals


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_referral_details(referral_name: str | None):
	"""Get detailed information about a specific referral code."""
	# //// Neoffice — the user's companies only, further down (maintenance#2296)
	ensure_desk_user()
	check_promotion_permissions("read")

	if not frappe.db.exists("Referral Code", referral_name):
		frappe.throw(_("Referral Code {0} not found").format(referral_name))

	referral = frappe.get_doc("Referral Code", referral_name)
	# //// Neoffice — the user's companies only (companies_kept_to, maintenance#2296)
	require_company(referral.get("company"))
	data = referral.as_dict()

	# //// Neoffice — the coupons a referral generates are ERPNext Coupon Code documents now, so the
	# //// field list drops POS Coupon's columns and customer_name / disabled are derived here
	# //// (Coupon Code has neither) — same POS Coupon removal as the section above
	# //// (771595d2, 2026-01-14).
	# //// add comprehensive test suite for ERPNext Coupon Code integration — 771595d
	# Get generated coupons for this referral (now using ERPNext Coupon Code)
	coupons = frappe.get_all(
		"Coupon Code",
		filters={"referral_code": referral_name},
		# //// Neoffice — same ERPNext Coupon Code field list; see the marker above (771595d2).
		fields=[
			"name",
			"coupon_code",
			"coupon_type",
			"customer",
			# //// Neoffice — no "customer_name": Coupon Code has no such field (771595d2).
			"used",
			"valid_from",
			"valid_upto",
			# //// Neoffice — refactor: complete Phase 8 cleanup - remove POS Coupon dependency (5091779d, 2026-02-18).
			"maximum_use",
		],
		order_by="creation desc",
	)

	# //// Neoffice — same ERPNext Coupon Code field list; see the marker above (771595d2).
	# Add customer_name and used status for each coupon
	for coupon in coupons:
		if coupon.customer:
			coupon["customer_name"] = frappe.db.get_value("Customer", coupon.customer, "customer_name")
		else:
			coupon["customer_name"] = None
		# Coupon is disabled/used if used >= maximum_use
		coupon["disabled"] = coupon.used >= (coupon.maximum_use or 99999999)

	data["generated_coupons"] = coupons
	data["total_coupons_generated"] = len(coupons)

	return data
