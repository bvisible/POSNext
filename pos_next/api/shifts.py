# Copyright (c) 2024, POS Next and contributors
# For license information, please see license.txt


# //// Neoffice — the proof of a session (offline_proof, below)
import hmac
import json

import frappe
from frappe import _
from frappe.utils import cint, flt, get_datetime, nowdate, nowtime

from pos_next.api.security import ensure_desk_user, ensure_pos_user, is_pos_supervisor
from pos_next.api.utilities import get_wallet_payment_modes


# //// Neoffice — added (no upstream equivalent). What the till reads of its company: its name and its
# //// currency (useShift, posShift). The whole document went to a cashier who may not read Company: its
# //// credit limit, its sales target, its registration details and its default accounts (maintenance#2296).
def company_of_the_till(company):
	return frappe.db.get_value("Company", company, ["name", "default_currency"], as_dict=True)


# //// Neoffice — added (no upstream equivalent). A sale made without the network stays on its device, and names the session it was rung up in. A colleague who signed in on that device since could
# //// not send it: a sale is rung up in the session of the person who rings it up (invoices._require_till_document, 13.12.2026), and that rule stays (24.12.2026). The site gives the till that
# //// opens or finds its session a proof of it, which each of these sales carries: only a device that had that session can say it.
def offline_proof(shift) -> str:
	from frappe.utils.password import get_encryption_key

	return hmac.new(get_encryption_key().encode(), f"sales made without the network in {shift}".encode(), "sha256").hexdigest()


def proves_a_sale_of_the_shift(proof, shift, pos_profile) -> bool:
	"""Whether a sale of this till was made in this session, as `proof` says it."""
	if not (isinstance(proof, str) and isinstance(shift, str) and shift and hmac.compare_digest(proof.encode(), offline_proof(shift).encode())):
		return False
	return frappe.db.get_value("POS Opening Shift", shift, "pos_profile") == pos_profile


# //// Neoffice — added function (no upstream equivalent): see the call in get_opening_dialog_data.
def _flag_cash_modes(payment_methods):
	"""Set `is_cash` (1 or 0) on each POS Payment Method row: 1 when its Mode of Payment is of type Cash."""
	if not payment_methods:
		return
	mode_types = dict(
		frappe.get_all(
			"Mode of Payment",
			filters={"name": ["in", list({row["mode_of_payment"] for row in payment_methods})]},
			fields=["name", "type"],
			as_list=True,
		)
	)
	for row in payment_methods:
		row["is_cash"] = int(mode_types.get(row["mode_of_payment"]) == "Cash")


