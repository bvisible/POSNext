# //// Neoffice — added file (no upstream equivalent).
"""A sale paid in another currency than the company's (asked on 2026-12-21): notes in, francs out.

The sale stays in the company's money. Its payment is worth what was handed over (20 at 0.93 is 18.60 for a sale of 12.50) and says how
many notes that was and at which rate; the change (6.10) leaves the drawer of the company's money. The closing then counts the notes that
really came in, whatever the rate became since. The till's word is checked: the rate is one of the session, the amount is what the notes
are worth. The suite rolls everything back.
"""

import json
from unittest.mock import patch

import frappe
from frappe import _
from frappe.utils import flt

from pos_next import currency_payments
from pos_next.api import bootstrap, expenses, invoices, partial_payments, shift_tickets, ticket_correction
from pos_next.api.pos_profile import get_payment_methods
from pos_next.overrides import sales_invoice as sales_invoice_override
from pos_next.tests.test_each_drawer_opens_and_closes_in_its_currency import (
	MODE,
	RATE,
	TillWithTwoDrawers,
)
from pos_next.tests.test_till_closing_needs_the_till import OTHER_TILL, PROFILE, TILL, _as
from pos_next.tests.test_till_writes_need_the_till import _customer, _item
from pos_next.till_settings import currencies

PRICE = 12.5


class TillPaidInAnotherCurrency(TillWithTwoDrawers):
	"""That till, and what a sale paid at it is."""

	def setUp(self):
		super().setUp()
		# The change is given to the 5 centimes: a new site knows no small coin of its currency, and rounds 12.50 to 12
		frappe.db.set_value("Currency", self.home, "smallest_currency_fraction_value", 0.05)
		self.account_flag = frappe.flags.ignore_account_permission
		self.customer = _customer()
		self.item = _item(self.till.company)

	def tearDown(self):
		super().tearDown()
		# update_invoice sets it for the rest of the request and never resets it
		frappe.flags.ignore_account_permission = self.account_flag

	# ------------------------------------------------------------------------------------------------ helpers
	def notes(self, handed=20, rate=RATE, **changes):
		"""The payment as the till sends it."""
		return {
			"mode_of_payment": MODE,
			"amount": flt(handed * rate, 2),
			"type": "Cash",
			"drawer_currency": self.other,
			"drawer_amount": handed,
			"drawer_rate": rate,
			**changes,
		}

	def sale(self, shift, payments, price=PRICE, **changes):
		return {
			"doctype": "Sales Invoice",
			"is_pos": 1,
			"pos_profile": PROFILE,
			"company": self.till.company,
			"currency": self.home,
			"customer": self.customer,
			"posa_pos_opening_shift": shift.name,
			"items": [{"item_code": self.item, "qty": 1, "rate": price, "price_list_rate": price}],
			"payments": payments,
			**changes,
		}

	def pay(self, shift, *payments, user=TILL, **changes):
		"""A sale from its draft to its payment, by its cashier, as the till does it: the payments ride with the draft, and only its
		name is read when it is submitted."""
		sale = self.sale(shift, list(payments), **changes)
		draft = _as(user, invoices.update_invoice, json.dumps(sale))
		done = _as(user, invoices.submit_invoice, json.dumps({**sale, "name": draft["name"]}), "{}")
		return frappe.get_doc("Sales Invoice", done["name"])

	def refused(self, words, shift, *payments, **changes):
		with self.assertRaises(frappe.ValidationError) as error:
			self.pay(shift, *payments, **changes)
		self.assertIn(words, str(error.exception))

	def counted(self, shift, mode=MODE):
		return next(
			row for row in self.figures(shift).payment_reconciliation if row["mode_of_payment"] == mode
		)

	def booked(self, invoice):
		"""{account: debit - credit} of a sale."""
		totals = {}
		for row in frappe.get_all(
			"GL Entry",
			filters={"voucher_no": invoice.name, "is_cancelled": 0},
			fields=["account", "debit", "credit"],
		):
			totals[row.account] = flt(totals.get(row.account, 0) + row.debit - row.credit, 2)
		return totals


