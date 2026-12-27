# Copyright (c) 2025, BrainWise and contributors
# For license information, please see license.txt

"""
Sales Invoice Override
Handles wallet payments that require party information for Receivable accounts.

"""

import frappe
from erpnext.accounts.doctype.sales_invoice.sales_invoice import SalesInvoice
from erpnext.accounts.utils import get_account_currency
# //// Neoffice — ours kept: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
from frappe import _
from frappe.utils import cint, flt

from pos_next import (  # //// Neoffice — neoffice-maintenance#374, then 25.12.2026
	converted_points,
	wallet_accounts,
)


def _get_post_change_gl_entries_setting():
	"""
	Get post_change_gl_entries setting compatible with ERPNext v15 and v16.

	- ERPNext v15: Field is in 'Accounts Settings'
	- ERPNext v16: Field moved to ERPNext's 'POS Settings' (singleton)

	Since pos_next has its own 'POS Settings' doctype (non-singleton) that overrides
	ERPNext's, we read directly from the Singles table for v16 compatibility.

	Returns:
		int: 1 if post_change_gl_entries is enabled, 0 otherwise (default: 0)
	"""
	# Check if field exists in Accounts Settings schema (v15)
	meta = frappe.get_meta("Accounts Settings")
	if meta.has_field("post_change_gl_entries"):
		value = frappe.db.get_single_value("Accounts Settings", "post_change_gl_entries")
		return cint(value) if value is not None else 0

	# For v16, read directly from Singles table using Query Builder to avoid ORM issues
	# ERPNext's POS Settings is a singleton, data stored in Singles table
	Singles = frappe.qb.DocType("Singles")
	result = (
		frappe.qb.from_(Singles)
		.select(Singles.value)
		.where(Singles.doctype == "POS Settings")
		.where(Singles.field == "post_change_gl_entries")
		.limit(1)
		.run()
	)
	return cint(result[0][0]) if result else 0


def _resolve_pos_customer(invoice_doc):
	"""Return a valid Customer name for POS invoices, or None.

	Falls back to the POS Profile default customer only when the invoice
	customer was blank. A non-empty customer that does not exist must fail
	loudly so revenue is not silently reattributed to the walk-in party.
	"""
	customer = (invoice_doc.get("customer") or "").strip()
	if customer:
		if frappe.db.exists("Customer", customer):
			return customer
		frappe.throw(
			_("Customer {0} does not exist. Please select a valid customer.").format(frappe.bold(customer)),
			title=_("Invalid Customer"),
		)

	pos_profile = invoice_doc.get("pos_profile")
	if pos_profile:
		default_customer = frappe.db.get_value("POS Profile", pos_profile, "customer")
		if default_customer and frappe.db.exists("Customer", default_customer):
			return default_customer

	return None


