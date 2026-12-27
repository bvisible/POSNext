"""
POS Next Customer API
Handles customer search, creation, and management for POS operations
"""

import re

import frappe
from frappe import _
from frappe.utils import cint
from frappe.utils.nestedset import get_descendants_of

# //// Neoffice — the query builder's way to hand it a ready condition (the rules of a Frappe list, see get_customers).
from pypika.terms import LiteralValue

from pos_next.api.constants import EMAIL_VERIFICATION_FIELDS
from pos_next.api.security import ensure_desk_user, ensure_pos_user
from pos_next.integrations.registry import (
	ExistingCustomerFound,
	after_customer_insert,
	after_customer_update,
	get_customer_sync_error,
	prepare_customer_doc,
	resolve_existing_customer,
	validate_customer_create,
)
# //// Neoffice — ours: who works at a till is said once, by cash_entry (validate_pos_profile_access is not used here)

MAX_CUSTOMERS_LIMIT = 50

CUSTOMER_DETAIL_FIELDS = (
	"name",
	"customer_name",
	"customer_type",
	"customer_group",
	"territory",
	"mobile_no",
	"email_id",
	"disabled",
	"loyalty_program",
	"default_currency",
	"default_price_list",
	"custom_governorate",
	"custom_district",
	"custom_first_name",
	"custom_last_name",
	"custom_is_publish",
	*EMAIL_VERIFICATION_FIELDS,
)

_ARABIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")
_PHONE_LIKE_RE = re.compile(r"^[\+\d][\d\s\-\(\)]*$")


def _normalize_pos_profile(pos_profile) -> str | None:
	"""Normalize a caller-supplied POS Profile identifier to a stripped name or None."""
	if isinstance(pos_profile, dict):
		pos_profile = pos_profile.get("name") or pos_profile.get("pos_profile")
	if isinstance(pos_profile, str):
		pos_profile = pos_profile.strip()
	return pos_profile or None


def _get_allowed_customer_groups(profile_doc) -> list[str]:
	"""Return expanded Customer Groups allowed by a POS Profile.

	Supports both standard ERPNext ``POS Profile.customer_groups`` child table and
	legacy/custom singular ``customer_group`` fields, expanding parent nodes to
	include their nested-set descendants.
	"""
	if not profile_doc:
		return []

	roots: list[str] = []
	# //// Neoffice — upstream reads the profile's « Customer Groups » table here too. Nothing ever read it at this till, and our form hides it (till_settings.registry, NOT_LISTED):
	# //// a till that has kept rows of it would lose its customers of the other groups overnight, with no screen to say why. Read it again when the till's settings show it.

	singular = (
		profile_doc.get("customer_group")
		if hasattr(profile_doc, "get")
		else getattr(profile_doc, "customer_group", None)
	)
	if singular and singular not in roots:
		roots.append(singular)

	if not roots:
		return []

	allowed: list[str] = []
	seen: set[str] = set()
	for root in roots:
		if root not in seen:
			seen.add(root)
			allowed.append(root)
		try:
			descendants = get_descendants_of("Customer Group", root, ignore_permissions=True)
		except Exception:
			descendants = []
		for child in descendants or ():
			if child and child not in seen:
				seen.add(child)
				allowed.append(child)
	return allowed


def _escape_like_prefix(term: str) -> str:
	"""Escape SQL LIKE wildcards in a user search term and append trailing ``%``."""
	escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
	return f"{escaped}%"


def _get_profile_calling_code(profile_doc) -> str | None:
	"""Return numeric country calling code (e.g. '966', '964', '20') for a POS Profile's country."""
	country = (
		profile_doc.get("country")
		if hasattr(profile_doc, "get")
		else getattr(profile_doc, "country", None)
	)
	if not country:
		return None
	try:
		import phonenumbers

		iso_code = frappe.db.get_value("Country", country, "code")
		if not iso_code:
			return None
		cc = phonenumbers.country_code_for_region(str(iso_code).strip().upper())
		return str(cc) if cc else None
	except Exception:
		return None


def _build_phone_prefixes(term: str, calling_code: str | None = None) -> list[str]:
	"""Return deduplicated indexed prefix patterns for a phone-like search term."""
	normalized = term.translate(_ARABIC_DIGITS).strip()
	compact = re.sub(r"[\s\(\)]+", "", normalized)
	digits_only = re.sub(r"\D", "", compact)

	prefixes: list[str] = []

	def add(value: str):
		if value and value not in prefixes:
			prefixes.append(value)

	add(normalized)
	if compact != normalized:
		add(compact)

	if digits_only:
		if not compact.startswith("+"):
			add(f"+{digits_only}")
			if calling_code:
				local = digits_only.lstrip("0")
				if local and not digits_only.startswith(calling_code):
					add(f"+{calling_code}{local}")
					add(f"+{calling_code}-{local}")
		elif calling_code and compact.startswith(f"+{calling_code}"):
			rest = compact[len(calling_code) + 1 :].lstrip("-")
			if rest:
				add(f"+{calling_code}{rest}")
				add(f"+{calling_code}-{rest}")

	return [_escape_like_prefix(p) for p in prefixes]


def _build_customer_search_branches(search_term: str, calling_code: str | None = None) -> list[tuple[str, str]]:
	"""Build ordered (field, LIKE prefix pattern) pairs that each use a B-tree range scan.

	Avoiding leading ``%`` wildcards and cross-column ``OR`` predicates prevents MariaDB
	from falling into a full index/table scan when searching millions of Customer rows.
	"""
	prefix = _escape_like_prefix(search_term)
	branches: list[tuple[str, str]] = []

	def add(field: str, pattern: str):
		pair = (field, pattern)
		if pair not in branches:
			branches.append(pair)

	if "@" in search_term:
		add("email_id", prefix)
		add("customer_name", prefix)
		add("name", prefix)
		return branches

	normalized_phone = search_term.translate(_ARABIC_DIGITS).strip()
	if _PHONE_LIKE_RE.match(normalized_phone):
		for phone_pattern in _build_phone_prefixes(search_term, calling_code=calling_code):
			add("mobile_no", phone_pattern)
		add("name", prefix)
		add("customer_name", prefix)
		return branches

	add("customer_name", prefix)
	add("name", prefix)
	add("email_id", prefix)
	add("mobile_no", prefix)
	return branches


def _search_customers_indexed(
	base_filters: dict,
	search_term: str,
	fields: list[str],
	limit: int,
	calling_code: str | None = None,
) -> list[dict]:
	"""Run indexed prefix lookups per column via ``frappe.get_list`` and merge results."""
	branches = _build_customer_search_branches(search_term, calling_code=calling_code)
	seen: set[str] = set()
	merged: list[dict] = []

	for field, pattern in branches:
		if len(merged) >= limit:
			break

		branch_filters = {**base_filters, field: ["like", pattern]}
		rows = frappe.get_list(
			"Customer",
			filters=branch_filters,
			fields=fields,
			limit_page_length=limit,
			order_by=f"{field} asc",
		)
		for row in rows:
			cust_name = row.get("name")
			if not cust_name or cust_name in seen:
				continue
			seen.add(cust_name)
			merged.append(row)
			if len(merged) >= limit:
				break

	merged.sort(key=lambda r: (r.get("customer_name") or r.get("name") or "").lower())
	return merged[:limit]

