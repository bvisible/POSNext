# Copyright (c) 2020, Youssef Restom and contributors
# For license information, please see license.txt

import json
from collections import defaultdict

import frappe
from erpnext.accounts.doctype.pos_invoice_merge_log.pos_invoice_merge_log import (
	consolidate_pos_invoices,
)
from frappe import _
from frappe.model.document import Document

# //// Neoffice — added cint for rounded-total based not-collected calc (eafe8516 "fix(closing): a fully paid rounded sale no longer shows 0.01 \"not collected\"")
from frappe.utils import cint, flt
from pos_next.api.security import ensure_desk_user, is_pos_supervisor

# //// Neoffice — the sales paid online, counted apart at the closing (maintenance#2485).
from pos_next.currency_payments import taken_in_currency
from pos_next.paid_online import guest_settled_references, is_paid_online
from pos_next.paid_online import summary as paid_online_summary

ALLOWED_INVOICE_DOCTYPES = frozenset({"Sales Invoice", "POS Invoice"})


def _ensure_opening_shift_access(pos_opening_shift: str):
	"""Load a POS Opening Shift and verify the caller owns it or is a POS supervisor."""
	# //// Neoffice — ours: who works at a till is said once, by cash_entry
	ensure_desk_user()
	if not pos_opening_shift or not isinstance(pos_opening_shift, str):
		frappe.throw(_("POS Opening Shift is required"), frappe.ValidationError)

	# //// Neoffice — the rule is ours (require_shift_access below): the caller's own shift or a till manager's, at a till that is of a company he works for
	# //// (maintenance#2296, #2838). Upstream asks nothing of the till, and tells an account that has no right which sessions exist.
	require_shift_access(pos_opening_shift)
	return frappe.get_doc("POS Opening Shift", pos_opening_shift)


def get_base_value(doc, fieldname, base_fieldname=None, conversion_rate=None):
	"""Return the value for a field in company currency."""

	base_fieldname = base_fieldname or f"base_{fieldname}"
	base_value = doc.get(base_fieldname)

	if base_value not in (None, ""):
		return flt(base_value)

	value = doc.get(fieldname)
	if value in (None, ""):
		return 0

	if conversion_rate is None:
		conversion_rate = (
			doc.get("conversion_rate")
			or doc.get("exchange_rate")
			or doc.get("target_exchange_rate")
			or doc.get("plc_conversion_rate")
			or 1
		)

	return flt(value) * flt(conversion_rate or 1)