class TestASaleIsPaidInAnotherCurrency(TillPaidInAnotherCurrency):
	# ------------------------------------------------------------------------------------------------ the sale
	def test_the_payment_is_worth_the_notes_and_says_how_many_at_which_rate(self):
		invoice = self.pay(self.open(), self.notes())

		self.assertEqual(
			(invoice.docstatus, invoice.currency, flt(invoice.grand_total)), (1, self.home, PRICE)
		)
		(row,) = invoice.payments
		self.assertEqual((row.mode_of_payment, flt(row.amount, 2)), (MODE, 18.6))
		self.assertEqual(
			(row.drawer_currency, flt(row.drawer_amount), flt(row.drawer_rate, 6)), (self.other, 20, RATE)
		)
		self.assertEqual((flt(invoice.change_amount, 2), flt(invoice.outstanding_amount, 2)), (6.1, 0))

	def test_a_sale_sent_whole_as_an_offline_one_keeps_its_notes(self):
		sale = self.sale(self.open(), [self.notes()])
		done = _as(TILL, invoices.submit_invoice, json.dumps(sale), "{}")
		(row,) = frappe.get_doc("Sales Invoice", done["name"]).payments
		self.assertEqual(
			(flt(row.amount, 2), row.drawer_currency, flt(row.drawer_amount)), (18.6, self.other, 20)
		)

	def test_the_change_leaves_the_cash_in_the_company_s_money(self):
		invoice = self.pay(self.open(), self.notes())

		booked = self.booked(invoice)
		self.assertNotEqual(invoice.payments[0].account, invoice.account_for_change_amount)
		self.assertEqual(booked[invoice.payments[0].account], 18.6)
		self.assertEqual(booked[invoice.account_for_change_amount], -6.1)
		self.assertEqual(booked[invoice.debit_to], 0)

	def test_the_change_is_booked_on_a_site_that_posts_none_apart(self):
		with patch.object(sales_invoice_override, "_get_post_change_gl_entries_setting", return_value=0):
			euros = self.pay(self.open(), self.notes())
			home = self.pay(
				self.open(OTHER_TILL), {"mode_of_payment": self.cash, "amount": 20}, user=OTHER_TILL
			)

		self.assertEqual(self.booked(euros)[euros.account_for_change_amount], -6.1)
		self.assertEqual(self.booked(euros)[euros.debit_to], 0)
		# A sale in the company's money is booked as it was: net, once
		self.assertEqual(self.booked(home)[home.payments[0].account], PRICE)

	def test_a_sale_is_paid_partly_in_each_money(self):
		shift = self.open()
		invoice = self.pay(
			shift, self.notes(10), {"mode_of_payment": self.cash, "amount": 3.2, "type": "Cash"}
		)

		self.assertEqual((flt(invoice.paid_amount, 2), flt(invoice.change_amount, 2)), (12.5, 0))
		self.assertEqual(self.counted(shift)["expected_in_currency"], 60)
		self.assertEqual(self.counted(shift, self.cash)["expected_amount"], 203.2)

	# ------------------------------------------------------------------------------------------------ the closing
	def test_the_closing_counts_the_notes_and_takes_the_change_off_the_other_drawer(self):
		shift = self.open()
		self.pay(shift, self.notes())

		drawer = self.counted(shift)
		self.assertEqual((drawer["expected_in_currency"], flt(drawer["expected_amount"], 2)), (70, 65.1))
		self.assertEqual(flt(self.counted(shift, self.cash)["expected_amount"], 2), 193.9)
		closing = self.close(shift, home=193.9, other=70)
		self.assertEqual(flt(self.drawer(closing).difference_in_currency), 0)
		self.assertEqual(flt(self.drawer(closing).difference), 0)

	def test_a_sale_keeps_the_rate_it_was_paid_at(self):
		shift = self.open()
		self.pay(shift, self.notes())
		self.set_rate(currencies.FIXED, 0.95)
		self.pay(shift, self.notes(rate=0.95))

		drawer = self.counted(shift)
		# 50 + 20 + 20, never 18.60 turned back at 0.95 (19.58)
		self.assertEqual(drawer["expected_in_currency"], 90)
		self.assertEqual(flt(drawer["expected_amount"], 2), flt(46.5 + 18.6 + 19, 2))

	def test_a_sale_of_before_these_fields_is_turned_back_at_the_rate_of_the_session(self):
		shift = self.open()
		invoice = self.pay(shift, self.notes())
		frappe.db.set_value(
			"Sales Invoice Payment",
			invoice.payments[0].name,
			{"drawer_currency": None, "drawer_amount": 0, "drawer_rate": 0},
		)
		self.assertEqual(self.counted(shift)["expected_in_currency"], 70)

	# ------------------------------------------------------------------------------------------------ what the till says is checked
	def test_a_rate_the_session_never_had_is_refused(self):
		shift = self.open()
		words = _("The rate of the {0} changed. Close the payment window and open it again.")
		self.refused(words.format(self.other), shift, self.notes(rate=0.99))
		# Set by the manager since, it is one
		self.set_rate(currencies.FIXED, 0.99)
		self.assertEqual(self.pay(shift, self.notes(rate=0.99)).docstatus, 1)

	def test_the_amount_is_what_the_notes_are_worth_to_the_five_centimes(self):
		shift = self.open()
		self.refused("18.60", shift, self.notes(amount=19))
		self.refused("18.60", shift, self.notes(amount=18.55))
		self.assertEqual(flt(self.pay(shift, self.notes(amount=18.62)).payments[0].amount, 2), 18.62)

	def test_a_payment_that_does_not_say_the_notes_is_refused(self):
		self.refused(
			_("Say how much was received in {0}.").format(self.other),
			self.open(),
			{"mode_of_payment": MODE, "amount": 18.6},
		)

	def test_the_currency_is_the_drawer_s_whatever_is_sent(self):
		invoice = self.pay(self.open(), self.notes(drawer_currency=self.home))
		self.assertEqual(invoice.payments[0].drawer_currency, self.other)

	def test_the_company_s_money_says_no_currency_whatever_is_sent(self):
		shift = self.open()
		invoice = self.pay(shift, self.notes(mode_of_payment=self.cash, amount=PRICE))
		(row,) = invoice.payments
		self.assertEqual(
			(row.drawer_currency or "", flt(row.drawer_amount), flt(row.drawer_rate)), ("", 0, 0)
		)
		self.assertEqual(self.counted(shift)["expected_in_currency"], 50)

	def test_a_session_opened_before_the_till_took_it_refuses(self):
		record = self.record()
		record.enabled = 0
		record.save(ignore_permissions=True)
		shift = self.open_with([{"mode_of_payment": self.cash, "opening_amount": 200}])
		record.enabled = 1
		record.save(ignore_permissions=True)

		self.refused(
			_(
				"This session was opened without a drawer in {0}. Close it and open a new one to take {0}."
			).format(self.other),
			shift,
			self.notes(),
		)

	# ------------------------------------------------------------------------------------------------ what the till is told
	def test_the_till_is_told_the_currency_and_the_rate_of_its_session(self):
		def told(user=TILL):
			methods = _as(user, get_payment_methods, PROFILE)
			self.assertEqual(
				[(m.get("currency"), m.get("rate")) for m in methods],
				[
					(m.get("currency"), m.get("rate"))
					for m in _as(user, bootstrap._get_payment_methods, PROFILE)
				],
			)
			return {method["mode_of_payment"]: method for method in methods}

		self.assertEqual(told()[MODE]["rate"], 0)
		self.open()
		method = told()[MODE]
		self.assertEqual(
			(method["currency"], method["symbol"], method["rate"]), (self.other, self.symbol, RATE)
		)
		self.assertIsNone(told()[self.cash].get("currency"))
		self.set_rate(currencies.FIXED, 0.95)
		self.assertEqual(told()[MODE]["rate"], 0.95)
		# The session of another cashier is not his
		self.assertEqual(told(OTHER_TILL)[MODE]["rate"], 0)

	def test_the_tickets_of_the_session_say_the_change_that_left_the_cash(self):
		shift = self.open()
		invoice = self.pay(shift, self.notes())

		listed = _as(TILL, shift_tickets.get_shift_tickets, PROFILE)
		ticket = next(one for one in listed["tickets"] if one["name"] == invoice.name)
		self.assertEqual(
			[(row["mode_of_payment"], row["amount"]) for row in ticket["payments"]],
			[(MODE, 18.6), (self.cash, -6.1)],
		)

	# ------------------------------------------------------------------------------------------------ where it is not taken
	def test_a_refund_starts_from_the_cash_in_the_company_s_money(self):
		shift = self.open()
		invoice = self.pay(
			shift, self.notes(10), {"mode_of_payment": self.cash, "amount": 3.2, "type": "Cash"}
		)

		prepared = _as(TILL, invoices.prepare_return_invoice, invoice.name, shift.name)
		(row,) = prepared["_original_invoice"]["payments"]
		self.assertEqual((row["mode_of_payment"], flt(row["amount"], 2)), (self.cash, PRICE))
		self.assertEqual(row["account"], invoice.account_for_change_amount)

	def test_a_refund_in_the_other_currency_is_refused(self):
		shift = self.open()
		invoice = self.pay(shift, self.notes())
		back = self.sale(
			shift,
			[self.notes(amount=PRICE)],
			is_return=1,
			return_against=invoice.name,
			update_outstanding_for_self=0,
			items=[
				{
					"item_code": self.item,
					"qty": -1,
					"rate": PRICE,
					"price_list_rate": PRICE,
					"sales_invoice_item": invoice.items[0].name,
				}
			],
		)
		with self.assertRaises(frappe.ValidationError) as error:
			_as(TILL, invoices.submit_invoice, json.dumps(back), "{}")
		self.assertIn(MODE, str(error.exception))

	def test_an_expense_and_the_rest_of_an_old_sale_are_in_the_company_s_money(self):
		self.open()
		self.assertEqual(
			[method["mode_of_payment"] for method in _as(TILL, expenses.get_cash_payment_methods, PROFILE)],
			[self.cash],
		)
		words = _("{0} is taken when a sale is paid, not here.").format(MODE)
		with self.assertRaises(frappe.ValidationError) as error:
			expenses.validate_mode_of_payment(MODE, PROFILE, self.till.company)
		self.assertEqual(str(error.exception), words)
		self.assertTrue(expenses.validate_mode_of_payment(self.cash, PROFILE, self.till.company))

		invoice = frappe.get_doc(self.sale(frappe._dict(name=None), [], is_pos=0))
		invoice.insert(ignore_permissions=True)
		invoice.submit()
		invoice.db_set("pos_profile", PROFILE)
		with self.assertRaises(frappe.ValidationError) as error:
			rest = json.dumps([{"mode_of_payment": MODE, "amount": 5}])
			_as(TILL, partial_payments.add_payment_to_partial_invoice, invoice.name, rest)
		self.assertIn(words, str(error.exception))

	def test_a_correction_neither_starts_from_it_nor_goes_to_it(self):
		shift = self.open()
		invoice = self.pay(shift, self.notes())

		self.assertEqual(ticket_correction.ordinary_modes(PROFILE), [self.cash])
		refused = ticket_correction.refusals_for_the_list(PROFILE, [invoice.name], [shift.name])
		self.assertEqual(refused, {invoice.name: ticket_correction._refusal_texts()["currency"]})

	def test_a_payment_rebuilt_from_a_saved_one_keeps_its_notes(self):
		saved = frappe._dict(
			name="_Test Order",
			payments=[
				frappe._dict(self.notes(), account="_Test Account"),
				frappe._dict(mode_of_payment=self.cash, amount=5, account="_Test Cash"),
			],
		)
		kept = invoices._guest_payments_to_keep(saved, [])
		self.assertEqual(
			[currency_payments.carried(row) for row in kept],
			[{"drawer_currency": self.other, "drawer_amount": 20, "drawer_rate": RATE}, {}],
		)
