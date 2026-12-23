# Copyright (c) 2024, POS Next and contributors
# For license information, please see license.txt


import frappe
from frappe import _
from frappe.utils import cint

from pos_next.api.utilities import _parse_list_parameter, check_user_company


# //// Neoffice — the door a shift is opened through (NeoResto lot 1, task 5): `mode="restaurant"` is the entry NeoResto
# //// opens (/pos?mode=restaurant) and offers the restaurant tills, any other value the usual entry and the other tills.
# //// The rule and its fallbacks live in pos_next.restaurant.door; this function only passes the door on.
@frappe.whitelist()
def get_pos_profiles(mode: str | None = None):
	"""The POS Profiles (tills) the current user may open a shift at, through the door they came by.

	`mode="restaurant"` is the restaurant door: it offers the user's restaurant tills. Any other `mode` (none, empty,
	unknown) is the usual door: it offers the user's other tills. A user who has tills is never left with an empty list:
	where the door has none for them, they get all their tills. Each till says whether it is a restaurant till
	(`restaurant_mode`) and which restaurant it works for (`restaurant`).
	"""
	# //// Neoffice — the caller's own tills, for the till's shift opening, run by desk accounts: a desk
	# //// account is required, like every till endpoint (cash_entry.require_system_user).
	from pos_next.api.cash_entry import require_system_user

	require_system_user()
	pos_profiles = frappe.db.sql(
		"""
		SELECT DISTINCT p.name, p.company, p.currency, p.warehouse,
			p.selling_price_list, p.write_off_account, p.write_off_cost_center
		FROM `tabPOS Profile` p
		INNER JOIN `tabPOS Profile User` u ON u.parent = p.name
		WHERE p.disabled = 0 AND u.user = %s
		ORDER BY p.name
		""",
		frappe.session.user,
		as_dict=1,
	)

	# //// Neoffice — the tills of the companies the caller is bound to, if he is (maintenance#2838): a till of another
	# //// company is refused when its shift opens (cash_entry.require_till_access), so it is not offered either.
	from pos_next.api.cash_entry import of_the_bound_companies

	pos_profiles = of_the_bound_companies(pos_profiles)

	# //// Neoffice — only the tills of the door the cashier came through, each told whether it is a restaurant till
	# //// (pos_next.restaurant.door, NeoResto lot 1, task 5); upstream answered every till of the user.
	from pos_next.restaurant.door import offer_at_the_door

	return offer_at_the_door(pos_profiles, mode)


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_pos_profile_data(pos_profile: str | None):
	"""Get detailed POS Profile data with hierarchical item groups for instant UI rendering."""
	if not pos_profile:
		frappe.throw(_("POS Profile is required"))

	# Check if user has access to this POS Profile
	has_access = frappe.db.exists("POS Profile User", {"parent": pos_profile, "user": frappe.session.user})

	if not has_access:
		frappe.throw(_("You don't have access to this POS Profile"))

	profile_doc = frappe.get_doc("POS Profile", pos_profile)
	# //// Neoffice — what the till reads of its company, not the whole document (shifts.company_of_the_till,
	# //// maintenance#2296).
	from pos_next.api.shifts import company_of_the_till

	company_doc = company_of_the_till(profile_doc.company)

	# Get POS Settings for this profile
	pos_settings = get_pos_settings(pos_profile)

	# Get hierarchical item groups (with child_groups info) in same call
	# This eliminates a separate API call to get_item_groups
	# //// Neoffice — inside the item endpoints' in-process scope (items._till_only): get_pos_settings
	# //// above has checked the caller's access to this till (cash_entry.require_till_access).
	from pos_next.api.items import get_item_groups, in_process_item_reads

	with in_process_item_reads():
		item_groups_with_hierarchy = get_item_groups(pos_profile)

	return {
		"pos_profile": profile_doc,
		"company": company_doc,
		"pos_settings": pos_settings,
		"item_groups_hierarchy": item_groups_with_hierarchy,  # NEW: includes child_groups
		"print_settings": {
			"auto_print": profile_doc.get("print_receipt_on_order_complete", 0),
			"print_format": profile_doc.get("print_format"),
			"letter_head": profile_doc.get("letter_head"),
		},
	}


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_pos_settings(pos_profile: str | None):
	"""Get POS Settings for a given POS Profile"""
	# //// Neoffice — the till's settings: only the till's users pass (cash_entry.require_till_access);
	# //// with no profile, a desk account still gets the defaults below. get_pos_profile_data calls it
	# //// for its own till.
	from pos_next.api.cash_entry import require_till_access

	require_till_access(pos_profile, profile_optional=True)
	# //// Neoffice — the fallback settings come from the restaurant's mode (default_settings), not from the constant.
	from pos_next.api.constants import POS_SETTINGS_FIELDS, merge_pos_settings
	from pos_next.restaurant.mode import default_settings

	if not pos_profile:
		# //// Neoffice — the defaults a till falls back on (no profile, a read that failed) are told whether the site runs
		# //// NeoResto like every other answer of this function (NeoResto lot 1, task 4, fix round 1).
		return default_settings()

	try:
		# Get POS Settings linked to this POS Profile
		row = frappe.db.get_value(
			"POS Settings", {"pos_profile": pos_profile, "enabled": 1}, POS_SETTINGS_FIELDS, as_dict=True
		)
		pos_settings = merge_pos_settings(row)

		from pos_next.integrations.registry import extend_bootstrap_settings

		extend_bootstrap_settings(pos_settings, pos_profile)
		return pos_settings
	except Exception:
		frappe.log_error(frappe.get_traceback(), "Get POS Settings Error")
		# //// Neoffice — the defaults, told whether the site runs NeoResto (see above).
		return default_settings()


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_payment_methods(pos_profile: str | None):
	"""Get available payment methods from POS Profile with optimized queries"""
	# //// Neoffice — the till's payment methods: only the till's users pass
	# //// (cash_entry.require_till_access), checked before the try below, which would turn the refusal
	# //// into an error and log it.
	from pos_next.api.cash_entry import require_till_access

	require_till_access(pos_profile, profile_optional=True)
	try:
		# Validate pos_profile parameter
		if not pos_profile:
			frappe.throw(_("POS Profile is required"))

		# Get company from POS Profile
		company = frappe.db.get_value("POS Profile", pos_profile, "company")

		from frappe.query_builder import DocType
		from frappe.query_builder.functions import Coalesce

		POSPaymentMethod = DocType("POS Payment Method")
		ModeOfPayment = DocType("Mode of Payment")
		ModeOfPaymentAccount = DocType("Mode of Payment Account")
		Account = DocType("Account")

		# Single query with JOINs to get payment methods with type and account info
		query = (
			frappe.qb.from_(POSPaymentMethod)
			.left_join(ModeOfPayment)
			.on(POSPaymentMethod.mode_of_payment == ModeOfPayment.name)
			.left_join(ModeOfPaymentAccount)
			.on(
				(ModeOfPaymentAccount.parent == ModeOfPayment.name)
				& (ModeOfPaymentAccount.company == company)
			)
			.left_join(Account)
			.on(Account.name == ModeOfPaymentAccount.default_account)
			.select(
				POSPaymentMethod.mode_of_payment,
				POSPaymentMethod.default,
				POSPaymentMethod.allow_in_returns,
				Coalesce(ModeOfPayment.type, "Cash").as_("type"),
				Coalesce(Account.account_type, "").as_("account_type"),
			)
			.where(POSPaymentMethod.parent == pos_profile)
			.orderby(POSPaymentMethod.idx)
		)

		payment_methods = query.run(as_dict=True)
		# //// Neoffice — a method kept in another currency says it, with the rate of the session (asked on 2026-12-21)
		from pos_next.currency_payments import tell_the_methods

		return tell_the_methods(payment_methods, pos_profile)
	except Exception as e:
		frappe.log_error(frappe.get_traceback(), "Get Payment Methods Error")
		frappe.throw(_("Error fetching payment methods: {0}").format(str(e)))


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_receivable_accounts(pos_profile: str | None):
	"""Receivable accounts selectable for the "Pay on Receivable Account" feature.

	Lists every enabled, non-group Receivable account for the POS Profile's company,
	excluding the company default receivable account (already covered by the existing
	"Pay on Account" button). Returns an empty list when credit sales are not enabled
	for the profile, so the feature stays hidden behind the same gate.
	"""
	if not pos_profile:
		frappe.throw(_("POS Profile is required"))

	# //// Neoffice — the company's receivable accounts, read below with frappe.get_all: the same check as
	# //// the till's money endpoints (cash_entry.require_till_access, test_till_money_guards).
	from pos_next.api.cash_entry import require_till_access

	require_till_access(pos_profile)

	company = frappe.db.get_value("POS Profile", pos_profile, "company")
	if not company:
		return []

	allow_credit_sale = cint(
		frappe.db.get_value("POS Settings", {"pos_profile": pos_profile}, "allow_credit_sale")
	)
	if not allow_credit_sale:
		return []

	default_ar = frappe.get_cached_value("Company", company, "default_receivable_account")

	accounts = frappe.get_all(
		"Account",
		filters={
			"company": company,
			"account_type": "Receivable",
			"is_group": 0,
			"disabled": 0,
		},
		fields=["name", "account_name", "account_currency"],
		order_by="account_name asc",
	)

	return [a for a in accounts if a.name != default_ar]


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_taxes(pos_profile: str | None):
	"""Get tax configuration from POS Profile"""
	# //// Neoffice — the till's tax rows and their accounts: only the till's users pass
	# //// (cash_entry.require_till_access), checked before the try below, which would swallow the refusal
	# //// into an empty answer and log it.
	from pos_next.api.cash_entry import require_till_access

	require_till_access(pos_profile, profile_optional=True)
	try:
		if not pos_profile:
			return []

		# Get the POS Profile
		profile_doc = frappe.get_cached_doc("POS Profile", pos_profile)
		taxes_and_charges = getattr(profile_doc, "taxes_and_charges", None)

		if not taxes_and_charges:
			return []

		# Get the tax template
		template_doc = frappe.get_cached_doc("Sales Taxes and Charges Template", taxes_and_charges)

		# Extract tax rows
		taxes = []
		for tax_row in template_doc.taxes:
			taxes.append(
				{
					"account_head": tax_row.account_head,
					"charge_type": tax_row.charge_type,
					"rate": tax_row.rate,
					"description": tax_row.description,
					"included_in_print_rate": getattr(tax_row, "included_in_print_rate", 0),
					"idx": tax_row.idx,
					# //// Neoffice — what ERPNext also reads of a row to compute it: the row a « previous row » charge
					# //// stands on, and the amount of an « Actual » one. The till computes the invoice's taxes the way
					# //// ERPNext does, to the cent (NeoResto lot 1, Ruling 70; POS utils/invoiceTaxes.js).
					"row_id": tax_row.get("row_id"),
					"tax_amount": tax_row.get("tax_amount") or 0,
				}
			)

		return taxes
	except Exception:
		frappe.log_error(frappe.get_traceback(), "Get Taxes Error")
		# Return empty array instead of throwing - taxes are optional
		return []


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_warehouses(pos_profile: str | None):
	"""Get all warehouses for the company in POS Profile"""
	# //// Neoffice — the till's warehouses: only the till's users pass (cash_entry.require_till_access),
	# //// checked before the try below, which would swallow the refusal into an empty answer and log it.
	from pos_next.api.cash_entry import require_till_access

	require_till_access(pos_profile, profile_optional=True)
	try:
		if not pos_profile:
			return []

		# Get the company from POS Profile
		company = frappe.db.get_value("POS Profile", pos_profile, "company")

		if not company:
			return []

		# Get all active warehouses for the company
		warehouses = frappe.get_list(
			"Warehouse",
			filters={"company": company, "disabled": 0, "is_group": 0},
			fields=["name", "warehouse_name"],
			order_by="warehouse_name",
			limit_page_length=0,
		)

		# Return warehouses with human-readable names
		return warehouses
	except Exception:
		frappe.log_error(frappe.get_traceback(), "Get Warehouses Error")
		return []


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_default_customer(pos_profile: str | None):
	"""Get the default customer configured in POS Profile"""
	# //// Neoffice — the till's default customer and its group: only the till's users pass
	# //// (cash_entry.require_till_access), checked before the try below, which would swallow the refusal
	# //// into an empty answer and log it.
	from pos_next.api.cash_entry import require_till_access

	require_till_access(pos_profile, profile_optional=True)
	try:
		if not pos_profile:
			return {"customer": None}

		# Get the default customer from POS Profile
		default_customer = frappe.db.get_value("POS Profile", pos_profile, "customer")

		if default_customer:
			# Get customer details
			customer_doc = frappe.get_doc("Customer", default_customer)
			return {
				"customer": default_customer,
				"customer_name": customer_doc.customer_name,
				"customer_group": customer_doc.customer_group,
			}

		return {"customer": None}
	except Exception:
		frappe.log_error(frappe.get_traceback(), "Get Default Customer Error")
		return {"customer": None}