class POSClosingShift(Document):
	def validate(self):
		if not self.pos_opening_shift:
			frappe.throw(_("POS Opening Shift is required."), title=_("Invalid Opening Entry"))

		opening_shift = frappe.db.get_value(
			"POS Opening Shift",
			self.pos_opening_shift,
			["name", "user", "pos_profile", "company", "period_start_date", "status", "docstatus"],
			as_dict=True,
		)
		if not opening_shift:
			frappe.throw(
				_("POS Opening Shift {0} not found.").format(self.pos_opening_shift),
				title=_("Invalid Opening Entry"),
			)

		current_user = frappe.session.user
		# //// Neoffice — nor whoever may cancel a closing at the desk (a Sales Manager, by the document's own rights): he closes a cashier's session there today
		if (
			opening_shift.user != current_user
			and not is_pos_supervisor(current_user)
			and not frappe.has_permission("POS Closing Shift", "cancel")
		):
			frappe.throw(
				_("You can only close your own POS Opening Shift."),
				frappe.PermissionError,
			)

		# Always derive authoritative shift ownership and scope from the opening shift
		self.user = opening_shift.user
		self.pos_profile = opening_shift.pos_profile
		self.company = opening_shift.company
		if opening_shift.period_start_date:
			self.period_start_date = opening_shift.period_start_date

		existing = frappe.get_all(
			"POS Closing Shift",
			filters={
				"user": self.user,
				"docstatus": 1,
				"pos_opening_shift": self.pos_opening_shift,
				"name": ["!=", self.name],
			},
		)

		if existing:
			# //// Neoffice — `.format()` was inside `_()`: the key changed with every cashier and never matched
			# //// the catalogue entry, so the message stayed English. Format after the translation. The
			# //// `<strong>` tags are passed in as values too: frappe._() strips the tags of a message before
			# //// looking it up, so a msgid that carries tags can never match its catalogue entry.
			frappe.throw(
				_("POS Closing Shift {0} against {1} between selected period").format(
					"<strong>" + _("already exists") + "</strong>", frappe.bold(self.user)
				),
				title=_("Invalid Period"),
			)

		if opening_shift.docstatus != 1 or opening_shift.status != "Open":
			frappe.throw(
				_("Selected POS Opening Shift should be open."),
				title=_("Invalid Opening Entry"),
			)
		# //// Neoffice — a drawer holds nothing or more: « -5 » typed for the cash closed a session on a false gap (seen on 22.12.2026). A
		# //// card terminal can end a day below zero (refunds), so only the cash is refused.
		for row in self.payment_reconciliation:
			if (
				flt(row.closing_amount) < 0
				and frappe.get_cached_value("Mode of Payment", row.mode_of_payment, "type") == "Cash"
			):
				frappe.throw(
					_("{0}: the cash counted cannot be less than zero.").format(row.mode_of_payment),
					title=_("Counted in the drawer"),
				)
		self.update_payment_reconciliation()
		# //// Neoffice — the notes and coins add up to what was counted, and the cash that misses is said with its reason (23.12.2026,
		# //// pos_next.cash_gap). A closing made after a day was reopened names the one it replaces (pos_next.reopening).
		from pos_next import cash_gap, reopening

		cash_gap.prepare_closing(self)
		self.update(dict.fromkeys(reopening.TRACE))
		self.replaces_closing = reopening.replaced_by(self)
		# //// Neoffice — the drawer movements of the shift (ours, pos_next.cash_movement) are stored on the
		# //// closing as the ledger has them, whatever the payload carried: the till's closing and a closing
		# //// made at the desk keep the same list (NeoResto lot 1, task 15). The shift's row is locked first,
		# //// as a movement locks it (cash_entry._lock_shift): one recorded meanwhile waits, then finds it closed.
		from pos_next import cash_movement, counter_payments
		from pos_next.db_errors import ER_CHECKREAD, errno_of

		# //// Neoffice — under the lock the shift and its movements are read with locking reads: a plain read
		# //// would see the snapshot this request fixed before it waited, and miss a movement committed meanwhile.
		# //// Neoffice — MariaDB 11.6 and later refuses that read (1020) when the row changed since this request began: a payment taken
		# //// at the counter stamped it, or another closing closed it (24.12.2026). The till reads its figures again, as for a movement.
		try:
			locked = frappe.db.sql(
				"select status, pos_closing_shift, modified from `tabPOS Opening Shift` where name = %s for update",
				self.pos_opening_shift,
				as_dict=True,
			)
		except Exception as error:
			if errno_of(error) != ER_CHECKREAD:
				raise
			counter_payments.refuse_the_figures()
		# //// Neoffice — the shift as committed now: a closing that waited behind another one finds it closed.
		if not locked or locked[0].status != "Open":
			frappe.throw(
				_("Selected POS Opening Shift should be open."),
				title=_("Invalid Opening Entry"),
			)
		# //// Neoffice — nor a payment taken at the counter while the closing's window was open (24.12.2026, pos_next.counter_payments):
		# //// the shop's order collected in store is paid from Commera, on this session, and the cash to count did not have it.
		counter_payments.refuse_a_payment_not_counted(
			self.pos_opening_shift,
			self.flags.get("till_payments"),
			locked[0],
			listed=[row.payment_entry for row in self.pos_payments],
		)
		# //// Neoffice — and against the movements the till's closing data listed (submit_closing_shift): the
		# //// expected cash counts those; a closing whose figures miss one is refused, opened again it counts it.
		# //// Neoffice — this locking read is refused the same way (1020) when a movement was recorded meanwhile.
		try:
			movements = cash_movement.closing_rows_under_lock(
				self.pos_opening_shift, figured=self.flags.get("till_cash_movements")
			)
		except Exception as error:  # //// Neoffice
			if errno_of(error) != ER_CHECKREAD:
				raise
			counter_payments.refuse_the_figures()
		self.set("cash_movements", movements)

	def update_payment_reconciliation(self):
		# update the difference values in Payment Reconciliation child table
		# get default precision for site
		precision = frappe.get_cached_value("System Settings", None, "currency_precision") or 3
		for d in self.payment_reconciliation:
			d.difference = +flt(d.closing_amount, precision) - flt(d.expected_amount, precision)
		# //// Neoffice — a drawer kept in another currency is counted in it: its difference is said in that currency, and its worth in the
		# //// company's follows (asked on 2026-12-21, pos_next.currency_drawers). Upstream counts every mode in the company's currency.
		from pos_next.currency_drawers import reconcile

		reconcile(self)

	# //// Neoffice — added hook (no upstream equivalent, 22.12.2026): the tips this closing hands out leave the drawer before the Z; which
	# //// ones, and what stays in the drawer once they are out, is decided on the server (pos_next.tips_payout).
	def before_submit(self):
		from pos_next import tips_payout

		tips_payout.prepare_closing(self)
		# //// Neoffice — and what is taken out of each drawer kept in another currency is checked (23.12.2026, pos_next.cash_withdrawal).
		from pos_next import cash_withdrawal

		cash_withdrawal.prepare_closing(self)

	def on_submit(self):
		opening_entry = frappe.get_doc("POS Opening Shift", self.pos_opening_shift)
		opening_entry.pos_closing_shift = self.name
		opening_entry.set_status()
		self.delete_draft_invoices()
		# //// Neoffice — the opening shift is saved with the closing's own permission flag: a till
		# //// manager may close any till (require_caller_may_close) without the right to write POS Opening
		# //// Shift (the customer's Admin). A closing the till's endpoint submits runs with permissions off
		# //// once that check has passed, and the writes it makes do too; a closing submitted from the
		# //// desk form keeps its permission checks (the flag is unset).
		opening_entry.flags.ignore_permissions = self.flags.ignore_permissions
		opening_entry.save()
		# link invoices with this closing shift so ERPNext can block edits
		self._set_closing_entry_invoices()
		# //// Neoffice — no upstream equivalent: closing a shift also takes the cash out of the
		# //// drawer. The move is posted as a real Journal Entry from the template configured on
		# //// POS Settings (erpnextswiss structure), so the ledger matches the drawer and the next
		# //// shift opens on the remaining balance (5783eb27, 2026-03-28). on_cancel unwinds it,
		# //// see below. Since 23.12.2026 it is booked at the end (pos_next.cash_withdrawal): the notes of
		# //// another currency leave their drawer once the conversion has put them in it.
		# //// Neoffice — the tips handed out are booked like the withdrawal, and marked on each tip (22.12.2026).
		from pos_next import tips_payout

		tips_payout.pay_at_closing(self)
		# //// Neoffice — the notes of another currency leave the transit account for their drawer (23.12.2026, pos_next.currency_conversion).
		from pos_next import currency_conversion

		currency_conversion.at_the_closing(self)
		# //// Neoffice — the cash that misses (or that is too much) goes to its account, so that the books say what the drawer holds
		# //// (23.12.2026, pos_next.cash_gap).
		from pos_next import cash_gap

		cash_gap.at_the_closing(self)
		# //// Neoffice — then what is taken out leaves each drawer, in its currency (23.12.2026, pos_next.cash_withdrawal).
		from pos_next import cash_withdrawal

		cash_withdrawal.at_the_closing(self)

	# //// Neoffice — added hook (no upstream equivalent, 23.12.2026): cancelling a closing reopens a day. A till manager does it, with a
	# //// reason, as long as nobody opened the till since; the closing keeps who, when and why (pos_next.reopening). Upstream let the
	# //// cashier role cancel any closing from the desk, without a word.
	def before_cancel(self):
		from pos_next import reopening

		reopening.before_the_cancel(self)

	def on_cancel(self):
		if frappe.db.exists("POS Opening Shift", self.pos_opening_shift):
			opening_entry = frappe.get_doc("POS Opening Shift", self.pos_opening_shift)
			if opening_entry.pos_closing_shift == self.name:
				opening_entry.pos_closing_shift = ""
				opening_entry.set_status()
				# //// Neoffice — saved with the cancellation's own permission flag, as at the closing (on_submit): a till manager may
				# //// reopen a day (pos_next.reopening) without the right to write POS Opening Shift.
				opening_entry.flags.ignore_permissions = self.flags.ignore_permissions
				opening_entry.save()
		# remove links from invoices so they can be cancelled
		self._clear_closing_entry_invoices()
		# //// Neoffice — mirror of the withdrawal Journal Entry posted on submit (see
		# //// pos_next.cash_withdrawal). Cancelling a closing shift has to unwind the
		# //// cash move too, otherwise the drawer stays short in the ledger while the shift itself
		# //// is void (5783eb27, 2026-03-28 "cash withdrawal at shift closing with suggested opening
		# //// balance").
		# Cancel withdrawal journal entry if one was created
		cancelled = self._cancel_withdrawal_journal_entry()
		# //// Neoffice — the tips this closing handed out wait again: their entry is cancelled with the one of the withdrawal (22.12.2026).
		from pos_next import tips_payout

		tips_payout.give_back(self)
		# //// Neoffice — the notes this closing converted wait for the next one: the entry is made again without them (23.12.2026).
		from pos_next import currency_conversion

		currency_conversion.take_back(self)
		# //// Neoffice — and the entry of the sessions closed together is made again for the others (23.12.2026).
		from pos_next import cash_withdrawal

		cash_withdrawal.take_back(self, cancelled)

	def _set_closing_entry_invoices(self):
		"""Set `pos_closing_entry` on linked invoices."""
		for d in self.pos_transactions:
			invoice = d.get("sales_invoice") or d.get("pos_invoice")
			if not invoice:
				continue
			doctype = "Sales Invoice" if d.get("sales_invoice") else "POS Invoice"
			if frappe.db.has_column(doctype, "pos_closing_entry"):
				frappe.db.set_value(doctype, invoice, "pos_closing_entry", self.name)

	def _clear_closing_entry_invoices(self):
		"""Clear closing shift links, cancel merge logs and cancel consolidated sales invoices."""
		consolidated_sales_invoices = set()
		for d in self.pos_transactions:
			pos_invoice = d.get("pos_invoice")
			sales_invoice = d.get("sales_invoice")
			if pos_invoice:
				if frappe.db.has_column("POS Invoice", "pos_closing_entry"):
					frappe.db.set_value("POS Invoice", pos_invoice, "pos_closing_entry", None)

				merge_logs = frappe.get_all(
					"POS Invoice Merge Log",
					filters={"pos_invoice": pos_invoice},
					pluck="name",
				)
				for log in merge_logs:
					log_doc = frappe.get_doc("POS Invoice Merge Log", log)
					for field in (
						"consolidated_invoice",
						"consolidated_credit_note",
					):
						si = log_doc.get(field)
						if si:
							consolidated_sales_invoices.add(si)
					if log_doc.docstatus == 1:
						log_doc.cancel()
					frappe.delete_doc("POS Invoice Merge Log", log_doc.name, force=1)

				if frappe.db.has_column("POS Invoice", "consolidated_invoice"):
					frappe.db.set_value("POS Invoice", pos_invoice, "consolidated_invoice", None)

				if frappe.db.has_column("POS Invoice", "status"):
					pos_doc = frappe.get_doc("POS Invoice", pos_invoice)
					pos_doc.set_status(update=True)

			if sales_invoice:
				if frappe.db.has_column("Sales Invoice", "pos_closing_entry"):
					frappe.db.set_value("Sales Invoice", sales_invoice, "pos_closing_entry", None)
				if self._is_consolidated_sales_invoice(sales_invoice):
					consolidated_sales_invoices.add(sales_invoice)

		for si in consolidated_sales_invoices:
			if frappe.db.exists("Sales Invoice", si):
				si_doc = frappe.get_doc("Sales Invoice", si)
				if si_doc.docstatus == 1:
					si_doc.cancel()

	def _is_consolidated_sales_invoice(self, sales_invoice):
		"""Return True if the Sales Invoice was generated by consolidating POS Invoices."""

		if not sales_invoice:
			return False

		if frappe.db.exists("POS Invoice Merge Log", {"consolidated_invoice": sales_invoice}):
			return True

		return bool(frappe.db.exists("POS Invoice Merge Log", {"consolidated_credit_note": sales_invoice}))

	# //// Neoffice — added block. Upstream closes a shift and leaves the money in the drawer. A
	# //// Swiss till is emptied at closing: the cashier declares what is withdrawn and what float
	# //// stays, and the cash must leave the cash account for a transit account the same night. We
	# //// post it as a Journal Entry built from the Journal Entry Template configured in POS
	# //// Settings (erpnextswiss structure; written by pos_next.cash_withdrawal since 23.12.2026), and
	# //// _cancel_withdrawal_journal_entry unwinds it when the shift is cancelled (5783eb27, 2026-03-28
	# //// "cash withdrawal at shift closing with suggested opening balance").
	def _cancel_withdrawal_journal_entry(self):
		"""Cancel the withdrawal Journal Entry created at shift closing."""
		# //// Neoffice — every entry that hangs on this closing (its tips too), and their names (23.12.2026).
		# //// Neoffice — found by its link to this closing (posa_cash_movement_closing), and by the remark
		# //// the writer of before NeoResto lot 1 used, for a withdrawal the tagging patch could not reach.
		entries = frappe.get_all(
			"Journal Entry",
			filters={"docstatus": 1, "posa_cash_movement_closing": self.name},
			pluck="name",
		) + frappe.get_all(
			"Journal Entry",
			filters={
				"docstatus": 1,
				"user_remark": ["like", f"POS Cash Withdrawal|{self.name}|%"],
			},
			pluck="name",
		)
		# //// Neoffice — an entry found both ways is cancelled once.
		for entry_name in dict.fromkeys(entries):
			jv = frappe.get_doc("Journal Entry", entry_name)
			jv.flags.ignore_permissions = True
			# //// Neoffice — the entry of several closings refuses to be cancelled apart from them (24.12.2026, pos_next.cash_withdrawal).
			jv.flags.with_its_closing = True
			jv.cancel()
		# //// Neoffice — the names tell on_cancel which closings shared the entry just cancelled (23.12.2026).
		return list(dict.fromkeys(entries))

	def delete_draft_invoices(self):
		if frappe.get_value("POS Profile", self.pos_profile, "posa_allow_delete"):
			doctype = "Sales Invoice"
			# //// Neoffice — upstream deleted every unprinted draft of the shift. A restaurant table's order
			# //// and a takeaway order are open on purpose and outlive the shift, so the closing deletes only
			# //// what the till's own draft cleanup may delete: the same exclusions (_kept_draft_exclusions,
			# //// one list for both, read where the site has each field), applied as filters in place of the
			# //// fixed SQL.
			from pos_next.api.invoices import _kept_draft_exclusions

			data = frappe.get_all(
				doctype,
				filters={
					"docstatus": 0,
					"posa_pos_opening_shift": self.pos_opening_shift,
					**_kept_draft_exclusions(),
				},
				fields=["name"],
			)

			for invoice in data:
				# //// Neoffice — like the opening shift's save in on_submit: the shift's unprinted drafts go
				# //// with the closing's own permission flag, not the closer's right to delete an invoice
				# //// (a cashier holds none, so the close failed on a profile that deletes drafts).
				frappe.delete_doc(
					doctype, invoice.name, force=1, ignore_permissions=self.flags.ignore_permissions
				)

	@frappe.whitelist()
	def get_payment_reconciliation_details(self):
		ensure_desk_user()
		company_currency = frappe.get_cached_value("Company", self.company, "default_currency")

		sales_breakdown = defaultdict(float)
		net_breakdown = defaultdict(float)
		payment_breakdown = {}

		def update_payment_breakdown(mode_of_payment, base_amount=0, currency=None, amount=0):
			if not mode_of_payment:
				return

			row = payment_breakdown.setdefault(
				mode_of_payment,
				{"base": 0.0, "currencies": defaultdict(float)},
			)
			row["base"] += flt(base_amount)
			if currency:
				row["currencies"][currency] += flt(amount)

		# //// Neoffice — the cash Mode of Payment is resolved from the POS Profile instead of the
		# //// literal "Cash": on a French / Swiss instance that Mode is named "Espèces", and the
		# //// summary aggregated change and cash returns into a bucket no payment method matched
		# //// (f5bffe4f, 2026-03-25 — see _get_cash_mode_of_payment below).
		# //// auto-select default customer group from POS profile — f5bffe4
		cash_mode_of_payment = _get_cash_mode_of_payment(self.pos_profile)

		for row in self.get("pos_transactions", []):
			invoice = row.get("sales_invoice") or row.get("pos_invoice")
			if not invoice:
				continue

			doctype = "Sales Invoice" if row.get("sales_invoice") else "POS Invoice"
			if not frappe.db.exists(doctype, invoice):
				continue

			invoice_doc = frappe.get_cached_doc(doctype, invoice)
			currency = invoice_doc.get("currency") or company_currency
			conversion_rate = (
				invoice_doc.get("conversion_rate")
				or invoice_doc.get("exchange_rate")
				or invoice_doc.get("target_exchange_rate")
				or invoice_doc.get("plc_conversion_rate")
				or 1
			)

			sales_breakdown[currency] += flt(invoice_doc.get("grand_total") or 0)
			net_breakdown[currency] += flt(invoice_doc.get("net_total") or 0)

			for payment in invoice_doc.get("payments", []):
				update_payment_breakdown(
					payment.mode_of_payment,
					get_base_value(payment, "amount", "base_amount", conversion_rate),
					currency,
					payment.amount,
				)

			change_amount = invoice_doc.get("change_amount") or 0
			if change_amount:
				update_payment_breakdown(
					cash_mode_of_payment,
					-get_base_value(
						invoice_doc,
						"change_amount",
						"base_change_amount",
						conversion_rate,
					),
					currency,
					-change_amount,
				)

		for row in self.get("pos_payments", []):
			payment_entry = row.get("payment_entry")
			if not payment_entry or not frappe.db.exists("Payment Entry", payment_entry):
				continue

			payment_doc = frappe.get_cached_doc("Payment Entry", payment_entry)
			currency = (
				payment_doc.get("paid_from_account_currency")
				or payment_doc.get("paid_to_account_currency")
				or payment_doc.get("party_account_currency")
				or payment_doc.get("currency")
				or company_currency
			)
			# //// Neoffice — money given back leaves the drawer (24.12.2026, see session_payments).
			way = -1 if payment_doc.get("payment_type") == "Pay" else 1
			base_amount = way * flt(payment_doc.get("base_paid_amount") or 0)
			paid_amount = way * flt(payment_doc.get("paid_amount") or 0)
			mode_of_payment = row.get("mode_of_payment") or payment_doc.get("mode_of_payment")

			update_payment_breakdown(mode_of_payment, base_amount, currency, paid_amount)

		mode_summaries = []
		payment_breakdown_copy = payment_breakdown.copy()
		for detail in self.get("payment_reconciliation", []):
			mop = detail.mode_of_payment
			breakdown = payment_breakdown_copy.pop(mop, None)
			currencies = []
			if breakdown:
				currencies = [
					frappe._dict({"currency": currency, "amount": amount})
					for currency, amount in sorted(breakdown["currencies"].items())
					if amount
				]

			base_total = flt(detail.expected_amount) - flt(detail.opening_amount)

			mode_summaries.append(
				frappe._dict(
					{
						"mode_of_payment": mop,
						"base_amount": base_total,
						"opening_amount": flt(detail.opening_amount),
						"expected_amount": flt(detail.expected_amount),
						"difference": flt(detail.difference),
						"currency_breakdown": currencies,
					}
				)
			)

		for mop, breakdown in payment_breakdown_copy.items():
			mode_summaries.append(
				frappe._dict(
					{
						"mode_of_payment": mop,
						"base_amount": breakdown["base"],
						"opening_amount": 0,
						"expected_amount": breakdown["base"],
						"difference": 0,
						"currency_breakdown": [
							frappe._dict({"currency": currency, "amount": amount})
							for currency, amount in sorted(breakdown["currencies"].items())
							if amount
						],
					}
				)
			)

		sales_currency_breakdown = [
			frappe._dict({"currency": currency, "amount": amount})
			for currency, amount in sorted(sales_breakdown.items())
			if amount
		]
		net_currency_breakdown = [
			frappe._dict({"currency": currency, "amount": amount})
			for currency, amount in sorted(net_breakdown.items())
			if amount
		]

		return frappe.render_template(
			"pos_next/pos_next/doctype/pos_closing_shift/closing_shift_details.html",
			{
				"data": self,
				"currency": company_currency,
				"company_currency": company_currency,
				"mode_summaries": mode_summaries,
				"sales_currency_breakdown": sales_currency_breakdown,
				"net_currency_breakdown": net_currency_breakdown,
			},
		)