# //// Neoffice — the rules of a Frappe list for the till's raw searches (added file pos_next/permitted_search.py).
from pos_next.permitted_search import match_conditions

# //// Neoffice — the walk-in customer of a till is not changed from a till (asked on 26.12.2026).
from pos_next.system_records import customers_of_the_tills, refuse_a_change_of_the_customer


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_customers(
	search_term="",
	pos_profile: str | None = None,
	limit=20,
	modified_since: str | None = None,
):
	"""
	Search customers for inline customer selection in POS.

	Args:
	    search_term (str): Search query (name, mobile, email, or customer ID)
	    pos_profile (str): POS Profile (required) for access validation and customer group scoping
	    limit (int): Maximum number of results to return (0: every customer, what the till caches)
	    modified_since (str): Fetch customers modified after this timestamp (ISO format)

	Returns:
	    list: List of customer dictionaries with name, customer_name, mobile_no, email_id, disabled
	"""
	ensure_desk_user()
	pos_profile = _normalize_pos_profile(pos_profile)
	# //// Neoffice — the customer list with contact details: only the till's users may call it (cash_entry.require_till_user), as upstream's ensure_pos_user asks since its
	# //// develop. Ours answers a call that names no till too (the till's desk pages search a customer before one is chosen), which upstream refuses.
	from pos_next.api.cash_entry import require_till_user

	require_till_user(pos_profile)
	if not frappe.has_permission("Customer", "read"):
		frappe.throw(_("You don't have permission to view customers"), frappe.PermissionError)
	try:
		frappe.logger().debug(
			f"get_customers called with search_term={search_term}, pos_profile={pos_profile}, limit={limit}, modified_since={modified_since}"
		)

		# //// Neoffice — ▼▼▼ get_customers search rewritten. Upstream built a single `or_filters`
		# //// list (it sat right here, beside `filters`) and handed it to frappe.get_all, which ORs the
		# //// whole group: a two-word query could not require BOTH words, so "Dupont Jean" never found
		# //// the customer stored as "Jean Dupont". or_filters is gone; the condition is built with the
		# //// query builder — AND across words, OR across fields — and the SELECT carries the extra
		# //// columns (group / territory / type / primary_address) the cached customer objects need for
		# //// the address snippet and the hover popover, so the POS never re-fetches per customer
		# //// (d29af088 and 53d0107c, 2026-07-09).
		filters = {}

		# Always load the authorized POS Profile and enforce its Customer Group scoping
		# //// Neoffice — no till named: nothing to scope by (see above)
		profile_doc = frappe.get_cached_doc("POS Profile", pos_profile) if pos_profile else None
		allowed_groups = _get_allowed_customer_groups(profile_doc)
		if allowed_groups:
			filters["customer_group"] = ["in", allowed_groups]
			frappe.logger().debug(f"Filtering by allowed customer_groups: {allowed_groups}")

		if modified_since:
			# Delta sync: include disabled customers so frontend can purge them
			filters["modified"] = [">=", modified_since]
		else:
			# Active customers only
			filters["disabled"] = 0

		# //// Neoffice — upstream's or_filters block stood here; see the block header above (d29af088).
		search_term = (search_term or "").strip()
		# //// Neoffice — no limit still means every customer: the till keeps them all on the computer and searches them without a network. Upstream stops at 50 and
		# //// refuses 0 (its till asks the server at each letter, and finds nobody but the last ones once the network is gone).
		customer_limit = cint(limit) or frappe.db.count("Customer", filters)
		if customer_limit < 0:
			frappe.throw(_("Limit must be a positive integer"), frappe.ValidationError)
		# Extra fields (group/territory/type/address) let the POS show an address
		# snippet in search results and a full info popover on the selected card
		# without an extra per-customer fetch — they ride along in the cache.
		fields = [
			"name",
			"customer_name",
			"mobile_no",
			"email_id",
			"disabled",
			"customer_group",
			"territory",
			"customer_type",
			"primary_address",
			# //// Neoffice — the email-verification fields upstream v3.0.0 adds to the list (EMAIL_VERIFICATION_FIELDS): the till's
			# //// offline customer cache carries the verified badge. Re-applied on both branches of our search below.
			*EMAIL_VERIFICATION_FIELDS,
		]

		# Split the query into words so the order the name was entered in does not
		# matter: "Dupont Jean" must find a customer stored as "Jean Dupont".
		# Each word must match some field (OR across fields), and all words must
		# match (AND across words) — which frappe.get_all's single or_filters group
		# cannot express, so build the condition with the query builder.
		words = search_term.split()
		if words:
			Customer = frappe.qb.DocType("Customer")
			query = frappe.qb.from_(Customer).select(
				Customer.name,
				Customer.customer_name,
				Customer.mobile_no,
				Customer.email_id,
				Customer.disabled,
				Customer.customer_group,
				Customer.territory,
				Customer.customer_type,
				Customer.primary_address,
				# //// Neoffice — same email-verification fields as `fields` above (upstream v3.0.0 adds them to its get_all call).
				# //// A column is read by name (getattr), not by Table.field(): the query builder of Frappe 15 has no such method (the name falls to
				# //// a pseudo column, which is not callable) — the search by words died on every call. Fine on Frappe 16 too.
				*[getattr(Customer, fieldname) for fieldname in EMAIL_VERIFICATION_FIELDS],
			)
			# Re-apply the base filters (customer_group + disabled/modified).
			if filters.get("customer_group"):
				query = query.where(Customer.customer_group.isin(filters["customer_group"][1]))
			if "modified" in filters:
				query = query.where(Customer.modified >= modified_since)
			else:
				query = query.where(Customer.disabled == 0)
			# AND across words, OR across fields for each word.
			for word in words:
				like = f"%{word}%"
				query = query.where(
					Customer.name.like(like)
					| Customer.customer_name.like(like)
					| Customer.mobile_no.like(like)
					| Customer.email_id.like(like)
				)
			# //// Neoffice — the query builder asks nothing of the permission engine: a cashier limited to some customers
			# //// (User Permission, a doctype hook) found every customer of the site by name. The rules a Frappe list adds
			# //// for her are added here (pos_next.permitted_search); nothing is added for an account that has none.
			restriction = match_conditions("Customer")
			if restriction:
				query = query.where(LiteralValue(restriction))
			result = query.orderby(Customer.customer_name).limit(customer_limit).run(as_dict=True)
			# //// Neoffice — and what upstream's search adds: a number typed as people say it (079 123 45 67) finds the one stored with its country code (+41791234567)
			if _PHONE_LIKE_RE.match(search_term.translate(_ARABIC_DIGITS)) and len(result) < customer_limit:
				found = {row["name"] for row in result}
				by_number = _search_customers_indexed(
					base_filters=filters,
					search_term=search_term,
					fields=fields,
					limit=min(customer_limit, MAX_CUSTOMERS_LIMIT),
					calling_code=_get_profile_calling_code(profile_doc) if profile_doc else None,
				)
				result += [row for row in by_number if row["name"] not in found][: customer_limit - len(result)]
		else:
			# //// Neoffice — get_list, not get_all: the list of customers a cashier opens follows her permissions too.
			result = frappe.get_list(
				"Customer",
				filters=filters,
				fields=fields,
				# //// Neoffice — ours: 0 is every customer, for the till without a network
				limit=customer_limit,
				order_by="customer_name asc",
			)
		# //// Neoffice — ▲▲▲ end of the get_customers search rewrite.
		# //// Neoffice — each row says whether the site works with it itself: the cart offers no pencil on it (asked on 26.12.2026)
		_say_the_ones_of_the_system(result)
		frappe.logger().debug(f"get_customers returned {len(result)} customers")
		return result
	except (frappe.AuthenticationError, frappe.PermissionError, frappe.ValidationError):
		raise
	except Exception as e:
		frappe.logger().error(f"Error in get_customers: {e!s}")
		frappe.logger().error(frappe.get_traceback())
		frappe.throw(_("Error fetching customers: {0}").format(str(e)))


