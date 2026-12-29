# Copyright (c) 2025, POS Next and contributors
# For license information, please see license.txt

"""
Offers API - Fetches and manages promotional offers and pricing rules for POS

This module provides a clean API for retrieving promotional offers from both
Promotional Schemes and standalone Pricing Rules.
"""

from dataclasses import asdict, dataclass
# //// Neoffice — `Dict` and `List` stay imported: our `get_active_coupons` is annotated with them (upstream v3.0.0 dropped the import with its own annotations)
from typing import Dict, List, Optional

import frappe

# //// Neoffice — recognize both gift-card families (POS flag + ERPNext-native coupon_type) so validate_coupon routes them correctly (45b52c86 "fix(gift-cards): a card bought online kept its full balance after being spent")
from pos_next.api.gift_cards import is_gift_card
from frappe import _
from frappe.utils import cint, flt, getdate, nowdate  # //// Neoffice — `cint` added

from pos_next.api.security import ensure_desk_user, ensure_pos_user

# ============================================================================
# Constants
# ============================================================================


class DiscountType:
	"""Discount type constants"""

	PRICE = "Price"
	PRODUCT = "Product"


class ApplyOn:
	"""Apply on constants"""

	ITEM_CODE = "Item Code"
	ITEM_GROUP = "Item Group"
	BRAND = "Brand"
	TRANSACTION = "Transaction"


class OfferSource:
	"""Offer source constants"""

	PROMOTIONAL_SCHEME = "Promotional Scheme"
	PRICING_RULE = "Pricing Rule"


# ============================================================================
# Data Classes
# ============================================================================


@dataclass
class OfferEligibility:
	"""Eligibility criteria for an offer"""

	items: list[str]
	item_groups: list[str]
	brands: list[str]


@dataclass
class Offer:
	"""Structured offer data"""

	name: str
	title: str
	description: str
	apply_on: str
	offer: str
	auto: int
	coupon_based: int
	min_qty: float
	max_qty: float
	min_amt: float
	max_amt: float
	discount_type: str | None
	rate: float
	discount_amount: float
	discount_percentage: float
	valid_from: str | None
	valid_upto: str | None
	source: str
	promotional_scheme: str | None
	promotional_scheme_id: str | None
	eligible_items: list[str]
	eligible_item_groups: list[str]
	eligible_brands: list[str]
	# Free item fields for product discounts
	free_item: str | None = None
	free_qty: float = 0
	free_item_uom: str | None = None
	same_item: int = 0  # 1 if free item should be same as purchased item
	is_recursive: int = 0  # 1 if offer applies recursively (e.g., buy 2 get 1 free for every 2)
	recurse_for: float = 0  # Give free item for every N quantity (used when is_recursive=1)
	apply_recursion_over: float = 0  # Qty for which recursion isn't applicable
	one_time_per_customer: int = 0  # 1 if each customer may redeem this offer only once
	# //// Neoffice — the one customer the rule is for (« always 10 % » on her file, a price agreed with one buyer), None for everybody. Upstream lists every rule without saying whom it is
	# //// for, and the till, which applies the offers itself without the network, gave one customer's discount to each of them (23.12.2026).
	customer: str | None = None
	# //// Neoffice — the groups of customers (the one the rule names and those under it) and the territories it is reserved for, None when it is for everybody; and whether only the
	# //// server can tell that it applies (`_say_whom_it_is_for`). Without the network the till gave a resellers' discount to every passer-by (24.12.2026). Remove if upstream sends them.
	customer_groups: list[str] | None = None
	territories: list[str] | None = None
	only_online: int = 0
	# //// Neoffice — 1 when the articles of the cart are added up to earn the offer; otherwise ERPNext judges each line alone, and the till does the same (stores/posOffers.js,
	# //// `theLineThatCounts`): « 20 % from two pieces » is not earned by one of each article. Upstream does not tell it, and its till adds them up in every case (24.12.2026).
	mixed_conditions: int = 0
	# //// Neoffice — the priority somebody wrote on the rule (0 for none) and what a piece of the article it gives is worth: of two offers of the same rank on an article the stronger counts, never both,
	# //// and the till chooses without the network as the ERP does with it (utils/offerOfTheLine.js, 27.12.2026). Upstream tells neither, and its till takes the first that comes.
	priority: int = 0
	free_item_price: float = 0

	def to_dict(self) -> dict:
		"""Convert to dictionary for API response"""
		return asdict(self)


# ============================================================================
# Database Query Helpers
# ============================================================================