@frappe.whitelist()
def get_cashiers(doctype, txt, searchfield, start, page_len, filters):
	ensure_desk_user()
	# //// Neoffice — the shift forms' user query (a till's cashiers with their e-mail, filters taken from
	# //// the request) answers whoever reads either shift form.
	if not (frappe.has_permission("POS Opening Shift") or frappe.has_permission("POS Closing Shift")):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	cashiers_list = frappe.get_all("POS Profile User", filters=filters, fields=["user"])
	result = []
	for cashier in cashiers_list:
		user_email = frappe.get_value("User", cashier.user, "email")
		if user_email:
			# Return list of tuples in format (value, label) where value is user ID and label shows both ID and email
			result.append([cashier.user, f"{cashier.user} ({user_email})"])
	return result


@frappe.whitelist()
def get_pos_invoices(pos_opening_shift, doctype=None):
	ensure_desk_user()
	# //// Neoffice — a shift's invoices (its printed drafts submitted on the way) follow
	# //// require_closing_form_access: the desk form's rights, or the shift's rule. Upstream admits the
	# //// shift's cashier and its supervisors alone: a Sales Manager could no longer close at the desk.
	require_closing_form_access(pos_opening_shift)
	if not doctype:
		doctype = "Sales Invoice"
	if doctype not in ALLOWED_INVOICE_DOCTYPES:
		frappe.throw(_("Invalid invoice doctype"), frappe.PermissionError)
	submit_printed_invoices(pos_opening_shift, doctype)
	return submitted_invoices_of(pos_opening_shift, doctype)


