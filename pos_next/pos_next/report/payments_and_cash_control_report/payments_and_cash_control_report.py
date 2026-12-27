# Copyright (c) 2026, BrainWise and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.utils import flt, get_datetime, time_diff_in_hours

# //// Neoffice — a report reads no User Permission by itself: see user_permission_scope (maintenance#2296).
from pos_next.pos_next.report import user_permission_scope


def execute(filters=None):
	filters = filters or {}
	data, payment_methods = get_data(filters)
	columns = get_columns(payment_methods)
	chart = get_chart_data(data, payment_methods)
	return columns, data, None, chart


def get_columns(payment_methods):
	"""Return columns for the report.

	Generates dynamic columns per payment method found in the data.
	"""
	columns = [
		{
			"fieldname": "shift",
			"label": _("Shift"),
			"fieldtype": "Link",
			"options": "POS Closing Shift",
			"width": 150,
		},
		{
			"fieldname": "pos_profile",
			"label": _("POS Profile"),
			"fieldtype": "Link",
			"options": "POS Profile",
			"width": 150,
		},
		{"fieldname": "cashier", "label": _("Cashier"), "fieldtype": "Link", "options": "User", "width": 150},
		{"fieldname": "posting_date", "label": _("Date"), "fieldtype": "Date", "width": 100},
		{"fieldname": "shift_start", "label": _("Shift Start"), "fieldtype": "Time", "width": 100},
		{"fieldname": "shift_end", "label": _("Shift End"), "fieldtype": "Time", "width": 100},
		{"fieldname": "shift_hours", "label": _("Shift Hours"), "fieldtype": "Float", "width": 90},
		{"fieldname": "total_transactions", "label": _("Transactions"), "fieldtype": "Int", "width": 100},
		# //// Neoffice — three columns the fork needs to reconcile a drawer: Invoice Collections
		# //// (payments taken at the till on invoices raised elsewhere) and Cash In / Cash Out
		# //// (the Journal Entries posted from the till). Without them the report's expected cash
		# //// never matched the counted cash (024d87bb, 2026-04-12).
		# //// add Invoice Collections, Cash In/Out columns + translate statuses — 024d87b
		{
			"fieldname": "invoice_collections",
			"label": _("Invoice Collections"),
			"fieldtype": "Currency",
			"width": 130,
		},
		{"fieldname": "cash_in", "label": _("Cash In"), "fieldtype": "Currency", "width": 100},
		{"fieldname": "cash_out", "label": _("Cash Out"), "fieldtype": "Currency", "width": 100},
	]

	# //// Neoffice — the four labels below passed an f-string to _(): the key changed with every payment
	# //// method and never matched a catalogue entry, so the column headers stayed English. Each is a
	# //// template translated first, the method name formatted in after.
	# Dynamic columns per payment method
	for method in payment_methods:
		safe = method.lower().replace(" ", "_")
		columns.extend(
			[
				{
					"fieldname": f"{safe}_opening",
					# //// Neoffice — fix(i18n): translate validation messages, composed templates and the receipt footer (5a6f5a99, 2026-10-04).
					"label": _("{0} Opening").format(method),
					"fieldtype": "Currency",
					"width": 130,
				},
				{
					"fieldname": f"{safe}_expected",
					# //// Neoffice — fix(i18n): translate validation messages, composed templates and the receipt footer (5a6f5a99, 2026-10-04).
					"label": _("{0} Expected").format(method),
					"fieldtype": "Currency",
					"width": 130,
				},
				{
					"fieldname": f"{safe}_closing",
					# //// Neoffice — fix(i18n): translate validation messages, composed templates and the receipt footer (5a6f5a99, 2026-10-04).
					"label": _("{0} Closing").format(method),
					"fieldtype": "Currency",
					"width": 130,
				},
				{
					"fieldname": f"{safe}_diff",
					# //// Neoffice — fix(i18n): translate validation messages, composed templates and the receipt footer (5a6f5a99, 2026-10-04).
					"label": _("{0} Diff").format(method),
					"fieldtype": "Currency",
					"width": 110,
				},
			]
		)

	columns.extend(
		[
			{
				"fieldname": "bank_deposit_amount",
				"label": _("Bank Deposit Amount"),
				"fieldtype": "Currency",
				"width": 140,
			},
			{"fieldname": "deposit_date", "label": _("Deposit Date"), "fieldtype": "Date", "width": 110},
			{
				"fieldname": "total_opening",
				"label": _("Total Opening"),
				"fieldtype": "Currency",
				"width": 130,
			},
			{
				"fieldname": "total_expected",
				"label": _("Total Expected"),
				"fieldtype": "Currency",
				"width": 130,
			},
			{
				"fieldname": "total_closing",
				"label": _("Total Closing"),
				"fieldtype": "Currency",
				"width": 130,
			},
			{
				"fieldname": "total_difference",
				"label": _("Total Difference"),
				"fieldtype": "Currency",
				"width": 130,
			},
			{"fieldname": "status", "label": _("Status"), "fieldtype": "Data", "width": 120},
		]
	)

	return columns