class EligibilityFetcher:
	"""Fetches eligibility criteria for pricing rules/schemes in bulk"""

	@staticmethod
	def fetch_all(parent_names: list[str]) -> dict[str, OfferEligibility]:
		"""
		Fetch all eligibility criteria for given parent names

		Args:
			parent_names: List of pricing rule or scheme names

		Returns:
			Dict mapping parent name to OfferEligibility
		"""
		if not parent_names:
			return {}

		items_map = EligibilityFetcher._fetch_items(parent_names)
		item_groups_map = EligibilityFetcher._fetch_item_groups(parent_names)
		brands_map = EligibilityFetcher._fetch_brands(parent_names)

		# Combine all maps into OfferEligibility objects
		eligibility = {}
		for parent in parent_names:
			eligibility[parent] = OfferEligibility(
				items=items_map.get(parent, []),
				item_groups=item_groups_map.get(parent, []),
				brands=brands_map.get(parent, []),
			)

		return eligibility

	@staticmethod
	def _fetch_items(parent_names: list[str]) -> dict[str, list[str]]:
		"""
		Fetch item codes for given parents, expanding template items to include variants.

		When a pricing rule is created for a template item (has_variants=1), this method
		automatically includes all its variant items in the eligible items list.
		This ensures offers work correctly when variants are added to cart.
		"""
		results = frappe.db.sql(
			"""
			SELECT parent, item_code
			FROM `tabPricing Rule Item Code`
			WHERE parent IN %s
		""",
			[parent_names],
			as_dict=1,
		)

		if not results:
			return {}

		# Collect all unique item codes
		all_item_codes = list({row["item_code"] for row in results})

		# Find which items are templates (have variants)
		template_items = frappe.get_all(
			"Item", filters={"name": ["in", all_item_codes], "has_variants": 1}, pluck="name"
		)

		# Fetch variants for all template items in one query
		variants_map = {}
		if template_items:
			variants = frappe.get_all(
				"Item",
				filters={"variant_of": ["in", template_items], "disabled": 0},
				fields=["name", "variant_of"],
			)
			for variant in variants:
				variants_map.setdefault(variant["variant_of"], []).append(variant["name"])

		# Build items map, expanding templates to include their variants
		items_map = {}
		for row in results:
			parent = row["parent"]
			item_code = row["item_code"]

			items_map.setdefault(parent, []).append(item_code)

			# If this item is a template, also add all its variants
			if item_code in variants_map:
				items_map[parent].extend(variants_map[item_code])

		return items_map

	@staticmethod
	def _fetch_item_groups(parent_names: list[str]) -> dict[str, list[str]]:
		"""Fetch item groups for given parents"""
		results = frappe.db.sql(
			"""
			SELECT parent, item_group
			FROM `tabPricing Rule Item Group`
			WHERE parent IN %s
		""",
			[parent_names],
			as_dict=1,
		)

		# //// Neoffice — with every group under each of them, as ERPNext's engine, its invoice and the shop read a rule on a group (24.12.2026). The till looks for the group of the article by its
		# //// name in this list: « 20 % on Care » was not given at the till to an article of « Care > Hair », with the network as without it. Remove if upstream sends the groups below.
		under = {name: _it_and_those_under_it("Item Group", name) for name in {row["item_group"] for row in results}}
		groups_map = {}
		for row in results:
			# //// Neoffice — see the marker above: groups now include those under each one
			groups = groups_map.setdefault(row["parent"], [])
			groups.extend(name for name in under[row["item_group"]] if name not in groups)
		return groups_map

	@staticmethod
	def _fetch_brands(parent_names: list[str]) -> dict[str, list[str]]:
		"""Fetch brands for given parents"""
		results = frappe.db.sql(
			"""
			SELECT parent, brand
			FROM `tabPricing Rule Brand`
			WHERE parent IN %s
		""",
			[parent_names],
			as_dict=1,
		)

		brands_map = {}
		for row in results:
			brands_map.setdefault(row["parent"], []).append(row["brand"])
		return brands_map


class SlabFetcher:
	"""Fetches discount slabs for promotional schemes"""

	@staticmethod
	def fetch_price_slabs(scheme_names: list[str]) -> dict[str, dict]:
		"""Fetch the price discount slabs of the schemes, by their own name"""
		if not scheme_names:
			return {}

		results = frappe.db.sql(
			# //// Neoffice — `name` is read too: a slab is found by its own name (see the return below)
			"""
			SELECT
				name, parent, min_qty, max_qty, min_amount, max_amount,
				rate_or_discount, rate, discount_amount, discount_percentage,
				apply_multiple_pricing_rules
			FROM `tabPromotional Scheme Price Discount`
			WHERE parent IN %s AND disable = 0
			ORDER BY parent, min_amount ASC, min_qty ASC
		""",
			[scheme_names],
			as_dict=1,
		)

		# //// Neoffice — each slab, for the rule ERPNext made of it (`promotional_scheme_id`). Upstream kept the first slab of a scheme for all its rules: with « 10 % for 2 to 4, 20 % from 5 » the
		# //// till heard twice « 10 % for 2 to 4 », asked for nothing at five pieces and sold them at full price, with the network and without it (24.12.2026). Remove if upstream reads each slab.
		return {slab["name"]: slab for slab in results}

	@staticmethod
	def fetch_product_slabs(scheme_names: list[str]) -> dict[str, dict]:
		"""Fetch the product discount slabs of the schemes, by their own name"""
		if not scheme_names:
			return {}

		results = frappe.db.sql(
			# //// Neoffice — `name` is read too: a slab is found by its own name (see the return below); and `free_item_rate`, for what the
			# //// article given is worth (`_worth_of_a_gift`)
			"""
			SELECT
				name, parent, free_item_rate, min_qty, max_qty, min_amount, max_amount,
				apply_multiple_pricing_rules,
				free_item, free_qty, free_item_uom, same_item, is_recursive,
				recurse_for, apply_recursion_over
			FROM `tabPromotional Scheme Product Discount`
			WHERE parent IN %s AND disable = 0
			ORDER BY parent, min_amount ASC, min_qty ASC
		""",
			[scheme_names],
			as_dict=1,
		)

		# //// Neoffice — each slab, for the rule ERPNext made of it (`promotional_scheme_id`). Upstream kept the first slab of a scheme for all its rules: with « 10 % for 2 to 4, 20 % from 5 » the
		# //// till heard twice « 10 % for 2 to 4 », asked for nothing at five pieces and sold them at full price, with the network and without it (24.12.2026). Remove if upstream reads each slab.
		return {slab["name"]: slab for slab in results}


