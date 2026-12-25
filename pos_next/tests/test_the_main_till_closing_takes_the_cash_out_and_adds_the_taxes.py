# //// Neoffice — added file (no upstream equivalent).
"""The closing of every session of a till takes the cash out and adds up the taxes, as the closing of one session does (20.12.2026).

The closing of one session offers a cash withdrawal (what is taken out of the drawer, booked from the till's template, the rest being offered
as the float of the next opening) and lists the taxes collected. The closing of every session offered neither: the manager could not take the
takings out of the drawers when closing the whole till. It now takes ONE amount for the whole till, counted over every session; each session
has its share (the oldest session first, never more than the cash it counted) and keeps the rest as its next float. It is one entry, with a
line for each person (23.12.2026). The recap of the till gives the taxes of every session added up.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import nowdate

from pos_next.api import open_shifts
from pos_next.pos_next.doctype.pos_closing_shift import pos_closing_shift
from pos_next.tests.test_the_closing_report_belongs_to_its_cashier import _open
from pos_next.tests.test_till_closing_needs_the_till import (
	CASHIER_ROLE,
	MANAGER,
	MANAGER_ROLE,
	OTHER_TILL,
	PROFILE,
	TILL,
	_as,
	_till,
)
from pos_next.tests.test_till_writes_need_the_till import _user

TEMPLATE = "Takings to the safe"


class TestTheMainTillClosingTakesTheCashOutAndAddsTheTaxes(FrappeTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		_user(TILL, [CASHIER_ROLE], "System User")
		_user(OTHER_TILL, [CASHIER_ROLE], "System User")
		_user(MANAGER, [MANAGER_ROLE], "System User")
		self.till = _till()
		self.cash = self.till.mode
		self.shift = _open(TILL, self.till)
		self.other_shift = _open(OTHER_TILL, self.till)
		self.settings = frappe.db.get_value("POS Settings", {"pos_profile": PROFILE}) or (
			frappe.get_doc({"doctype": "POS Settings", "pos_profile": PROFILE})
			.insert(ignore_permissions=True)
			.name
		)
		self._template(TEMPLATE)
		# The accounts of the template are not what is proved here (cash_movement has its own tests): what is booked is.
		self.book = self._patched("book")
		self._patched("withdrawal_problem", return_value=None)
		self._patched("template_definition", return_value=object())
		self._patched("till_cash_account", return_value="Cash in the till")

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()

	def _patched(self, name, **kwargs):
		patcher = patch(f"pos_next.cash_movement.{name}", **kwargs)
		mock = patcher.start()
		self.addCleanup(patcher.stop)
		return mock

	def _template(self, template):
		frappe.db.set_value(
			"POS Settings", self.settings, {"enabled": 1, "closing_withdrawal_template": template}
		)

	def _counted(self, first=20, second=20):
		return {self.shift: {self.cash: first}, self.other_shift: {self.cash: second}}

	def _close_all(self, withdrawal=0, counted=None):
		return _as(
			MANAGER,
			open_shifts.close_open_shifts,
			PROFILE,
			json.dumps(counted or self._counted()),
			withdrawal,
		)

	def _closing_of(self, row):
		return frappe.db.get_value(
			"POS Closing Shift",
			row["closing_shift"],
			["cash_withdrawal_amount", "cash_remaining_balance"],
			as_dict=True,
		)

	def _status(self, shift):
		return frappe.db.get_value("POS Opening Shift", shift, "status")

	# ------------------------------------------------------------------------------------------------ the recap
	def test_the_recap_offers_the_withdrawal_of_the_till_and_says_which_mode_is_its_cash(self):
		recap = _as(MANAGER, open_shifts.get_open_shifts_recap, PROFILE)

		self.assertEqual(recap["closing_withdrawal_template"], TEMPLATE)
		self.assertIsNone(recap["closing_withdrawal_problem"])
		self.assertEqual(recap["cash_mode_of_payment"], self.cash)

	def test_a_till_with_no_template_offers_no_withdrawal(self):
		self._template("")

		recap = _as(MANAGER, open_shifts.get_open_shifts_recap, PROFILE)

		self.assertEqual(recap["closing_withdrawal_template"], "")
		self.assertIsNone(recap["closing_withdrawal_problem"])

	def test_a_template_the_till_cannot_book_is_not_offered_and_the_reason_is_given(self):
		with patch("pos_next.cash_movement.withdrawal_problem", return_value="It puts money into the drawer."):
			recap = _as(MANAGER, open_shifts.get_open_shifts_recap, PROFILE)

		self.assertEqual(recap["closing_withdrawal_template"], "")
		self.assertEqual(recap["closing_withdrawal_problem"], "It puts money into the drawer.")

	def test_the_recap_gives_each_sessions_taxes_and_those_of_the_whole_till(self):
		recap = _as(MANAGER, open_shifts.get_open_shifts_recap, PROFILE)

		self.assertIsInstance(recap["taxes"], list)
		for row in recap["shifts"]:
			self.assertIsInstance(row["taxes"], list)

	def test_the_taxes_of_every_session_are_added_up_one_line_per_account_and_rate(self):
		rows = [
			{
				"taxes": [
					{"account_head": "VAT 8.1", "rate": 8.1, "amount": 2.9},
					{"account_head": "VAT 2.6", "rate": 2.6, "amount": 0.3},
				]
			},
			{
				"taxes": [
					{"account_head": "VAT 8.1", "rate": 8.1, "amount": 1.25},
					{"account_head": "VAT 8.1", "rate": 7.7, "amount": 4},
				]
			},
			{"taxes": []},
		]

		self.assertEqual(
			open_shifts._taxes_of(rows),
			[
				{"account_head": "VAT 8.1", "rate": 8.1, "amount": 4.15},
				{"account_head": "VAT 2.6", "rate": 2.6, "amount": 0.3},
				{"account_head": "VAT 8.1", "rate": 7.7, "amount": 4},
			],
		)

	def test_each_tax_says_the_name_of_its_account_beside_its_key(self):
		"""maintenance#1354: the window showed the account's key, its number and its company included."""
		account, name = frappe.db.get_value(
			"Account", {"company": self.till.company, "is_group": 0}, ["name", "account_name"]
		)
		self.assertNotEqual(account, name)

		def one_sale(invoice, *args):
			args[4].append(frappe._dict(account_head=account, rate=8.1, amount=2))
			return frappe._dict(sales_invoice=invoice.name, posting_date=nowdate(), grand_total=26.7)

		opening = json.loads(frappe.as_json(frappe.get_doc("POS Opening Shift", self.shift)))
		with (
			patch.object(pos_closing_shift, "_process_invoice", side_effect=one_sale),
			patch.object(
				pos_closing_shift, "submitted_invoices_of", return_value=[frappe._dict(name="_PNXT sale")]
			),
		):
			figures = pos_closing_shift.closing_figures_of_opening(opening, submit_printed=False)
		with patch.object(
			open_shifts, "_taxes_of", return_value=[{"account_head": account, "rate": 8.1, "amount": 2}]
		):
			recap = _as(MANAGER, open_shifts.get_open_shifts_recap, PROFILE)

		for taxes in (figures["taxes"], recap["taxes"]):
			self.assertEqual(
				[(row["account_head"], row.get("account_name")) for row in taxes], [(account, name)]
			)

	# ------------------------------------------------------------------------------------------------ the withdrawal
	def test_the_withdrawal_of_the_till_is_shared_between_the_sessions_oldest_first_and_booked_once(self):
		result = self._close_all(withdrawal=30)

		self.assertEqual(result["failed"], [])
		by_user = {row["user"]: row for row in result["closed"]}
		# The oldest session gives all it counted, the next one gives the rest and keeps what stays
		self.assertEqual(by_user[TILL]["cash_withdrawn"], 20)
		self.assertEqual(by_user[OTHER_TILL]["cash_withdrawn"], 10)
		self.assertEqual(result["cash_withdrawn"], 30)
		first, second = self._closing_of(by_user[TILL]), self._closing_of(by_user[OTHER_TILL])
		self.assertEqual((first.cash_withdrawal_amount, first.cash_remaining_balance), (20, 0))
		self.assertEqual((second.cash_withdrawal_amount, second.cash_remaining_balance), (10, 10))
		# One entry, which hangs on the first closing; each of its lines says whose money it is
		(booked,) = self.book.call_args_list
		self.assertEqual((booked.args[3], booked.kwargs["closing"]), (30, by_user[TILL]["closing_shift"]))
		self.assertEqual(
			[(line.said.split(" \u2014 ")[0], line.amount) for line in booked.kwargs["lines"]],
			[(by_user[TILL]["closing_shift"], 20), (by_user[OTHER_TILL]["closing_shift"], 10)],
		)

	def test_the_float_that_stays_is_offered_at_the_next_opening_of_the_person_who_kept_it(self):
		result = self._close_all(withdrawal=30)
		other = next(row for row in result["closed"] if row["user"] == OTHER_TILL)

		last = frappe.db.get_value(
			"POS Closing Shift",
			{"user": OTHER_TILL, "pos_profile": PROFILE, "docstatus": 1},
			"cash_remaining_balance",
			order_by="period_end_date desc",
		)

		self.assertEqual(last, 10)
		self.assertEqual(self._closing_of(other).cash_remaining_balance, 10)

	def test_a_closing_with_no_withdrawal_leaves_the_cash_in_the_drawers_as_before(self):
		result = self._close_all()

		self.assertEqual(result["cash_withdrawn"], 0)
		for row in result["closed"]:
			with self.subTest(user=row["user"]):
				closing = self._closing_of(row)
				self.assertEqual((closing.cash_withdrawal_amount, closing.cash_remaining_balance), (0, 20))
		self.book.assert_not_called()

	def test_a_withdrawal_larger_than_the_cash_counted_is_refused_before_anything_is_closed(self):
		with self.assertRaises(frappe.ValidationError):
			self._close_all(withdrawal=45)

		self.assertEqual((self._status(self.shift), self._status(self.other_shift)), ("Open", "Open"))
		self.book.assert_not_called()

	def test_it_is_the_cash_counted_that_limits_the_withdrawal_not_what_was_expected(self):
		# 20 expected in each drawer, 15 and 10 counted: 25 can leave, not 30
		with self.assertRaises(frappe.ValidationError):
			self._close_all(withdrawal=30, counted=self._counted(first=15, second=10))
		self.assertEqual(self._status(self.shift), "Open")

		result = self._close_all(withdrawal=25, counted=self._counted(first=15, second=10))
		self.assertEqual(result["cash_withdrawn"], 25)

	def test_a_withdrawal_where_the_till_has_no_template_is_refused_and_nothing_is_closed(self):
		self._template("")

		with self.assertRaises(frappe.ValidationError):
			self._close_all(withdrawal=10)

		self.assertEqual((self._status(self.shift), self._status(self.other_shift)), ("Open", "Open"))

	def test_a_template_the_till_cannot_book_refuses_the_withdrawal_with_its_reason(self):
		with patch("pos_next.cash_movement.withdrawal_problem", return_value="It puts money into the drawer."):
			with self.assertRaises(frappe.ValidationError) as caught:
				self._close_all(withdrawal=10)

		self.assertIn("It puts money into the drawer.", str(caught.exception))
		self.assertEqual(self._status(self.shift), "Open")

	def test_a_negative_withdrawal_is_refused(self):
		with self.assertRaises(frappe.ValidationError):
			self._close_all(withdrawal=-5)

		self.assertEqual(self._status(self.shift), "Open")

	def test_the_share_of_a_session_that_cannot_be_closed_is_not_counted_as_withdrawn(self):
		from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import submit_closing_shift as real

		def refuses_the_second(closing_shift):
			if json.loads(closing_shift)["pos_opening_shift"] == self.other_shift:
				frappe.throw("The cash drawer moved")
			return real(closing_shift)

		with patch(
			"pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift.submit_closing_shift", refuses_the_second
		):
			result = self._close_all(withdrawal=30)

		# The second session keeps its 20 in its drawer: only the 20 of the first left
		self.assertEqual([row["user"] for row in result["closed"]], [TILL])
		self.assertEqual([row["user"] for row in result["failed"]], [OTHER_TILL])
		self.assertEqual(result["cash_withdrawn"], 20)
		self.assertEqual(self._status(self.other_shift), "Open")

	def test_a_cashier_cannot_close_the_whole_till_nor_take_its_cash_out(self):
		with self.assertRaises(frappe.PermissionError):
			_as(TILL, open_shifts.close_open_shifts, PROFILE, json.dumps(self._counted()), 10)

		self.assertEqual((self._status(self.shift), self._status(self.other_shift)), ("Open", "Open"))
