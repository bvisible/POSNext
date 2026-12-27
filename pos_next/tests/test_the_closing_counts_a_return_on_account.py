# //// Neoffice — added file (no upstream equivalent).
"""The closing counts a return that gives no money back (27.12.2026).

Upstream skips it whole: 47.35 sold on account then returned stayed in the invoiced figures and in the VAT of the closing, where the books had undone both, and in what is owed.
"""

import unittest

import frappe

from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import _process_invoice
from pos_next.pos_next.doctype.pos_closing_shift.test_pos_closing_shift import _empty_summary, _invoice


class TestTheClosingCountsAReturnOnAccount(unittest.TestCase):
	def test_a_return_that_gives_no_money_back_is_counted_and_moves_no_money(self):
		"""A credit return undoes what was invoiced and what is owed; no drawer and no money taken moves."""
		summary = _empty_summary()
		payments, taxes = [], []

		sale = _invoice(
			"INV-ACCOUNT",
			grand_total=47.35,
			net_total=46.15,
			paid_amount=0,
			taxes=[frappe._dict({"account_head": "VAT 2.6%", "rate": 2.6, "tax_amount": 1.2, "base_tax_amount": 1.2})],
		)
		credit_return = _invoice(
			"INV-RET",
			grand_total=-47.35,
			net_total=-46.15,
			paid_amount=0,
			qty=-1,
			is_return=1,
			payments=[],
			taxes=[frappe._dict({"account_head": "VAT 2.6%", "rate": 2.6, "tax_amount": -1.2, "base_tax_amount": -1.2})],
		)
		credit_return["return_against"] = "INV-ACCOUNT"

		_process_invoice(sale, "sales_invoice", "USD", "Cash", payments, taxes, summary)
		self.assertEqual(summary["outstanding_total"], 47.35)
		txn = _process_invoice(credit_return, "sales_invoice", "USD", "Cash", payments, taxes, summary)

		self.assertEqual(txn["grand_total"], -47.35)
		self.assertEqual(txn["collected_amount"], 0)
		self.assertEqual(txn["outstanding_amount"], -47.35)
		for figure in ("grand_total", "net_total", "total_quantity", "outstanding_total", "collected_total"):
			self.assertEqual(summary[figure], 0, figure)
		self.assertEqual((summary["returns_total"], summary["returns_count"]), (47.35, 1))
		self.assertEqual([tax.amount for tax in taxes], [0])
		self.assertEqual(payments, [])

	def test_a_return_of_a_sale_paid_in_part_takes_its_debt_away(self):
		"""300 sold, 120 paid, all of it returned: 120 given back, and the 180 are owed no more."""
		summary = _empty_summary()
		payments, taxes = [], []
		for name, sign in (("INV-PART", 1), ("INV-PART-RET", -1)):
			_process_invoice(
				_invoice(
					name,
					grand_total=300 * sign,
					paid_amount=120 * sign,
					is_return=int(sign < 0),
					payments=[
						frappe._dict({"mode_of_payment": "Cash", "amount": 120 * sign, "base_amount": 120 * sign})
					],
				),
				"sales_invoice",
				"USD",
				"Cash",
				payments,
				taxes,
				summary,
			)
		self.assertEqual((summary["collected_total"], summary["outstanding_total"]), (0, 0))