def get_data(filters):
	"""Get payment reconciliation data — one row per shift."""
	conditions = get_conditions(filters)

	# //// Neoffice — pcs.pos_opening_shift added to the SELECT below. Cash in/out is posted as
	# //// Journal Entries tagged with the OPENING shift, not the closing one, so the report
	# //// cannot join them without carrying it through (024d87bb, 2026-04-12
	# //// "feat(payments-cash-control): add Invoice Collections, Cash In/Out columns + translate
	# //// statuses"). The marker sits here and not on the changed line because that line is
	# //// inside the SQL string literal.
	# Get payment reconciliation details from closing shifts
	query = f"""
		SELECT
			pcs.name as shift,
			pcs.pos_profile,
			# //// Neoffice — feat(payments-cash-control): add Invoice Collections, Cash In/Out columns + translate statuses (024d87bb, 2026-04-12).
			pcs.pos_opening_shift,
			pcs.user as cashier,
			DATE(pcs.period_end_date) as posting_date,
			TIME(pcs.period_start_date) as shift_start,
			TIME(pcs.period_end_date) as shift_end,
			pcs.period_start_date as _shift_start_dt,
			pcs.period_end_date as _shift_end_dt,
			pr.mode_of_payment as payment_method,
			pr.opening_amount,
			pr.expected_amount,
			pr.closing_amount,
			pr.difference
		FROM
			`tabPOS Closing Shift` pcs
		INNER JOIN
			`tabPOS Closing Shift Detail` pr ON pr.parent = pcs.name
		WHERE
			pcs.docstatus = 1
			{conditions}
		ORDER BY
			pcs.period_end_date DESC, pr.mode_of_payment
	"""

	raw = frappe.db.sql(query, filters, as_dict=1)

	if not raw:
		return [], []

	# Discover payment methods (ordered by first appearance)
	payment_methods = list(dict.fromkeys(r.payment_method for r in raw))

	# Batch-fetch transaction counts per shift (total, not per method)
	transaction_map = _get_transaction_counts(raw)

	# //// Neoffice — two batch fetches added. A Swiss till also collects open invoices at the
	# //// counter (Payment Entries) and moves cash in and out of the drawer (Journal Entries);
	# //// counting sales alone made every shift look short. Both are fetched once per report
	# //// rather than once per row (024d87bb, 2026-04-12).
	# Batch-fetch invoice collections per shift
	collections_map = _get_invoice_collections(raw)

	# Batch-fetch cash in/out per shift
	cash_in_out_map = _get_cash_in_out(raw)

	# Pivot: group rows by shift into one row each
	shifts = {}
	shift_order = []
	for r in raw:
		if r.shift not in shifts:
			shift_order.append(r.shift)
			# Calculate shift hours
			if r._shift_start_dt and r._shift_end_dt:
				shift_hours = flt(
					time_diff_in_hours(get_datetime(r._shift_end_dt), get_datetime(r._shift_start_dt)), 1
				)
			else:
				shift_hours = 0

			# //// Neoffice — feeds the three columns added to each shift row just below
			# //// (invoice_collections, cash_in, cash_out) from the maps fetched above
			# //// (024d87bb, 2026-04-12).
			cash_data = cash_in_out_map.get(r.pos_opening_shift, {})

			shifts[r.shift] = {
				"shift": r.shift,
				"pos_profile": r.pos_profile,
				"cashier": r.cashier,
				"posting_date": r.posting_date,
				"shift_start": r.shift_start,
				"shift_end": r.shift_end,
				"shift_hours": shift_hours,
				"total_transactions": transaction_map.get(r.shift, 0),
				# //// Neoffice — the three drawer-reconciliation columns; see the marker above (024d87bb).
				"invoice_collections": flt(collections_map.get(r.shift, 0), 2),
				"cash_in": flt(cash_data.get("in", 0), 2),
				"cash_out": flt(cash_data.get("out", 0), 2),
				"total_opening": 0,
				"total_expected": 0,
				"total_closing": 0,
				"total_difference": 0,
			}

		row = shifts[r.shift]
		safe = r.payment_method.lower().replace(" ", "_")
		opening = flt(r.opening_amount, 2)
		expected = flt(r.expected_amount, 2)
		closing = flt(r.closing_amount, 2)
		diff = flt(closing - expected, 2)
		row[f"{safe}_opening"] = opening
		row[f"{safe}_expected"] = expected
		row[f"{safe}_closing"] = closing
		row[f"{safe}_diff"] = diff

		row["total_opening"] += opening
		row["total_expected"] += expected
		row["total_closing"] += closing
		row["total_difference"] += diff

	# Build final data list and determine status
	data = []
	for shift_name in shift_order:
		row = shifts[shift_name]
		row["total_opening"] = flt(row["total_opening"], 2)
		row["total_expected"] = flt(row["total_expected"], 2)
		row["total_closing"] = flt(row["total_closing"], 2)
		row["total_difference"] = flt(row["total_difference"], 2)

		# //// Neoffice — the four status labels below are wrapped in _() and the hardcoded
		# //// emojis they used to carry were dropped. Upstream returned untranslatable
		# //// English literals, so a French instance printed "Balanced" / "Short" in the
		# //// middle of an otherwise translated report (024d87bb, 2026-04-12; FR: Équilibré,
		# //// Écart mineur, Excédent, Déficit).
		# Determine status based on total difference
		abs_diff = abs(row["total_difference"])
		if abs_diff == 0:
			# //// Neoffice — status labels wrapped in _(); see the marker above (024d87bb).
			row["status"] = _("Balanced")
		elif abs_diff <= 10:
			# //// Neoffice — status labels wrapped in _(); see the marker above (024d87bb).
			row["status"] = _("Minor Variance")
		elif row["total_difference"] > 0:
			# //// Neoffice — status labels wrapped in _(); see the marker above (024d87bb).
			row["status"] = _("Over")
		else:
			# //// Neoffice — status labels wrapped in _(); see the marker above (024d87bb).
			row["status"] = _("Short")

		data.append(row)

	return data, payment_methods


