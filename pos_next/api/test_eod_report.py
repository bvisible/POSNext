# //// Neoffice — added file (no upstream equivalent): tests for pos_next/api/eod_report.py
# //// (neoffice-maintenance#1235).
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import frappe

from pos_next import closing_figures
from pos_next.api import eod_report


class TestEodReport(unittest.TestCase):
	def test_recipients_accept_commas_semicolons_and_newlines(self):
		result = eod_report._parse_recipients("a@example.com; b@example.com\nc@example.com")
		self.assertEqual(result, ["a@example.com", "b@example.com", "c@example.com"])

	def test_a_malformed_address_is_refused(self):
		with self.assertRaises(frappe.exceptions.ValidationError):
			eod_report._parse_recipients("not-an-address")

	@patch("pos_next.api.eod_report.frappe.db.get_value")
	def test_configured_recipients_follow_the_automatic_flag(self, get_value):
		get_value.return_value = SimpleNamespace(eod_email_recipients="a@example.com", eod_email_auto=1)
		self.assertEqual(eod_report._configured_recipients("Till"), (["a@example.com"], True))
		get_value.return_value = None
		self.assertEqual(eod_report._configured_recipients("Till"), ([], False))

	@patch("pos_next.api.eod_report.frappe.set_user_lang")
	@patch("pos_next.api.eod_report._send")
	@patch("pos_next.api.eod_report.attach_pdf")
	@patch("pos_next.api.eod_report._configured_recipients")
	@patch("pos_next.api.eod_report.frappe.db.get_value", return_value="Till")
	def test_after_close_sends_only_when_the_profile_asks(self, _gv, configured, attach, send, _lang):
		configured.return_value = (["a@example.com"], False)
		eod_report.after_close("CLOSE-1")
		attach.assert_called_once_with("CLOSE-1")
		send.assert_not_called()
		configured.return_value = (["a@example.com"], True)
		eod_report.after_close("CLOSE-1")
		send.assert_called_once_with("CLOSE-1", ["a@example.com"])

	@patch("pos_next.api.eod_report.frappe.set_user_lang")
	@patch("pos_next.api.eod_report._send", side_effect=RuntimeError("smtp down"))
	@patch("pos_next.api.eod_report.attach_pdf")
	@patch("pos_next.api.eod_report._configured_recipients", return_value=(["a@example.com"], True))
	@patch("pos_next.api.eod_report.frappe.log_error")
	@patch("pos_next.api.eod_report.frappe.db.get_value", return_value="Till")
	def test_a_mail_failure_never_reaches_the_cashier(self, _gv, log_error, _cfg, _attach, _send, _lang):
		eod_report.after_close("CLOSE-1")
		log_error.assert_called_once()

	def test_the_kept_z_is_written_in_the_language_of_who_closed(self):
		"""A background job starts in English: the Z of a French till was kept in English."""
		self.addCleanup(setattr, frappe.local, "lang", frappe.local.lang)
		frappe.local.lang = "en"
		said = []
		with (
			patch("frappe.translate.get_user_lang", return_value="fr"),
			patch(
				"pos_next.api.eod_report.attach_pdf", side_effect=lambda _name: said.append(frappe.local.lang)
			),
			patch("pos_next.api.eod_report._configured_recipients", return_value=([], False)),
		):
			eod_report.after_close("CLOSE-1")
		self.assertEqual(said, ["fr"])