# //// Neoffice — added (no upstream equivalent): see `get_customers`
def _say_the_ones_of_the_system(rows):
	flagged = customers_of_the_tills()
	if frappe.get_meta("Customer").has_field("used_by_system"):
		flagged |= set(frappe.get_all("Customer", {"used_by_system": 1}, pluck="name"))
	for row in rows:
		row["used_by_system"] = 1 if row["name"] in flagged else 0


# //// Neoffice — added (no upstream equivalent; neoffice-maintenance#3108). The group a new customer of this till starts in, when the cashier chooses none: the group the POS Profile
# //// carries when the site's version has such a field, else the one of the site's selling settings, and only a group customers can be filed in (not a node of the tree).
# //// None when there is none: the form then asks the cashier to choose, it never takes the first group of the list (the group carries price lists and pricing rules, so a customer
# //// filed among the resellers at random pays another price). Read here, by the till, because a cashier holds no right on the selling settings.
def _the_customer_group_of_the_profile(pos_profile):
	"""The group the till's POS Profile carries, on a version of the doctype that has such a field (this one does not): None otherwise."""
	if isinstance(pos_profile, str) and frappe.get_meta("POS Profile").has_field("customer_group"):
		return frappe.db.get_value("POS Profile", pos_profile, "customer_group")
	return None


def _drop_rename_note():
	"""Drop ERPNext's "Changed customer name to ... already exists" note.

	Duplicate display names are allowed; the record keeps ERPNext's unique ID, and the
	note reads as an error to cashiers. Matches the translated text, so it works in any
	language, and leaves every other message in place.
	"""
	prefix = _("Changed customer name to '{}' as '{}' already exists.").split("{}")[0]

	def text(entry):
		message = entry.get("message") if isinstance(entry, dict) else entry
		return message if isinstance(message, str) else ""

	log = frappe.local.message_log
	log[:] = [entry for entry in log if not text(entry).startswith(prefix)]


@frappe.whitelist()
def get_default_customer_group(pos_profile: str | None = None):
	from pos_next.api.cash_entry import require_till_user

	require_till_user(pos_profile if isinstance(pos_profile, str) else None)
	candidates = (
		_the_customer_group_of_the_profile(pos_profile),
		frappe.db.get_single_value("Selling Settings", "customer_group"),
	)
	for name in candidates:
		is_group = frappe.db.get_value("Customer Group", name, "is_group") if name else None
		if is_group is not None and not int(is_group or 0):
			return name
	return None