# //// Neoffice — added function (no upstream equivalent). The submitted invoices of a shift, read as they stand: no gate, and the printed
# //// drafts are left as they are. get_pos_invoices above submits them first; the X ticket (the shift so far) must not.
def submitted_invoices_of(pos_opening_shift, doctype):
	cond = " and ifnull(consolidated_invoice,'') = ''" if doctype == "POS Invoice" else ""
	data = frappe.db.sql(
		f"""
	select
		name
	from
		`tab{doctype}`
	where
		docstatus = 1 and posa_pos_opening_shift = %s{cond}
	""",
		(pos_opening_shift),
		as_dict=1,
	)

	data = [frappe.get_doc(doctype, d.name).as_dict() for d in data]

	return data


@frappe.whitelist()
# //// Neoffice — a name is a text: a list from a JSON body would be read as a filter (maintenance#2296).
def get_payments_entries(pos_opening_shift: str | None):
	# //// Neoffice — a shift's payment entries follow require_closing_form_access: the desk form's
	# //// rights, or the shift's rule.
	require_closing_form_access(pos_opening_shift)
	return session_payments(pos_opening_shift)


# //// Neoffice — cut out of get_payments_entries (24.12.2026): the closing reads it again once it holds the session, and it counts, beside
# //// upstream's payments whose reference is the session, those another application took or gave back at the counter
# //// (pos_next.counter_payments: the shop's order collected in store). What was given back counts below zero.
def session_payments(pos_opening_shift):
	from pos_next import counter_payments

	fields = [
		"name",
		"mode_of_payment",
		"paid_amount",
		"base_paid_amount",
		"target_exchange_rate",
		"reference_no",
		"posting_date",
		"party",
	]
	at_the_counter = counter_payments.payments_of(pos_opening_shift, fields)
	received = frappe.get_all(
		"Payment Entry",
		filters={
			"docstatus": 1,
			"reference_no": pos_opening_shift,
			"payment_type": "Receive",
		},
		fields=fields,  # //// Neoffice
	)
	return list({row.name: row for row in [*received, *at_the_counter]}.values())  # //// Neoffice


# //// Neoffice — upstream returns `cash_mode or "Cash"`. "Cash" is an English Mode of Payment name
# //// that does not exist on a French / Swiss instance (it is "Espèces"), so a POS Profile that
# //// never set posa_cash_mode_of_payment made the closing report aggregate change and cash returns
# //// into a "Cash" bucket no payment method matched. We fall back to the first Cash-type Mode of
# //// Payment declared on the profile instead (f5bffe4f, 2026-03-25 — the subject, "auto-select
# //// default customer group from POS profile", only names the other half of that commit).
def _get_cash_mode_of_payment(pos_profile):
	"""Get the cash mode of payment for a POS profile.

	Returns the configured posa_cash_mode_of_payment, or auto-detects the
	first cash-type mode from the profile's payment methods.
	"""
	cash_mode = frappe.get_value("POS Profile", pos_profile, "posa_cash_mode_of_payment")
	# //// Neoffice — cash Mode of Payment resolved from the profile; see the marker above (f5bffe4f).
	if cash_mode:
		return cash_mode
	# Fallback: find cash-type mode from POS Profile payment methods
	profile_payments = frappe.get_all(
		"POS Payment Method",
		filters={"parent": pos_profile},
		fields=["mode_of_payment"],
		# //// Neoffice — in the order of the till's table (2026-12-22): without it the last mode added could come first.
		order_by="idx asc",
	)
	# //// Neoffice — never a drawer kept in another currency (2026-12-22, pos_next.currency_drawers): the change, the withdrawal and the
	# //// float are the company's money, and a till that names no cash mode took the drawer in euros for them.
	from pos_next.currency_drawers import accepted

	in_another_currency = accepted(pos_profile)
	for pm in profile_payments:
		# //// Neoffice — see above.
		if pm.mode_of_payment in in_another_currency:
			continue
		mode_type = frappe.db.get_value("Mode of Payment", pm.mode_of_payment, "type")
		if mode_type == "Cash":
			return pm.mode_of_payment
	return "Cash"


# //// Neoffice — `in_currency` added: what entered or left a drawer kept in another currency, in that currency; without it the amount
# //// counts at the rate of the session (asked on 2026-12-21, pos_next.currency_drawers). `amount` stays in the company's currency.
def _aggregate_payment(payments, mode_of_payment, amount, opening_amount=0, in_currency=None):
	"""Add or update payment amount for a mode of payment."""
	from pos_next.currency_drawers import add_to_the_drawer

	for pay in payments:
		if pay.mode_of_payment == mode_of_payment:
			pay.expected_amount += flt(amount)
			# //// Neoffice — the drawer's own currency, beside (see above).
			add_to_the_drawer(pay, amount, in_currency)
			return
	payments.append(
		frappe._dict(
			{
				"mode_of_payment": mode_of_payment,
				"opening_amount": opening_amount,
				"expected_amount": flt(amount) + opening_amount,
			}
		)
	)


def _aggregate_tax(taxes, account_head, rate, amount):
	"""Add or update tax amount for an account."""
	for tax in taxes:
		if tax.account_head == account_head and tax.rate == rate:
			tax.amount += amount
			return
	taxes.append(
		frappe._dict(
			{
				"account_head": account_head,
				"rate": rate,
				"amount": amount,
			}
		)
	)


# //// Neoffice — added (no upstream equivalent): « VAT 8.1% » is what the person closing the till reads, not
# //// « 22007 - VAT 8.1% - ABC », the key of the account with its number and its company (maintenance#1354). For the
# //// screen alone: the closing keeps the key, and drops this name when it is saved.
def name_the_taxes(rows):
	"""Give each tax row the name of its account; one whose account is gone keeps its key."""
	for row in rows:
		row["account_name"] = (
			frappe.db.get_value("Account", row["account_head"], "account_name", cache=True)
			or row["account_head"]
		)
	return rows