def _closing_doc(**overrides):
	"""A POS Closing Shift as the report reads it: plain values, child rows as frappe dicts."""
	row = frappe._dict
	doc = row(
		# A document always has its flags: the report reads `flags.is_x_report` since the X ticket (b403d0f3), and a plain
		# dict answers None for them
		flags=row(),
		name="POS-CLO-1",
		company="Test Co",
		pos_profile="Till",
		user="cashier@example.com",
		period_start_date="2026-12-13 08:00:00",
		period_end_date="2026-12-13 18:00:00",
		total_quantity=3,
		net_total=90,
		grand_total=97.2,
		pos_transactions=[row(sales_invoice="SINV-1"), row(sales_invoice="SINV-2")],
		taxes=[row(account_head="VAT 8.1%", rate=8.1, amount=7.2)],
		payment_reconciliation=[
			row(
				mode_of_payment="Cash",
				opening_amount=100,
				expected_amount=150,
				closing_amount=148,
				difference=-2,
			),
			row(
				mode_of_payment="Card",
				opening_amount=0,
				expected_amount=47.2,
				closing_amount=47.2,
				difference=0,
			),
		],
		cash_movements=[],
	)
	doc.update(overrides)
	return doc


def _nothing_of_the_shop(doctype, *args, **kwargs):
	"""No value for a document of the shop; what Frappe reads for itself (the definition of a language) is read for real."""
	if doctype in ("DocType", "Language", "System Settings"):
		return frappe.local.db.__class__.get_value(frappe.local.db, doctype, *args, **kwargs)
	return None


def _report(doc, offered="", paid_online=None):
	items = [{"item_name": "Coffee", "item_code": "COF", "qty": 3, "amount": 90}]
	with (
		patch("pos_next.pos_next.utils.pos_closing_print.get_items_sold", return_value=items),
		# The tips and the average ticket (843457cd) are read from the shift's sales, which these closings have none of: a shift
		# without tips, as the other readers here. Their own tests: test_the_closing_says_its_average_ticket_and_its_tips.
		patch("pos_next.closing_figures.get_closing_figures", return_value=closing_figures.figures_of([])),
		patch("pos_next.offered.get_offered_line", return_value=offered),
		patch("pos_next.paid_online.get_paid_online", return_value=paid_online),
		patch("pos_next.api.eod_report.frappe.db.get_value", side_effect=_nothing_of_the_shop),
	):
		return eod_report.build_ticket_report(doc)


def _rows(report, title):
	return next(section["rows"] for section in report["sections"] if section["title"] == title)


