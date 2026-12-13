# //// Neoffice — added file (no upstream equivalent). The main till (14.12.2026): a till manager sees every open shift
# //// of a till at once, person by person (what each sold, the tips, the amounts expected per payment mode), and closes
# //// them all in one go, each shift closing under its own cashier's name, the way the cashier's own closing dialog
# //// would close it. Upstream knows only a cashier closing their own shift.
import json

import frappe
from frappe import _
from frappe.utils import cint, flt

from pos_next.api.eod_report import _the_shift_so_far


def _require_till_manager():
	"""The whole till's money is a till manager's: a cashier sees and closes their own shift only."""
	from pos_next.api.cash_entry import is_till_manager, require_system_user

	require_system_user()
	if not is_till_manager():
		frappe.throw(
			_("Only a till manager may see and close all the sessions of a till."), frappe.PermissionError
		)


def _open_shift_names(pos_profile):
	"""The shifts of this till that are open now, the oldest first."""
	if not isinstance(pos_profile, str) or not frappe.db.exists("POS Profile", pos_profile):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	return frappe.get_all(
		"POS Opening Shift",
		filters={
			"pos_profile": pos_profile,
			"docstatus": 1,
			"status": "Open",
			"pos_closing_shift": ["is", "not set"],
		},
		order_by="period_start_date asc, creation asc",
		pluck="name",
	)


def _full_name(user):
	return frappe.db.get_value("User", user, "full_name") or user


def _the_shift_in_figures(opening_shift):
	"""One open shift as the main till's list shows it: its cashier, what was sold, the tips and what each mode should hold."""
	from pos_next.closing_figures import get_closing_figures

	doc = _the_shift_so_far(opening_shift)
	figures = get_closing_figures(doc)
	return {
		"opening_shift": opening_shift,
		"user": doc.user,
		"full_name": _full_name(doc.user),
		"started": str(doc.period_start_date),
		"invoices": len(doc.get("pos_transactions") or []),
		"grand_total": flt(doc.grand_total),
		"net_total": flt(doc.net_total),
		"tips_total": flt(figures.tips_total),
		"average_ticket": flt(figures.average_ticket),
		# A bill printed and not paid yet is submitted by the closing; a draft never printed stays where it is.
		"waiting_bills": cint(doc.flags.get("waiting_bills")),
		"open_drafts": frappe.db.count(
			"Sales Invoice", {"posa_pos_opening_shift": opening_shift, "docstatus": 0, "posa_is_printed": 0}
		),
		"payments": [
			{
				"mode_of_payment": row.mode_of_payment,
				"opening_amount": flt(row.opening_amount),
				"expected_amount": flt(row.expected_amount),
			}
			for row in doc.get("payment_reconciliation") or []
		],
	}


@frappe.whitelist()
def get_open_shifts_recap(pos_profile: str):
	"""Every open shift of a till, person by person, with the totals of the whole till (a till manager's view)."""
	_require_till_manager()
	rows = [_the_shift_in_figures(name) for name in _open_shift_names(pos_profile)]
	by_mode = {}
	for row in rows:
		for payment in row["payments"]:
			by_mode[payment["mode_of_payment"]] = (
				by_mode.get(payment["mode_of_payment"], 0) + payment["expected_amount"]
			)
	tickets = sum(row["invoices"] for row in rows)
	tips = sum(row["tips_total"] for row in rows)
	grand_total = sum(row["grand_total"] for row in rows)
	return {
		"pos_profile": pos_profile,
		"shifts": rows,
		"totals": {
			"sessions": len(rows),
			"invoices": tickets,
			"grand_total": grand_total,
			"tips_total": tips,
			# The average ticket leaves the tips out, as each person's own does.
			"average_ticket": (grand_total - tips) / tickets if tickets else 0,
			"expected_by_mode": by_mode,
		},
	}


def _counted_by_shift(counted):
	counted = json.loads(counted) if isinstance(counted, str) else counted
	return counted if isinstance(counted, dict) else {}


def _closing_payload(opening_shift, counted_modes):
	"""What the cashier's own closing dialog would send for this shift, each mode counted as given."""
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import closing_figures_of_opening

	stored = frappe.get_doc("POS Opening Shift", opening_shift)
	payload = closing_figures_of_opening(json.loads(json.dumps(stored.as_dict(), default=str)))
	payload["doctype"] = "POS Closing Shift"
	for row in payload["payment_reconciliation"]:
		row["closing_amount"] = flt(counted_modes.get(row["mode_of_payment"]))
	# Nothing is taken out of the drawer by this closing: what is counted stays in it, a cash movement takes it out after.
	cash = next(
		(
			row
			for row in payload["payment_reconciliation"]
			if frappe.db.get_value("Mode of Payment", row["mode_of_payment"], "type") == "Cash"
		),
		None,
	)
	payload["cash_withdrawal_amount"] = 0
	payload["cash_remaining_balance"] = flt(cash["closing_amount"]) if cash else 0
	return payload


def _missing_counts(shifts, counted):
	"""Who has not been counted yet, as « person: payment mode » lines: every mode that holds or should hold money needs its amount."""
	missing = []
	for shift in shifts:
		given = counted.get(shift["opening_shift"]) or {}
		for payment in shift["payments"]:
			holds_money = payment["expected_amount"] or payment["opening_amount"]
			if holds_money and given.get(payment["mode_of_payment"]) in (None, ""):
				missing.append(f"{shift['full_name']}: {payment['mode_of_payment']}")
	return missing


@frappe.whitelist()
def close_open_shifts(pos_profile: str, counted):
	"""Close every open shift of a till, each as its own cashier's closing, from the amounts counted for each person.

	`counted` is {opening shift: {payment mode: amount counted}}. Nothing is closed until every person who holds money has been
	counted. A shift that cannot be closed is left open and said, the others are closed anyway."""
	from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import submit_closing_shift

	_require_till_manager()
	names = _open_shift_names(pos_profile)
	counted = _counted_by_shift(counted)
	missing = _missing_counts([_the_shift_in_figures(name) for name in names], counted)
	if missing:
		frappe.throw(
			_("Count every payment mode of every session before closing: {0}").format("; ".join(missing)),
			title=_("Amounts missing"),
		)

	closed, failed = [], []
	for name in names:
		who = frappe.db.get_value("POS Opening Shift", name, "user")
		savepoint = "close_open_shift"
		frappe.db.savepoint(savepoint)
		try:
			closing = submit_closing_shift(
				json.dumps(_closing_payload(name, counted.get(name) or {}), default=str)
			)
		except Exception as error:
			frappe.db.rollback(save_point=savepoint)
			frappe.log_error(f"Closing all sessions: {name} not closed"[:140], frappe.get_traceback())
			failed.append(
				{"opening_shift": name, "user": who, "full_name": _full_name(who), "error": str(error)}
			)
			continue
		doc = frappe.get_doc("POS Closing Shift", closing)
		closed.append(
			{
				"opening_shift": name,
				"closing_shift": closing,
				"user": who,
				"full_name": _full_name(who),
				"grand_total": flt(doc.grand_total),
				"difference": sum(flt(row.difference) for row in doc.payment_reconciliation),
			}
		)
	return {"closed": closed, "failed": failed}
