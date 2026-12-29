# //// Neoffice — added file (no upstream equivalent).
"""The X ticket: what the shift holds so far, printed before the closing, closing nothing (14.12.2026).

A cashier asked for « a result ticket (X) before validating (Z) »: the figures the closing dialog shows, on paper, while the shift stays
open. It reads the same figures as the closing, says the expected amounts and not a count (nothing is counted yet, so no difference),
names no closing (none exists), and writes nothing: no closing, the shift still open, a bill printed and not paid yet left as it is
where the closing would submit it. A till that hides the expected amounts (the blind count) gives it to a till manager only.
"""

import json
import sys
import types
from unittest.mock import patch

import frappe
from frappe import _
from frappe.tests.utils import FrappeTestCase

from pos_next.api import eod_report, shifts
from pos_next.tests.test_the_closing_report_belongs_to_its_cashier import _open
from pos_next.tests.test_till_closing_needs_the_till import (
	CASHIER_ROLE,
	DESK,
	MANAGER,
	MANAGER_ROLE,
	OTHER_TILL,
	PROFILE,
	TILL,
	_as,
	_closing,
	_draft,
	_till,
)
from pos_next.tests.test_till_writes_need_the_till import _user


def _labels(report):
	return [row.get("label") or row.get("text") for section in report["sections"] for row in section["rows"]]