# //// Neoffice — ▼▼▼ create_customer made survivable on a localized site. Upstream hardcoded
# //// customer_type="Individual", customer_group=... or "Individual" and territory=... or
# //// "All Territories" — English document names that do not exist on a French site, so
# //// creating a customer from the POS failed outright. We take a customer_type argument (the
# //// POS dialog offers Individual/Company), resolve group and territory against Selling
# //// Settings with a real fallback and an explicit throw when the site has none, and resolve
# //// default_currency from POS Profile → Company → global default because Customer treats it
# //// as mandatory on some sites (3affd2e0, 2026-05-28 "step A: re-apply backend customers.py
# //// only (bug A + C + D fix)"). The customer_type line in the docstring is part of this.
@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def create_customer(
	customer_name,
	mobile_no=None,
	email_id=None,
	# //// Neoffice — names are texts: a list from a JSON body would be read as a filter (maintenance#2296).
	customer_group: str | None = None,
	territory: str | None = None,
	# //// Neoffice — step A: re-apply backend customers.py only (bug A + C + D fix) (3affd2e0, 2026-05-28).
	customer_type="Individual",
	company=None,
	pos_profile: str | None = None,
	custom_governorate=None,
	custom_district=None,
	custom_first_name=None,
	custom_last_name=None,
	custom_is_publish=1,
	# //// Neoffice — the person to ask for in a company: the form asked for the name and nothing kept it (27.12.2026)
	contact_first_name: str | None = None,
	contact_last_name: str | None = None,
):
	"""
	Create a new customer from POS.

	Args:
	    customer_name (str): Customer name (required)
	    mobile_no (str): Mobile number (optional)
	    email_id (str): Email address (optional)
	    customer_group (str): Customer group (default: from Selling Settings)
	    territory (str): Territory (default: from Selling Settings)
	    customer_type (str): Individual or Company (default: Individual)
	    company (str): Company (optional, used to auto-assign loyalty program)
	    pos_profile (str): POS Profile (optional, preferred for context-aware loyalty assignment)
	    custom_governorate (str): Governorate (optional)
	    custom_district (str): District (optional, must belong to the governorate)
	    custom_first_name (str): First name (required when the customer sync provider requires split names)
	    custom_last_name (str): Last name (required when the customer sync provider requires split names)
	    custom_is_publish (int): Publish customer to the external store (default 1)
	    contact_first_name (str), contact_last_name (str): The person of a company, whose name its contact carries (optional)

	Returns:
	    dict: Created customer document
	"""
	# Check if user has permission to create customers
	ensure_desk_user()
	if pos_profile:
		ensure_pos_user(pos_profile)
	if not frappe.has_permission("Customer", "create"):
		frappe.throw(_("You don't have permission to create customers"), frappe.PermissionError)

	if not customer_name:
		frappe.throw(_("Customer name is required"))

	validate_customer_create(
		customer_name=customer_name,
		email_id=email_id,
		mobile_no=mobile_no,
		custom_first_name=custom_first_name,
		custom_last_name=custom_last_name,
		custom_is_publish=custom_is_publish,
	)

	existing = resolve_existing_customer(
		customer_name=customer_name,
		email_id=email_id,
		mobile_no=mobile_no,
		custom_first_name=custom_first_name,
		custom_last_name=custom_last_name,
		custom_is_publish=custom_is_publish,
		customer_group=customer_group,
		territory=territory,
		company=company,
		pos_profile=pos_profile,
	)
	if existing and existing.get("existing_customer"):
		return {
			"already_exists": True,
			"message": existing.get("message") or _("A customer with this email already exists."),
			"existing_customer": existing["existing_customer"],
		}

	loyalty_program = get_default_loyalty_program_from_settings(
		company=company,
		pos_profile=pos_profile,
	)

	# //// Neoffice — see the create_customer block header above (3affd2e0); same localization fix.
	# //// Upstream v2.0.0 resolves group and territory from Selling Settings too, but falls back on
	# //// "All Customer Groups" / "All Territories" — names a French site does not have — so ours stays.
	# //// Upstream develop replaced that with _resolve_leaf_customer_group / _resolve_leaf_territory:
	# //// the group side matches ours (leaf only, throw when none), but the territory side skips a
	# //// group territory set in Selling Settings and still ends on "All Territories", so ours stays
	# //// and create_customer does not call the two helpers (merge of 2026-10-28). Upstream v3.0.0's
	# //// update_customer does call them, so they are back below, as upstream has them (merge of 2026-12).
	# Normalize customer_type to the values accepted by ERPNext (Individual / Company)
	customer_type = (customer_type or "Individual").strip().capitalize()
	if customer_type not in ("Individual", "Company"):
		customer_type = "Individual"

	# Resolve customer_group with fallback (a localized site may not have "Individual" as a doc)
	resolved_group = (
		customer_group if customer_group and frappe.db.exists("Customer Group", customer_group) else None
	)
	if not resolved_group:
		resolved_group = frappe.db.get_single_value(
			"Selling Settings", "customer_group"
		) or frappe.db.get_value("Customer Group", {"is_group": 0}, "name", order_by="name")
	if not resolved_group:
		frappe.throw(_("No customer group configured. Please create one before adding customers."))
	# //// Neoffice — erpnext 15.123 refuses a customer created in a group-type Customer Group, and the Customer Group
	# //// of Selling Settings is one on the fleet (the French root): the first group that is not a group instead.
	if frappe.db.get_value("Customer Group", resolved_group, "is_group"):
		resolved_group = (
			frappe.db.get_value("Customer Group", {"is_group": 0}, "name", order_by="name") or resolved_group
		)

	# Resolve territory with fallback (localized sites rename "All Territories", e.g. "Tout les territoires")
	resolved_territory = territory if territory and frappe.db.exists("Territory", territory) else None
	if not resolved_territory:
		# //// Neoffice — step A: re-apply backend customers.py only (bug A + C + D fix) (3affd2e0, 2026-05-28).
		resolved_territory = frappe.db.get_single_value(
			"Selling Settings", "territory"
		) or frappe.db.get_value("Territory", {"is_group": 0}, "name", order_by="name")
	if not resolved_territory:
		# //// Neoffice — step A: re-apply backend customers.py only (bug A + C + D fix) (3affd2e0, 2026-05-28).
		frappe.throw(_("No territory configured. Please create one before adding customers."))

	# Resolve default_currency (Customer treats it as mandatory on some sites). Prefer the POS Profile,
	# then the company default, then the global default. Stay None-tolerant so we don't crash if nothing
	# is configured — Frappe will raise its own MandatoryError with a clearer location at that point.
	resolved_currency = None
	if pos_profile:
		resolved_currency = frappe.db.get_value("POS Profile", pos_profile, "currency")
	if not resolved_currency:
		resolved_company = company
		if not resolved_company and pos_profile:
			resolved_company = frappe.db.get_value("POS Profile", pos_profile, "company")
		if resolved_company:
			resolved_currency = frappe.db.get_value("Company", resolved_company, "default_currency")
	if not resolved_currency:
		resolved_currency = frappe.db.get_default("currency")

	customer = frappe.get_doc(
		{
			"doctype": "Customer",
			"customer_name": customer_name,
			# //// Neoffice — see the create_customer block header above (3affd2e0); same localization fix.
			"customer_type": customer_type,
			"customer_group": resolved_group,
			"territory": resolved_territory,
			"mobile_no": mobile_no or "",
			"email_id": email_id or "",
			"loyalty_program": loyalty_program,
			# //// Neoffice — see the create_customer block header above (3affd2e0); same localization fix.
			"default_currency": resolved_currency,
			"custom_governorate": custom_governorate or None,
			"custom_district": custom_district or None,
		}
	)

	# //// Neoffice — ▲▲▲ end of the create_customer localization fallbacks.

	# //// Neoffice — ERPNext gives these names to the contact it makes on the insert (make_contact); a person is their own contact (27.12.2026)
	if customer_type == "Company":
		customer.update(
			{
				"first_name": (contact_first_name or "").strip(),
				"last_name": (contact_last_name or "").strip(),
			}
		)

	sync_external_customer = prepare_customer_doc(
		customer,
		custom_first_name=custom_first_name,
		custom_last_name=custom_last_name,
		custom_is_publish=custom_is_publish,
	)

	frappe.flags.pos_next_customer_company = company
	frappe.flags.pos_next_customer_pos_profile = pos_profile
	# //// Neoffice — a cashier holding only POSNext Cashier gets THIS customer's primary Contact
	# //// created for it; see _elevate_primary_contact below (#790 follow-up, 26.09).
	elevated = False
	try:
		try:
			# //// Neoffice — the cashier's own Contact for this customer, see above
			elevated = _elevate_primary_contact(customer)
			customer.insert()
			_drop_rename_note()
			if sync_external_customer:
				after_customer_insert(
					customer,
					email_id=email_id,
					mobile_no=mobile_no,
					custom_first_name=custom_first_name,
					custom_last_name=custom_last_name,
					custom_is_publish=custom_is_publish,
				)
		except ExistingCustomerFound as exc:
			message = str(getattr(exc, "message", None) or exc or "").strip() or _(
				"A customer with this email already exists."
			)
			existing_doc = getattr(exc, "existing_customer", None)
			frappe.db.rollback()
			if not existing_doc:
				resolved = resolve_existing_customer(
					customer_name=customer_name,
					email_id=email_id,
					mobile_no=mobile_no,
					custom_first_name=custom_first_name,
					custom_last_name=custom_last_name,
					custom_is_publish=custom_is_publish,
					customer_group=customer_group,
					territory=territory,
					company=company,
					pos_profile=pos_profile,
				)
				if resolved:
					existing_doc = resolved.get("existing_customer")
					message = resolved.get("message") or message
			if existing_doc:
				return {
					"already_exists": True,
					"message": message,
					"existing_customer": existing_doc,
				}
			frappe.throw(message)
	finally:
		# //// Neoffice — the flag must not outlive this insert (a later save would skip the check).
		if elevated:
			customer.flags.ignore_permissions = False
		frappe.flags.pos_next_customer_company = None
		frappe.flags.pos_next_customer_pos_profile = None

	out = customer.as_dict()
	if sync_external_customer:
		from pos_next.integrations.registry import get_customer_sync_error

		sync_error = get_customer_sync_error(customer.name)
		if sync_error:
			# Saved locally, but the external system (Magento) rejected it — e.g.
			# the email is already registered with a different mobile number.
			out["external_sync_error"] = sync_error
	return out


def _is_leaf_customer_group(name):
	"""True when name exists and is not a group node."""
	if not name:
		return False
	return frappe.db.get_value("Customer Group", name, "is_group") == 0


@frappe.whitelist()
def get_customer_defaults():
	"""What the new-customer dialog needs and a cashier cannot read itself.

	Returns the Selling Settings default Customer Group and Territory, and the selectable
	(non-group) Customer Groups. Same permission as create_customer.
	"""
	frappe.has_permission("Customer", "create", throw=True)
	ensure_desk_user()
	return {
		"customer_group": frappe.db.get_single_value("Selling Settings", "customer_group"),
		"territory": frappe.db.get_single_value("Selling Settings", "territory"),
		"customer_groups": frappe.get_all(
			"Customer Group", filters={"is_group": 0}, pluck="name", limit_page_length=500
		),
	}


def _can_edit_customers():
	"""The customer dialog's permission: create a customer, or edit one."""
	if not (frappe.has_permission("Customer", "create") or frappe.has_permission("Customer", "write")):
		frappe.throw(_("Not permitted to create or edit customers"), frappe.PermissionError)