# //// Neoffice — no longer a web endpoint (NeoResto lot 1, task 13, fix round 1): the till's warehouse is
# //// saved with its other settings through pos_next.till_settings.api.save_till_settings (the warehouses of
# //// the till's company, one transaction with the rest). Upstream's settings dialog was the only caller of
# //// this door. Kept for in-process callers (tests).
def update_warehouse(pos_profile, warehouse):
	"""Update warehouse in POS Profile"""
	# //// Neoffice — the till's warehouse is one of its settings, which are its managers' (product owner, 30.10.2026):
	# //// lot 0's till managers only, refused before the try below, which would turn the refusal into "Error updating
	# //// warehouse" (#1967).
	from pos_next.api.cash_entry import require_till_manager

	require_till_manager()
	try:
		if not pos_profile:
			frappe.throw(_("POS Profile is required"))

		if not warehouse:
			frappe.throw(_("Warehouse is required"))

		# Check if user has access to this POS Profile
		has_access = frappe.db.exists(
			"POS Profile User", {"parent": pos_profile, "user": frappe.session.user}
		)

		if not has_access and not frappe.has_permission("POS Profile", "write"):
			frappe.throw(_("You don't have permission to update this POS Profile"))

		# Get POS Profile to check company
		profile_doc = frappe.get_doc("POS Profile", pos_profile)

		# Validate warehouse exists and is active
		warehouse_doc = frappe.get_doc("Warehouse", warehouse)
		if warehouse_doc.disabled:
			frappe.throw(_("Warehouse {0} is disabled").format(warehouse))

		# Validate warehouse belongs to same company
		if warehouse_doc.company != profile_doc.company:
			frappe.throw(
				_("Warehouse {0} belongs to {1}, but POS Profile belongs to {2}").format(
					warehouse, warehouse_doc.company, profile_doc.company
				)
			)

		# Update the POS Profile
		profile_doc.warehouse = warehouse
		profile_doc.save()

		return {"success": True, "message": _("Warehouse updated successfully"), "warehouse": warehouse}
	except Exception as e:
		frappe.log_error(frappe.get_traceback(), "Update Warehouse Error")
		frappe.throw(_("Error updating warehouse: {0}").format(str(e)))