class TestTheXTicketSaysTheShiftSoFarAndClosesNothing(FrappeTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		_user(TILL, [CASHIER_ROLE], "System User")
		_user(OTHER_TILL, [CASHIER_ROLE], "System User")
		_user(DESK, [CASHIER_ROLE], "System User")
		_user(MANAGER, [MANAGER_ROLE], "System User")
		self.till = _till()
		self.shift = _open(TILL, self.till)
		self.other_shift = _open(OTHER_TILL, self.till)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()

	def _x_doc(self, user=TILL, shift=None):
		return _as(user, eod_report._the_shift_so_far, shift or self.shift)

	def _hide_expected_amounts(self):
		# The till has its POS Settings, made with its profile
		frappe.db.set_value(
			"POS Settings", {"pos_profile": PROFILE}, {"enabled": 1, "hide_expected_amount": 1}
		)

	# ------------------------------------------------------------------------------------------------ what it says
	def test_it_says_the_expected_amounts_and_no_count_and_no_closing(self):
		report = eod_report.build_ticket_report(self._x_doc())
		labels = _labels(report)

		self.assertEqual(report["title"], _("X REPORT (SHIFT NOT CLOSED)"))
		self.assertIn(_("Expected"), labels)
		self.assertIn(_("Total Expected"), labels)
		self.assertIn(_("Opening Shift"), labels)
		for said in ("Counted", "Difference", "Total Counted", "Short / Over", "Closed", "Closing Shift"):
			with self.subTest(said=said):
				self.assertNotIn(_(said), labels)
		self.assertIn(_("The shift is still open: nothing was closed."), report["footer"])

	def _papers(self, counted):
		"""The roll and the A4 layout of an X printed while the closing window holds these amounts."""
		doc = _as(TILL, eod_report._the_shift_so_far, self.shift, counted)
		html = frappe.render_template(self._layout(), {"doc": doc, "no_letterhead": 1})
		rows = [
			(row.get("label"), row.get("value"))
			for section in eod_report.build_ticket_report(doc)["sections"]
			for row in section["rows"]
		]
		return doc, rows, html

	def test_an_amount_typed_in_the_closing_window_is_said_as_provisional(self):
		# Asked on 22.12.2026: what is missing is looked for before the closing, while it can still be put right
		_doc, rows, html = self._papers(json.dumps({self.till.mode: 18}))

		self.assertEqual(rows.count((_("Counted (provisional)"), "18.00")), 2)  # the payment, then the total
		self.assertIn((_("Difference"), f"-2.00 {_('SHORT')}"), rows)
		self.assertIn((_("Short / Over"), "-2.00"), rows)
		self.assertEqual(html.count(f">{_('Counted (provisional)')}<"), 2)
		self.assertIn(_("X REPORT (SHIFT NOT CLOSED)"), html)
		for said in ("Counted", "Total Counted"):
			with self.subTest(said=said):
				self.assertNotIn(_(said), [label for label, _value in rows])
				self.assertNotIn(f">{_(said)}<", html)

	def test_a_method_still_to_count_holds_the_total_back(self):
		doc = self._x_doc()
		doc.append(
			"payment_reconciliation", {"mode_of_payment": "Card", "opening_amount": 0, "expected_amount": 30}
		)
		eod_report._put_the_count_on(doc, {self.till.mode: 18})
		labels = _labels(eod_report.build_ticket_report(doc))
		html = frappe.render_template(self._layout(), {"doc": doc, "no_letterhead": 1})

		self.assertEqual(labels.count(_("Counted (provisional)")), 1)
		self.assertNotIn(_("Short / Over"), labels)
		self.assertEqual(html.count(f">{_('Counted (provisional)')}<"), 1)
		self.assertNotIn(f">{_('Short / Over')}<", html)

	def test_the_zero_of_a_method_that_expects_nothing_is_no_count(self):
		doc = self._x_doc()
		doc.append("payment_reconciliation", {"mode_of_payment": "Card", "expected_amount": 0})

		eod_report._put_the_count_on(doc, {"Card": 0, self.till.mode: ""})

		self.assertEqual(doc.flags.counted_so_far, [])
		self.assertNotIn(_("Counted (provisional)"), _labels(eod_report.build_ticket_report(doc)))

	def test_a_till_that_hides_the_expected_amounts_still_refuses_the_x_to_its_cashier(self):
		self._hide_expected_amounts()

		with self.assertRaises(frappe.PermissionError):
			self._papers({self.till.mode: 18})

	def test_it_reads_the_figures_the_closing_dialog_reads(self):
		on_screen = _as(TILL, shifts.get_closing_shift_data, self.shift)
		said = {
			row.mode_of_payment: row.expected_amount for row in self._x_doc().get("payment_reconciliation")
		}

		self.assertEqual(
			said,
			{row["mode_of_payment"]: row["expected_amount"] for row in on_screen["payment_reconciliation"]},
		)
		self.assertEqual(said[self.till.mode], 20)

	def test_the_closing_report_keeps_its_own_words(self):
		closing = _as(TILL, shifts.submit_closing_shift, json.dumps(_closing(TILL, self.shift, self.till)))[
			"name"
		]
		doc = frappe.get_doc("POS Closing Shift", closing)
		report = eod_report.build_ticket_report(doc)
		labels = _labels(report)

		self.assertEqual(report["title"], _("END-OF-DAY REPORT"))
		for said in ("Counted", "Difference", "Total Counted", "Closed", "Closing Shift"):
			with self.subTest(said=said):
				self.assertIn(_(said), labels)
		html = frappe.render_template(
			frappe.db.get_value("Print Format", eod_report.EOD_PRINT_FORMAT, "html"), {"doc": doc}
		)
		self.assertIn(_("END-OF-DAY REPORT"), html)
		self.assertIn(_("Counted"), html)
		self.assertNotIn(_("X REPORT (SHIFT NOT CLOSED)"), html)

	def test_the_a4_sheet_says_it_too(self):
		html = _as(TILL, eod_report.get_x_report_html, self.shift)["html"]

		self.assertIn(_("X REPORT (SHIFT NOT CLOSED)"), html)
		self.assertIn(self.shift, html)
		self.assertIn("size: A4", html)
		for said in ("Counted", "Difference", "Closing Shift"):
			with self.subTest(said=said):
				self.assertNotIn(f">{_(said)}<", html)
		self.assertNotIn(_("END-OF-DAY REPORT"), html)

	def _layout(self):
		"""The print format as the repository ships it (the database holds it only after a migrate or a reload-doc)."""
		path = frappe.get_app_path(
			"pos_next", "pos_next", "print_format", "pos_next_eod_report", "pos_next_eod_report.json"
		)
		with open(path) as handle:
			return json.load(handle)["html"]

	def test_no_paper_lists_the_items_sold(self):
		# The roll, the A4 sheet and the PDF are the recap: a busy till sells a hundred different items, and their list made the ticket metres long.
		doc = self._x_doc()
		doc.flags.is_x_report = True

		for paper in ("", "a4"):
			with self.subTest(paper=paper), patch.dict(frappe.local.form_dict, {"paper": paper}):
				html = frappe.render_template(self._layout(), {"doc": doc, "no_letterhead": 1})
				self.assertNotIn(_("Items Sold"), html)
				self.assertIn(_("Final Summary"), html)

	def test_the_papers_name_the_person_and_not_the_address_of_her_account(self):
		# Seen on a printed X and Z on 29.12.2026: « Caissier » and « Imprimé par » were followed by an e-mail address, where her receipts say her name
		frappe.db.set_value(
			"User", TILL, {"first_name": "Ana", "last_name": "Tablette", "full_name": "Ana Tablette"}
		)
		frappe.local.fullnames = {}
		self.addCleanup(setattr, frappe.local, "fullnames", {})
		doc = self._x_doc()
		doc.flags.is_x_report = True

		report = _as(TILL, eod_report.build_ticket_report, doc)
		said = {row.get("label"): row.get("value") for row in report["sections"][0]["rows"]}
		self.assertEqual(said[_("Cashier")], "Ana Tablette")
		self.assertIn(f"{_('Printed by')} Ana Tablette", report["footer"])
		html = _as(TILL, frappe.render_template, self._layout(), {"doc": doc, "no_letterhead": 1})
		self.assertIn("Ana Tablette", html)
		self.assertNotIn(TILL, json.dumps(report, default=str) + html)

	def test_the_ticket_for_the_receipt_printer_lists_no_item(self):
		report = eod_report.build_ticket_report(self._x_doc())

		self.assertNotIn(_("Items Sold"), [section["title"] for section in report["sections"]])

	# ------------------------------------------------------------------------------------------------ what it writes
	def test_it_closes_nothing_and_leaves_a_printed_bill_as_it_is(self):
		bill = _draft(self.shift, self.till)
		frappe.db.set_value("Sales Invoice", bill, "posa_is_printed", 1)
		closings = frappe.db.count("POS Closing Shift", {"pos_profile": PROFILE})

		report = eod_report.build_ticket_report(self._x_doc())

		self.assertEqual(frappe.db.count("POS Closing Shift", {"pos_profile": PROFILE}), closings)
		opening = frappe.db.get_value(
			"POS Opening Shift", self.shift, ["status", "pos_closing_shift"], as_dict=True
		)
		self.assertEqual((opening.status, opening.pos_closing_shift), ("Open", None))
		# The closing would submit this bill; the X ticket says it waits and counts nothing for it
		self.assertEqual(frappe.db.get_value("Sales Invoice", bill, "docstatus"), 0)
		self.assertIn(_("Bills printed, not paid yet (not counted): {0}").format(1), _labels(report))

	def test_a_shift_with_no_printed_bill_says_nothing_of_them(self):
		_draft(self.shift, self.till)

		self.assertFalse(
			[
				line
				for line in _labels(eod_report.build_ticket_report(self._x_doc()))
				if "not paid yet" in line
			]
		)

	def test_a_closed_shift_has_no_x_ticket(self):
		_as(
			OTHER_TILL,
			shifts.submit_closing_shift,
			json.dumps(_closing(OTHER_TILL, self.other_shift, self.till)),
		)

		with self.assertRaises(frappe.ValidationError):
			self._x_doc(OTHER_TILL, self.other_shift)

	# ------------------------------------------------------------------------------------------------ whose it is
	def test_a_colleague_and_an_unassigned_cashier_ask_for_nothing(self):
		for user in (OTHER_TILL, DESK):
			for call in (eod_report.print_x_on_till_printer, eod_report.get_x_report_html):
				with self.subTest(user=user, call=call.__name__), self.assertRaises(frappe.PermissionError):
					_as(user, call, self.shift)

	def test_a_till_manager_asks_for_any_shift(self):
		for shift in (self.shift, self.other_shift):
			with self.subTest(shift=shift):
				self.assertIn(shift, _as(MANAGER, eod_report.get_x_report_html, shift)["html"])

	def test_a_till_that_hides_the_expected_amounts_gives_the_x_ticket_to_its_manager_only(self):
		self._hide_expected_amounts()

		with self.assertRaises(frappe.PermissionError):
			self._x_doc(TILL)
		self.assertTrue(self._x_doc(MANAGER, self.shift))

	# ------------------------------------------------------------------------------------------------ the receipt printer
	def test_the_ticket_goes_to_the_printer_of_the_till(self):
		queued = []

		def print_report(report, pos_profile, reference_doctype=None, reference_name=None):
			queued.append((report["title"], pos_profile, reference_doctype, reference_name))
			return {"success": True, "printer": "test printer"}

		fake = types.ModuleType("cloudprnt.report_ticket")
		fake.print_report = print_report
		with patch.dict(
			sys.modules, {"cloudprnt": types.ModuleType("cloudprnt"), "cloudprnt.report_ticket": fake}
		):
			done = _as(TILL, eod_report.print_x_on_till_printer, self.shift)

		self.assertTrue(done["success"])
		self.assertEqual(
			queued, [(_("X REPORT (SHIFT NOT CLOSED)"), PROFILE, "POS Opening Shift", self.shift)]
		)