# //// Neoffice — `sales_by_mode` argument added; upstream only aggregates into the reconciliation
# //// buckets. The Swiss closing sheet has to show what was SOLD per payment method next to what is
# //// expected in the drawer, and the reconciliation totals cannot answer that: they also carry the
# //// opening float and the invoices collected at the counter. The two accumulation sites below (the
# //// payment rows, then the change_amount subtraction) are the same change (f5bffe4f, 2026-03-25).
# //// Neoffice — `online_references` argument added (maintenance#2485): the references of the guests' payments of this
# //// invoice (pos_next.paid_online). A payment a guest made on his phone is no money of the drawer nor of the card
# //// terminal: it stays out of the reconciliation buckets the cashier counts, and the closing shows it on a line of its own.
def _process_invoice(
	invoice,
	invoice_field,
	company_currency,
	cash_mode,
	payments,
	taxes,
	summary,
	sales_by_mode=None,
	online_references=None,
):
	"""Process a single invoice and update aggregates."""
	conversion_rate = invoice.get("conversion_rate")
	is_return = invoice.get("is_return", 0)

	base_grand_total = get_base_value(invoice, "grand_total", "base_grand_total", conversion_rate)
	base_net_total = get_base_value(invoice, "net_total", "base_net_total", conversion_rate)

	posting_time = str(invoice.posting_time) if invoice.get("posting_time") is not None else ""

	# //// Neoffice — a return that gives no money back (of a sale on account, or kept as the customer's credit) is counted like any other: upstream
	# //// skipped it whole (« no money entered or left the drawer »), so the invoiced figures, which tie to the GL, kept a sale the books had undone.
	# //// Seen on 27.12.2026: 47.35 sold on account then returned, and the closing said 31.33 of VAT where the books had 30.13. It has no payment row,
	# //// so the drawers and the money taken do not move. Remove if upstream counts it in the invoiced figures too.

	# Money actually collected on this sale, in company currency.  A pure
	# Pay-on-Account credit sale has paid_amount == 0; a partial sale carries
	# only its cash/card down-payment.  A return counts the cash it refunded
	# (its signed paid_amount), not its grand_total (Ruling 147).
	# paid_amount is the raw tendered total, so change given back to the
	# customer (e.g. a $20 bill on a $15.50 sale) must be netted out — it
	# never stayed in the drawer.
	base_change = get_base_value(invoice, "change_amount", "base_change_amount", conversion_rate)
	base_paid = get_base_value(invoice, "paid_amount", "base_paid_amount", conversion_rate) - base_change

	# Cash-basis figures are tracked alongside the accrual ones rather than
	# replacing them: grand_total / net_total / taxes stay invoiced so they
	# keep tying to the GL and to every existing report, while
	# collected_amount / outstanding_total answer "what is in the drawer".
	collected = base_paid
	# //// Neoffice — what a sale owes is its ROUNDED total when the till rounds cash (CHF 0.05): the
	# //// customer owes and pays 17.45 for a 17.46 grand_total, so `grand_total - paid` left a phantom
	# //// 0.01 "not collected" on every rounded sale although the invoice's outstanding_amount is 0
	# //// (neoffice-maintenance#2083). grand_total / net_total / taxes stay untouched (they tie to the
	# //// GL). Remove if upstream computes the figure from the rounded total too.
	base_owed = base_grand_total
	if not cint(invoice.get("disable_rounded_total")):
		base_owed = (
			get_base_value(invoice, "rounded_total", "base_rounded_total", conversion_rate)
			or base_grand_total
		)
	# //// Neoffice — what a return did not give back in money comes off what is owed (upstream: a return owes nothing), so that a sale on account, or paid in
	# //// part, returned in the same shift leaves nothing « On Account » (27.12.2026). A few centimes are the rounding of the refund, nobody owes them.
	outstanding = flt(base_owed - base_paid, 2)
	if is_return and abs(outstanding) <= 0.05:
		outstanding = 0

	# Build transaction record
	transaction = frappe._dict(
		{
			invoice_field: invoice.name,
			"posting_date": invoice.posting_date,
			"posting_time": posting_time,
			"grand_total": base_grand_total,
			"transaction_currency": invoice.get("currency") or company_currency,
			"transaction_amount": flt(invoice.get("grand_total")),
			"customer": invoice.customer,
			"is_return": is_return,
			"return_against": invoice.get("return_against") if is_return else None,
			# Display-only (stripped before the child table set): what was
			# actually taken on this invoice and what is still owed, used by
			# the closing dialog badge.
			"collected_amount": collected,
			"outstanding_amount": outstanding,
		}
	)

	# Update summary totals
	summary["grand_total"] += base_grand_total
	summary["net_total"] += base_net_total
	summary["total_quantity"] += flt(invoice.total_qty)
	summary["collected_total"] += collected
	summary["outstanding_total"] += outstanding

	if is_return:
		summary["returns_total"] += abs(base_grand_total)
		summary["returns_count"] += 1
	else:
		summary["sales_total"] += base_grand_total
		summary["sales_count"] += 1

	# Process taxes — full invoiced amount, never scaled.  Tax is posted to the
	# GL in full when the invoice is submitted regardless of what the customer
	# paid, so scaling it here would make this table impossible to reconcile
	# against the VAT accounts.
	# //// Neoffice — the VAT the invoice posted to the GL is the one AFTER the discount of the whole sale (a coupon, a gift card, a manual amount):
	# //// `tax_amount` is the VAT before it. A sale of 76.60 covered in full by a gift card reported 5.74 of VAT where the GL has none, and the
	# //// closing said « Taxes collectées 17.22 » for 1.99 of real VAT (maintenance#3201). A row without the after-discount fields keeps its tax_amount.
	after_discount = ("tax_amount_after_discount_amount", "base_tax_amount_after_discount_amount")
	for t in invoice.taxes:
		if any(t.get(fieldname) not in (None, "") for fieldname in after_discount):
			tax_amount = get_base_value(t, *after_discount, conversion_rate)
		else:
			tax_amount = get_base_value(t, "tax_amount", "base_tax_amount", conversion_rate)
		_aggregate_tax(taxes, t.account_head, t.rate, tax_amount)

	# Process payments
	#
	# Cross-branch return safety net (Layer 3):
	# Return invoices may carry foreign payment modes from the original
	# invoice's POS profile.  Remap unknown modes to the cash mode so the
	# reconciliation table stays clean.
	known_modes = {pay.mode_of_payment for pay in payments}

	# Aggregate each payment row's amount into the reconciliation buckets.
	for p in invoice.payments:
		amount = get_base_value(p, "amount", "base_amount", conversion_rate)
		mode = p.mode_of_payment

		if is_return and mode not in known_modes:
			mode = cash_mode

		# //// Neoffice — a guest's payment is not counted by the cashier; see the marker above the function (maintenance#2485).
		if not is_paid_online(p, online_references):
			# //// Neoffice — a drawer in another currency takes what was really handed over, not its worth turned back at the last rate
			# //// (2026-12-22: 20 € taken at 0.93 counted as 19.58 € once the manager had set 0.95).
			_aggregate_payment(payments, mode, amount, in_currency=taken_in_currency(p))
		# //// Neoffice — sales_by_mode accumulation; see the marker above (f5bffe4f, 2026-03-25).
		if sales_by_mode is not None:
			sales_by_mode[mode] = sales_by_mode.get(mode, 0) + amount

	# Subtract change_amount once from the cash mode.  change_amount is an
	# invoice-level field — the customer overpaid and received change back,
	# so the drawer's net gain is (sum of cash rows - change).  Handling it
	# outside the loop avoids double-subtraction when multiple payment rows
	# share the same cash mode. (base_change computed above, reused here.)
	if base_change:
		_aggregate_payment(payments, cash_mode, -base_change)
		# //// Neoffice — sales_by_mode accumulation; see the marker above (f5bffe4f, 2026-03-25).
		if sales_by_mode is not None:
			sales_by_mode[cash_mode] = sales_by_mode.get(cash_mode, 0) - base_change

	return transaction


def get_open_shift_drafts(pos_opening_shift, doctype="Sales Invoice"):
	"""The unprinted drafts still open on the shift (D-R2-18), oldest first.

	Printed drafts are submitted by the close itself (submit_printed_invoices); these
	stay at docstatus 0, or are deleted at close when the POS Profile allows it
	(delete_draft_invoices). The POS lists them so the cashier decides before closing.
	"""
	# //// Neoffice — but the drafts kept on purpose (a table's order, a takeaway order): they are the room's, not something the cashier forgot, and closing deletes none of them
	# //// (invoices._kept_draft_exclusions, the same rule as delete_draft_invoices below).
	from pos_next.api.invoices import _kept_draft_exclusions

	return frappe.get_all(
		doctype,
		filters={
			"posa_pos_opening_shift": pos_opening_shift,
			"docstatus": 0,
			# //// Neoffice — ours: the drafts of the tables and of the takeaway orders are the room's
			**(_kept_draft_exclusions() if doctype == "Sales Invoice" else {}),
			"posa_is_printed": 0,
		},
		fields=["name", "customer", "customer_name", "grand_total", "rounded_total", "currency", "modified"],
		order_by="creation asc",
	)