class TestEodReportOnTheTillPrinter(unittest.TestCase):
	"""The report laid out for the till's Star receipt printer (cloudprnt app) says what the print format says."""

	def test_the_roll_ticket_is_the_recap_and_lists_no_item(self):
		# A closing at a busy till sold a hundred different items: their list made a ticket metres long.
		report = _report(_closing_doc())
		self.assertNotIn("Items Sold", [section["title"] for section in report["sections"]])
		self.assertNotIn(
			"Coffee", [row.get("text") for section in report["sections"] for row in section["rows"]]
		)

	def test_the_sections_come_in_the_print_formats_order(self):
		titles = [section["title"] for section in _report(_closing_doc())["sections"]]
		self.assertEqual(
			titles,
			["Session", "Sales Totals", "Taxes", "Payments", "Final Summary"],
		)

	def test_the_totals_carry_the_figures_of_the_shift(self):
		rows = _rows(_report(_closing_doc()), "Sales Totals")
		by_label = {row["label"]: row for row in rows if "label" in row}
		self.assertEqual(by_label["Invoice Count"]["value"], "2")
		self.assertEqual(by_label["Net"]["value"], "90.00")
		self.assertEqual(by_label["Tax"]["value"], "7.20")
		self.assertEqual(by_label["Grand Total"]["value"], "97.20")
		self.assertTrue(by_label["Grand Total"]["bold"])

	def test_the_offered_line_appears_only_when_something_was_offered(self):
		self.assertFalse(any("text" in row for row in _rows(_report(_closing_doc()), "Sales Totals")))
		rows = _rows(_report(_closing_doc(), offered="Offered: 2 items, value CHF 9.00"), "Sales Totals")
		self.assertIn({"text": "Offered: 2 items, value CHF 9.00"}, rows)

	def test_a_short_till_says_short_and_the_summary_adds_up(self):
		report = _report(_closing_doc())
		payments = _rows(report, "Payments")
		self.assertIn({"label": "Difference", "value": "-2.00 SHORT"}, payments)
		summary = {row["label"]: row["value"] for row in _rows(report, "Final Summary")}
		self.assertEqual(
			summary, {"Total Expected": "197.20", "Total Counted": "195.20", "Short / Over": "-2.00"}
		)

	def test_what_was_paid_online_is_a_line_of_the_payments(self):
		report = _report(_closing_doc(), paid_online={"label": "Paid online, not counted", "amount": 12.5})
		self.assertIn({"label": "Paid online, not counted", "value": "12.50"}, _rows(report, "Payments"))

	def test_the_cash_movements_have_a_section_only_when_there_are_some(self):
		self.assertNotIn("Cash Movements", [s["title"] for s in _report(_closing_doc())["sections"]])
		movement = frappe._dict(operation="Float", note="Change", direction="In", amount=50)
		rows = _rows(_report(_closing_doc(cash_movements=[movement])), "Cash Movements")
		self.assertIn({"label": "Change", "value": "+50.00"}, rows)
		self.assertIn({"label": "Cash In", "value": "50.00"}, rows)
		self.assertIn({"label": "Cash Out", "value": "0.00"}, rows)

	def test_the_ticket_is_queued_for_the_till_of_the_shift_behind_the_till_gate(self):
		fake = MagicMock()
		fake.print_report.return_value = {"success": True, "printer": "Star"}
		doc = _closing_doc()
		with (
			patch.dict(sys.modules, {"cloudprnt": MagicMock(), "cloudprnt.report_ticket": fake}),
			patch("pos_next.api.eod_report._require_closing_shift_access") as gate,
			# Not a reader of the document in the desk: the till's own rule answers. A closing made alone has no batch.
			patch("pos_next.api.open_shifts._reads", return_value=False),
			patch(
				"pos_next.api.open_shifts.frappe.db.get_value",
				return_value=frappe._dict(pos_profile="Till", closing_batch=None, docstatus=1),
			),
			patch("pos_next.api.eod_report.frappe.get_doc", return_value=doc),
			patch("pos_next.api.eod_report.build_ticket_report", return_value={"title": "T"}),
		):
			result = eod_report.print_on_till_printer("POS-CLO-1")
		gate.assert_called_once_with("POS-CLO-1")
		fake.print_report.assert_called_once_with(
			{"title": "T"}, "Till", reference_doctype="POS Closing Shift", reference_name="POS-CLO-1"
		)
		self.assertEqual(result["printer"], "Star")

	def test_a_refused_gate_queues_nothing(self):
		fake = MagicMock()
		with (
			patch.dict(sys.modules, {"cloudprnt": MagicMock(), "cloudprnt.report_ticket": fake}),
			patch(
				"pos_next.api.eod_report._require_closing_shift_access",
				side_effect=frappe.PermissionError,
			),
			self.assertRaises(frappe.PermissionError),
		):
			eod_report.print_on_till_printer("POS-CLO-1")
		fake.print_report.assert_not_called()


class TestEodReportOnA4(unittest.TestCase):
	def test_the_paper_is_a4_inside_the_block_and_back_as_it_was_after(self):
		frappe.local.form_dict = frappe._dict()
		with eod_report._on_a4():
			self.assertEqual(frappe.form_dict.get("paper"), "a4")
		self.assertNotIn("paper", frappe.form_dict)
		frappe.form_dict["paper"] = "roll"
		with eod_report._on_a4():
			self.assertEqual(frappe.form_dict.get("paper"), "a4")
		self.assertEqual(frappe.form_dict.get("paper"), "roll")

	def test_the_paper_is_put_back_when_the_render_fails(self):
		frappe.local.form_dict = frappe._dict()
		with self.assertRaises(RuntimeError), eod_report._on_a4():
			raise RuntimeError("render failed")
		self.assertNotIn("paper", frappe.form_dict)