# ============================================================================
# Offer Builders
# ============================================================================


class OfferBuilder:
	"""Builds Offer objects from pricing rules and schemes"""

	@staticmethod
	def build_from_scheme_rule(rule: dict, slab: dict, eligibility: OfferEligibility) -> Offer:
		"""Build offer from promotional scheme pricing rule"""

		# Determine if auto-apply
		is_auto = 0
		if not rule.get("coupon_code_based"):
			if not slab.get("apply_multiple_pricing_rules"):
				is_auto = 1

		# Extract eligibility based on apply_on
		eligible_items = []
		eligible_item_groups = []
		eligible_brands = []

		if rule["apply_on"] == ApplyOn.ITEM_CODE:
			eligible_items = eligibility.items
		elif rule["apply_on"] == ApplyOn.ITEM_GROUP:
			eligible_item_groups = eligibility.item_groups
		elif rule["apply_on"] == ApplyOn.BRAND:
			eligible_brands = eligibility.brands

		# Determine offer type
		is_price_discount = rule.get("price_or_product_discount") == DiscountType.PRICE

		return Offer(
			name=rule["name"],
			title=rule.get("title") or rule.get("promotional_scheme") or rule["name"],
			description=rule.get("title") or rule.get("promotional_scheme") or "",
			apply_on=rule["apply_on"],
			offer="Item Price" if is_price_discount else "Give Product",
			auto=is_auto,
			coupon_based=1 if rule.get("coupon_code_based") else 0,
			min_qty=flt(slab.get("min_qty", 0)),
			max_qty=flt(slab.get("max_qty", 0)),
			min_amt=flt(slab.get("min_amount", 0)),
			max_amt=flt(slab.get("max_amount", 0)),
			discount_type=slab.get("rate_or_discount") if is_price_discount else None,
			rate=flt(slab.get("rate", 0)) if is_price_discount else 0,
			discount_amount=flt(slab.get("discount_amount", 0)) if is_price_discount else 0,
			discount_percentage=flt(slab.get("discount_percentage", 0)) if is_price_discount else 0,
			valid_from=rule.get("valid_from"),
			valid_upto=rule.get("valid_upto"),
			source=OfferSource.PROMOTIONAL_SCHEME,
			promotional_scheme=rule.get("promotional_scheme"),
			promotional_scheme_id=rule.get("promotional_scheme_id"),
			eligible_items=eligible_items,
			eligible_item_groups=eligible_item_groups,
			eligible_brands=eligible_brands,
			# Free item fields for product discounts
			free_item=slab.get("free_item") if not is_price_discount else None,
			free_qty=flt(slab.get("free_qty", 0)) if not is_price_discount else 0,
			free_item_uom=slab.get("free_item_uom") if not is_price_discount else None,
			same_item=1 if slab.get("same_item") and not is_price_discount else 0,
			is_recursive=1 if slab.get("is_recursive") and not is_price_discount else 0,
			recurse_for=flt(slab.get("recurse_for", 0)) if not is_price_discount else 0,
			apply_recursion_over=flt(slab.get("apply_recursion_over", 0)) if not is_price_discount else 0,
			one_time_per_customer=1 if rule.get("one_time_per_customer") else 0,
		)

	@staticmethod
	def build_from_standalone_rule(rule: dict, eligibility: OfferEligibility) -> Offer:
		"""Build offer from standalone pricing rule"""

		# Standalone rules auto-apply unless coupon-based
		is_auto = 0 if rule.get("coupon_code_based") else 1

		# Extract eligibility based on apply_on
		eligible_items = []
		eligible_item_groups = []
		eligible_brands = []

		if rule["apply_on"] == ApplyOn.ITEM_CODE:
			eligible_items = eligibility.items
		elif rule["apply_on"] == ApplyOn.ITEM_GROUP:
			eligible_item_groups = eligibility.item_groups
		elif rule["apply_on"] == ApplyOn.BRAND:
			eligible_brands = eligibility.brands

		return Offer(
			name=rule["name"],
			title=rule.get("title") or rule["name"],
			description=rule.get("title") or f"Pricing Rule: {rule['name']}",
			apply_on=rule["apply_on"],
			offer="Item Price",
			auto=is_auto,
			coupon_based=1 if rule.get("coupon_code_based") else 0,
			min_qty=flt(rule.get("min_qty", 0)),
			max_qty=flt(rule.get("max_qty", 0)),
			min_amt=flt(rule.get("min_amt", 0)),
			max_amt=flt(rule.get("max_amt", 0)),
			discount_type=rule.get("rate_or_discount"),
			rate=flt(rule.get("rate", 0)),
			discount_amount=flt(rule.get("discount_amount", 0)),
			discount_percentage=flt(rule.get("discount_percentage", 0)),
			valid_from=rule.get("valid_from"),
			valid_upto=rule.get("valid_upto"),
			source=OfferSource.PRICING_RULE,
			promotional_scheme=None,
			promotional_scheme_id=None,
			eligible_items=eligible_items,
			eligible_item_groups=eligible_item_groups,
			eligible_brands=eligible_brands,
			one_time_per_customer=1 if rule.get("one_time_per_customer") else 0,
			# //// Neoffice — `customer` is told by `_say_whom_it_is_for`, for a rule of a scheme as for one of its own
		)