@frappe.whitelist()
def get_wallet_payment_flags(methods):
	"""
	Get is_wallet_payment flags for multiple payment methods in a single query.

	Args:
		methods: List of mode_of_payment names (can be JSON string or list)

	Returns:
		Dict mapping mode_of_payment name to is_wallet_payment flag
	"""
	import json

	# //// Neoffice — the till's reads answer to their caller (neoffice-maintenance#1971): upstream's function answered any signed-in account.
	# //// A desk account that works at a till, like the other reads of the till.
	from pos_next.api.cash_entry import require_till_user

	require_till_user()

	if not methods:
		return {}

	# Parse JSON string if needed
	if isinstance(methods, str):
		try:
			methods = json.loads(methods)
		except json.JSONDecodeError:
			return {}

	if not isinstance(methods, list) or len(methods) == 0:
		return {}

	from frappe.query_builder import DocType

	ModeOfPayment = DocType("Mode of Payment")

	query = (
		frappe.qb.from_(ModeOfPayment)
		.select(ModeOfPayment.name, ModeOfPayment.is_wallet_payment)
		.where(ModeOfPayment.name.isin(methods))
	)

	results = query.run(as_dict=True)

	# Return as dict for easy lookup
	return {r["name"]: r["is_wallet_payment"] or 0 for r in results}