def _get_transaction_counts(data):
	"""Batch-fetch total transaction counts per shift.

	Counts distinct Sales Invoices in each shift.
	"""
	shift_names = list({row.shift for row in data})
	if not shift_names:
		return {}

	placeholders = ", ".join(["%s"] * len(shift_names))

	rows = frappe.db.sql(
		f"""
		SELECT
			sir.parent as shift,
			COUNT(DISTINCT sir.sales_invoice) as cnt
		FROM `tabSales Invoice Reference` sir
		WHERE sir.parenttype = 'POS Closing Shift'
		AND sir.parent IN ({placeholders})
		GROUP BY sir.parent
	""",
		shift_names,
		as_dict=1,
	)

	return {r.shift: r.cnt for r in rows}


def _get_bank_deposit_data(data):
	"""Batch-fetch bank deposit amount and date per shift."""
	shift_names = list({row.shift for row in data})
	if not shift_names:
		return {}

	placeholders = ", ".join(["%s"] * len(shift_names))

	rows = frappe.db.sql(
		f"""
		SELECT
			pcs.name as shift,
			bd.deposit_amount,
			bd.posting_date as deposit_date
		FROM `tabPOS Closing Shift` pcs
		INNER JOIN `tabBank Deposits` bd ON bd.name = pcs.custom_bank_deposit
		WHERE pcs.name IN ({placeholders})
			AND bd.docstatus = 1
		""",
		shift_names,
		as_dict=1,
	)

	return {r.shift: r.cnt for r in rows}