# ============================================================================
# Main API Functions
# ============================================================================


@frappe.whitelist()
def get_offers(pos_profile: str) -> list[dict]:
	"""
	Fetch all auto-applicable offers for the POS profile

	Args:
		pos_profile: POS Profile name

	Returns:
		List of offer dictionaries
	"""
	ensure_pos_user(pos_profile)
	try:
		profile = frappe.get_doc("POS Profile", pos_profile)

		# Respect POS Profile's ignore_pricing_rule setting
		if profile.ignore_pricing_rule:
			return []

		date = nowdate()

		offers = []

		# Get offers from promotional schemes
		scheme_offers = _get_promotional_scheme_offers(profile, date)  # //// Neoffice — the till's profile, for whom a rule is for
		offers.extend(scheme_offers)

		# Get standalone pricing rule offers
		standalone_offers = _get_standalone_pricing_rule_offers(profile, date)  # //// Neoffice — the till's profile, for whom a rule is for
		offers.extend(standalone_offers)

		# //// Neoffice — the shop's own Pricing Rules are priced by the shop (pos_next/shop_discounts.py): listed here, the ERP's engine would apply none of them.
		from pos_next import shop_discounts

		return [offer.to_dict() for offer in shop_discounts.without_the_shops_rules(offers)]

	except Exception as e:
		frappe.log_error(f"Error fetching offers: {e!s}", "Offers API")
		# Not answered as "no offers": the POS clears its offline offer cache on an empty
		# list, and keeps it when the request fails (D-R4-01 review I-2).
		raise


@frappe.whitelist()
def get_customer_one_time_redemptions(customer: str) -> list[str]:
	"""Return the Pricing Rule names a customer has already redeemed once.

	Used by the POS frontend to enforce one-time-per-customer offers OFFLINE:
	the cart caches this list when a customer is selected (while online) so the
	offline offer engine can mirror the server-side gate in ``apply_offers``.
	"""
	ensure_desk_user()
	if not customer or not frappe.db.table_exists("One Time Customer Offer Usage"):
		return []
	frappe.has_permission("Customer", "read", customer, throw=True)

	return frappe.get_all(
		"One Time Customer Offer Usage",
		filters={"customer": customer},
		pluck="pricing_rule",
	)


# //// Neoffice — added function (no upstream equivalent): whom a rule is for, read as ERPNext reads it (pricing_rule/utils.py: `get_other_conditions`, `_get_tree_conditions`), and told to the
# //// till, which applies the offers itself without the network. A group or a territory takes in those under it; the root of the groups is everybody, as ERPNext has it for a sale
# //// whose customer has no group. What the till has no way to tell (a condition, a partner, the warehouse or the price list of another till) it leaves to the server.
def _say_whom_it_is_for(offer: Offer, rule: dict, profile) -> None:
	offer.customer = rule.get("customer") or None
	offer.priority = cint(rule.get("priority"))  # //// Neoffice — see `Offer.priority`
	# //// Neoffice — a cumulative rule counts past purchases too, which the server alone knows: the till asks for it as soon as the whole cart may earn it, as before
	offer.mixed_conditions = int(bool(rule.get("mixed_conditions") or rule.get("is_cumulative")))
	group, territory, warehouse = rule.get("customer_group"), rule.get("territory"), rule.get("warehouse")
	if group and frappe.get_cached_value("Customer Group", group, "parent_customer_group"):
		offer.customer_groups = _it_and_those_under_it("Customer Group", group)
	if territory:
		offer.territories = _it_and_those_under_it("Territory", territory)

	# //// Neoffice — `apply_rule_on_other`: « A bought, B at a reduced price ». The list names A alone, and the till without the network lowered A (maintenance#4038)
	left_to_the_server = (
		"condition", "sales_partner", "campaign", "supplier", "supplier_group", "apply_rule_on_other",
	)  # fmt: skip
	of_the_lines = offer.apply_on != ApplyOn.TRANSACTION  # ERPNext reads these two on a line, never on a whole sale
	price_list = rule.get("for_price_list")
	offer.only_online = int(
		any(rule.get(field) for field in left_to_the_server)
		or bool(of_the_lines and price_list and price_list != profile.selling_price_list)
		or bool(of_the_lines and warehouse and profile.warehouse not in _it_and_those_under_it("Warehouse", warehouse))
	)


# //// Neoffice — added function (no upstream equivalent), for `_say_whom_it_is_for`
def _it_and_those_under_it(doctype: str, name: str) -> list[str]:
	from frappe.utils.nestedset import get_descendants_of

	return [name, *get_descendants_of(doctype, name, ignore_permissions=True)]


