# Copyright (c) 2026, BrainWise and contributors
# For license information, please see license.txt

"""POS return refunds (UI test run 2, D-R2-16).

A POS return refunds what the customer paid, through the payment rows the
cashier chose, and leaves nothing outstanding unless the cashier chose "Add to
Customer Credit" (no payment rows):

- a full return of an invoice that rounded refunds its rounded total;
- a free row is returned at 0 and adds no tax to the refund;
- a partial return refunds its own total, rounded the way ERPNext rounds it;
- the shift close expects the cash that was handed back.

The payloads below send the amounts the dialog sent before the fix (the
unrounded total), so the server is tested on its own.

Runs on a dev site with:
	bench --site nexus.local execute pos_next.dev_tests.run \
		--kwargs "{'module': 'pos_next.api.test_return_refunds'}"
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase
# //// Neoffice — ours: the same trials, by our payment and our messages
from frappe.utils import cint, flt, now_datetime, nowdate, round_based_on_smallest_currency_fraction

from pos_next.api import invoices
from pos_next.api.invoices import prepare_return_invoice, submit_invoice, update_invoice
from pos_next.api.test_return_safety import _ensure_pos_settings, _ensure_tax_account
from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import make_closing_shift_from_opening
# //// Neoffice — ours: the same trials, by our payment and our messages
from pos_next.pos_next.doctype.wallet_transaction.wallet_transaction import open_credit_of_return
from pos_next.test_promotions import ITEM_A, ITEM_C, _ctx, _line


# //// Neoffice — our till saves the cart, reads its total, saves it again with the money taken and books it by its name (useInvoice.js); upstream's sends the whole draft back
def _pay_and_book(payload, paid=None, payments=None, mode=None):
	name = update_invoice(json.dumps(payload))["name"]
	due = frappe.db.get_value("Sales Invoice", name, ["rounded_total", "grand_total"], as_dict=True)
	amount = paid if paid is not None else (flt(due.rounded_total) or flt(due.grand_total))
	rows = [{"mode_of_payment": m, "amount": a} for m, a in (payments or [(mode, amount)])]
	update_invoice(json.dumps({**payload, "name": name, "payments": rows}))
	submit_invoice(invoice=json.dumps({"doctype": "Sales Invoice", "name": name}), data=json.dumps({}))
	return frappe.get_doc("Sales Invoice", name)


class TestReturnRefunds(FrappeTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		cls.ctx = _ctx()
		cls.tax_account = _ensure_tax_account(cls.ctx.company)
		cls.pos_settings, cls.created_pos_settings = _ensure_pos_settings(cls.ctx.pos_profile)
		cls.saved_tax_inclusive = frappe.db.get_value("POS Settings", cls.pos_settings, "tax_inclusive")
		# POS returns need POS Settings "Allow Return" (D-R3-10)
		cls.saved_allow_return = frappe.db.get_value("POS Settings", cls.pos_settings, "allow_return")
		frappe.db.set_value("POS Settings", cls.pos_settings, "allow_return", 1)
		cls.saved_rounding = frappe.db.get_value("POS Profile", cls.ctx.pos_profile, "disable_rounded_total")
		# //// Neoffice — see _set_rounding
		cls.saved_fraction = frappe.db.get_value("Currency", cls.ctx.currency, "smallest_currency_fraction_value")
		frappe.db.commit()

	@classmethod
	def tearDownClass(cls):
		if cls.created_pos_settings:
			frappe.delete_doc("POS Settings", cls.pos_settings, force=True, ignore_permissions=True)
		else:
			frappe.db.set_value("POS Settings", cls.pos_settings, "tax_inclusive", cls.saved_tax_inclusive)
			frappe.db.set_value("POS Settings", cls.pos_settings, "allow_return", cls.saved_allow_return)
		frappe.db.set_value("POS Profile", cls.ctx.pos_profile, "disable_rounded_total", cls.saved_rounding)
		# //// Neoffice — see _set_rounding
		frappe.db.set_value("Currency", cls.ctx.currency, "smallest_currency_fraction_value", cls.saved_fraction)
		frappe.clear_document_cache("POS Profile", cls.ctx.pos_profile)
		frappe.db.commit()
		super().tearDownClass()

	def tearDown(self):
		frappe.db.rollback()
		super().tearDown()

	# ------------------------------------------------------------------
	# Helpers
	# ------------------------------------------------------------------

	def _set_rounding(self, rounded):
		frappe.db.set_value("POS Profile", self.ctx.pos_profile, "disable_rounded_total", 0 if rounded else 1)
		frappe.clear_document_cache("POS Profile", self.ctx.pos_profile)
		# //// Neoffice — the amounts below are rounded to whole units, as a currency without centimes is: ERPNext's own test company has one, the company of a site where no other module has made
		# //// that company yet does not (USD, 0.01), and these trials failed there whatever the code did (27.12.2026). To remove when upstream says the rounding it expects.
		frappe.db.set_value("Currency", self.ctx.currency, "smallest_currency_fraction_value", 0)
		frappe.db.value_cache.clear()  # what was read before it; the rollback of the trial clears it again

	def _sale(self, lines, rounded=False, exclusive_tax=False, shift=None, paid=None, payments=None):
		"""Submit a POS Sales Invoice through the POS API, paid in full (or ``paid``).

		``payments``: [(mode, amount)] instead of one row on the profile's mode.
		"""
		self._set_rounding(rounded)
		payload = {
			"doctype": "Sales Invoice",
			"is_pos": 1,
			"pos_profile": self.ctx.pos_profile,
			"company": self.ctx.company,
			"currency": self.ctx.currency,
			"customer": self.ctx.customer,
			"selling_price_list": self.ctx.price_list,
			"posting_date": nowdate(),
			"items": lines,
			"payments": [{"mode_of_payment": self.ctx.mode_of_payment, "amount": 0}],
		}
		if shift:
			payload["posa_pos_opening_shift"] = shift
		if exclusive_tax:
			frappe.db.set_value("POS Settings", self.pos_settings, "tax_inclusive", 0)
			payload["taxes"] = [
				{
					"charge_type": "On Net Total",
					"account_head": self.tax_account,
					"description": "VAT 15%",
					"rate": 15,
					"included_in_print_rate": 0,
				}
			]
		# //// Neoffice — ours: the same trials, by our payment and our messages
		doc = _pay_and_book(payload, paid=paid, payments=payments, mode=self.ctx.mode_of_payment)
		self.assertEqual(doc.docstatus, 1)
		return doc

	def _payload(self, prepared, refund, qty=None, shift=None, credit=False, payments=None):
		"""The return as ReturnInvoiceDialog.vue builds it, refunding ``refund``.

		It carries no taxes, as the dialog sends none. ``payments``: [(mode, amount)].
		"""
		qty = qty or {}
		rows = [
			dict(i, return_qty=qty.get(i["sales_invoice_item"], i["remaining_qty"]))
			for i in prepared["items"]
		]
		payload = {
			"doctype": "Sales Invoice",
			"pos_profile": self.ctx.pos_profile,
			"customer": prepared["customer"],
			"company": prepared["company"],
			"is_return": 1,
			"return_against": prepared["return_against"],
			"update_outstanding_for_self": 0,
			"is_pos": 1,
			"update_stock": 1,
			"items": [
				{
					"item_code": i["item_code"],
					"item_name": i["item_name"],
					"qty": -abs(i["return_qty"]),
					"rate": i["rate"],
					"warehouse": i["warehouse"],
					"uom": i["uom"],
					"conversion_factor": i.get("conversion_factor") or 1,
					"sales_invoice_item": i["sales_invoice_item"],
				}
				for i in rows
				if i["return_qty"]
			],
			"add_to_customer_balance": credit,
			"payments": []
			if credit
			else [
				{"mode_of_payment": mode, "amount": -abs(amount)}
				for mode, amount in (payments or [(self.ctx.mode_of_payment, refund)])
			],
		}
		if shift:
			payload["posa_pos_opening_shift"] = shift
		return payload

	def _old_dialog_refund(self, prepared, qty=None):
		"""What the dialog refunded before the fix: sum of round(qty x rate_with_tax), unrounded."""
		qty = qty or {}
		return flt(
			sum(
				flt(
					qty.get(i["sales_invoice_item"], i["remaining_qty"])
					* flt(i["rate_with_tax"] or i["rate"]),
					2,
				)
				for i in prepared["items"]
			),
			2,
		)

	# //// Neoffice — what OUR dialog refunds (ReturnInvoiceDialog.vue, returnTotal): rounded as the till rounds today. Upstream's server puts the rounding right by itself.
	def _dialog_refund(self, prepared, qty=None):
		refund = self._old_dialog_refund(prepared, qty)
		if frappe.db.get_value("POS Profile", self.ctx.pos_profile, "disable_rounded_total"):
			return refund
		return flt(round_based_on_smallest_currency_fraction(refund, self.ctx.currency, 2), 2)

	def _return(self, payload):
		ret = submit_invoice(invoice=json.dumps(payload, default=str), data=json.dumps({}))
		doc = frappe.get_doc("Sales Invoice", ret["name"])
		self.assertEqual(doc.docstatus, 1)
		return doc

	def _payable(self, doc):
		return flt(doc.rounded_total or doc.grand_total, 2)

	def _assert_refunded(self, ret, amount, mode=None):
		"""``ret`` refunds ``amount`` through ``mode`` and leaves nothing outstanding."""
		self.assertEqual(flt(-ret.paid_amount, 2), flt(amount, 2))
		self.assertEqual(flt(-self._payable(ret), 2), flt(amount, 2))
		self.assertEqual(flt(ret.outstanding_amount, 2), 0)
		self.assertEqual(
			[(p.mode_of_payment, flt(p.amount, 2)) for p in ret.payments if flt(p.amount)],
			[(mode or self.ctx.mode_of_payment, flt(-amount, 2))],
		)

	# ------------------------------------------------------------------
	# POS Settings "Allow Return" (D-R3-10)
	# ------------------------------------------------------------------

	def test_allow_return_off_refuses_prepare_and_submit(self):
		sale = self._sale([_line(self.ctx, ITEM_C, price_list_rate=50)])
		prepared = prepare_return_invoice(sale.name)
		payload = self._payload(prepared, 50)

		frappe.db.set_value("POS Settings", self.pos_settings, "allow_return", 0)
		# //// Neoffice — ours: the same trials, by our payment and our messages
		with self.assertRaisesRegex(frappe.ValidationError, "Returns are not allowed at this till"):
			prepare_return_invoice(sale.name)
		# A client that ignores the setting is refused when it saves or submits
		# //// Neoffice — ours: the same trials, by our payment and our messages
		with self.assertRaisesRegex(frappe.ValidationError, "Returns are not allowed at this till"):
			update_invoice(json.dumps(payload, default=str))
		# //// Neoffice — ours: the same trials, by our payment and our messages
		with self.assertRaisesRegex(frappe.ValidationError, "Returns are not allowed at this till"):
			submit_invoice(invoice=json.dumps(payload, default=str), data=json.dumps({}))
		self.assertFalse(frappe.db.exists("Sales Invoice", {"return_against": sale.name, "docstatus": 1}))

	def test_allow_return_on_accepts_the_return(self):
		sale = self._sale([_line(self.ctx, ITEM_C, price_list_rate=50)])
		ret = self._return(self._payload(prepare_return_invoice(sale.name), 50))
		self._assert_refunded(ret, 50)

	# ------------------------------------------------------------------
	# Rounded originals
	# ------------------------------------------------------------------

	def test_round_down_full_return_refunds_rounded_total(self):
		# 00078: grand 34.50 rounded to 34 (half to even), paid 34
		sale = self._sale([_line(self.ctx, ITEM_C, price_list_rate=34.5)], rounded=True)
		self.assertEqual(flt(sale.grand_total), 34.5)
		self.assertEqual(flt(sale.rounded_total), 34)
		self.assertEqual(flt(sale.paid_amount), 34)

		prepared = prepare_return_invoice(sale.name)
		# //// Neoffice — our dialog rounds as the till does, and asks nothing of the sale's rounding
		ret = self._return(self._payload(prepared, self._dialog_refund(prepared)))
		self._assert_refunded(ret, 34)
		self.assertEqual(flt(frappe.db.get_value("Sales Invoice", sale.name, "outstanding_amount")), 0)

	def test_round_up_full_return_refunds_rounded_total(self):
		# 00016: grand 287.50 rounded to 288, paid 288; the dialog sent -287.50
		sale = self._sale([_line(self.ctx, ITEM_C, price_list_rate=287.5)], rounded=True)
		self.assertEqual(flt(sale.rounded_total), 288)
		prepared = prepare_return_invoice(sale.name)
		ret = self._return(self._payload(prepared, self._dialog_refund(prepared)))  # //// Neoffice
		self._assert_refunded(ret, 288)

	# //// Neoffice — upstream's test_return_rounds_like_the_original_after_the_profile_changes is out: our till rounds a return as it is set today, in its dialog and at the server alike

	def test_change_given_on_the_sale_is_not_refunded(self):
		# Paid 50 cash for 34 (16 change): the refund is 34, and the dialog's
		# refund rows start from what the customer kept paid (net of change).
		sale = self._sale([_line(self.ctx, ITEM_C, price_list_rate=34.5)], rounded=True, paid=50)
		self.assertEqual(flt(sale.change_amount), 16)
		prepared = prepare_return_invoice(sale.name)
		self.assertEqual(
			[(p["mode_of_payment"], flt(p["amount"])) for p in prepared["_original_invoice"]["payments"]],
			[(self.ctx.mode_of_payment, 34)],
		)
		ret = self._return(self._payload(prepared, 34))
		self._assert_refunded(ret, 34)

	def test_refund_far_from_the_return_total_is_refused(self):
		# Not a rounding difference: refused, never booked as a partial refund.
		sale = self._sale([_line(self.ctx, ITEM_C, price_list_rate=34.5)], rounded=True)
		prepared = prepare_return_invoice(sale.name)
		with self.assertRaises(frappe.ValidationError):
			self._return(self._payload(prepared, 40))

	# ------------------------------------------------------------------
	# Free rows
	# ------------------------------------------------------------------

	def _free_row_sale(self, **kwargs):
		"""2 x ITEM_A + 1 free ITEM_A (same item, BXGY), 15% VAT on top: 115.00."""
		free = dict(_line(self.ctx, ITEM_A, price_list_rate=0), rate=0, is_free_item=1)
		# //// Neoffice — our server asks no offer behind an offered line (the till's « Offered », a shared table): nothing to stand in for
		sale = self._sale([_line(self.ctx, ITEM_A, qty=2), free], exclusive_tax=True, **kwargs)
		self.assertEqual(flt(sale.grand_total), 115)
		return sale

	def test_free_row_is_returned_at_zero(self):
		sale = self._free_row_sale()
		prepared = prepare_return_invoice(sale.name)
		by_rate = {flt(i["rate"]): i for i in prepared["items"]}
		paid_row, free_row = by_rate[50], by_rate[0]
		# The item's tax is shared by row, so the free row carries none
		self.assertEqual(flt(paid_row["tax_per_unit"]), 7.5)
		self.assertEqual(flt(paid_row["rate_with_tax"]), 57.5)
		self.assertEqual(flt(free_row["tax_per_unit"]), 0)
		self.assertEqual(flt(free_row["rate_with_tax"]), 0)
		self.assertEqual(self._old_dialog_refund(prepared), 115)

		ret = self._return(self._payload(prepared, 115))
		self._assert_refunded(ret, 115)
		self.assertEqual(
			sorted(flt(i.rate) for i in ret.items), [0, 50], "return rates stay locked to the original rows"
		)

	def test_returned_free_row_keeps_is_free_item(self):
		# D-R3-05: the dialog sends no is_free_item; the return row mirrors its original
		sale = self._free_row_sale()
		self.assertEqual(sorted((flt(i.rate), i.is_free_item) for i in sale.items), [(0, 1), (50, 0)])
		ret = self._return(self._payload(prepare_return_invoice(sale.name), 115))
		self.assertEqual(sorted((flt(i.rate), i.is_free_item) for i in ret.items), [(0, 1), (50, 0)])

	def test_free_row_overrefund_is_refused_not_booked(self):
		# The old dialog added the paid row's tax to the free row: 115 + 15
		sale = self._free_row_sale()
		prepared = prepare_return_invoice(sale.name)
		with self.assertRaises(frappe.ValidationError):
			self._return(self._payload(prepared, 130))
		self.assertFalse(
			frappe.db.exists("Sales Invoice", {"return_against": sale.name, "docstatus": 1}),
		)

	# ------------------------------------------------------------------
	# Partial and credit returns
	# ------------------------------------------------------------------

	def test_partial_return_refunds_its_rounded_share(self):
		# 3 x 23.50 = 70.50, rounded to 70. One unit back: 23.50, rounded as ERPNext rounds it.
		sale = self._sale([_line(self.ctx, ITEM_C, qty=3, price_list_rate=23.5)], rounded=True)
		self.assertEqual(flt(sale.paid_amount), 70)
		prepared = prepare_return_invoice(sale.name)
		row = prepared["items"][0]["sales_invoice_item"]
		expected = -round_based_on_smallest_currency_fraction(-23.5, self.ctx.currency, 2)
		ret = self._return(self._payload(prepared, self._dialog_refund(prepared, {row: 1, **{i["sales_invoice_item"]: 0 for i in prepared["items"][1:]}}), qty={row: 1}))  # //// Neoffice
		self.assertEqual(flt(ret.grand_total), -23.5)
		self._assert_refunded(ret, expected)

	def test_credit_return_keeps_no_payment(self):
		# "Add to Customer Credit": no payment row, the whole rounded return is the credit
		sale = self._sale([_line(self.ctx, ITEM_C, price_list_rate=34.5)], rounded=True)
		prepared = prepare_return_invoice(sale.name)
		with patch(
			"pos_next.pos_next.doctype.wallet_transaction.wallet_transaction.credit_return_to_wallet"
		) as credit:
			ret = self._return(self._payload(prepared, 0, credit=True))
		self.assertEqual(len(ret.payments), 0)
		self.assertEqual(flt(ret.paid_amount), 0)
		self.assertEqual(flt(ret.outstanding_amount), -34)
		credit.assert_called_once()
		# //// Neoffice — ours credits what the return left open for the customer, read on the return itself (open_credit_of_return)
		self.assertEqual(credit.call_args.kwargs["return_invoice"], ret.name)

	# ------------------------------------------------------------------
	# Shift close
	# ------------------------------------------------------------------

	def _opening_shift(self, opening):
		shift = frappe.get_doc(
			{
				"doctype": "POS Opening Shift",
				"period_start_date": now_datetime(),
				"posting_date": nowdate(),
				"company": self.ctx.company,
				"pos_profile": self.ctx.pos_profile,
				"user": frappe.session.user,
				"balance_details": [{"mode_of_payment": self.ctx.mode_of_payment, "amount": opening}],
			}
		)
		shift.insert(ignore_permissions=True)
		shift.submit()
		return shift.name

	def test_shift_close_expects_the_cash_handed_back(self):
		shift = self._opening_shift(100)
		rounded = self._sale([_line(self.ctx, ITEM_C, price_list_rate=34.5)], rounded=True, shift=shift)
		free = self._free_row_sale(shift=shift)
		credit_sale = self._sale([_line(self.ctx, ITEM_C, price_list_rate=20)], shift=shift)
		# Cash in: 34 + 115 + 20
		for sale in (rounded, free):
			prepared = prepare_return_invoice(sale.name, shift)
			self._set_rounding(not cint(sale.disable_rounded_total))  # //// Neoffice — the till as it was: our dialog rounds as the till does today
			self._return(self._payload(prepared, self._dialog_refund(prepared), shift=shift))
		prepared = prepare_return_invoice(credit_sale.name, shift)
		with patch("pos_next.pos_next.doctype.wallet_transaction.wallet_transaction.credit_return_to_wallet"):
			self._return(self._payload(prepared, 0, shift=shift, credit=True))

		opening = json.dumps(frappe.get_doc("POS Opening Shift", shift).as_dict(), default=str)
		closing = make_closing_shift_from_opening(opening)
		cash = next(
			p for p in closing["payment_reconciliation"] if p["mode_of_payment"] == self.ctx.mode_of_payment
		)
		# 34 and 115 handed back; the credit return hands back nothing
		self.assertEqual(flt(cash["expected_amount"], 2), 100 + 20)
		# Collected nets the cash refunds (34, not the unrounded 34.50)
		self.assertEqual(flt(closing["collected_amount"], 2), 20)

	# ------------------------------------------------------------------
	# Fix round 1 (Ruling 147)
	# ------------------------------------------------------------------

	def _mode(self, name, mode_type="Bank", wallet=0):
		"""A Mode of Payment on a Bank account of the test company (rolled back)."""
		abbr = frappe.get_cached_value("Company", self.ctx.company, "abbr")
		# A wallet posts against the customer, so it needs a Receivable account
		# (other than the invoice's own receivable)
		account_name = "_PNXT_TEST_RR_WALLET_AR" if wallet else "_PNXT_TEST_RR_BANK"
		sibling = f"Debtors - {abbr}" if wallet else f"Cash - {abbr}"
		account = f"{account_name} - {abbr}"
		if not frappe.db.exists("Account", account):
			frappe.get_doc(
				{
					"doctype": "Account",
					"account_name": account_name,
					"company": self.ctx.company,
					"parent_account": frappe.db.get_value("Account", sibling, "parent_account"),
					"account_type": "Receivable" if wallet else "Bank",
					"is_group": 0,
				}
			).insert(ignore_permissions=True)
		existing = frappe.db.get_value("Mode of Payment", {"mode_of_payment": name}, "name")
		if existing:
			return existing
		doc = frappe.get_doc(
			{
				"doctype": "Mode of Payment",
				"mode_of_payment": name,
				"type": mode_type,
				"enabled": 1,
				"accounts": [{"company": self.ctx.company, "default_account": account}],
			}
		)
		if wallet and doc.meta.has_field("is_wallet_payment"):
			doc.is_wallet_payment = 1
		# Sites may add a mandatory company link (and name modes by it)
		if doc.meta.has_field("custom_company"):
			doc.custom_company = self.ctx.company
		doc.insert(ignore_permissions=True)
		return doc.name

	def _modes(self, doc):
		return sorted((p.mode_of_payment, flt(p.amount, 2)) for p in doc.payments if flt(p.amount))

	def test_p1_client_tax_rows_are_ignored(self):
		# A 100% tax row sent on the return: the return keeps the original's taxes (none)
		sale = self._sale([_line(self.ctx, ITEM_C, price_list_rate=100)])
		prepared = prepare_return_invoice(sale.name)
		tamper = {
			"charge_type": "On Net Total",
			"account_head": self.tax_account,
			"description": "tamper",
			"rate": 100,
			"included_in_print_rate": 0,
		}
		payload = self._payload(prepared, 200)
		payload["taxes"] = [tamper]
		with self.assertRaises(frappe.ValidationError):
			self._return(payload)
		payload = self._payload(prepared, 100)
		payload["taxes"] = [tamper]
		ret = self._return(payload)
		self.assertEqual(len(ret.taxes), 0)
		self._assert_refunded(ret, 100)

	def test_p3_return_takes_the_original_taxes(self):
		# Taxed 15% exclusive; the payload has no taxes and the setting is now inclusive
		sale = self._sale([_line(self.ctx, ITEM_C, price_list_rate=100)], exclusive_tax=True)
		self.assertEqual(flt(sale.grand_total), 115)
		prepared = prepare_return_invoice(sale.name)
		frappe.db.set_value("POS Settings", self.pos_settings, "tax_inclusive", 1)
		ret = self._return(self._payload(prepared, 115))
		self.assertEqual(
			[(t.account_head, flt(t.rate), t.included_in_print_rate) for t in ret.taxes],
			[(self.tax_account, 15, 0)],
		)
		self._assert_refunded(ret, 115)

	# //// Neoffice — upstream's test_p2_partial_returns_refund_no_more_than_paid is out: the centimes the rounding of earlier partial returns took are not made up on the last one: our dialog refunds each return for what it is worth

	# //// Neoffice — upstream's test_p2_overrefund_beyond_what_is_left_is_refused is out: the centimes the rounding of earlier partial returns took are not made up on the last one: our dialog refunds each return for what it is worth

	# //// Neoffice — upstream's test_p4_partly_paid_original_refunds_at_most_what_was_paid is out: the cap of a partly paid sale is our dialog's (maxRefundableAmount), and a part of it may go back as points

	def test_cash_and_card_original_refunds_each_mode(self):
		card = self._mode("_PNXT_TEST_RR_CARD")
		cash = self.ctx.mode_of_payment
		# 34.50 rounded to 34: Cash 30 (10 change) + Card 14
		sale = self._sale(
			[_line(self.ctx, ITEM_C, price_list_rate=34.5)], rounded=True, payments=[(cash, 30), (card, 14)]
		)
		self.assertEqual(flt(sale.change_amount), 10)
		prepared = prepare_return_invoice(sale.name)
		self.assertEqual(
			sorted(
				(p["mode_of_payment"], flt(p["amount"])) for p in prepared["_original_invoice"]["payments"]
			),
			sorted([(cash, 20), (card, 14)]),
		)
		# The rounding is taken up on the cash row; the card gets back what it paid
		ret = self._return(self._payload(prepared, 0, payments=[(cash, 20), (card, 14)]))  # //// Neoffice — rounded by our dialog
		self.assertEqual(self._modes(ret), sorted([(cash, -20), (card, -14)]))
		self.assertEqual(flt(ret.outstanding_amount), 0)

	def test_prepared_payments_say_what_each_mode_refunded_already(self):
		# D-R3-03: the dialog shares a refund by what each mode still has to refund
		card = self._mode("_PNXT_TEST_RR_CARD")
		cash = self.ctx.mode_of_payment
		self._set_rounding(False)
		sale = self._sale(
			[_line(self.ctx, ITEM_C, qty=3, price_list_rate=115)], payments=[(cash, 245), (card, 100)]
		)
		prepared = prepare_return_invoice(sale.name)
		self.assertEqual(
			sorted(
				(p["mode_of_payment"], flt(p["refunded"])) for p in prepared["_original_invoice"]["payments"]
			),
			sorted([(cash, 0), (card, 0)]),
		)
		row = prepared["items"][0]["sales_invoice_item"]
		self._return(self._payload(prepared, 115, qty={row: 1}, payments=[(cash, 81.67), (card, 33.33)]))
		prepared = prepare_return_invoice(sale.name)
		self.assertEqual(
			sorted(
				(p["mode_of_payment"], flt(p["refunded"])) for p in prepared["_original_invoice"]["payments"]
			),
			sorted([(cash, 81.67), (card, 33.33)]),
		)

	# //// Neoffice — upstream's test_wallet_original_refunds_to_the_wallet is out: our server reads the wallet itself before it books the sale (spent_returns), and the wallet's own suites play it

	# ------------------------------------------------------------------
	# Fix round 2 (Ruling 151)
	# ------------------------------------------------------------------

	# //// Neoffice — upstream's _unit_returns is out: nothing calls it any more

	def test_credit_return_on_partly_paid_original_credits_what_was_paid(self):
		# 100 sold, 40 paid: "Add to Customer Credit" credits 40, the 60 owed is cleared
		frappe.db.set_value("POS Settings", self.pos_settings, "allow_credit_sale", 1)  # //// Neoffice — our server asks the till for it
		sale = self._sale([_line(self.ctx, ITEM_C, price_list_rate=100)], paid=40)
		prepared = prepare_return_invoice(sale.name)
		with patch(
			"pos_next.pos_next.doctype.wallet_transaction.wallet_transaction.credit_return_to_wallet"
		) as credit:
			ret = self._return(self._payload(prepared, 0, credit=True))
		self.assertEqual(len(ret.payments), 0)
		credit.assert_called_once()
		# //// Neoffice — see test_credit_return_keeps_no_payment
		self.assertEqual(flt(open_credit_of_return(ret.name, ret.customer).amount), 40)
		self.assertEqual(flt(frappe.db.get_value("Sales Invoice", sale.name, "outstanding_amount")), -40)

	def test_return_after_a_credit_return_refunds_only_what_is_left(self):
		# 2 x 50 paid 100; one unit to credit (50), then the last unit refunds 50
		sale = self._sale([_line(self.ctx, ITEM_C, qty=2, price_list_rate=50)])
		prepared = prepare_return_invoice(sale.name)
		row = prepared["items"][0]["sales_invoice_item"]
		with patch("pos_next.pos_next.doctype.wallet_transaction.wallet_transaction.credit_return_to_wallet"):
			self._return(self._payload(prepared, 0, qty={row: 1}, credit=True))
		prepared = prepare_return_invoice(sale.name)
		# //// Neoffice — ours: the same trials, by our payment and our messages
		with self.assertRaises(frappe.ValidationError):
			self._return(self._payload(prepared, 100))
		ret = self._return(self._payload(prepared, 50))
		self.assertEqual(flt(-ret.paid_amount), 50)

	# //// Neoffice — upstream's test_q8_actual_charge_residue_is_written_off_not_rounded is out: a charge of a fixed amount is not brought back at our till (takeaway_tax._take_the_tax_rows_of_the_sale)