# //// Neoffice — added function (no upstream equivalent): the sales persons of the companies the cashier is bound to, for
# //// get_sales_persons. A person is of the company of her employee file; one with none (a chair rented) is everybody's. The bound
# //// is the till's own (cash_entry.bound_companies, maintenance#2838), read without the theme so that a CI without it keeps the
# //// rule; without a bound, nothing changes.
def _the_sales_persons_the_cashier_sees(sales_persons, till_company=None):
	employees = [row.get("employee") for row in sales_persons if row.get("employee")]
	if not employees:
		return sales_persons
	# //// Neoffice — the till's own bound, read without the theme (maintenance#2838)
	from pos_next.api.cash_entry import bound_companies

	allowed = bound_companies()
	# //// Neoffice — and the company of the till itself (neoffice-maintenance#3165): the list is read without the cashier's right on
	# //// Sales Person, so nothing else says whose people it holds; a site whose Sales Person has no company field (ours) says it through
	# //// the employee file only. A till of one company never offers the people of another, bound or not.
	if till_company:
		allowed = (
			[till_company] if allowed is None else [company for company in allowed if company == till_company]
		)
	elif allowed is None:
		return sales_persons
	company_of = dict(
		frappe.get_all(
			"Employee", filters={"name": ["in", employees]}, fields=["name", "company"], as_list=True
		)
	)
	return [
		row
		for row in sales_persons
		if not company_of.get(row.get("employee")) or company_of[row.get("employee")] in allowed
	]