@frappe.whitelist()
def make_closing_shift_from_opening(opening_shift):
	ensure_desk_user()
	if isinstance(opening_shift, str):
		try:
			parsed = json.loads(opening_shift)
		except (ValueError, TypeError):
			parsed = opening_shift
	else:
		parsed = opening_shift

	opening_shift_name = parsed.get("name") if isinstance(parsed, dict) else parsed
	opening_shift_doc = _ensure_opening_shift_access(opening_shift_name)
	# //// Neoffice — the dates as text, as the till's own request brings them
	return closing_figures_of_opening(json.loads(json.dumps(opening_shift_doc.as_dict(), default=str)))


# //// Neoffice — added function (no upstream equivalent). The body of make_closing_shift_from_opening, apart from its gate: the
# //// X ticket (the shift so far, printed before the closing) reads the same figures and must close nothing, so it leaves the
# //// printed drafts as they are (`submit_printed=False`) where the closing submits them. The caller has checked the access.
def closing_figures_of_opening(opening_shift, submit_printed=True):
	doctype = "Sales Invoice"
	invoice_field = "sales_invoice"

	# //// Neoffice — ignore_permissions: the printed drafts go like the close's own writes (see above).
	if submit_printed:
		submit_printed_invoices(opening_shift.get("name"), doctype, ignore_permissions=True)

	# Initialize closing shift document
	closing_shift = frappe.new_doc("POS Closing Shift")
	closing_shift.update(
		{
			"pos_opening_shift": opening_shift.get("name"),
			"period_start_date": opening_shift.get("period_start_date"),
			"period_end_date": frappe.utils.get_datetime(),
			"pos_profile": opening_shift.get("pos_profile"),
			"user": opening_shift.get("user"),
			"company": opening_shift.get("company"),
		}
	)

	company_currency = frappe.get_cached_value("Company", closing_shift.company, "default_currency")
	cash_mode = _get_cash_mode_of_payment(opening_shift.get("pos_profile"))

	# Initialize collections
	payments = []
	taxes = []
	pos_transactions = []
	# //// Neoffice — same change as _process_invoice above: this dict, the extra argument at the
	# //// call below and the sales_by_payment list built further down are what feeds the
	# //// sales-per-payment- method block of the closing report (f5bffe4f, 2026-03-25).
	sales_by_mode = {}

	# Summary for tracking totals
	summary = {
		"grand_total": 0,
		"net_total": 0,
		"total_quantity": 0,
		"returns_total": 0,
		"returns_count": 0,
		"sales_total": 0,
		"sales_count": 0,
		"collected_total": 0,
		"outstanding_total": 0,
	}

	# Add opening balances to payments
	# //// Neoffice — a drawer opened in another currency goes on in it, at the rate of the session (pos_next.currency_drawers).
	from pos_next import currency_drawers

	session_rates = currency_drawers.session_rates(opening_shift)
	for detail in opening_shift.get("balance_details", []):
		opening_amount = flt(detail.get("amount"))
		payments.append(
			frappe._dict(
				{
					"mode_of_payment": detail.get("mode_of_payment"),
					"opening_amount": opening_amount,
					"expected_amount": opening_amount,
					# //// Neoffice — its currency, its rate and the same amounts in it; nothing for the company's own money (see above).
					**currency_drawers.opened_with(detail, session_rates),
				}
			)
		)

	# Process invoices
	# //// Neoffice — the X ticket reads the invoices as they stand (see submitted_invoices_of): get_pos_invoices submits the printed drafts.
	invoices = (
		get_pos_invoices(opening_shift.get("name"), doctype)
		if submit_printed
		else submitted_invoices_of(opening_shift.get("name"), doctype)
	)
	# //// Neoffice — the guests' payments of the shift's sales, read once for all (maintenance#2485, pos_next.paid_online).
	online_references = guest_settled_references([invoice.get("name") for invoice in invoices])
	for invoice in invoices:
		# //// Neoffice — the extra sales_by_mode argument; see the marker above (f5bffe4f). And the guests'
		# //// payments of the invoice (maintenance#2485).
		txn = _process_invoice(
			invoice,
			invoice_field,
			company_currency,
			cash_mode,
			payments,
			taxes,
			summary,
			sales_by_mode,
			online_references.get(invoice.get("name")),
		)
		pos_transactions.append(txn)

	# Process payment entries
	pos_payments_table = []
	for py in get_payments_entries(opening_shift.get("name")):
		pos_payments_table.append(
			frappe._dict(
				{
					"payment_entry": py.name,
					"mode_of_payment": py.mode_of_payment,
					"paid_amount": py.paid_amount,
					"posting_date": py.posting_date,
					"customer": py.party,
				}
			)
		)
		amount = get_base_value(py, "paid_amount", "base_paid_amount")
		_aggregate_payment(payments, py.mode_of_payment, amount)
		summary["collected_total"] += amount

	# //// Neoffice — cash in / out from the till has no upstream equivalent: each movement is a
	# //// Journal Entry made from a template, and the expected cash at closing has to be adjusted
	# //// by it or the drawer always reads short (in) or over (out) (6c598630, 2026-03-28 "cash
	# //// in/out from POS using Journal Entry Templates").
	# //// cash in/out from POS using Journal Entry Templates — 6c59863 + 5783eb2 (+2 more)
	# Process cash in/out entries
	# //// Neoffice — read from the movements' link fields and the till's cash account rows
	# //// (pos_next.cash_movement, NeoResto lot 1 task 15), not from the remark, and stored on the closing.
	from pos_next import cash_movement
	from pos_next.api.cash_entry import _movement_payload

	# //// Neoffice — the movements as the closing reads them (see the marker above).
	movements = cash_movement.shift_movements(opening_shift.get("name"))
	cash_entries = [_movement_payload(row) for row in movements]
	cash_in_total = 0
	cash_out_total = 0
	# //// Neoffice — each one moves the expected cash of the till's cash mode (see the marker above).
	for row in movements:
		if row.direction == cash_movement.IN:
			_aggregate_payment(payments, cash_mode, flt(row.amount))
			cash_in_total += flt(row.amount)
		else:
			_aggregate_payment(payments, cash_mode, -flt(row.amount))
			cash_out_total += flt(row.amount)
	closing_shift.set("cash_movements", cash_movement.closing_rows(opening_shift.get("name")))

	# Process POS Expenses — reduce expected cash per payment mode
	from pos_next.api.expenses import get_pos_expenses

	pos_expenses_table = []
	expenses_total = 0
	expense_by_mode = defaultdict(float)

	for expense in get_pos_expenses(opening_shift.get("name")):
		expense_amount = flt(expense.amount)
		expenses_total += expense_amount
		expense_by_mode[expense.mode_of_payment] += expense_amount
		pos_expenses_table.append(
			frappe._dict(
				{
					"journal_entry": expense.journal_entry,
					"expense_account": expense.expense_account,
					"amount": expense_amount,
					"cashier": expense.cashier or expense.owner or "",
					"remarks": expense.remarks or "",
				}
			)
		)
		_aggregate_payment(payments, expense.mode_of_payment, -expense_amount)

	for pay in payments:
		pay.expense_amount = expense_by_mode.get(pay.mode_of_payment, 0)

	# Update closing shift with totals
	closing_shift.grand_total = summary["grand_total"]
	closing_shift.net_total = summary["net_total"]
	closing_shift.total_quantity = summary["total_quantity"]
	closing_shift.collected_amount = summary["collected_total"]
	closing_shift.outstanding_total = summary["outstanding_total"]
	closing_shift.total_pos_expenses = expenses_total

	# Set child tables (without return info - that's for display only)
	closing_shift.set(
		"pos_transactions",
		[
			{
				k: v
				for k, v in txn.items()
				if k not in ("is_return", "return_against", "collected_amount", "outstanding_amount", "posting_time")
			}
			for txn in pos_transactions
		],
	)
	closing_shift.set("payment_reconciliation", payments)
	closing_shift.set("taxes", taxes)
	closing_shift.set("pos_payments", pos_payments_table)
	closing_shift.set("pos_expenses", pos_expenses_table)

	# Build response with display-only fields
	result = closing_shift.as_dict()
	# //// Neoffice — the window names a tax by its account's own name, not by its key (maintenance#1354).
	name_the_taxes(result["taxes"])
	# //// merge all restaurant enhancements - station groups, realtime cards, s… — 34ee11a + f5bffe4 (+1 more)
	# Enrich payment entries with invoice reference for display
	external_payments = []
	for py in pos_payments_table:
		pe_refs = frappe.get_all(
			"Payment Entry Reference",
			filters={"parent": py.get("payment_entry")},
			fields=["reference_name"],
			limit=1,
		)
		external_payments.append(
			{
				"payment_entry": py.get("payment_entry"),
				"invoice": pe_refs[0].reference_name if pe_refs else "",
				"customer": py.get("customer") or "",
				"mode_of_payment": py.get("mode_of_payment") or "",
				"amount": flt(py.get("paid_amount")),
				"posting_date": py.get("posting_date"),
			}
		)

	# Build sales breakdown by payment method (invoice payments only, no external)
	sales_by_payment = [
		{"mode_of_payment": mode, "amount": flt(amount, 2)}
		for mode, amount in sorted(sales_by_mode.items(), key=lambda x: -x[1])
		if flt(amount, 2) != 0
	]

	# Get closing withdrawal template from POS Settings
	closing_withdrawal_template = (
		frappe.db.get_value(
			"POS Settings",
			{"pos_profile": opening_shift.get("pos_profile"), "enabled": 1},
			"closing_withdrawal_template",
		)
		or ""
	)
	# //// Neoffice — a withdrawal template the till cannot book (it does not take money out of the till's
	# //// cash account) is not offered: the closing would refuse it at submit (NeoResto lot 1, task 15).
	closing_withdrawal_problem = (
		cash_movement.withdrawal_problem(
			closing_withdrawal_template, opening_shift.get("pos_profile"), opening_shift.get("company")
		)
		if closing_withdrawal_template
		else None
	)
	if closing_withdrawal_problem:
		closing_withdrawal_template = ""

	# //// Neoffice — keys added to the closing payload that upstream does not return:
	# //// external_payments (invoices collected at the counter, 34ee11a8), sales_by_payment (sales
	# //// per mode, f5bffe4f), cash_entries / cash_in_total / cash_out_total (drawer movements
	# //// posted as Journal Entries, 6c598630) and closing_withdrawal_template (5783eb27). Without
	# //// them the Swiss closing sheet cannot be reconciled — money enters and leaves the till
	# //// outside sales (2026-03-25 → 03-28).
	result.update(
		{
			"returns_total": summary["returns_total"],
			"returns_count": summary["returns_count"],
			"sales_total": summary["sales_total"],
			"sales_count": summary["sales_count"],
			"expenses_total": expenses_total,
			"expenses_count": len(pos_expenses_table),
			"pos_expenses": pos_expenses_table,
			"pos_transactions": pos_transactions,  # Include return info for display
			# //// Neoffice — keys the Swiss closing sheet needs; see the marker above (2026-03-25 → 03-28).
			"external_payments": external_payments,
			"sales_by_payment": sales_by_payment,
			"cash_entries": cash_entries,
			"cash_in_total": cash_in_total,
			"cash_out_total": cash_out_total,
			"cash_mode_of_payment": cash_mode,
			"closing_withdrawal_template": closing_withdrawal_template,
			# //// Neoffice — why the withdrawal is not offered, for the closing dialog (see above).
			"closing_withdrawal_problem": closing_withdrawal_problem,
			# //// Neoffice — the drawers in another currency, how each is written, and the rates of the session, to read (asked on 2026-12-21).
			"company_currency": company_currency,
			"drawer_currencies": currency_drawers.shown_at_the_closing(opening_shift, session_rates),
			# //// Neoffice — those the till gives change from (24.12.2026): they hold coins, and keep a float.
			"change_in_currency": currency_drawers.modes_that_give_change(opening_shift.get("pos_profile")),
			# Display only: drafts still open on the shift, and whether the close deletes them.
			"open_drafts": get_open_shift_drafts(opening_shift.get("name"), doctype),
			"open_drafts_deleted_on_close": bool(
				frappe.db.get_value("POS Profile", opening_shift.get("pos_profile"), "posa_allow_delete")
			),
		}
	)
	# //// Neoffice — what the shift offered (« Offert », NeoResto lot 1, task 24): the units and their value at list
	# //// price, offered_count and offered_value, for the closing's line « Offerts : n articles, valeur CHF x ».
	from pos_next.offered import offered_summary

	result.update(offered_summary(invoices))
	# //// Neoffice — what the shift's sales were paid online, a line the cashier does not count (maintenance#2485): paid_online,
	# //// paid_online_total, paid_online_count.
	result.update(paid_online_summary(invoices, online_references))
	# //// Neoffice — the average ticket and the tips of the shift (13.12.2026), for the closing dialog: the tips sit in the grand total,
	# //// a line of the tip item (pos_next.closing_figures): average_ticket, tickets, tips_total, tips_by_mode, tips_by_person.
	from pos_next.closing_figures import figures_of

	result.update(figures_of(pos_transactions))
	# //// Neoffice — the tips nobody was paid yet, which the closing proposes to take out of the drawer (22.12.2026).
	from pos_next import tips_payout

	result["tips_to_pay"] = tips_payout.offer(
		[row.get("sales_invoice") for row in pos_transactions],
		opening_shift.get("pos_profile"),
		opening_shift.get("company"),
	)
	# //// Neoffice — how this till counts its cash, where a gap is booked, and what was said when the day was reopened (23.12.2026).
	from pos_next import cash_gap, reopening

	result["cash_count_way"] = cash_gap.way_of(opening_shift.get("pos_profile"))
	result["gap_booking"] = cash_gap.offer(opening_shift.get("pos_profile"), opening_shift.get("company"))
	result["reopened"] = reopening.trace_of(
		reopening.replaced_by(frappe._dict(name="", pos_opening_shift=opening_shift.get("name")))
	)

	return result