def _get_promotional_scheme_offers(profile, date: str) -> list[Offer]:
	"""Fetch offers from promotional schemes"""

	# Fetch pricing rules linked to promotional schemes
	pricing_rules = frappe.db.sql(
		"""
		SELECT
			name, title, apply_on, selling, promotional_scheme,
			promotional_scheme_id, coupon_code_based, one_time_per_customer,
			price_or_product_discount, priority, valid_from, valid_upto,
			# //// Neoffice — whom the rule is for (see `_say_whom_it_is_for`)
			customer, customer_group, territory, warehouse, for_price_list, sales_partner, campaign, supplier, supplier_group, `condition`, apply_rule_on_other,
			# //// Neoffice — what earns it (see `Offer.mixed_conditions`)
			mixed_conditions, is_cumulative
		FROM `tabPricing Rule`
		WHERE
			disable = 0
			AND selling = 1
			AND promotional_scheme IS NOT NULL
			AND company = %(company)s
			AND (valid_from IS NULL OR valid_from <= %(date)s)
			AND (valid_upto IS NULL OR valid_upto >= %(date)s)
		ORDER BY priority DESC, name
	""",
		{"company": profile.company, "date": date},  # //// Neoffice — see `_say_whom_it_is_for`
		as_dict=1,
	)

	if not pricing_rules:
		return []

	# Get unique scheme names
	scheme_names = list({rule["promotional_scheme"] for rule in pricing_rules})

	# Fetch all slabs and eligibility in batch
	price_slabs = SlabFetcher.fetch_price_slabs(scheme_names)
	product_slabs = SlabFetcher.fetch_product_slabs(scheme_names)
	eligibility_map = EligibilityFetcher.fetch_all(scheme_names)

	# Build offers
	offers = []
	for rule in pricing_rules:
		scheme_name = rule["promotional_scheme"]

		# Get appropriate slab
		if rule.get("price_or_product_discount") == DiscountType.PRICE:
			slab = price_slabs.get(rule["promotional_scheme_id"])  # //// Neoffice — its own slab (SlabFetcher)
		else:
			slab = product_slabs.get(rule["promotional_scheme_id"])  # //// Neoffice — its own slab (SlabFetcher)

		if not slab:
			continue

		eligibility = eligibility_map.get(scheme_name, OfferEligibility([], [], []))
		offer = OfferBuilder.build_from_scheme_rule(rule, slab, eligibility)
		_say_whom_it_is_for(offer, rule, profile)  # //// Neoffice
		offer.free_item_price = _worth_of_a_gift(offer, slab, profile)  # //// Neoffice
		offers.append(offer)

	return offers


# //// Neoffice — added function (no upstream equivalent), see `Offer.free_item_price`
def _worth_of_a_gift(offer: Offer, slab: dict, profile) -> float:
	"""What the till's list asks for a piece of the article an offer gives, less what the offer still asks for it; 0 when it gives the article bought, whose price the cart knows."""
	if not offer.free_item or offer.same_item:
		return 0
	from erpnext.stock.get_item_details import get_conversion_factor, get_price_list_rate_for

	stock_uom = frappe.get_cached_value("Item", offer.free_item, "stock_uom")
	uom = offer.free_item_uom or stock_uom
	asked = frappe._dict(
		price_list=profile.selling_price_list,
		uom=uom,
		stock_uom=stock_uom,
		conversion_factor=flt(get_conversion_factor(offer.free_item, uom).get("conversion_factor")) or 1,
		qty=flt(offer.free_qty) or 1,
		transaction_date=nowdate(),
	)
	return max(flt(get_price_list_rate_for(asked, offer.free_item)) - flt(slab.get("free_item_rate")), 0)


# //// Neoffice — `profile` in place of the company alone (see `_say_whom_it_is_for`)
def _get_standalone_pricing_rule_offers(profile, date: str) -> list[Offer]:
	"""Fetch offers from standalone pricing rules"""

	# Fetch standalone pricing rules (not linked to schemes)
	pricing_rules = frappe.db.sql(
		"""
		SELECT
			name, title, apply_on, selling,
			coupon_code_based, one_time_per_customer, price_or_product_discount,
			rate_or_discount, rate, discount_amount, discount_percentage,
			min_qty, max_qty, min_amt, max_amt,
			priority, valid_from, valid_upto,
			# //// Neoffice — whom the rule is for (see `_say_whom_it_is_for`)
			customer, customer_group, territory, warehouse, for_price_list, sales_partner, campaign, supplier, supplier_group, `condition`, apply_rule_on_other,
			# //// Neoffice — what earns it (see `Offer.mixed_conditions`)
			mixed_conditions, is_cumulative
		FROM `tabPricing Rule`
		WHERE
			disable = 0
			AND selling = 1
			AND promotional_scheme IS NULL
			AND company = %(company)s
			AND (valid_from IS NULL OR valid_from <= %(date)s)
			AND (valid_upto IS NULL OR valid_upto >= %(date)s)
			AND price_or_product_discount = %(discount_type)s
		ORDER BY priority DESC, name
	""",
		{"company": profile.company, "date": date, "discount_type": DiscountType.PRICE},  # //// Neoffice — see `_say_whom_it_is_for`
		as_dict=1,
	)

	if not pricing_rules:
		return []

	# Get rule names
	rule_names = [rule["name"] for rule in pricing_rules]

	# Fetch eligibility in batch
	eligibility_map = EligibilityFetcher.fetch_all(rule_names)

	# Build offers
	offers = []
	for rule in pricing_rules:
		eligibility = eligibility_map.get(rule["name"], OfferEligibility([], [], []))
		offer = OfferBuilder.build_from_standalone_rule(rule, eligibility)
		_say_whom_it_is_for(offer, rule, profile)  # //// Neoffice
		offers.append(offer)

	return offers