@frappe.whitelist()
def get_governorates():
	"""Governorates for the customer dialog, which a cashier cannot list itself (D-R4-10).

	Names only; same permission as creating or editing a customer.
	"""
	_can_edit_customers()
	ensure_desk_user()
	return frappe.get_all("POS Governorate", pluck="name", order_by="name asc", limit_page_length=500)


@frappe.whitelist()
def get_districts(governorate=None):
	"""Districts of one governorate for the customer dialog (D-R4-10). Same permission."""
	_can_edit_customers()
	ensure_desk_user()
	if not governorate:
		return []
	return frappe.get_all(
		"POS District",
		filters={"governorate": governorate},
		fields=["name", "district"],
		order_by="district asc",
		limit_page_length=0,
	)


def _is_leaf_territory(name):
	"""True when name exists and is not a group node."""
	if not name:
		return False
	return frappe.db.get_value("Territory", name, "is_group") == 0


def _resolve_leaf_customer_group(customer_group=None):
	"""
	Resolve a non-group Customer Group for POS creates.

	Selling Settings often defaults to 'All Customer Groups' (is_group=1), which
	ERPNext rejects on Customer.validate. Prefer an explicit leaf, then Selling
	Settings only if it is a leaf, then any leaf group.
	"""
	candidates = [
		customer_group,
		frappe.db.get_single_value("Selling Settings", "customer_group"),
	]
	for name in candidates:
		if _is_leaf_customer_group(name):
			return name

	leaf = frappe.db.get_value("Customer Group", {"is_group": 0}, "name", order_by="lft")
	if leaf:
		return leaf

	frappe.throw(_("No non-group Customer Group found. Please create one in Customer Group."))


def _resolve_leaf_territory(territory=None):
	"""Resolve a Territory ERPNext will accept on Customer (prefer non-group)."""
	candidates = [
		territory,
		frappe.db.get_single_value("Selling Settings", "territory"),
	]
	for name in candidates:
		# Territory allows selecting group nodes in some setups; prefer leaves.
		# Non-leaf / missing names fall through to the next candidate or fallback.
		if _is_leaf_territory(name):
			return name

	leaf = frappe.db.get_value("Territory", {"is_group": 0}, "name", order_by="lft")
	if leaf:
		return leaf

	# Last resort — ERPNext ships with this; better than failing create.
	return "All Territories"


# //// Neoffice — ▼▼▼ the till writes THIS customer's own address book for a cashier who holds
# //// only POSNext Cashier (#790 follow-up, 26.09). That role writes Customer
# //// (setup/custom_docperm.json) but not Contact nor Address, and sites run a frozen custom
# //// rule set on those two, without upstream's "All, if creator" rule. ERPNext inserts a new
# //// customer's primary Contact with the caller's rights (make_contact follows
# //// customer.flags.ignore_permissions), so creating a customer with its phone and e-mail failed,
# //// and so did adding an address or a contact from the till. Granting Contact and Address to the
# //// role would open every party's address book (suppliers, employees, other customers). Instead,
# //// once the caller is proven to create or write THIS customer, only its own contact and address
# //// saves skip the caller's rights, and only when the caller's own rights fall short.
def _lacks_right(doctype, name=None):
	"""True when the caller cannot create (no name) or write (name) this record themselves."""
	if name:
		return not frappe.has_permission(doctype, "write", doc=name)
	return not frappe.has_permission(doctype, "create")


def _elevate_primary_contact(customer):
	"""Let ERPNext create the new customer's primary Contact for a caller who may create the
	customer but not a Contact. Returns True when customer.flags.ignore_permissions was set.

	Only with an e-mail, and only for a NEW one: our ERPNext's make_contact reuses the Contact
	that already carries the e-mail (without one, any Contact without an e-mail), and that
	Contact belongs to another party. Skipping the rights there would write into someone else's
	address book, so the caller is told instead.
	"""
	# //// Neoffice — the guard that keeps the elevation narrow (see the block header above): nothing is elevated
	# //// for a caller who already holds the Contact right, nor without an e-mail to look the Contact up by.
	email = (customer.get("email_id") or "").strip()
	if not email or not _lacks_right("Contact"):
		return False
	customer.check_permission("create")
	if frappe.db.exists("Contact", {"email_id": email}):
		frappe.throw(
			_(
				"A contact already uses the e-mail {0}. Look for the existing customer, or ask someone allowed to manage contacts."
			).format(email),
			frappe.PermissionError,
		)
	customer.flags.ignore_permissions = True
	return True


# //// Neoffice — neoffice_theme's own-rights variant of a save, used when the installed theme has it (see the
# //// block header above). Ours alone: upstream has no address book code in this module.
def _theme_saver(public_name):
	"""neoffice_theme's save behind a public endpoint, the variant that can skip the caller's
	rights when this neoffice_theme has it, else None."""
	try:
		from neoffice_theme import events
	except ImportError:
		return None
	return getattr(events, "_" + public_name, None)


# //// Neoffice — ▲▲▲ end of the till's own address book helpers.


def get_default_loyalty_program(company):
	"""
	Get the default loyalty program for a company.
	Prefers programs with auto_opt_in enabled.

	Args:
	    company (str): Company name

	Returns:
	    str: Loyalty program name or None
	"""
	# First try to find a loyalty program with auto_opt_in for the company
	loyalty_program = frappe.db.get_value("Loyalty Program", {"company": company, "auto_opt_in": 1}, "name")

	if loyalty_program:
		return loyalty_program

	# Fallback: any loyalty program for the company
	loyalty_program = frappe.db.get_value("Loyalty Program", {"company": company}, "name")

	return loyalty_program


def auto_assign_loyalty_program(doc, method=None):
	"""
	Auto-assign loyalty program to newly created customers.
	Called as after_insert hook on Customer doctype.

	Uses the default_loyalty_program from POS Settings.
	If no loyalty program is configured in POS Settings, no auto-assignment occurs.

	Args:
	    doc: Customer document
	    method: Hook method name (not used)
	"""
	# Skip if customer already has a loyalty program
	if doc.loyalty_program:
		return

	# //// Neoffice — the walk-in customer of a till is never enrolled (asked 20.12.2026)
	from pos_next.api.sales_invoice_hooks import is_walk_in_customer

	if is_walk_in_customer(doc.name):
		return

	company, pos_profile = _get_customer_assignment_context()
	loyalty_program = get_default_loyalty_program_from_settings(
		company=company,
		pos_profile=pos_profile,
	)

	if loyalty_program:
		# Use db_set to avoid triggering validate hooks again
		doc.db_set("loyalty_program", loyalty_program, update_modified=False)
		frappe.logger().info(f"Auto-assigned loyalty program '{loyalty_program}' to customer '{doc.name}'")


def _get_customer_assignment_context():
	"""Get company/profile context for customer auto-assignment from the current request."""
	company = getattr(frappe.flags, "pos_next_customer_company", None)
	pos_profile = getattr(frappe.flags, "pos_next_customer_pos_profile", None)

	form_dict = getattr(frappe.local, "form_dict", None)
	if form_dict:
		company = company or form_dict.get("company")
		pos_profile = pos_profile or form_dict.get("pos_profile")

	return company, pos_profile