# //// Neoffice — added helpers. _get_invoice_collections sums the POS Payment Entry Reference rows
# //// of each closing shift; _get_cash_in_out sums the Journal Entries our cash in/out feature
# //// writes, found by their link to the opening shift (024d87bb, 2026-04-12; the link fields came with
# //// NeoResto lot 1, task 15, before which the remark was matched).
def _get_invoice_collections(data):
	"""Batch-fetch total invoice collection amounts per closing shift."""
	shift_names = list({row.shift for row in data})
	if not shift_names:
		return {}

	placeholders = ", ".join(["%s"] * len(shift_names))

	rows = frappe.db.sql(
		"""
		SELECT
			pper.parent as shift,
			SUM(pper.paid_amount) as total
		FROM `tabPOS Payment Entry Reference` pper
		WHERE pper.parent IN ({placeholders})
		GROUP BY pper.parent
	""".format(placeholders=placeholders),
		shift_names,
		as_dict=1,
	)

	return {r.shift: flt(r.total) for r in rows}


def _get_cash_in_out(data):
	"""Batch-fetch cash in/out totals per opening shift."""
	# //// Neoffice — the movements' link fields and their rows on the till's cash account, read the way the
	# //// closing reads them (pos_next.cash_movement.shift_totals, NeoResto lot 1 task 15): the remark matched
	# //// before was free text, and its total_debit counted a VAT line and a template booked the wrong way.
	from pos_next import cash_movement
	return cash_movement.shift_totals({row.get("pos_opening_shift") for row in data if row.get("pos_opening_shift")})


def get_conditions(filters):
	"""Build WHERE conditions"""
	# //// Neoffice — the caller's own dict, empty as it may be: user_permission_scope writes its values in it for the query (upstream: `filters or {}`, which
	# //// makes another one of an empty dict, and an account kept to a till could no longer open the report without a filter). To drop with that part.
	filters = {} if filters is None else filters
	conditions = []

	if filters.get("from_date"):
		conditions.append("DATE(pcs.period_end_date) >= %(from_date)s")

	if filters.get("to_date"):
		conditions.append("DATE(pcs.period_end_date) <= %(to_date)s")

	if filters.get("pos_profile"):
		conditions.append("pcs.pos_profile = %(pos_profile)s")

	if filters.get("cashier"):
		conditions.append("pcs.user = %(cashier)s")

	if filters.get("shift"):
		conditions.append("pcs.name = %(shift)s")

	if filters.get("mode_of_payment"):
		conditions.append("pr.mode_of_payment = %(mode_of_payment)s")

	# //// Neoffice — raw SQL reads no User Permission, and the report has no Company column for the
	# //// framework's row filter: a user kept to one company or till read the others' figures
	# //// (user_permission_scope, maintenance#2296).
	conditions += user_permission_scope.conditions("pcs", filters)

	return " AND " + " AND ".join(conditions) if conditions else ""


def get_chart_data(data, payment_methods):
	"""Generate chart showing opening, closing, and difference per shift."""
	if not data:
		return None

	labels = [row.get("shift") for row in data]
	opening_values = [flt(row.get("total_opening", 0), 2) for row in data]
	expected_values = [flt(row.get("total_expected", 0), 2) for row in data]
	closing_values = [flt(row.get("total_closing", 0), 2) for row in data]
	diff_values = [flt(row.get("total_difference", 0), 2) for row in data]

	return {
		"data": {
			"labels": labels,
			"datasets": [
				{"name": _("Opening"), "values": opening_values},
				{"name": _("Expected"), "values": expected_values},
				{"name": _("Closing"), "values": closing_values},
				{"name": _("Difference"), "values": diff_values},
			],
		},
		"type": "bar",
		"fieldtype": "Currency",
		"colors": ["#318AD8", "#F5A623", "#48BB74", "#F56B6B"],
	}
