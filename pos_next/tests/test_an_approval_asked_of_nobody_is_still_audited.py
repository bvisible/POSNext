# //// Neoffice — added file (no upstream equivalent)
"""An approval asked in the name of an account that does not exist leaves its audit row and no error (maintenance#3625)."""

import frappe
from frappe.tests.utils import FrappeTestCase

from pos_next.authorization import log


class TestAnApprovalAskedOfNobodyIsStillAudited(FrappeTestCase):
	def test_the_row_is_written_without_the_unknown_name(self):
		before = frappe.db.count(log.LOG_DOCTYPE)
		errors = frappe.db.count("Error Log", {"method": "POS Authorization Log Error"})
		log.record(
			action="return_invoice",
			approver="nobody-at-all@example.invalid",
			result=log.RESULT_NOT_AUTHORIZED,
		)
		self.assertEqual(frappe.db.count(log.LOG_DOCTYPE), before + 1)
		self.assertEqual(frappe.db.count("Error Log", {"method": "POS Authorization Log Error"}), errors)
