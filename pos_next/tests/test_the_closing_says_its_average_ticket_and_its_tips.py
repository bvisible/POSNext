# //// Neoffice — added file (no upstream equivalent).
"""The closing of a till says its average ticket and the tips it holds, per mode of payment and per person (13.12.2026).

A tip is a line of the TIP item on the sale, so it sits in the sale's total, in the expected amount of its mode and in the grand total of
the closing: the drawer holds it with the takings and nothing said how much. The average ticket is the takings (sales only, tips left
out) over the number of those sales. Both are said by the printed report (A4 sheet and receipt-printer ticket) and by the closing data
the till's dialog reads. The opening line of a payment block is said for cash and for a mode that was given an amount, not for a
card with nothing in it.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import now_datetime, nowdate

from pos_next import closing_figures
from pos_next.api import eod_report, shifts
from pos_next.tests.test_till_closing_needs_the_till import OTHER_TILL as OTHER
from pos_next.tests.test_till_closing_needs_the_till import PROFILE, TILL, _as, _closing, _till
from pos_next.tests.test_till_writes_need_the_till import _user

CASHIER_ROLE = "POSNext Cashier"
INVOICES = {name: f"_PNXT closefig {name}" for name in ("a", "b", "c", "ret")}


def _tip(invoice, amount, mode, server=TILL, status="Collected", **more):
	tip = frappe.get_doc(
		{
			"doctype": "Restaurant Tip",
			"tip_date": nowdate(),
			"amount": amount,
			"sales_invoice": INVOICES[invoice],
			"payment_method": mode,
			"server": server,
			"pos_profile": PROFILE,
			"status": status,
			**more,
		}
	)
	# The sales are named, not made: the figures read the tip records and the rows of the closing, not the invoices.
	tip.flags.ignore_links = True
	return tip.insert(ignore_permissions=True)


def _row(invoice, total, is_return=0):
	return {"sales_invoice": INVOICES[invoice], "grand_total": total, "is_return": is_return}


class TestTheClosingSaysItsAverageTicketAndItsTips(FrappeTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		_user(TILL, [CASHIER_ROLE], "System User")
		_user(OTHER, [CASHIER_ROLE], "System User")
		self.till = _till()
		self.card = "_PNXT closefig card"
		if not frappe.db.exists("Mode of Payment", self.card):
			frappe.get_doc(
				{"doctype": "Mode of Payment", "mode_of_payment": self.card, "type": "Bank"}
			).insert(ignore_permissions=True)
		# 30.00 with 5.00 of tip paid by card, 10.00 with 2.00 of tip paid in cash, 20.00 with none, and a return of 5.00
		self.rows = [_row("a", 30), _row("b", 10), _row("c", 20), _row("ret", -5, is_return=1)]

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()

	def _tips(self):
		_tip("a", 5, self.card)
		_tip("b", 2, self.till.mode, server=OTHER)

	def _closing_doc(self, opening_of_card=0):
		"""A closing of the shift above, not saved: what the report is laid out from."""
		return frappe.get_doc(
			{
				"doctype": "POS Closing Shift",
				"name": "_PNXT closefig closing",
				"company": self.till.company,
				"pos_profile": PROFILE,
				"user": TILL,
				"period_start_date": now_datetime(),
				"period_end_date": now_datetime(),
				"grand_total": 55,
				"net_total": 55,
				"total_quantity": 4,
				"pos_transactions": self.rows,
				"payment_reconciliation": [
					{
						"mode_of_payment": self.till.mode,
						"opening_amount": 0,
						"expected_amount": 12,
						"closing_amount": 12,
					},
					{
						"mode_of_payment": self.card,
						"opening_amount": opening_of_card,
						"expected_amount": 30 + opening_of_card,
						"closing_amount": 30 + opening_of_card,
					},
				],
			}
		)

	def _labels(self, report):
		return [
			row.get("label") or row.get("text") for section in report["sections"] for row in section["rows"]
		]

	# ------------------------------------------------------------------------------------------------ the figures
	def test_the_average_ticket_leaves_out_the_tips_and_the_returns(self):
		self._tips()
		figures = closing_figures.figures_of(self.rows)

		# (30 + 10 + 20 - 7) over the three sales; the return is no ticket and its amount is not taken off
		self.assertEqual(figures.tickets, 3)
		self.assertEqual(figures.average_ticket, 17.67)
		self.assertEqual(figures.tips_total, 7)

	def test_the_tips_are_said_by_mode_of_payment_and_by_person(self):
		self._tips()
		figures = closing_figures.figures_of(self.rows)

		self.assertEqual(figures.tips_by_mode, {self.card: 5, self.till.mode: 2})
		self.assertEqual(
			[(row["person"], row["amount"]) for row in figures.tips_by_person],
			[(frappe.utils.get_fullname(TILL), 5), (frappe.utils.get_fullname(OTHER), 2)],
		)

	def test_the_tips_in_the_drawer_are_told_apart_from_those_gone_to_the_bank(self):
		"""Asked on 22.12.2026: whoever hands the tips out must know which part is in the drawer."""
		self._tips()
		_tip("c", 3, self.till.mode)
		figures = closing_figures.figures_of(self.rows)

		self.assertEqual((figures.tips_total, figures.tips_in_cash), (10, 5))
		self.assertEqual(
			[(row["person"], row["amount"], row["in_cash"]) for row in figures.tips_by_person],
			[(frappe.utils.get_fullname(TILL), 8, 3), (frappe.utils.get_fullname(OTHER), 2, 2)],
		)

	def test_a_tip_for_the_pot_and_a_cancelled_tip(self):
		_tip("a", 5, self.card, server=None, common_pot=1)
		_tip("b", 9, self.till.mode, status="Cancelled")
		figures = closing_figures.figures_of(self.rows)

		self.assertEqual(figures.tips_total, 5)
		self.assertEqual([row["person"] for row in figures.tips_by_person], ["Common pot"])
		# The cancelled tip is taken off nothing: it was never in the takings of its sale
		self.assertEqual(figures.average_ticket, 18.33)

	def test_a_shift_with_no_sale_has_an_average_of_nothing(self):
		figures = closing_figures.figures_of([_row("ret", -5, is_return=1)])

		self.assertEqual((figures.tickets, figures.average_ticket, figures.tips_total), (0, 0, 0))
		self.assertEqual(figures.tips_in_cash, 0)
		self.assertEqual(figures.tips_by_mode, {})
		self.assertEqual(figures.tips_by_person, [])

	def test_the_closing_data_the_dialog_reads_carries_them(self):
		_user(TILL, [CASHIER_ROLE], "System User")
		opened = _as(
			TILL,
			shifts.create_opening_shift,
			PROFILE,
			self.till.company,
			json.dumps([{"mode_of_payment": self.till.mode, "opening_amount": 10}]),
		)
		data = _as(TILL, shifts.get_closing_shift_data, opened["pos_opening_shift"]["name"])

		self.assertEqual(
			(data["tickets"], data["average_ticket"], data["tips_total"], data["tips_by_mode"]), (0, 0, 0, {})
		)
		self.assertEqual(_closing(TILL, opened["pos_opening_shift"]["name"], self.till)["tickets"], 0)

	# ------------------------------------------------------------------------------------------------ the receipt-printer ticket
	def test_the_ticket_says_the_tips_and_the_average_ticket(self):
		self._tips()
		report = eod_report.build_ticket_report(self._closing_doc())
		labels = self._labels(report)

		self.assertIn("Average ticket (without tips)", labels)
		self.assertEqual(labels.count("of which tips"), 3)  # the totals, and the two modes that hold some
		self.assertIn("Tips to hand out", [section["title"] for section in report["sections"]])
		totals = next(s for s in report["sections"] if s["title"] == "Sales Totals")["rows"]
		self.assertIn({"label": "Average ticket (without tips)", "value": "17.67"}, totals)
		self.assertIn({"label": "of which tips", "value": "7.00"}, totals)
		who = next(s for s in report["sections"] if s["title"] == "Tips to hand out")["rows"]
		self.assertEqual(
			[row["value"] for row in who], ["5.00", "2.00", "7.00"], "each person's part, then the total"
		)

	def test_a_ticket_with_no_tip_says_none_and_keeps_its_average(self):
		report = eod_report.build_ticket_report(self._closing_doc())
		labels = self._labels(report)

		self.assertNotIn("of which tips", labels)
		self.assertNotIn("Tips to hand out", [section["title"] for section in report["sections"]])
		self.assertIn("Average ticket (without tips)", labels)

	# ------------------------------------------------------------------------------------------------ the A4 sheet
	def _sheet(self, doc):
		# The format of the app as it stands, not the copy a site holds until its next migration
		path = frappe.get_app_path(
			"pos_next", "pos_next", "print_format", "pos_next_eod_report", "pos_next_eod_report.json"
		)
		with open(path) as handle:
			html = json.load(handle)["html"]
		frappe.form_dict["paper"] = "a4"
		try:
			return frappe.render_template(html, {"doc": doc, "_": frappe._})
		finally:
			frappe.form_dict.pop("paper", None)

	def test_the_sheet_says_the_tips_and_the_average_ticket(self):
		self._tips()
		sheet = self._sheet(self._closing_doc())

		self.assertIn("Average ticket (without tips)", sheet)
		self.assertIn("17.67", sheet)
		self.assertEqual(sheet.count("of which tips"), 3)
		self.assertIn("Tips to hand out", sheet)

	def test_a_sheet_with_no_tip_says_none(self):
		sheet = self._sheet(self._closing_doc())

		self.assertNotIn("of which tips", sheet)
		self.assertNotIn("Tips to hand out", sheet)
		self.assertIn("Average ticket (without tips)", sheet)

	# ------------------------------------------------------------------------------------------------ the opening line
	def test_the_opening_line_is_said_for_cash_and_not_for_a_card_with_nothing_in_it(self):
		doc = self._closing_doc()
		openings = [row["label"] for row in self._rows(eod_report.build_ticket_report(doc), "Payments")]

		# The cash block says its opening, the card block does not
		self.assertEqual(openings.count("Opening"), 1)
		self.assertEqual(self._sheet(doc).count("Opening"), 1)

	def test_a_card_that_was_given_an_opening_amount_says_it(self):
		doc = self._closing_doc(opening_of_card=50)
		openings = [row["label"] for row in self._rows(eod_report.build_ticket_report(doc), "Payments")]

		self.assertEqual(openings.count("Opening"), 2)
		self.assertEqual(self._sheet(doc).count("Opening"), 2)

	def _rows(self, report, title):
		return [
			row
			for section in report["sections"]
			if section["title"] == title
			for row in section["rows"]
			if "label" in row
		]