# //// Neoffice — ours kept: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
class CustomSalesInvoice(SalesInvoice):
	"""
	Custom Sales Invoice class that handles wallet payments correctly.

	When a wallet payment is made using a Receivable account, ERPNext requires
	party information in the GL entry. This override adds party_type and party
	for wallet payment methods marked with is_wallet_payment.
	"""

	@frappe.whitelist()
	def set_missing_values(self, for_validate=False):
		"""Skip the one validate pass that repeats update_invoice's explicit pass.

		update_invoice fills item details (set_missing_values) and then saves, and
		save() runs validate, which does the very same lookup again on the same
		unchanged document: ~100 item-detail lookups per 100-line cart, done while
		the naming-series lock is held. ``pos_missing_values_done`` is set by
		update_invoice right after its explicit pass and consumed here, so only
		that one repeat is skipped. Any other caller (including the submit-time
		validate, which re-reads items from the client) still runs it in full.
		"""
		if for_validate and self.flags.get("pos_missing_values_done"):
			self.flags.pos_missing_values_done = False
			return None
		return super().set_missing_values(for_validate)

	# //// Neoffice — added method (no upstream equivalent). ERPNext looks for the pricing rules of a row with the invoice's fields, then the row's own over them; this app adds a
	# //// « customer » to the row (pos_next/custom/sales_invoice_item.json), empty on every invoice made outside the till, so the invoice's customer was erased and a pricing rule for
	# //// one customer applied to nobody: the desk, the shop and a booking billed her the full price. The row says the invoice's customer for the length of the lookup only (upstream
	# //// v3 stamps it for good on the till's invoices, _stamp_customer_on_items: an accounting dimension, which the other invoices do not get from us). Remove it if the field goes.
	def set_missing_item_details(self, for_validate=False):
		blank = []
		if self.customer and frappe.get_meta("Sales Invoice Item", cached=True).has_field("customer"):
			blank = [row for row in self.get("items") or [] if not row.get("customer")]
		for row in blank:
			row.customer = self.customer
		try:
			return super().set_missing_item_details(for_validate)
		finally:
			for row in blank:
				row.customer = None

	# //// Neoffice — added method (no upstream equivalent). ERPNext puts the discount of a pricing rule over the one the row carries: a row already given whole (a session settled by
	# //// the customer's package, a gift) came back at the rule's 10 %, to pay. At 100 % the row keeps it; every other row is ERPNext's own.
	def apply_pricing_rule_on_items(self, item, pricing_rule_args):
		if flt(item.get("discount_percentage")) >= 100:
			return
		super().apply_pricing_rule_on_items(item, pricing_rule_args)

	# //// Neoffice — added method. ERPNext 16 checks and counts the coupon of an invoice by itself; ERPNext 15 has neither the
	# //// field nor the count, and this app does both, under the row's lock (sales_invoice_hooks.update_coupon_usage_on_submit).
	# //// Both ran on 16: a coupon was counted twice, and one for a single use refused its own sale. The till's count stays the
	# //// only one: it knows a sale made offline, which has already happened and is never refused. ERPNext 15 never asks this.
	def counts_coupon_use(self):
		return False

	def validate(self):
		if cint(self.is_pos):
			self._ensure_pos_customer()
			self._stamp_customer_on_items()
			self._payments_as_erpnext_stores_them()
		super().validate()

	# //// Neoffice — added method (no upstream equivalent). ERPNext's calculate_taxes_and_totals, for a POS return paid MORE than its total, replaces the payment rows with
	# //// ONE row of the difference (set_total_amount_to_default_mop: a refund of 15 against a return of 10 becomes a row of 5). Before upstream v3.0.0 that row was refused
	# //// by ERPNext's own check (a POS return takes negative rows only); v3's sign conversion (_payments_as_erpnext_stores_them) turns it into a refund of 5 instead, and the
	# //// sale went through with another refund than the cashier's. The refund asked is read before ERPNext replaces the rows and refused, with ERPNext's own message,
	# //// when it goes beyond the return, whichever sign the client used (test_return_accounting).
	def calculate_taxes_and_totals(self):
		refund_asked = 0.0
		if cint(self.is_pos) and cint(self.is_return):
			refund_asked = sum(abs(flt(payment.amount)) for payment in self.get("payments") or [])
		super().calculate_taxes_and_totals()
		if refund_asked and not self.flags.made_from_its_sale:  # //// Neoffice — see before_mapping
			invoice_total = abs(flt(self.rounded_total or self.grand_total))
			if refund_asked + abs(flt(self.write_off_amount)) - invoice_total > 1.0 / (
				10.0 ** (self.precision("grand_total") + 1.0)
			):
				frappe.throw(_("Paid amount + Write Off Amount can not be greater than Grand Total"))

	# //// Neoffice — added methods. ERPNext makes a return from its sale with what is left of its lines and the payments of the WHOLE sale, and works the totals out on the
	# //// way (make_return_doc): on a ticket partly returned already, the check above refused that document, and the second return of a ticket could not be opened, at the till
	# //// nor at the desk (2026-12-24). Nobody has asked for a refund yet at that point; the one that is asked is checked, before and at the save.
	def before_mapping(self, source_doc, table_maps):
		super().before_mapping(source_doc, table_maps)
		self.flags.made_from_its_sale = True

	def after_mapping(self, source_doc):
		super().after_mapping(source_doc)
		self.flags.made_from_its_sale = False

	def before_save(self):
		super().before_save()  # ERPNext sets each payment row's account here
		# debit_to (set in validate) and the payment accounts are both final now: check what will be posted
		if cint(self.is_pos):
			self._validate_pos_payment_accounts()
			self.refuse_a_payment_beside_the_wallet()  # //// Neoffice — see there

	# //// Neoffice — added method (no upstream equivalent): paid out of another account than the wallet's, the balance never goes down (pos_next/wallet_accounts.py)
	def refuse_a_payment_beside_the_wallet(self):
		wallet_accounts.check_payment(self)

	def calculate_contribution(self):
		"""Use per-line Item Group commission rates when item-level SP is in play."""
		from pos_next.pos_next.utils.sales_person_commission import (
			apply_item_level_contribution,
			needs_item_level_contribution,
		)

		if needs_item_level_contribution(self) or getattr(self.flags, "pos_commission_breakdown", None):
			apply_item_level_contribution(self)
			# Same disabled-Sales-Person check ERPNext's calculate_contribution runs
			# (skipped for offline sync / returns, see validate_sales_team below)
			self.validate_sales_team(self.get("sales_team") or [])
			return

		super().calculate_contribution()

	def validate_sales_team(self, sales_team):
		"""ERPNext rejects disabled Sales Persons on the sales team.

		POS flows that must accept what was already recorded (offline sync,
		returns) set ``flags.pos_allow_disabled_sales_persons``: the Sales Person
		was valid when the sale happened, so the commission (or its reversal)
		must still go to them.
		"""
		if getattr(self.flags, "pos_allow_disabled_sales_persons", False):
			return
		parent = getattr(super(), "validate_sales_team", None)
		if parent:
			parent(sales_team)

	# //// Neoffice — an offered row (« Offert », NeoResto lot 1, task 24) is a gift at 100 %, not a discount, and by
	# //// design a second row of its item: ERPNext's three checks below concern the rows sold, so each runs ERPNext's own
	# //// code with the offered rows set aside (pos_next.offered.without_offered_rows). The item's max discount caps a
	# //// discount, not an offer (a manager's PIN, opt-in, guards the offer); the selling price check finds no sale below
	# //// cost in a row that sells nothing; and the duplicate item check keeps refusing two rows of an item sold.
	def validate_max_discount(self):
		from pos_next.offered import without_offered_rows

		with without_offered_rows(self):
			super().validate_max_discount()

	# //// Neoffice — see validate_max_discount above (task 24).
	def validate_selling_price(self):
		from pos_next.offered import without_offered_rows

		with without_offered_rows(self):
			super().validate_selling_price()

	# //// Neoffice — see validate_max_discount above (task 24).
	def validate_for_duplicate_items(self):
		from pos_next.offered import without_offered_rows

		with without_offered_rows(self):
			super().validate_for_duplicate_items()

	def on_submit(self):
		# Re-align after fetch_from so ERPNext's loyalty branch does not run on a
		# credit note whose original invoice has no loyalty_program.
		from pos_next.api.sales_invoice_hooks import sync_return_loyalty_program

		sync_return_loyalty_program(self)
		super().on_submit()

	def _ensure_pos_customer(self):
		"""POS invoices always need a customer for Receivable GL entries (debit_to)."""
		customer = _resolve_pos_customer(self)
		if not customer:
			frappe.throw(
				_(
					"Customer is required. Please select a customer or configure a default customer in POS Profile."
				),
				title=_("Customer Required"),
			)

		self.customer = customer
		if not self.customer_name:
			self.customer_name = frappe.db.get_value("Customer", customer, "customer_name")

	def _payments_as_erpnext_stores_them(self):
		"""Clients send money as positive amounts; a POS return stores its payments as negative ones.

		ERPNext's own return builder (``make_return_doc``) turns the original positive payment into
		``-1 * amount``, and ``verify_payment_amount_is_negative`` refuses a POS return with a positive
		row. The direction comes from ``is_return``, so a client does not have to encode it. Everything
		derived from the rows (paid amount, base amounts, outstanding, GL and ledger entries) is then
		ERPNext's own calculation.
		"""
		if not self.is_return:
			return
		for payment in self.payments:
			payment.amount = -abs(flt(payment.amount))

	def _stamp_customer_on_items(self):
		"""Put the invoice customer on every item row, when Sales Invoice Item has a Customer
		accounting dimension, so item-level GL entries carry it.

		Always overwrite: a draft re-saved with another customer would otherwise keep the previous one
		on its rows.
		"""
		if not frappe.get_meta("Sales Invoice Item", cached=True).has_field("customer"):
			return
		for item in self.items:
			if item.get("customer") != self.customer:
				item.customer = self.customer

	def make_pos_gl_entries(self, gl_entries):
		"""
		Override to add party information for wallet / receivable payment accounts.

		The standard ERPNext implementation doesn't set party_type/party for
		payment mode accounts, which causes validation errors for Receivable
		accounts (like wallet accounts).
		"""
		if cint(self.is_pos):
			skip_change_gl_entries = not _get_post_change_gl_entries_setting()

			for payment_mode in self.payments:
				if skip_change_gl_entries and payment_mode.account == self.account_for_change_amount:
					payment_mode.base_amount -= flt(self.change_amount)

				against_voucher = self.name
				if self.is_return and self.return_against and not self.update_outstanding_for_self:
					against_voucher = self.return_against

				# Gate and post on base_amount (company currency) only — never fall
				# back to amount (transaction currency) for credit/debit GL fields.
				if not flt(payment_mode.base_amount):
					continue

				# Credit customer receivable (payment received against the invoice)
				gl_entries.append(
					self.get_gl_dict(
						{
							"account": self.debit_to,
							"party_type": "Customer",
							"party": self.customer,
							"against": payment_mode.account,
							"credit": payment_mode.base_amount,
							"credit_in_account_currency": payment_mode.base_amount
							if self.party_account_currency == self.company_currency
							else payment_mode.amount,
							"credit_in_transaction_currency": payment_mode.amount,
							"against_voucher": against_voucher,
							"against_voucher_type": self.doctype,
							"cost_center": self.cost_center,
						},
						self.party_account_currency,
						item=self,
					)
				)

				# Debit the payment-mode account (Cash/Bank/another Receivable, etc.)
				payment_mode_account_currency = get_account_currency(payment_mode.account)
				party_type, party = self.get_party_and_party_type_for_pos_gl_entry(
					payment_mode.mode_of_payment, payment_mode.account
				)

				gl_entries.append(
					self.get_gl_dict(
						{
							"account": payment_mode.account,
							"party_type": party_type,
							"party": party,
							"against": self.customer,
							"debit": payment_mode.base_amount,
							"debit_in_account_currency": payment_mode.base_amount
							if payment_mode_account_currency == self.company_currency
							else payment_mode.amount,
							"debit_in_transaction_currency": payment_mode.amount,
							"cost_center": self.cost_center,
						},
						payment_mode_account_currency,
						item=self,
					)
				)

			# //// Neoffice — euros in, francs out (asked on 2026-12-21): the change leaves an account no payment of the sale entered, so there is
			# //// no payment to take it off (above) and it is posted apart, whatever the setting.
			from pos_next.currency_payments import change_has_no_row

			if not skip_change_gl_entries or change_has_no_row(self):
				if hasattr(self, "get_gle_for_change_amount"):
					gl_entries.extend(self.get_gle_for_change_amount())
				else:
					self.make_gle_for_change_amount(gl_entries)

	def _validate_pos_payment_accounts(self):
		"""Payment modes must not post to the same account as debit_to."""
		if not self.payments or not self.debit_to:
			return

		for payment in self.payments:
			if not payment.account or not flt(payment.amount):
				continue
			if payment.account == self.debit_to:
				frappe.throw(
					_(
						"Mode of Payment {0} uses account {1}, which is the same as the invoice receivable account. "
						"Please set a Cash or Bank account on the Mode of Payment."
					).format(payment.mode_of_payment, self.debit_to),
					title=_("Invalid Payment Account"),
				)

	def validate_pos_paid_amount(self):
		"""
		Allow POS sales to submit without a payment row in two cases:

		1. Pure customer-credit redemption — POSNext redeems existing customer
		   credit after submit through Journal Entries / Payment Entry allocation,
		   so there is no real Mode of Payment row to send.
		2. "Pay on Account" credit sales — the cashier intentionally puts the full
		   amount on the customer's account, leaving the invoice outstanding.

		Both are only honoured when submit_invoice has explicitly marked the
		document via the corresponding flag (set after verifying the POS Settings
		permit the operation), so a tampered client can't bypass the check.
		"""
		if getattr(self.flags, "pos_next_redeemed_customer_credit", 0) or getattr(
			self.flags, "pos_next_credit_sale", 0
		):
			if len(self.payments) == 0 and cint(self.is_pos) and flt(self.grand_total) > 0:
				return

		# //// Neoffice — loyalty points that cover the whole sale leave no payment row (submit_invoice clears it), and ERPNext asked for one: the till refused the sale (25.12.2026)
		if len(self.payments) == 0 and flt(self.loyalty_amount) > 0 and cint(self.redeem_loyalty_points):
			if flt(self.outstanding_amount) < 0.005:
				return

		super().validate_pos_paid_amount()

	def get_party_and_party_type_for_pos_gl_entry(self, mode_of_payment, account):
		"""
		Get party type and party for POS payment GL entries.

		ERPNext requires party on GL entries against Receivable/Payable accounts.
		Wallet modes and any payment mode linked to a Receivable account need the
		invoice customer as party.
		"""
		party_type, party = "", ""

		if not account or not self.customer:
			return party_type, party

		is_wallet_mode_of_payment = frappe.db.get_value(
			"Mode of Payment", mode_of_payment, "is_wallet_payment"
		)
		account_type = frappe.get_cached_value("Account", account, "account_type")

		if is_wallet_mode_of_payment or account_type == "Receivable":
			party_type, party = "Customer", self.customer

		return party_type, party

	def make_loyalty_point_entry(self):
		"""Skip ERPNext loyalty ledger when this invoice has no program.

		Return invoices copy-map with no_copy on loyalty_program, then fetch the
		customer's current program. ERPNext then recalculates points on the
		original invoice. If that original has loyalty_program=None,
		get_loyalty_program_details_with_points does get_doc("Loyalty Program", None).
		"""
		# //// Neoffice — no point entry for the walk-in customer of the till (see _is_the_walk_in_customer below)
		if not self.loyalty_program or self._is_the_walk_in_customer():
			return
		super().make_loyalty_point_entry()
		# //// Neoffice — a return rewrites what its sale earned: points a wallet holds the value of stay spent
		if converted_points.are_in_a_wallet(self.name):
			converted_points.take(self.name)

	# //// Neoffice — added, see converted_points: ERPNext refuses to take back a sale whose points are spent, and a wallet spent these in its name. The wallet
	# //// gives their value back itself (wallet_transaction.reverse_wallet_transactions_for_return)
	def delete_loyalty_point_entry(self):
		if converted_points.are_in_a_wallet(self.name):
			converted_points.give_back(self.name)
		return super().delete_loyalty_point_entry()

	def set_loyalty_program_tier(self):
		# //// Neoffice — no tier for the walk-in customer of the till (see _is_the_walk_in_customer below)
		if not self.loyalty_program or self._is_the_walk_in_customer():
			return
		return super().set_loyalty_program_tier()

	# //// Neoffice — added method (no upstream equivalent). The walk-in customer of the till (the POS Profile's default
	# //// customer, « Passage », whichever way the invoice is made: the till or by hand) is nobody: points earned by every anonymous sale piled up on one account, because the
	# //// program, which every customer carries by default, kept feeding it. A sale to that customer earns no points, whatever program the customer record holds (asked 20.12.2026).
	def _is_the_walk_in_customer(self):
		from pos_next.api.sales_invoice_hooks import is_walk_in_customer

		# //// Neoffice — the flag decides, not the till: a hand-made invoice is covered too
		return is_walk_in_customer(self.customer)

	def update_packing_list(self):
		super().update_packing_list()
		self._set_use_serial_batch_fields_on_packed_items()

	def _set_use_serial_batch_fields_on_packed_items(self):
		"""
		Force packed_items for batch/serial-tracked Items to use legacy fields path.

		ERPNext's auto-SBB creation during SLE.on_submit fails to link the bundle
		because SBB.voucher_detail_no gets remapped to the parent SI Item row name
		(set_serial_and_batch_values) while validation expects either a matching SLE
		or a Packed Item with that name. Routing through use_serial_batch_fields=1
		bypasses the broken auto-creation for the row.
		"""
		if not self.get("packed_items"):
			return
		for pi in self.get("packed_items"):
			if pi.get("serial_and_batch_bundle"):
				continue
			tracking = frappe.get_cached_value(
				"Item",
				pi.item_code,
				["has_batch_no", "has_serial_no"],
				as_dict=True,
			)
			if not tracking:
				continue
			if tracking.has_batch_no or tracking.has_serial_no:
				pi.use_serial_batch_fields = 1