# //// Neoffice — added function (no upstream equivalent): the sales persons a till offers, as get_sales_persons gives them before it
# //// marks which one is the cashier, so that what the till asks for and what it offers are one list (neoffice-maintenance#3109): a till
# //// that asks for a person asks for one only where somebody can be chosen. Read without the cashier's rights, see below.
def the_sellers_a_till_offers(pos_profile: str, with_rates: bool = False) -> list[dict]:
	filters = {
		"enabled": 1,
		"is_group": 0,  # Only get individual sales persons, not group nodes
	}

	company = frappe.db.get_value("POS Profile", pos_profile, "company")
	if frappe.db.has_column("Sales Person", "company") and company:
		filters["company"] = company

	# //// Neoffice — a till lists the sales persons of its company, not the ones the cashier is linked to. Frappe puts a User
	# //// Permission on the Employee of every user it creates one for (« create user permission », on by default), and a Sales Person is
	# //// linked to an Employee: the list then held the cashier's own card alone, so a hairdresser could never name the colleague who did
	# //// the work. And a cashier who holds the till role alone has no right to read Sales Person at all: every opening of a till that
	# //// uses sellers answered her a 403 (neoffice-maintenance#3165). The list is read here without those rights, after the access to
	# //// the POS Profile (checked by the callers), the picker fields only, the persons of the company of the till only (below), and the
	# //// rates only for whoever may read them: no right is given to the role. Remove if upstream stops reading this list with the cashier's rights.
	sales_persons = frappe.get_all(
		"Sales Person",
		filters=filters,
		fields=["name", "sales_person_name", "employee"] + (["commission_rate"] if with_rates else []),
		order_by="sales_person_name",
		limit_page_length=0,
	)

	# //// Neoffice — a cashier bound to some companies by a User Permission on « Company » (a business of several companies, the
	# //// desk's own bound) is offered the sales persons of those companies only: the list named every person of the site, those
	# //// of the other companies too (neoffice-maintenance#2772). The bound is read here, and the till's own company is the other
	# //// bound (neoffice-maintenance#3165).
	sales_persons = _the_sales_persons_the_cashier_sees(sales_persons, till_company=company)

	# //// Neoffice — a person who rents her chair (an account the salon's planning declares independent, NeoSalon lot G13) is never offered as the
	# //// seller of a line: what she does is hers, not the salon's (product owner, 10.11.2026). The site declares them through a hook; a site that
	# //// declares none changes nothing. Remove if the salon mode leaves the till.
	from pos_next.api.appointments import without_independents

	return without_independents(sales_persons)


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_sales_persons(pos_profile: str | None = None):
	"""Get all active individual sales persons (not groups) for POS.

	Returns only the picker fields. Item / Item Group / Brand commission overrides
	are resolved server-side when the invoice is saved
	(``pos_next.pos_next.utils.sales_person_commission``), so they are not sent.
	"""
	if not pos_profile:
		frappe.throw(_("POS Profile is required"))

	has_access = frappe.db.exists("POS Profile User", {"parent": pos_profile, "user": frappe.session.user})
	if not has_access:
		frappe.throw(_("You don't have access to this POS Profile"))

	# //// Neoffice — the till preloads the sales persons at every load, whether or not the profile uses them: a profile that does
	# //// not use sales persons has nothing to list (neoffice-maintenance#2087). Remove if upstream stops preloading the list for a
	# //// profile that disables sales persons.
	from pos_next.pos_next.utils.sales_person_commission import sales_persons_enabled

	if not sales_persons_enabled(pos_profile):
		return []

	# //// Neoffice — what a colleague earns is not for a cashier to read: the picker showed « 10 % comm. » beside each name, and in a
	# //// salon a hairdresser would read the pay terms of the others (product owner, 09.11.2026: « oui, le cacher »). The rate is
	# //// kept for the till managers; the till never needs it (the server resolves every rate itself when the invoice is saved), so it
	# //// is not even read for anyone else.
	from pos_next.api.cash_entry import is_till_manager

	may_read_the_rates = is_till_manager()
	sales_persons = the_sellers_a_till_offers(pos_profile, with_rates=may_read_the_rates)

	# //// Neoffice — which one is the cashier (the Sales Person whose Employee is this user), so that the till offers him first
	# //// instead of an empty field: « if I open the till with an employee account, the person is already chosen » (product owner,
	# //// 09.11.2026). `is_mine` is added to each row, nothing else changes in the answer.
	mine = set(
		frappe.get_all("Employee", filters={"user_id": frappe.session.user, "status": "Active"}, pluck="name")
	)
	# //// Neoffice — the flag is added to every row (see above), and the rate withheld from whoever may not read it
	for row in sales_persons:
		row["is_mine"] = 1 if row.get("employee") and row["employee"] in mine else 0
		if not may_read_the_rates:
			row["commission_rate"] = None

	# //// Neoffice — the list is the one the till offers (the_sellers_a_till_offers), marked and with the rates withheld (neoffice-maintenance#3165)
	return sales_persons


