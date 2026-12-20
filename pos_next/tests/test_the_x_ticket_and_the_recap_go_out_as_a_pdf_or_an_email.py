# //// Neoffice — added file (no upstream equivalent).
"""The X ticket and the recap of the whole till go out as a PDF and by e-mail too (20.12.2026).

A till worked from a Mac at the office has no receipt printer: the cashier asked for the X ticket as a file to keep and as a mail to the
boss, as the closing report already goes. The PDF is the A4 sheet; the mail carries it. The access is the one of the paper: the X ticket
of a shift is its cashier's (or a till manager's where the expected amounts are hidden), the recap of the whole till is a till manager's.
"""

from unittest.mock import patch

import frappe
from frappe import _
from frappe.tests.utils import FrappeTestCase

from pos_next.api import eod_report, open_shifts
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
	_till,
)
from pos_next.tests.test_till_writes_need_the_till import _user

PDF = b"%PDF-1.4 the sheet"


class TestTheXTicketAndTheRecapGoOutAsAPdfOrAnEmail(FrappeTestCase):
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
		# The renderer (wkhtmltopdf) is not what is tested: what it is given, and what is done with its file, is.
		self.rendered = []
		pdf = patch.object(eod_report, "get_pdf", side_effect=lambda html: self.rendered.append(html) or PDF)
		pdf.start()
		self.addCleanup(pdf.stop)
		# The recap sheet is made by Chrome (its own paper and margins): the same stand-in, which also keeps the options it was given
		self.chrome_options = []
		chrome = patch.object(
			eod_report,
			"chrome_pdf",
			side_effect=lambda html, options: self.rendered.append(html)
			or self.chrome_options.append(options)
			or PDF,
		)
		chrome.start()
		self.addCleanup(chrome.stop)
		self.mails = []
		sendmail = patch.object(frappe, "sendmail", side_effect=lambda **kwargs: self.mails.append(kwargs))
		sendmail.start()
		self.addCleanup(sendmail.stop)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		frappe.local.response.pop("filecontent", None)

	# ------------------------------------------------------------------------------------------------ the X ticket as a file
	def test_the_x_ticket_is_downloaded_as_the_a4_sheet(self):
		_as(TILL, eod_report.get_x_report_pdf, self.shift)

		self.assertEqual(frappe.local.response.type, "pdf")
		self.assertEqual(frappe.local.response.filecontent, PDF)
		self.assertEqual(frappe.local.response.filename, f"X-{self.shift}.pdf")
		self.assertIn(_("X REPORT (SHIFT NOT CLOSED)"), self.rendered[0])
		self.assertIn("size: A4", self.rendered[0])

	def test_the_x_ticket_of_another_cashiers_shift_is_not_downloaded(self):
		with self.assertRaises(frappe.PermissionError):
			_as(OTHER_TILL, eod_report.get_x_report_pdf, self.shift)
		self.assertEqual(self.rendered, [])

	# ------------------------------------------------------------------------------------------------ the X ticket by e-mail
	def test_the_x_ticket_is_mailed_with_its_pdf(self):
		answer = _as(
			TILL, eod_report.send_x_report_email, self.shift, "boss@example.com; second@example.com", None
		)

		self.assertEqual(answer["recipients"], ["boss@example.com", "second@example.com"])
		mail = self.mails[0]
		self.assertEqual(mail["recipients"], ["boss@example.com", "second@example.com"])
		self.assertEqual(mail["attachments"], [{"fname": f"X-{self.shift}.pdf", "fcontent": PDF}])
		self.assertEqual(
			(mail["reference_doctype"], mail["reference_name"]), ("POS Opening Shift", self.shift)
		)
		self.assertIn(self.shift, mail["subject"])

	def test_a_bad_address_is_refused_and_nothing_is_sent(self):
		with self.assertRaises(frappe.ValidationError):
			_as(TILL, eod_report.send_x_report_email, self.shift, "not an address")
		self.assertEqual(self.mails, [])

	def test_the_x_ticket_of_another_cashiers_shift_is_not_mailed(self):
		with self.assertRaises(frappe.PermissionError):
			_as(OTHER_TILL, eod_report.send_x_report_email, self.shift, "boss@example.com")
		self.assertEqual(self.mails, [])

	def test_the_mail_proposes_the_configured_address_else_the_cashiers_own(self):
		own = frappe.db.get_value("User", TILL, "email")
		self.assertEqual(_as(TILL, eod_report.get_eod_email_defaults, None, self.shift)["recipients"], own)

		frappe.db.set_value(
			"POS Settings",
			{"pos_profile": PROFILE},
			{"enabled": 1, "eod_email_recipients": "boss@example.com"},
		)
		self.assertEqual(
			_as(TILL, eod_report.get_eod_email_defaults, None, self.shift)["recipients"], "boss@example.com"
		)

	# ------------------------------------------------------------------------------------------------ the recap as a file and a mail
	def test_the_recap_is_downloaded_by_a_till_manager_only(self):
		_as(MANAGER, open_shifts.get_recap_pdf, PROFILE)

		self.assertEqual(frappe.local.response.type, "pdf")
		self.assertEqual(frappe.local.response.filecontent, PDF)
		self.assertTrue(frappe.local.response.filename.endswith(".pdf"))
		self.assertIn(_("X RECAP OF ALL SESSIONS (NOT CLOSED)"), self.rendered[0])
		# One upright A4 sheet with a margin on every side, in mm
		self.assertEqual(self.chrome_options[0], open_shifts.RECAP_PDF_OPTIONS)
		self.assertEqual(
			(self.chrome_options[0]["page-width"], self.chrome_options[0]["page-height"]), ("210mm", "297mm")
		)
		with self.assertRaises(frappe.PermissionError):
			_as(TILL, open_shifts.get_recap_pdf, PROFILE)

	def test_the_recap_is_mailed_by_a_till_manager_only(self):
		answer = _as(MANAGER, open_shifts.send_recap_email, PROFILE, "boss@example.com")

		self.assertEqual(answer["recipients"], ["boss@example.com"])
		mail = self.mails[0]
		self.assertEqual(mail["attachments"][0]["fcontent"], PDF)
		self.assertEqual((mail["reference_doctype"], mail["reference_name"]), ("POS Profile", PROFILE))
		with self.assertRaises(frappe.PermissionError):
			_as(TILL, open_shifts.send_recap_email, PROFILE, "boss@example.com")
		self.assertEqual(len(self.mails), 1)

	def test_the_recap_mail_proposes_an_address_to_a_till_manager_only(self):
		own = frappe.db.get_value("User", MANAGER, "email")
		self.assertEqual(
			_as(MANAGER, eod_report.get_eod_email_defaults, None, None, PROFILE)["recipients"], own
		)
		with self.assertRaises(frappe.PermissionError):
			_as(TILL, eod_report.get_eod_email_defaults, None, None, PROFILE)