# //// Neoffice — added functions (no upstream equivalent). The closing endpoints (the closing data:
# //// make_closing_shift_from_opening above and pos_next.api.shifts.get_closing_shift_data; the close:
# //// submit_closing_shift below and its pos_next.api.shifts wrapper; all whitelisted) share one rule,
# //// checked before anything is read, built or submitted:
# //// - require_shift_access: a desk account, at a till they may use (cash_entry.require_till_access: its
# ////   company, and the tills a User Permission leaves a till manager); a cashier on their own shift only,
# ////   a till manager (cash_entry.TILL_MANAGER_ROLES) on anybody's. Until 26.12.2026 a till manager was asked
# ////   nothing of the till: bound to one company, he worked on the shifts of another;
# //// - _ensure_opening_shift_access (upstream's, develop 74d22c81, which calls require_shift_access): the closing data is built from the stored shift, whatever else the payload says of it;
# //// - require_caller_may_close: the close takes a new POS Closing Shift, as get_closing_shift_data
# ////   builds it for the till, for a submitted shift still open, carrying that shift's values.
_SHIFT_FIELDS = ("pos_profile", "user", "company")


# //// Neoffice — added (no upstream equivalent): the closing endpoints' rule, see above.
def require_shift_access(opening_shift):
	"""Refuse unless the caller may work on this POS Opening Shift; return its stored values."""
	from pos_next.api.cash_entry import is_till_manager, require_system_user, require_till_access

	require_system_user()
	opening = isinstance(opening_shift, str) and frappe.db.get_value(
		"POS Opening Shift",
		opening_shift,
		["docstatus", "status", "pos_closing_shift", *_SHIFT_FIELDS],
		as_dict=True,
	)
	if not opening:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	# //// Neoffice — the till is asked of a till manager too (26.12.2026)
	if opening.user != frappe.session.user and not is_till_manager():
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	require_till_access(opening.pos_profile)
	return opening


# //// Neoffice — added function (no upstream equivalent). The desk form's data (get_pos_invoices and
# //// get_payments_entries, whitelisted, called by pos_closing_shift.js) answers whoever may create a
# //// closing and read that shift in the desk, or whoever the shift's rule admits (require_shift_access):
# //// the till's closing data reads it too.
def require_closing_form_access(pos_opening_shift):
	from pos_next.api.cash_entry import require_system_user

	require_system_user()
	if (
		isinstance(pos_opening_shift, str)
		and frappe.has_permission("POS Closing Shift", "create")
		and frappe.db.exists("POS Opening Shift", pos_opening_shift)
		and frappe.has_permission("POS Opening Shift", "read", pos_opening_shift)
	):
		return
	require_shift_access(pos_opening_shift)