# ============================================================================
# Coupon Functions
# ============================================================================


# //// Neoffice — gift cards are ERPNext Coupon Code documents flagged with our pos_next_gift_card
# //// Custom Field, not upstream's own POS Coupon doctype which the ERP knew nothing about. They
# //// are bearer cards, so a card with no customer is valid for anyone; balance and validity are
# //// read from the Coupon Code joined to its Pricing Rule (ce505902 2026-01-12 "implement gift
# //// card API, splitting logic"; e34a269a 2026-01-13).
@frappe.whitelist()
# //// use ERPNext Coupon Code instead of POS Coupon — e34a269 + ce50590 (+3 more)
def get_active_coupons(customer: str = None, company: str = None) -> List[Dict]:
	"""
	Get active gift card coupons available for use.

	Returns gift cards (ERPNext Coupon Code with pos_next_gift_card=1) that are:
	- Assigned to the customer (a card with no customer is never listed: the cashier
	  types or scans its code, see validate_coupon)
	- Have remaining balance > 0
	- Are within validity dates
	"""
	ensure_desk_user()
	# //// Neoffice — the active coupon codes, a customer's included, for the till (InvoiceCart,
	# //// useGiftCard): only the till's users may call it
	# //// (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	if customer:
		frappe.has_permission("Customer", "read", customer, throw=True)
	today = getdate(nowdate())

	# //// Neoffice — a gift card with no customer is a bearer instrument: whoever holds its code
	# //// can spend it, so the till never lists them (the list was an enumeration of every
	# //// anonymous card's code and balance for any cashier). Only the chosen customer's own
	# //// cards are listed; with no customer there is no list, and the cashier types or scans
	# //// the code, which validate_coupon looks up exactly (maintenance#4041).
	if not customer:
		return []

	# //// Neoffice — gift cards are ERPNext Coupon Code rows; see the marker above (ce505902).
	# Build SQL query for ERPNext Coupon Code with gift card custom fields
	# Get both customer-specific and anonymous gift cards
	coupons = frappe.db.sql(
		"""
		SELECT
			cc.name,
			cc.coupon_code,
			cc.coupon_name,
			cc.customer,
			cc.valid_from,
			cc.valid_upto,
			cc.used,
			cc.maximum_use,
			cc.gift_card_amount,
			cc.original_gift_card_amount,
			cc.source_invoice,
			pr.company
		FROM `tabCoupon Code` cc
		LEFT JOIN `tabPricing Rule` pr ON cc.pricing_rule = pr.name
		WHERE
			cc.pos_next_gift_card = 1
			AND (pr.company = %(company)s OR pr.company IS NULL)
			-- //// Neoffice — only the chosen customer's own cards (maintenance#4041)
			AND cc.customer = %(customer)s
			AND (cc.valid_from IS NULL OR cc.valid_from <= %(today)s)
			AND (cc.valid_upto IS NULL OR cc.valid_upto >= %(today)s)
	""",
		# //// Neoffice — no `or ""`: a customer is always given here (maintenance#4041).
		{"company": company, "customer": customer, "today": today},
		as_dict=1,
	)

	# //// Neoffice — ours: our gift cards, and the shop's codes, are read here; ours: who works at a till is said once, by cash_entry
	valid_cards = []
	for card in coupons:
		# Check usage limits
		if card.used and card.maximum_use and card.used >= card.maximum_use:
			continue

		# //// Neoffice — a gift card is spent progressively, so what makes it usable is the
		# //// REMAINING balance in gift_card_amount (a Custom Field of ours) and not just the
		# //// usage counter upstream checked. A fully spent card is dropped here (ce505902
		# //// 2026-01-12, e34a269a 2026-01-13).
		# //// implement gift card API, splitting logic, and frontend components — ce50590 + e34a269
		# Check balance
		balance = flt(card.gift_card_amount)
		if balance <= 0:
			continue

		# //// Neoffice — ERPNext's Coupon Code carries no customer_name (upstream's POS Coupon did), so
		# //// it is looked up and the row reshaped into the payload the POS cart expects — including
		# //// the balance, which lives in the pos_next_gift_card custom fields the fork adds
		# //// (ce505902 2026-01-12 and e34a269a 2026-01-13 "use ERPNext Coupon Code instead of POS
		# //// Coupon").
		# Get customer name if customer is set
		customer_name = None
		if card.customer:
			customer_name = frappe.db.get_value("Customer", card.customer, "customer_name")

		# Add balance and format response for frontend compatibility
		valid_cards.append(
			{
				"name": card.name,
				"coupon_code": card.coupon_code,
				"coupon_name": card.coupon_name or card.coupon_code,
				"customer": card.customer,
				"customer_name": customer_name,
				"gift_card_amount": card.gift_card_amount,
				"original_amount": card.original_gift_card_amount,
				"balance": balance,
				"valid_from": card.valid_from,
				"valid_upto": card.valid_upto,
				"used": card.used,
				"maximum_use": card.maximum_use,
				"source_invoice": card.source_invoice,
				"company": card.company,
			}
		)

	# //// Neoffice — feat(gift-cards): implement gift card API, splitting logic, and frontend components (ce505902, 2026-02-18).
	return valid_cards