@frappe.whitelist()
def get_create_pos_profile(*args, **kwargs):
	"""
	Get selection data for creating POS Profile

	Returns:
		- warehouses: Available warehouses for user's company
		- customers: Available customers
		- currencies: Available currencies
		- payments: Available payment methods (Mode of Payment)
		- write_off_accounts: Available accounts for write-off
		- write_off_cost_centers: Available cost centers
		- applicable_for_users: Available users
		- posa_cash_mode_of_payment: Cash payment methods
		- item_groups: Available item groups
		- customer_groups: Available customer groups
		- brands: Available brands
	"""
	try:
		user_company = check_user_company()
		user_company = user_company.get("company")
		if not user_company:
			frappe.throw(_("User must have a company assigned"))

		warehouses = frappe.get_list(
			"Warehouse",
			filters={"disabled": 0, "is_group": 0, "company": user_company},
			fields=["name"],
			order_by="name",
		)
		customers = frappe.get_list(
			"Customer",
			filters={"disabled": 0},
		)

		currencies = frappe.get_list(
			"Currency",
			filters={"enabled": 1},
			fields=["name", "currency_name", "symbol"],
		)

		payments = frappe.get_list("Mode of Payment")

		posa_cash_mode_of_payment = payments

		write_off_accounts = frappe.get_list(
			"Account",
			filters={"report_type": "Profit and Loss", "disabled": 0, "is_group": 0, "company": user_company},
		)

		write_off_cost_centers = frappe.get_list(
			"Cost Center",
			filters={"is_group": 0, "disabled": 0, "company": user_company},
		)

		applicable_for_users = frappe.get_list(
			"User",
			filters={
				"enabled": 1,
			},
			fields=["name", "full_name"],
			order_by="full_name",
		)
		item_groups = frappe.get_list(
			"Item Group",
			filters={"is_group": 0},
		)

		customer_groups = frappe.get_list(
			"Customer Group",
			filters={"is_group": 0},
		)
		brands = frappe.get_list(
			"Brand",
			order_by="name",
		)
		data = {
			"warehouses": warehouses,
			"customers": customers,
			"currencies": currencies,
			"payments": payments,
			"write_off_accounts": write_off_accounts,
			"write_off_cost_centers": write_off_cost_centers,
			"applicable_for_users": applicable_for_users,
			"posa_cash_mode_of_payment": posa_cash_mode_of_payment,
			"item_groups": item_groups,
			"customer_groups": customer_groups,
			"brands": brands,
			"apply_discount_on_options": [
				{"value": "Grand Total", "label": "Grand Total"},
				{"value": "Net Total", "label": "Net Total"},
			],
		}
		return data

	except Exception as e:
		frappe.throw(_("Error getting create POS profile: {0}").format(str(e)))