@frappe.whitelist()
def get_opening_dialog_data():
	"""Get data required for opening shift dialog"""
	ensure_desk_user()
	data = {}

	# Get POS Profiles where current user is defined in POS Profile User table
	pos_profiles_data = frappe.db.sql(
		"""
		SELECT DISTINCT p.name, p.company, p.currency, p.warehouse, p.selling_price_list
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

	pos_profiles_data = of_the_bound_companies(pos_profiles_data)

	# //// Neoffice — the window asks no amount of a person the till lists without a cash float (24.12.2026, pos_next.cash_float).
	from pos_next.cash_float import holds_no_float

	for profile in pos_profiles_data:
		profile["no_cash_float"] = int(holds_no_float(profile.name, frappe.session.user))

	data["pos_profiles_data"] = pos_profiles_data

	# Derive companies from accessible POS Profiles
	company_names = []
	for profile in pos_profiles_data:
		if profile.company and profile.company not in company_names:
			company_names.append(profile.company)
	data["companies"] = [{"name": c} for c in company_names]

	# Get payment methods for POS profiles (exclude wallet payment methods)
	pos_profiles_list = [p.name for p in pos_profiles_data]

	if pos_profiles_list:
		# Exclude wallet payment modes from opening balance
		wallet_modes = get_wallet_payment_modes()

		payment_filters = {"parent": ["in", pos_profiles_list]}
		if wallet_modes:
			payment_filters["mode_of_payment"] = ["not in", wallet_modes]

		data["payments_method"] = frappe.get_list(
			"POS Payment Method",
			filters=payment_filters,
			fields=["*"],
			limit_page_length=0,
			# //// Neoffice — in the order of the till's own table: upstream sorted by till only, so two cash drawers changed places from one
			# //// opening to the next (seen on 2026-12-22 on a till with two drawers).
			order_by="parent, idx",
			ignore_permissions=True,
		)

		# Set currency from pos profile
		# //// Neoffice — but a drawer the till keeps in another currency is counted in that one (asked on 2026-12-21, currency_drawers).
		from pos_next.currency_drawers import accepted, symbol_of

		drawers = {name: accepted(name) for name in pos_profiles_list}
		for mode in data["payments_method"]:
			mode["currency"] = frappe.get_cached_value("POS Profile", mode["parent"], "currency")
			# //// Neoffice — the currency of the drawer, and how it is written beside the amount (see above).
			drawer = drawers[mode["parent"]].get(mode["mode_of_payment"])
			mode["currency"] = drawer.currency if drawer else mode["currency"]
			mode["currency_symbol"] = symbol_of(drawer.currency) if drawer else ""
		# //// Neoffice — says which modes are cash: the opening window asks for an amount for those only (a card, TWINT or a terminal
		# //// has no float and opens at zero, so it is named and not asked). Upstream asked for an amount for every mode.
		_flag_cash_modes(data["payments_method"])
	else:
		data["payments_method"] = []

	return data


@frappe.whitelist()
def check_opening_shift(user=None):
	"""Check if user has an open shift"""
	current_user = ensure_desk_user()
	if not user:
		user = current_user
	elif user != current_user and not is_pos_supervisor(current_user):
		frappe.throw(
			_("You are not authorized to inspect another user's shift"),
			frappe.PermissionError,
		)

	open_shifts = frappe.db.get_all(
		"POS Opening Shift",
		filters={
			"user": user,
			"pos_closing_shift": ["is", "not set"],
			"docstatus": 1,
			"status": "Open",
		},
		fields=["name", "pos_profile", "period_start_date"],
		order_by="period_start_date desc",
	)

	if not open_shifts:
		return None

	# Get the latest open shift
	shift_data = open_shifts[0]
	data = {}
	data["pos_opening_shift"] = frappe.get_doc("POS Opening Shift", shift_data["name"])
	data["pos_profile"] = _pos_profile_payload(shift_data["pos_profile"])
	# //// Neoffice — see company_of_the_till (maintenance#2296)
	data["company"] = company_of_the_till(data["pos_profile"]["company"])
	# //// Neoffice — for the sales this device may have to keep, see offline_proof
	data["offline_proof"] = offline_proof(shift_data["name"])
	# Include server timestamp so frontend can compute shift duration
	# without timezone mismatch (period_start_date is in server timezone)
	data["server_now"] = str(get_datetime())

	return data


# //// Neoffice — no upstream equivalent. Cash is withdrawn from the drawer when a shift closes, so
# //// the next shift has to open on what was actually left in it: the suggestion is read from this
# //// user's last closing on the same profile instead of being retyped from memory (5783eb27,
# //// 2026-03-28 "cash withdrawal at shift closing with suggested opening balance").
# //// cash withdrawal at shift closing with suggested opening balance — 5783eb2
@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_suggested_opening_balance(pos_profile: str | None):
	"""Get suggested cash opening balance from the user's last closing shift."""
	# //// Neoffice — its caller is the till (ShiftOpeningDialog), so only the till's users pass
	# //// (cash_entry.require_till_user).
	from pos_next.api.cash_entry import require_till_user

	require_till_user(pos_profile)
	from frappe.utils import flt

	# //// Neoffice — nothing is proposed to a person without a cash float (24.12.2026, pos_next.cash_float).
	from pos_next.cash_float import holds_no_float

	if holds_no_float(pos_profile, frappe.session.user):
		return None

	last_closing = frappe.db.get_value(
		"POS Closing Shift",
		{
			"user": frappe.session.user,
			"pos_profile": pos_profile,
			"docstatus": 1,
		},
		# //// Neoffice — its name too, to read what it left in each drawer (2026-12-22).
		["name", "cash_remaining_balance", "cash_withdrawal_amount"],
		order_by="period_end_date desc",
		as_dict=True,
	)

	# //// Neoffice — a first drawer left empty no longer ends here: another one may hold money (2026-12-22).
	if not last_closing:
		return None

	# //// Neoffice — every cash drawer of the till, each in its currency (2026-12-22, see below).
	from pos_next.currency_drawers import left_in_each_drawer
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import (
		_get_cash_mode_of_payment,
	)

	# Get cash mode for this profile so frontend knows which payment method to prefill
	# //// Neoffice — and every other cash drawer of the till, each in its currency (2026-12-22): a second drawer, in francs or in euros,
	# //// was forgotten and opened at zero with money in it.
	cash_mode = _get_cash_mode_of_payment(pos_profile)
	remaining = max(0, flt(last_closing.cash_remaining_balance))
	by_mode = left_in_each_drawer(pos_profile, last_closing.name, cash_mode, remaining)
	if not remaining and not by_mode:
		return None

	# //// Neoffice — `by_mode` added: the amount of each drawer (see above).
	return {
		"suggested_amount": remaining,
		"cash_mode_of_payment": cash_mode,
		"by_mode": by_mode,
	}


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def create_opening_shift(pos_profile: str | None, company: str | None, balance_details):
	"""Create a new POS Opening Shift"""
	ensure_pos_user(pos_profile)
	balance_details = json.loads(balance_details) if isinstance(balance_details, str) else balance_details

	profile_company = frappe.get_cached_value("POS Profile", pos_profile, "company")
	if not profile_company:
		frappe.throw(_("POS Profile {0} not found").format(pos_profile))
	if company and company != profile_company:
		frappe.throw(_("Company does not match POS Profile"), frappe.ValidationError)
	company = profile_company

	# Check if user already has an open shift
	existing_shift = check_opening_shift(frappe.session.user)
	if existing_shift:
		frappe.throw(
			_("You already have an open shift: {0}").format(existing_shift["pos_opening_shift"].name)
		)

	new_pos_opening = frappe.get_doc(
		{
			"doctype": "POS Opening Shift",
			"period_start_date": get_datetime(),
			"posting_date": nowdate(),
			"posting_time": nowtime(),
			"user": frappe.session.user,
			"pos_profile": pos_profile,
			"company": company,
			"status": "Open",
		}
	)

	# Add balance details - map opening_amount to amount
	# //// Neoffice — a drawer the till keeps in another currency was counted in that one: the amount goes to its own field, and the
	# //// document adds the rate and the worth (asked on 2026-12-21, currency_drawers.write_the_opening).
	from pos_next.currency_drawers import accepted

	drawers = accepted(pos_profile)
	formatted_balance_details = []
	for detail in balance_details:
		# //// Neoffice — see above: which of the two amounts was counted.
		counted = "amount_in_currency" if detail.get("mode_of_payment") in drawers else "amount"
		formatted_balance_details.append(
			{"mode_of_payment": detail.get("mode_of_payment"), counted: detail.get("opening_amount", 0)}
		)

	new_pos_opening.set("balance_details", formatted_balance_details)
	# //// Neoffice — permissions off, as v3.0.0 had it (upstream develop dropped it): the till was checked above (ensure_pos_user), and an account that opens a till through its right to read
	# //// sales invoices has no right on the shift itself. It would be refused the opening it makes every day.
	new_pos_opening.insert(ignore_permissions=True)
	new_pos_opening.submit()

	data = {}
	data["pos_opening_shift"] = new_pos_opening.as_dict()
	# //// Neoffice — for the sales this device may have to keep, see offline_proof
	data["offline_proof"] = offline_proof(new_pos_opening.name)
	data["pos_profile"] = _pos_profile_payload(pos_profile)
	# //// Neoffice — see company_of_the_till (maintenance#2296)
	data["company"] = company_of_the_till(company)

	return data


def _pos_profile_payload(pos_profile: str) -> dict:
	"""The shift's POS Profile for the POS, plus its currency's smallest fraction.

	The POS shows and collects the rounded total when the profile rounds
	(``disable_rounded_total`` 0), rounded as ERPNext's
	``round_based_on_smallest_currency_fraction`` does (D-5); cashiers cannot read
	Currency themselves.
	"""
	profile = frappe.get_doc("POS Profile", pos_profile)
	payload = profile.as_dict(no_nulls=True)
	payload["smallest_currency_fraction_value"] = (
		flt(frappe.db.get_value("Currency", profile.currency, "smallest_currency_fraction_value", cache=True))
		if profile.currency
		else 0.0
	)
	return payload


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_closing_shift_data(opening_shift: str | None):
	"""Get data for closing shift"""
	ensure_desk_user()
	# //// Neoffice — require_shift_access added: the gate called below.
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import (
		make_closing_shift_from_opening,
		require_shift_access,
	)

	# //// Neoffice — the closing data follows the rule of the close (require_shift_access: a till manager
	# //// any shift, a cashier their own at a till they may use), checked before the try, so a refusal is
	# //// neither logged nor reworded and nothing is read first.
	require_shift_access(opening_shift)
	try:
		# Create closing shift from opening shift (validates ownership/supervisor and loads from DB)
		closing_data = make_closing_shift_from_opening(opening_shift)

		# Ensure datetime values are JSON serializable
		return json.loads(json.dumps(closing_data, default=str))
	except frappe.PermissionError:
		raise
	except Exception as e:
		frappe.log_error(frappe.get_traceback(), "Get Closing Shift Data Error")
		frappe.throw(_("Error getting closing shift data: {0}").format(str(e)))


@frappe.whitelist()
def submit_closing_shift(closing_shift):
	"""Submit closing shift"""
	ensure_desk_user()
	# //// Neoffice — the closing gate called below, imported next to the function it guards; and the
	# //// refusal of a closing whose figures miss a drawer movement, let through below (task 15).
	from pos_next.cash_movement import CashMovementsChanged
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import require_caller_may_close
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import (
		submit_closing_shift as submit_shift,
	)

	# //// Neoffice — the endpoint only ever closes a shift its caller may close: their own open shift at
	# //// a till they may use, or any till's for a till manager (require_caller_may_close). The payload
	# //// is read before the try, so a refusal is neither logged nor reworded as a "Submit Closing Shift
	# //// Error"; it is serialized again below, and the module function checks it again.
	closing_shift = json.loads(closing_shift) if isinstance(closing_shift, str) else closing_shift
	require_caller_may_close(closing_shift)
	try:
		# closing_shift is already a JSON string from frontend
		# If it's a dict, convert to JSON string
		if isinstance(closing_shift, dict):
			closing_shift = json.dumps(closing_shift)

		result = submit_shift(closing_shift)
		return {"name": result, "status": "success"}
	except frappe.PermissionError:
		raise
	# //// Neoffice — a closing whose figures miss a drawer movement recorded meanwhile is refused as it is:
	# //// the till's closing dialog recognises it and reloads its figures (NeoResto lot 1, task 15).
	except CashMovementsChanged:
		raise
	except Exception as e:
		frappe.log_error(frappe.get_traceback(), "Submit Closing Shift Error")
		frappe.throw(_("Error submitting closing shift: {0}").format(str(e)))


@frappe.whitelist()
def get_shift_history(filters=None, limit=25, offset=0, pos_profile=None):
	"""Return paginated shift history for the current session user only.

	Args:
		filters: JSON string or dict with optional from_date / to_date.
		limit:   Page size (default 25, max 100).
		offset:  Number of records to skip (0-based, for page navigation).

	Returns:
		{
		  "rows":   [...],          # Current page rows
		  "totals": {               # Aggregates across ALL matching rows (no page cap)
		      "total_shifts":   int,
		      "total_sales":    float,
		      "total_cash_diff": float,
		  }
		}

	Security: The session user restriction is always enforced server-side.
	Clients cannot override it by passing filters.
	"""
	ensure_desk_user()
	if not frappe.has_permission("POS Opening Shift", "read"):
		frappe.throw(_("Insufficient permissions to view shift history"))

	if isinstance(filters, str):
		filters = json.loads(filters)

	# Clamp page size: minimum 1, maximum 100
	page_size = max(1, min(cint(limit) or 25, 100))
	page_offset = max(0, cint(offset) or 0)

	# Mandatory WHERE conditions — user is always enforced server-side
	conditions = [
		"os.docstatus = 1",
		"os.user = %(session_user)s",
	]
	values = {
		"session_user": frappe.session.user,
		"limit": page_size,
		"offset": page_offset,
	}

	if filters:
		if filters.get("from_date"):
			conditions.append("os.posting_date >= %(from_date)s")
			values["from_date"] = filters["from_date"]

		if filters.get("to_date"):
			conditions.append("os.posting_date <= %(to_date)s")
			values["to_date"] = filters["to_date"]

	if pos_profile:
		ensure_pos_user(pos_profile)
		conditions.append("os.pos_profile = %(pos_profile)s")
		values["pos_profile"] = pos_profile

	where_clause = "WHERE " + " AND ".join(conditions)

	# //// Neoffice — both queries read the closing that stands (docstatus 1): a day reopened then closed again was listed twice, and its
	# //// sales counted twice, once with the closing that was cancelled (23.12.2026, pos_next.reopening).
	# ── Rows query (paginated) ────────────────────────────────────────────────
	# Pre-aggregated LEFT JOINs replace 3 correlated subqueries per row.
	rows_query = f"""
		SELECT
			os.name            AS opening_shift_name,
			cs.name            AS closing_shift_name,
			os.posting_date    AS date,
			os.pos_profile,
			os.user            AS cashier,
			os.period_start_date AS open_time,
			cs.period_end_date   AS close_time,
			COALESCE(osd.opening_amount, 0) AS opening_amount,
			COALESCE(csd.closing_amount, 0) AS closing_amount,
			COALESCE(cs.grand_total,     0) AS sales_total,
			COALESCE(csd.difference,     0) AS difference
		FROM `tabPOS Opening Shift` os
		LEFT JOIN `tabPOS Closing Shift` cs
			/* //// Neoffice — the closing that stands, not the one a reopened day cancelled */
			ON cs.pos_opening_shift = os.name AND cs.docstatus = 1
		LEFT JOIN (
			SELECT parent, SUM(amount) AS opening_amount
			FROM `tabPOS Opening Shift Detail`
			GROUP BY parent
		) osd ON osd.parent = os.name
		LEFT JOIN (
			SELECT
				parent,
				SUM(closing_amount) AS closing_amount,
				SUM(difference)     AS difference
			FROM `tabPOS Closing Shift Detail`
			GROUP BY parent
		) csd ON csd.parent = cs.name
		{where_clause}
		ORDER BY os.posting_date DESC, os.period_start_date DESC
		LIMIT %(limit)s OFFSET %(offset)s
	"""

	data = frappe.db.sql(rows_query, values, as_dict=True)

	for row in data:
		row.opening_amount = flt(row.opening_amount)
		row.closing_amount = flt(row.closing_amount)
		row.sales_total = flt(row.sales_total)
		row.difference = flt(row.difference)

	# ── Totals query (no LIMIT) ───────────────────────────────────────────────
	# Runs across the full filter set so summary cards are always accurate
	# regardless of which page the user is viewing.
	totals_query = f"""
		SELECT
			COUNT(*)                              AS total_shifts,
			COALESCE(SUM(cs.grand_total),    0)   AS total_sales,
			COALESCE(SUM(csd_t.difference),  0)   AS total_cash_diff
		FROM `tabPOS Opening Shift` os
		LEFT JOIN `tabPOS Closing Shift` cs
			/* //// Neoffice — the closing that stands, not the one a reopened day cancelled */
			ON cs.pos_opening_shift = os.name AND cs.docstatus = 1
		LEFT JOIN (
			SELECT parent, SUM(difference) AS difference
			FROM `tabPOS Closing Shift Detail`
			GROUP BY parent
		) csd_t ON csd_t.parent = cs.name
		{where_clause}
	"""
	# Exclude pagination keys from totals query values
	totals_values = {k: v for k, v in values.items() if k not in ("limit", "offset")}
	totals_row = frappe.db.sql(totals_query, totals_values, as_dict=True)
	totals = totals_row[0] if totals_row else {}

	return {
		"rows": data,
		"totals": {
			"total_shifts": int(totals.get("total_shifts", len(data))),
			"total_sales": flt(totals.get("total_sales", 0)),
			"total_cash_diff": flt(totals.get("total_cash_diff", 0)),
		},
	}