# //// Neoffice — added (no upstream equivalent): the payload carries the stored shift's values.
def _require_shift_values(payload, opening):
	if any(payload.get(field) != opening[field] for field in _SHIFT_FIELDS):
		frappe.throw(_("Not permitted"), frappe.PermissionError)


# //// Neoffice — added (no upstream equivalent): the close's rule (see the list above
# //// require_shift_access).
def require_caller_may_close(payload):
	from pos_next.api.cash_entry import require_system_user

	require_system_user()
	payload = payload if isinstance(payload, dict) else {}
	is_new_closing = not payload.get("name") and not frappe.utils.cint(payload.get("docstatus"))
	if payload.get("doctype") != "POS Closing Shift" or not is_new_closing:
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	opening = require_shift_access(payload.get("pos_opening_shift"))
	_require_shift_values(payload, opening)
	if opening.docstatus != 1 or opening.status != "Open" or opening.pos_closing_shift:
		frappe.throw(_("Selected POS Opening Shift should be open."), title=_("Invalid Opening Entry"))


@frappe.whitelist()
def submit_closing_shift(closing_shift):
	ensure_desk_user()
	if isinstance(closing_shift, str):
		closing_shift = json.loads(closing_shift)
	if not isinstance(closing_shift, dict):
		frappe.throw(_("Invalid closing shift payload"), frappe.ValidationError)
	# //// Neoffice — this function builds, saves and submits the payload's document with permissions off,
	# //// and is whitelisted too, so it checks the caller like its pos_next.api.shifts wrapper does
	# //// (require_caller_may_close, above) before anything is built.
	require_caller_may_close(closing_shift)
	closing_shift_doc = frappe.get_doc(closing_shift)
	# //// Neoffice — the till's closing data lists the drawer movements its expected cash counts; validate
	# //// compares them with the ledger under the shift's lock (NeoResto lot 1, task 15).
	if "cash_movements" in closing_shift:
		closing_shift_doc.flags.till_cash_movements = [
			row.get("journal_entry")
			for row in closing_shift.get("cash_movements") or []
			if row.get("journal_entry")
		]
	# //// Neoffice — and the payments they count (24.12.2026, pos_next.counter_payments).
	if "pos_payments" in closing_shift:
		closing_shift_doc.flags.till_payments = [
			row.get("payment_entry")
			for row in closing_shift.get("pos_payments") or []
			if row.get("payment_entry")
		]
		from pos_next import counter_payments

		counter_payments.refuse_a_payment_cancelled_since(closing_shift_doc.flags.till_payments)
	# //// Neoffice — and the expenses (26.12.2026, pos_next.api.expenses).
	if "pos_expenses" in closing_shift:
		from pos_next.api.expenses import refuse_figures_that_miss_an_expense

		refuse_figures_that_miss_an_expense(
			closing_shift_doc.pos_opening_shift,
			[row.get("journal_entry") for row in closing_shift.get("pos_expenses") or []],
		)
	# //// Neoffice — and the sales (26.12.2026): one made from another device while the window was open was in no closing at all.
	if "pos_transactions" in closing_shift:
		_refuse_figures_that_miss_a_sale(
			closing_shift_doc.pos_opening_shift,
			{row.sales_invoice for row in closing_shift_doc.pos_transactions},
		)
	# //// Neoffice — upstream builds the closing anew from its own figures; ours keeps the document the window sends, which carries what upstream's does not know
	# //// (the count of the notes, the withdrawal, the tips, the drawers in another currency), and takes every figure that is not a count from the server.
	_take_the_figures_from_the_server(closing_shift_doc)
	# //// Neoffice — which tips the till hands out with this closing: the ways only, never an amount (pos_next.tips_payout, 22.12.2026).
	closing_shift_doc.flags.tips_out = [str(way) for way in closing_shift.get("tips_out") or []]
	# //// Neoffice — the sessions closed together make one entry of their notes and one of what is taken out, once they are all closed
	# //// (pos_next.currency_conversion, pos_next.cash_withdrawal, 23.12.2026). Said by the server alone, never by what the till sends.
	closing_shift_doc.flags.closed_together = bool(frappe.flags.sessions_closed_together)
	closing_shift_doc.flags.ignore_permissions = True
	closing_shift_doc.save()
	closing_shift_doc.submit()
	return closing_shift_doc.name


# //// Neoffice — added function (27.12.2026), for what upstream's submit_closing_shift does (develop 74d22c81): « only accept counted closing amounts from the
# //// client payload ». The window sent the expected amounts back and they were written as they came, so a forged request hid the cash that was missing.
def _take_the_figures_from_the_server(closing_shift_doc):
	"""Write on a closing about to be saved what the books say of its session; what was counted, and what the cashier said, stay as sent."""
	opening = frappe.get_doc("POS Opening Shift", closing_shift_doc.pos_opening_shift)
	computed = closing_figures_of_opening(
		json.loads(json.dumps(opening.as_dict(), default=str)), submit_printed=False
	)
	for field in (
		"grand_total",
		"net_total",
		"collected_amount",
		"outstanding_total",
		"total_quantity",
		"total_pos_expenses",
	):
		closing_shift_doc.set(field, computed.get(field) or 0)
	expected = {row.get("mode_of_payment"): row for row in computed.get("payment_reconciliation") or []}
	for row in closing_shift_doc.payment_reconciliation:
		drawer = expected.pop(row.mode_of_payment, None)
		if drawer is None:
			# A mode the session never saw: nothing was expected in it
			drawer = {}
		for field in ("opening_amount", "expected_amount", "opening_in_currency", "expected_in_currency"):
			row.set(field, flt(drawer.get(field)))
	for drawer in expected.values():
		closing_shift_doc.append("payment_reconciliation", {**drawer, "name": None, "closing_amount": 0})
	closing_shift_doc.set("taxes", [_without_its_row(row) for row in computed.get("taxes") or []])


# //// Neoffice — added function (see above): a line read from a document that was never saved, to be written on another one.
def _without_its_row(row):
	return {k: v for k, v in row.items() if k not in ("name", "parent", "parentfield", "parenttype", "idx")}


# //// Neoffice — added function (no upstream equivalent), 26.12.2026. Upstream closes on the sales the window listed when it opened; the money of a later one is in the drawer, and in no figure.
# //// Refused as for a drawer movement: the window reads its figures again and keeps what was counted. Before the closing is saved: Frappe refuses the link to a cancelled sale first, in words no
# //// cashier can act on. A sale committed once this request has begun is still not seen: a sale marks nothing on its session (counter_payments.money_moved).
def _refuse_figures_that_miss_a_sale(pos_opening_shift, figured):
	from pos_next.cash_movement import CashMovementsChanged

	made = frappe.get_all(
		"Sales Invoice", {"posa_pos_opening_shift": pos_opening_shift, "docstatus": 1}, pluck="name"
	)
	if set(made) != figured:
		frappe.throw(
			_(
				"A sale was recorded or cancelled while this session was being counted. Its amounts have been read again: check your count, then close."
			),
			exc=CashMovementsChanged,
			title=_("Sale Recorded Meanwhile"),
		)


# //// Neoffice — ignore_permissions added (default off): make_closing_shift_from_opening passes it once
# //// its gate has passed, so a till manager without the right to submit an invoice can still close;
# //// get_pos_invoices (the desk form's call) keeps the caller's rights.
def submit_printed_invoices(pos_opening_shift, doctype, ignore_permissions=False):
	invoices_list = frappe.get_all(
		doctype,
		filters={
			"posa_pos_opening_shift": pos_opening_shift,
			"docstatus": 0,
			"posa_is_printed": 1,
		},
	)
	for invoice in invoices_list:
		invoice_doc = frappe.get_doc(doctype, invoice.name)
		# //// Neoffice — see the marker above the function.
		invoice_doc.flags.ignore_permissions = ignore_permissions
		try:
			invoice_doc.submit()
		except frappe.ValidationError as error:
			# The shift does not close past it, and the cashier is told which (Ruling 114).
			frappe.throw(
				_("Printed invoice {0} could not be submitted: {1}").format(invoice.name, error),
				type(error),
			)