@frappe.whitelist()
def create_pos_profile(*arg, **parameters):
	"""
	Create a new POS Profile

	Required fields:
		- __newname: POS Profile name
		- currency: Currency code
		- warehouse: Warehouse name
		- payments: List of payment methods
		- write_off_account: Account name for write-off
		- write_off_cost_center: Cost center name
		- write_off_limit: Write-off limit amount

	Optional fields:
		- customer: Default customer
		- applicable_for_users: List of users
		- posa_cash_mode_of_payment: Cash payment method
		- item_groups: List of item groups (filters)
		- customer_groups: List of customer groups (filters)
		- brands: List of brands (filters)
		- apply_discount_on: Discount application method
	"""

	# Extract list parameters
	payments = parameters.pop("payments", [])
	applicable_for_users = parameters.pop("applicable_for_users", [])
	item_groups = parameters.pop("item_groups", [])
	customer_groups = parameters.pop("customer_groups", [])
	brands = parameters.pop("brands", [])

	# parse list parameters
	payments = _parse_list_parameter(payments, "payments")
	applicable_for_users = _parse_list_parameter(applicable_for_users, "applicable_for_users")
	item_groups = _parse_list_parameter(item_groups, "item_groups")
	customer_groups = _parse_list_parameter(customer_groups, "customer_groups")
	brands = _parse_list_parameter(brands, "brands")

	# Get user's company
	user_company_data = check_user_company()
	user_company = user_company_data.get("company")

	if not user_company:
		frappe.throw(_("User must have a company assigned"))

	pos_profile = frappe.new_doc("POS Profile")
	pos_profile.company = user_company

	pos_profile.update(parameters)

	# Child tables
	if not payments or len(payments) == 0:
		frappe.throw(_("At least one payment method is required"))

	for payment in payments:
		if isinstance(payment, dict):
			pos_profile.append(
				"payments",
				{
					"mode_of_payment": payment.get("mode_of_payment"),
					"default": payment.get("default", 0),
					"allow_in_returns": payment.get("allow_in_returns", 0),
				},
			)
		elif isinstance(payment, str) and payment != "":
			pos_profile.append("payments", {"mode_of_payment": payment})

	if isinstance(applicable_for_users, list) and len(applicable_for_users) > 0:
		for user in applicable_for_users:
			if isinstance(user, dict):
				pos_profile.append(
					"applicable_for_users",
					{
						"user": user.get("user"),
						"default": user.get("default", 0),
					},
				)
			elif isinstance(user, str) and user != "":
				pos_profile.append("applicable_for_users", {"user": user})

	if isinstance(item_groups, list) and len(item_groups) > 0:
		for item_group in item_groups:
			item_group_name = item_group if isinstance(item_group, str) else item_group.get("item_group")
			pos_profile.append("item_groups", {"item_group": item_group_name})

	if isinstance(customer_groups, list) and len(customer_groups) > 0:
		for customer_group in customer_groups:
			customer_group_name = (
				customer_group if isinstance(customer_group, str) else customer_group.get("customer_group")
			)
			pos_profile.append("customer_groups", {"customer_group": customer_group_name})

	if isinstance(brands, list) and len(brands) > 0:
		for brand in brands:
			brand_name = brand if isinstance(brand, str) else brand.get("brand") or brand.get("name")
			if brand_name:
				pos_profile.append("custom_brands_table", {"brand": brand_name})

	pos_profile.insert()
	return pos_profile