# //// Neoffice — ▼▼▼ validate_coupon rewritten against ERPNext's native Coupon Code. Upstream
# //// read its own `POS Coupon` doctype, which the ERP knows nothing about: a coupon sold or
# //// consumed at the till was invisible from the desk and its usage counter was ours to keep
# //// in step. We query Coupon Code joined to its Pricing Rule (case-insensitive code, company
# //// scoped), branch on the pos_next_gift_card flag for balance and splitting, and map the
# //// Pricing Rule's rate_or_discount onto the Percentage / Amount vocabulary the cart speaks
# //// (e34a269a 2026-01-13; ce505902 2026-01-12; a49beaf9, 44f1c2a1, c25da858 2026-01-14).
# //// One marker for the whole function; every hunk in it shares this cause.
# //// Neoffice — a code of the shop (Commera) is answered by the shop, with the same refusals as the web cart and the desk; every other code is the ERP's coupon, read below.
@frappe.whitelist()
def validate_coupon(
	coupon_code: str, customer: str = None, company: str = None, items: str = None, pos_profile: str = None
) -> Dict:  # //// Neoffice — `items`, `pos_profile`: the lines of the cart, and the till they are on, for a coupon made for some articles (coupon_lines.py)
	ensure_desk_user()
	if customer:
		frappe.has_permission("Customer", "read", customer, throw=True)
	# //// Neoffice — ours: our gift cards, and the shop's codes, are read here; ours: who works at a till is said once, by cash_entry
	from pos_next import coupon_lines, shop_discounts
	from pos_next.api.cash_entry import require_till_user

	require_till_user()
	of_the_shop = shop_discounts.answer_for_a_code(coupon_code, customer)
	if of_the_shop:
		return of_the_shop
	answer = _validate_erp_coupon(coupon_code, customer, company)
	# //// Neoffice — « 10 % on the haircut » took 10 % of the whole cart: a coupon for some articles is priced on its lines (maintenance#4038)
	rule = coupon_lines.rule_of_some_articles(answer["coupon"]) if answer.get("valid") and answer.get("coupon") else None
	return coupon_lines.price_the_lines(answer, rule, items, customer, company, pos_profile) if rule else answer

# //// Neoffice — ours: our gift cards, and the shop's codes, are read here; ours: who works at a till is said once, by cash_entry