def get_default_loyalty_program_from_settings(company=None, pos_profile=None):
	"""
	Get the default loyalty program from POS Settings using explicit context.
	Returns a program only when the company/profile context is clear enough to avoid
	assigning the wrong loyalty program.

	Returns:
	    str: Loyalty program name or None if not configured
	"""
	if pos_profile:
		pos_settings = frappe.db.get_value(
			"POS Settings",
			{"enabled": 1, "pos_profile": pos_profile},
			"default_loyalty_program",
		)
		return pos_settings or None

	if not company:
		return None

	pos_settings = frappe.get_all(
		"POS Settings",
		filters={"enabled": 1, "default_loyalty_program": ["is", "set"]},
		fields=["pos_profile", "default_loyalty_program"],
		order_by="modified desc",
	)

	company_programs = []
	for row in pos_settings:
		profile_company = frappe.get_cached_value("POS Profile", row.pos_profile, "company")
		if profile_company == company:
			company_programs.append(row.default_loyalty_program)

	unique_programs = list(dict.fromkeys(program for program in company_programs if program))
	if len(unique_programs) == 1:
		return unique_programs[0]

	return None


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_customer_details(customer: str | None, pos_profile: str | None = None):
	"""
	Get detailed customer information (allowlisted POS fields only).

	Args:
	    customer (str): Customer ID
	    pos_profile (str): POS Profile (required) for access validation and customer group scoping

	Returns:
	    dict: Allowlisted customer fields
	"""
	ensure_desk_user()
	pos_profile = _normalize_pos_profile(pos_profile)
	ensure_pos_user(pos_profile)
	if not customer:
		frappe.throw(_("Customer is required"))

	if not frappe.has_permission("Customer", "read", customer):
		frappe.throw(_("You don't have permission to view this customer"), frappe.PermissionError)

	# Avoid a stale cache after the primary Contact (and fetch_from fields) change.
	doc = frappe.get_doc("Customer", customer)
	profile_doc = frappe.get_cached_doc("POS Profile", pos_profile)
	allowed_groups = _get_allowed_customer_groups(profile_doc)
	if allowed_groups:
		default_customer = (
			profile_doc.get("customer")
			if hasattr(profile_doc, "get")
			else getattr(profile_doc, "customer", None)
		)
		if doc.name != default_customer and doc.get("customer_group") not in allowed_groups:
			frappe.throw(_("You don't have permission to view this customer"), frappe.PermissionError)
	return {
		field: doc.get(field)
		for field in CUSTOMER_DETAIL_FIELDS
		if doc.get(field) is not None
		or field in ("name", "customer_name", "mobile_no", "email_id", "disabled")
	}


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def update_customer(
	name: str,
	customer_name: str | None = None,
	mobile_no: str | None = None,
	email_id: str | None = None,
	customer_group: str | None = None,
	territory: str | None = None,
	custom_governorate: str | None = None,
	custom_district: str | None = None,
	custom_first_name: str | None = None,
	custom_last_name: str | None = None,
	pos_profile: str | None = None,
	company: str | None = None,
):
	"""Update an existing POS customer, including email and mobile.

	Customer.email_id and Customer.mobile_no are read-only fields fetched from
	the primary Contact. Writing them with frappe.client.set_value looks like a
	successful save, then fetch_from overwrites them with the unchanged Contact.
	This updates the Contact first, then the Customer.
	"""
	ensure_desk_user()
	if pos_profile:
		ensure_pos_user(pos_profile)
	if not name:
		frappe.throw(_("Customer is required"))
	# //// Neoffice — the walk-in customer is on every anonymous sale: no till changes it (asked on 26.12.2026, pos_next/system_records.py)
	refuse_a_change_of_the_customer(name)

	customer = frappe.get_doc("Customer", name)
	if not customer.has_permission("write"):
		frappe.throw(_("You don't have permission to update this customer"), frappe.PermissionError)
	# //// Neoffice — upstream asks the assignment a second time here (validate_pos_profile_access): whoever opens the till by his right to read the sales, or as a till
	# //// manager, creates its customers and could no longer correct one. ensure_pos_user, above, is the rule.
	meta = frappe.get_meta("Customer")

	first = (custom_first_name or "").strip()
	last = (custom_last_name or "").strip()
	if first or last:
		computed_name = " ".join(part for part in (first, last) if part).strip()
		if computed_name:
			customer_name = computed_name

	if customer_name is not None:
		customer_name = (customer_name or "").strip()
		if not customer_name:
			frappe.throw(_("Customer name is required"))

	# A changed email or phone must not take over another customer's (same rule as create).
	email_changed = (
		email_id is not None and (email_id or "").strip().lower() != (customer.email_id or "").strip().lower()
	)
	mobile_changed = mobile_no is not None and (mobile_no or "").strip() != (customer.mobile_no or "").strip()
	if email_changed or mobile_changed:
		existing = resolve_existing_customer(
			customer_name=customer_name or customer.customer_name,
			email_id=(email_id or "").strip() if email_changed else None,
			mobile_no=(mobile_no or "").strip() if mobile_changed else None,
			custom_first_name=first or customer.get("custom_first_name"),
			custom_last_name=last or customer.get("custom_last_name"),
			custom_is_publish=customer.get("custom_is_publish") or 0,
			customer_group=customer.customer_group,
			territory=customer.territory,
			company=company,
			pos_profile=pos_profile,
			exclude_customer=name,
		)
		found = (existing or {}).get("existing_customer")
		if found and found.get("name") != name:
			return {
				"already_exists": True,
				"message": existing.get("message") or _("A customer with this email already exists."),
				"existing_customer": found,
			}

	validate_customer_create(
		customer_name=customer_name or customer.customer_name,
		email_id=customer.email_id if email_id is None else email_id,
		mobile_no=customer.mobile_no if mobile_no is None else mobile_no,
		custom_first_name=first or customer.get("custom_first_name"),
		custom_last_name=last or customer.get("custom_last_name"),
		custom_is_publish=customer.get("custom_is_publish") or 0,
	)

	if customer_name is not None:
		customer.customer_name = customer_name
	if customer_group:
		customer.customer_group = _resolve_leaf_customer_group(customer_group)
	if territory:
		customer.territory = _resolve_leaf_territory(territory)
	if custom_governorate is not None and meta.has_field("custom_governorate"):
		customer.custom_governorate = custom_governorate or None
	if custom_district is not None and meta.has_field("custom_district"):
		customer.custom_district = custom_district or None
	if first and meta.has_field("custom_first_name"):
		customer.custom_first_name = first
	if last and meta.has_field("custom_last_name"):
		customer.custom_last_name = last

	resolved_email = customer.email_id if email_id is None else (email_id or "").strip()
	resolved_mobile = customer.mobile_no if mobile_no is None else (mobile_no or "").strip()
	if email_id is not None:
		customer.email_id = resolved_email
		if meta.has_field("custom_email"):
			customer.custom_email = resolved_email
	if mobile_no is not None:
		customer.mobile_no = resolved_mobile

	update_hooks = frappe.get_hooks("pos_next_customer_after_update") or []
	if update_hooks:
		frappe.flags.skip_magento_customer_sync = True
	try:
		sync_primary_contact(
			customer,
			email_id=None if email_id is None else resolved_email,
			mobile_no=None if mobile_no is None else resolved_mobile,
			first_name=first or None,
			last_name=last or None,
		)
		customer.save()
		if update_hooks:
			after_customer_update(
				customer,
				email_id=resolved_email,
				mobile_no=resolved_mobile,
				custom_first_name=first or customer.get("custom_first_name"),
				custom_last_name=last or customer.get("custom_last_name"),
			)
	finally:
		frappe.flags.skip_magento_customer_sync = False

	customer.reload()
	out = customer.as_dict()
	sync_error = get_customer_sync_error(customer.name)
	if sync_error:
		out["external_sync_error"] = sync_error
	return out