@frappe.whitelist()
def update_pos_profile(*args, **parameters):
	"""
	Update an existing POS Profile

	Args:
		pos_profile: POS Profile name
		parameters: Update parameters (all optional)
	"""
	# Extract child table parameters BEFORE prepare_query_parameters filters them
	payments = parameters.pop("payments", None)
	applicable_for_users = parameters.pop("applicable_for_users", None)
	item_groups = parameters.pop("item_groups", None)
	customer_groups = parameters.pop("customer_groups", None)
	brands = parameters.pop("brands", None)
	pos_profile_name = parameters.pop("pos_profile_name", None)
	# parse list parameters
	payments = _parse_list_parameter(payments, "payments")
	applicable_for_users = _parse_list_parameter(applicable_for_users, "applicable_for_users")
	item_groups = _parse_list_parameter(item_groups, "item_groups")
	customer_groups = _parse_list_parameter(customer_groups, "customer_groups")
	brands = _parse_list_parameter(brands, "brands")

	# //// Neoffice — a name is a text: a dict would be read by `get_doc` as filters (maintenance#2296)
	if not isinstance(pos_profile_name, str):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	pos_profile = frappe.get_doc("POS Profile", pos_profile_name)

	# Update main fields
	if parameters:
		pos_profile.update(parameters)

	if payments is not None:
		pos_profile.payments = []
		for payment in payments:
			if isinstance(payment, dict):
				mode_of_payment = payment.get("mode_of_payment")
				if mode_of_payment:
					pos_profile.append(
						"payments",
						{
							"mode_of_payment": mode_of_payment,
							"default": payment.get("default", 0),
							"allow_in_returns": payment.get("allow_in_returns", 0),
						},
					)
			elif isinstance(payment, str) and payment:
				pos_profile.append("payments", {"mode_of_payment": payment})

	if applicable_for_users is not None:
		pos_profile.applicable_for_users = []
		for user in applicable_for_users:
			if isinstance(user, dict):
				user_name = user.get("user") or user.get("name")
				if user_name:
					pos_profile.append(
						"applicable_for_users", {"user": user_name, "default": user.get("default", 0)}
					)
			elif isinstance(user, str):
				pos_profile.append("applicable_for_users", {"user": user, "default": 0})

	if item_groups is not None:
		pos_profile.item_groups = []
		for item_group in item_groups:
			item_group_name = (
				item_group
				if isinstance(item_group, str)
				else item_group.get("item_group") or item_group.get("name")
			)
			if item_group_name:
				pos_profile.append("item_groups", {"item_group": item_group_name})

	if customer_groups is not None:
		pos_profile.customer_groups = []
		for customer_group in customer_groups:
			customer_group_name = (
				customer_group
				if isinstance(customer_group, str)
				else customer_group.get("customer_group") or customer_group.get("name")
			)
			if customer_group_name:
				pos_profile.append("customer_groups", {"customer_group": customer_group_name})

	if brands is not None:
		pos_profile.custom_brands_table = []
		for brand in brands:
			brand_name = brand if isinstance(brand, str) else brand.get("brand") or brand.get("name")
			if brand_name:
				pos_profile.append("custom_brands_table", {"brand": brand_name})

	pos_profile.save()

	# Invalidate cached POS filters so changes are reflected immediately in POS UI
	try:
		cache = frappe.cache()
		# Brands cache (used by pos_next.api.items.get_brands)
		cache.delete_value(f"pos_brands:{pos_profile.name}")
		# Item groups cache (used by pos_next.api.items.get_item_groups)
		cache.delete_value(f"pos_item_groups:{pos_profile.name}")
	except Exception:
		# Cache invalidation issues should not block updating the POS Profile
		frappe.log_error(frappe.get_traceback(), "POS Profile Cache Invalidation Error")

	return pos_profile


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def delete_pos_profile(pos_profile: str | None):
	"""
	Delete a POS Profile

	Args:
		pos_profile: POS Profile name
	"""
	pos_profile = frappe.get_doc("POS Profile", pos_profile)
	pos_profile.delete()