def _validate_erp_coupon(coupon_code: str, customer: str = None, company: str = None) -> Dict:
	"""
	Validate a coupon code and return its details.

	Works with ERPNext Coupon Code directly.
	For gift cards (pos_next_gift_card=1), also checks balance and supports splitting.
	"""
	# //// Neoffice — the till's reads answer to their caller (neoffice-maintenance#1971): a desk account that works at a till, like the other
	# //// reads of the till. The payment calls this as the cashier (submit_invoice), and the guest's payment as the system.
	from pos_next.api.cash_entry import require_till_user

	require_till_user()

	# //// Neoffice — no "Please choose a customer" refusal here, unlike upstream v2.0.0 (PR #333):
	# //// a gift card is a bearer card and stays valid without a customer, and a named promotional
	# //// coupon is refused further down when the customer does not match (test_coupon_validation).
	date = getdate()

	# //// Neoffice — see the validate_coupon block header above (e34a269a); same Coupon Code rewrite.
	# Fetch ERPNext Coupon Code with case-insensitive code matching
	coupon = frappe.db.sql(
		"""
		SELECT
			cc.name,
			cc.coupon_code,
			cc.coupon_name,
			cc.coupon_type,
			cc.customer,
			cc.valid_from,
			cc.valid_upto,
			cc.used,
			cc.maximum_use,
			cc.pricing_rule,
			cc.pos_next_gift_card,
			cc.gift_card_amount,
			cc.original_gift_card_amount,
			cc.source_invoice,
			pr.company,
			pr.discount_amount as pricing_rule_discount
		FROM `tabCoupon Code` cc
		LEFT JOIN `tabPricing Rule` pr ON cc.pricing_rule = pr.name
		WHERE
			UPPER(cc.coupon_code) = %(coupon_code)s
			AND (pr.company = %(company)s OR pr.company IS NULL)
	""",
		{"coupon_code": coupon_code.upper(), "company": company},
		as_dict=1,
	)

	if not coupon:
		return {"valid": False, "message": _("Invalid coupon code")}

	# //// Neoffice — see the validate_coupon block header above (e34a269a); same Coupon Code rewrite.
	coupon = coupon[0]

	# Check validity dates
	if coupon.valid_from and coupon.valid_from > date:
		return {"valid": False, "message": _("This coupon is not yet valid")}

	if coupon.valid_upto and coupon.valid_upto < date:
		return {"valid": False, "message": _("This coupon has expired")}

	# //// Neoffice — a gift card is a BEARER instrument, so the name on it no longer
	# //// decides who may spend it. Upstream refused any coupon whose `customer`
	# //// differed from the one at the till, which made every card given as a present
	# //// unusable: the person who receives a birthday or Christmas card is, by
	# //// definition, not the person it was bought for. The name is kept on purpose —
	# //// it is how the card and its balance stay visible on an account — it is simply
	# //// not an authorisation any more. Promotional coupons keep the check: a referral
	# //// code IS legitimately reserved to one person (2026-09-22).
	if coupon.customer and coupon.customer != customer and not is_gift_card(coupon):
		return {"valid": False, "message": _("This coupon is not valid for this customer")}

	# POS Next Gift Card specific validations
	# //// Neoffice - was this flag alone, so a card issued by the webshop fell
	# //// through to the promotional branch and was validated as a flat discount
	# //// with no balance check at all. Both families take the balance path.
	if is_gift_card(coupon):
		# Check balance
		balance = flt(coupon.gift_card_amount)
		if balance <= 0:
			return {"valid": False, "message": _("This gift card has no remaining balance")}

		# Get customer name if customer is set
		customer_name = None
		if coupon.customer:
			customer_name = frappe.db.get_value("Customer", coupon.customer, "customer_name")

		# Format response for frontend compatibility
		return {
			"valid": True,
			"coupon": {
				"name": coupon.name,
				"coupon_code": coupon.coupon_code,
				"coupon_name": coupon.coupon_name or coupon.coupon_code,
				"coupon_type": "Gift Card",  # Keep as Gift Card for frontend display
				"customer": coupon.customer,
				"customer_name": customer_name,
				"gift_card_amount": coupon.gift_card_amount,
				"original_amount": coupon.original_gift_card_amount,
				"balance": balance,
				"discount_amount": balance,
				"valid_from": coupon.valid_from,
				"valid_upto": coupon.valid_upto,
				"used": coupon.used,
				"maximum_use": coupon.maximum_use,
				"is_gift_card": True,
				"pricing_rule": coupon.pricing_rule,
				"company": coupon.company,
			},
		}
	else:
		# Standard promotional coupons - check usage limits
		if coupon.maximum_use and coupon.maximum_use > 0 and coupon.used >= coupon.maximum_use:
			return {"valid": False, "message": _("This coupon has reached its usage limit")}

		# Fetch discount details from the linked Pricing Rule
		discount_type = None
		discount_percentage = 0
		discount_amount = 0
		apply_on = "Grand Total"  # //// Neoffice — ERPNext's default base (maintenance#4038)
		min_amount = max_amount = 0  # //// Neoffice — no limit unless the rule says one (maintenance#4040)

		if coupon.pricing_rule:
			pr = frappe.db.get_value(
				"Pricing Rule",
				coupon.pricing_rule,
				# //// Neoffice — apply_discount_on too: the base the coupon takes its percentage from (maintenance#4038).
				# //// Neoffice — min_amt and max_amt too: the coupon form of the till keeps its minimum and its cap there, and
				# //// the till was never told, so neither was applied (maintenance#4040).
				["rate_or_discount", "discount_percentage", "discount_amount", "apply_discount_on", "min_amt", "max_amt"],
				as_dict=True,
			)
			if pr:
				# //// Neoffice — the till reads `apply_on`; it was never sent, so every coupon was priced without the VAT: a
				# //// « 10 % on the total with VAT » coupon took 10 % of the net (maintenance#4038).
				apply_on = pr.apply_discount_on or "Grand Total"
				# Map Pricing Rule values to frontend expected values
				# "Discount Percentage" -> "Percentage", "Discount Amount" -> "Amount"
				rate_or_discount = pr.rate_or_discount or ""
				if "Percentage" in rate_or_discount:
					discount_type = "Percentage"
				elif "Amount" in rate_or_discount:
					discount_type = "Amount"
				else:
					discount_type = rate_or_discount
				discount_percentage = flt(pr.discount_percentage)
				discount_amount = flt(pr.discount_amount)
				min_amount = flt(pr.min_amt)  # //// Neoffice — see above (maintenance#4040)
				max_amount = flt(pr.max_amt)  # //// Neoffice — see above (maintenance#4040)

		return {
			"valid": True,
			"coupon": {
				"name": coupon.name,
				"coupon_code": coupon.coupon_code,
				"coupon_name": coupon.coupon_name,
				"coupon_type": coupon.coupon_type,
				"customer": coupon.customer,
				"valid_from": coupon.valid_from,
				"valid_upto": coupon.valid_upto,
				"used": coupon.used,
				"maximum_use": coupon.maximum_use,
				"is_gift_card": False,
				"pricing_rule": coupon.pricing_rule,
				"company": coupon.company,
				"discount_type": discount_type,
				"discount_percentage": discount_percentage,
				"discount_amount": discount_amount,
				"apply_on": apply_on,  # //// Neoffice — see above (maintenance#4038)
				"min_amount": min_amount,  # //// Neoffice — see above (maintenance#4040)
				"max_amount": max_amount,  # //// Neoffice — see above (maintenance#4040)
			},
		}


# //// Neoffice — ▲▲▲ end of the ERPNext-Coupon-Code validate_coupon rewrite.