def sync_primary_contact(
	customer,
	email_id=None,
	mobile_no=None,
	first_name=None,
	last_name=None,
):
	"""Update the primary Contact so Customer email_id / mobile_no stay in sync.

	These Customer fields are fetched from customer_primary_contact. Changing
	them on Customer alone is reverted on save. Returns True when the Contact
	was saved.
	"""
	contact_name = customer.get("customer_primary_contact") or frappe.db.get_value(
		"Customer", customer.name, "customer_primary_contact"
	)
	if not contact_name:
		# Customer.on_update.create_primary_contact creates one when email/mobile are set.
		return False

	contact = frappe.get_doc("Contact", contact_name)
	changed = False

	if email_id is not None:
		email_id = (email_id or "").strip()
		changed = set_contact_primary_email(contact, email_id) or changed
		if (contact.email_id or "") != email_id:
			contact.email_id = email_id
			changed = True

	if mobile_no is not None:
		mobile_no = (mobile_no or "").strip()
		changed = set_contact_primary_mobile(contact, mobile_no) or changed
		if (contact.mobile_no or "") != mobile_no:
			contact.mobile_no = mobile_no
			changed = True

	if first_name:
		first_name = first_name.strip()
		if contact.first_name != first_name:
			contact.first_name = first_name
			changed = True
	if last_name is not None:
		last_name = (last_name or "").strip()
		if contact.last_name != last_name:
			contact.last_name = last_name
			changed = True

	if changed:
		contact.save(ignore_permissions=True)
	return changed


def set_contact_primary_email(contact, email_id):
	"""Set or replace the Contact's primary email. Returns whether a child row changed."""
	changed = False
	primary = None
	for row in contact.email_ids:
		if not row.is_primary:
			continue
		if primary is None:
			primary = row
			continue
		row.is_primary = 0
		changed = True

	if email_id:
		if primary:
			if (primary.email_id or "").strip() != email_id:
				primary.email_id = email_id
				changed = True
			if not primary.is_primary:
				primary.is_primary = 1
				changed = True
		else:
			contact.append("email_ids", {"email_id": email_id, "is_primary": 1})
			changed = True
	elif primary:
		contact.remove(primary)
		changed = True
	return changed


def set_contact_primary_mobile(contact, mobile_no):
	"""Set or replace the Contact's primary mobile number. Returns whether a child row changed."""
	changed = False
	primary = None
	for row in contact.phone_nos:
		if not row.is_primary_mobile_no:
			continue
		if primary is None:
			primary = row
			continue
		row.is_primary_mobile_no = 0
		changed = True

	if mobile_no:
		if primary:
			if (primary.phone or "").strip() != mobile_no:
				primary.phone = mobile_no
				changed = True
			if not primary.is_primary_mobile_no:
				primary.is_primary_mobile_no = 1
				changed = True
		else:
			contact.append(
				"phone_nos",
				{"phone": mobile_no, "is_primary_mobile_no": 1},
			)
			changed = True
	elif primary:
		contact.remove(primary)
		changed = True
	return changed


# //// Neoffice — everything below is the meta-driven customer editor, added by the fork. Upstream
# //// had a small quick-create popup only, so editing a customer meant leaving the POS for the
# //// desk — unusable on a tablet / PWA till. get_customer_form / save_customer_form build a
# //// tabbed form from the Customer doctype meta (custom fields included, child tables and non-
# //// renderable fieldtypes skipped) and reuse neoffice_theme for addresses, contacts and the ID-
# //// follows-title rename (82fbfd9e, 970934de and 5221894d, 2026-07-10).
# ////  meta-driven full customer edit for the POS (dialog, stays in the SPA)
# Field types we can render as inputs in the POS edit dialog. Child tables,
# HTML, attachments, etc. are intentionally skipped to keep the dialog clean.
_RENDERABLE_FIELDTYPES = {
	"Data",
	"Small Text",
	"Text",
	"Long Text",
	"Text Editor",
	"Select",
	"Check",
	"Link",
	"Int",
	"Float",
	"Currency",
	"Percent",
	"Date",
	"Datetime",
	"Time",
	"Phone",
	"Read Only",
}

# Internal / CRM-linkage fields that are pure noise for a cashier editing a
# customer — skipped even though they are renderable field types.
_SKIP_FIELDNAMES = {
	"lead_name",
	"opportunity_name",
	"prospect_name",
	"represents_company",
	"is_internal_customer",
	"companies",
	"objects",
}


def _label(text):
	"""Translate a label and decode HTML entities (some doctype labels such as
	'Address &amp; Contact' come HTML-escaped and would render literally)."""
	import html

	if not text:
		return ""
	return html.unescape(_(text))


# The POS edit dialog only needs the identity fields — cashiers manage
# addresses/contacts through the dedicated tab, and Tax/Accounting/Sales Team/
# Settings are not their concern. Filter by the doctype's raw (English) labels.
_ALLOWED_TAB_LABELS = {"Details"}
_SKIP_SECTION_LABELS = {"More Information"}


def _customer_form_layout():
	"""Build the grouped (tab -> section -> fields) layout of the Customer
	doctype, keeping only the identity fields cashiers edit (the "Details" tab
	minus its "More Information" section). Empty tabs/sections are dropped."""
	meta = frappe.get_meta("Customer")

	tabs = []
	cur_tab = {"label": _("Details"), "sections": []}
	cur_tab_raw = "Details"
	cur_section = {"label": "", "fields": []}
	cur_section_raw = ""

	def flush_section():
		if cur_section["fields"]:
			cur_tab["sections"].append(dict(cur_section))

	def flush_tab():
		flush_section()
		if cur_tab["sections"]:
			tabs.append(dict(cur_tab))

	for df in meta.fields:
		if df.fieldtype == "Tab Break":
			flush_tab()
			cur_tab_raw = df.label or ""
			cur_tab = {"label": _label(df.label), "sections": []}
			cur_section = {"label": "", "fields": []}
			cur_section_raw = ""
		elif df.fieldtype == "Section Break":
			flush_section()
			cur_section_raw = df.label or ""
			cur_section = {"label": _label(df.label), "fields": []}
		elif df.fieldtype == "Column Break":
			continue
		elif (
			df.fieldtype in _RENDERABLE_FIELDTYPES and not df.hidden and df.fieldname not in _SKIP_FIELDNAMES
		):
			# Only keep the allowed tab, skipping the noisy sections.
			if cur_tab_raw not in _ALLOWED_TAB_LABELS:
				continue
			if cur_section_raw in _SKIP_SECTION_LABELS:
				continue
			cur_section["fields"].append(
				{
					"fieldname": df.fieldname,
					"label": _label(df.label) if df.label else df.fieldname,
					"fieldtype": df.fieldtype,
					"options": df.options,
					"reqd": int(df.reqd or 0),
					"read_only": int(df.read_only or 0),
					"depends_on": df.depends_on or "",
					"description": _label(df.description),
				}
			)

	flush_tab()
	return tabs


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_customer_form(customer: str | None):
	"""Return the Customer values + a grouped, meta-driven field layout for the
	POS full-edit dialog. Custom fields are included automatically; child tables
	and other non-editable field types are omitted."""
	if not customer:
		frappe.throw(_("Customer is required"))
	if not frappe.has_permission("Customer", "read", doc=customer):
		frappe.throw(_("You are not permitted to view this customer"), frappe.PermissionError)

	doc = frappe.get_doc("Customer", customer)
	tabs = _customer_form_layout()

	values = {"name": doc.name}
	for tab in tabs:
		for section in tab["sections"]:
			for field in section["fields"]:
				values[field["fieldname"]] = doc.get(field["fieldname"])

	return {"name": doc.name, "tabs": tabs, "values": values}


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def save_customer_form(customer: str | None, values):
	"""Persist edited values back onto the Customer doc. Only writable,
	non-table fields are applied; the doc's own validation runs on save."""
	import json

	if not customer:
		frappe.throw(_("Customer is required"))
	if isinstance(values, str):
		values = json.loads(values)
	refuse_a_change_of_the_customer(customer)  # //// Neoffice — see `update_customer`
	if not frappe.has_permission("Customer", "write", doc=customer):
		frappe.throw(_("You are not permitted to edit this customer"), frappe.PermissionError)

	meta = frappe.get_meta("Customer")
	writable = {
		df.fieldname
		for df in meta.fields
		if df.fieldtype in _RENDERABLE_FIELDTYPES
		and df.fieldtype != "Read Only"
		and not df.read_only
		and df.fieldname not in _SKIP_FIELDNAMES
	}

	doc = frappe.get_doc("Customer", customer)
	for fieldname, value in values.items():
		if fieldname in writable:
			doc.set(fieldname, value)
	doc.save()

	# Rename the Customer ID to follow its name, mirroring the neoffice_theme
	# desk behaviour ("Auto-rename Customer ID quand le nom du client change"):
	# only when the name actually diverged and the target name is free.
	final_name = _rename_customer_to_name(doc)

	doc = frappe.get_doc("Customer", final_name)
	return {
		"name": doc.name,
		"customer_name": doc.customer_name,
		"mobile_no": doc.mobile_no,
		"email_id": doc.email_id,
		"customer_group": doc.customer_group,
		"territory": doc.territory,
		"customer_type": doc.customer_type,
		"primary_address": doc.get("primary_address"),
	}


def _rename_customer_to_name(doc):
	"""If the customer_name no longer matches the record's ID, rename the ID to
	follow it (same rule as the desk). Returns the (possibly new) name."""
	new_name = (doc.customer_name or "").strip()
	if not new_name or new_name == doc.name:
		return doc.name
	if frappe.db.exists("Customer", new_name):
		frappe.throw(
			_(
				"A customer named {0} already exists. Rename it manually to merge or choose another name."
			).format(new_name)
		)
	from frappe.model.rename_doc import update_document_title

	update_document_title(doctype="Customer", docname=doc.name, name=new_name)
	return new_name


# //// Neoffice — ignore_permissions added (#790 follow-up): a record saved through the till's
# //// guarded path for a cashier without rights on it is renamed on the same terms.
def _rename_to_expected(doctype, name, ignore_permissions=False):
	"""Rename an Address/Contact so its ID follows its title, reusing
	neoffice_theme's expected_document_name + the native rename flow. Returns
	the final name; degrades gracefully if neoffice_theme is absent."""
	try:
		from neoffice_theme.contacts import expected_document_name
	except Exception:
		return name
	target = expected_document_name(doctype, name)
	if target and target != name:
		# //// Neoffice — the record was just saved through the till's guarded path for a cashier
		# //// without rights on it (see the address book block above); update_document_title
		# //// would refuse that cashier its rename. The model function, not the frappe.rename_doc
		# //// endpoint: our frappe fork takes ignore_permissions off that endpoint, as upstream has it
		# //// (neoffice-maintenance#1758).
		if ignore_permissions:
			from frappe.model.rename_doc import rename_doc

			return rename_doc(doctype=doctype, old=name, new=target, ignore_permissions=True)
		from frappe.model.rename_doc import update_document_title

		update_document_title(doctype=doctype, docname=name, name=target)
		return target
	return name


@frappe.whitelist()
def get_customer_addresses_contacts(customer):
	"""Return the customer's addresses (rendered) and contacts for the POS
	address/contact manager. Reuses the neoffice_theme endpoints."""
	if not customer:
		frappe.throw(_("Customer is required"))
	if not frappe.has_permission("Customer", "read", doc=customer):
		frappe.throw(_("You are not permitted to view this customer"), frappe.PermissionError)

	addresses, contacts = [], []
	try:
		from neoffice_theme.events import get_customer_addresses, get_customer_contacts

		addresses = get_customer_addresses(customer) or []
		contacts = get_customer_contacts(customer) or []
	except Exception:
		frappe.log_error("POS address/contact fetch failed", frappe.get_traceback())
	return {"addresses": addresses, "contacts": contacts}


@frappe.whitelist()
def save_customer_address(customer, fields, address_name=None):
	"""Create/update an Address for the customer (reusing neoffice_theme) and
	then rename its ID to follow the title — the same flow as the desk."""
	if not customer:
		frappe.throw(_("Customer is required"))
	refuse_a_change_of_the_customer(customer)  # //// Neoffice — see `update_customer`
	if not frappe.has_permission("Customer", "write", doc=customer):
		frappe.throw(_("You are not permitted to edit this customer"), frappe.PermissionError)

	from neoffice_theme.events import save_customer_address as _save_address

	# //// Neoffice — a cashier without Address rights saves THIS customer's own address through
	# //// neoffice_theme's guarded save (see the address book block above).
	guarded = _theme_saver("save_customer_address") if _lacks_right("Address", address_name) else None
	if guarded:
		result = guarded(customer, fields, address_name, ignore_permissions=True)
	else:
		result = _save_address(customer, fields, address_name)
	name = (result or {}).get("name") if isinstance(result, dict) else result
	# //// Neoffice — renamed on the same terms as the guarded save above.
	return {"name": _rename_to_expected("Address", name, ignore_permissions=bool(guarded))}


@frappe.whitelist()
def save_customer_contact(customer, fields, contact_name=None):
	"""Create/update a Contact for the customer (reusing neoffice_theme) and
	then rename its ID to follow the full name — the same flow as the desk."""
	if not customer:
		frappe.throw(_("Customer is required"))
	refuse_a_change_of_the_customer(customer)  # //// Neoffice — see `update_customer`
	if not frappe.has_permission("Customer", "write", doc=customer):
		frappe.throw(_("You are not permitted to edit this customer"), frappe.PermissionError)

	from neoffice_theme.events import save_customer_contact as _save_contact

	# //// Neoffice — a cashier without Contact rights saves THIS customer's own contact through
	# //// neoffice_theme's guarded save (see the address book block above).
	guarded = _theme_saver("save_customer_contact") if _lacks_right("Contact", contact_name) else None
	if guarded:
		result = guarded(customer, fields, contact_name, ignore_permissions=True)
	else:
		result = _save_contact(customer, fields, contact_name)
	name = (result or {}).get("name") if isinstance(result, dict) else result
	# //// Neoffice — renamed on the same terms as the guarded save above.
	return {"name": _rename_to_expected("Contact", name, ignore_permissions=bool(guarded))}
