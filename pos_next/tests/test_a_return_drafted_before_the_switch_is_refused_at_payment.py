# //// Neoffice — added file (no upstream equivalent).
"""A return drafted while the till took returns is refused at payment once its box is unticked (bvisible/neoffice-maintenance#3063).

« Returns are allowed » unticked, the till's payment (submit_invoice) of a return is refused. The payload the till sends at payment
may name the draft and say nothing of a return: the gate reads the draft it names (invoices._require_till_document, the stored
`is_return`). Without that reading, a draft saved before the switch was turned off would be paid back after it. Played by the
till's cashier; the scenery is the takeaway tax suite's, as in test_a_till_that_allows_no_return_takes_none. Rolled back.
"""

import json

import frappe
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase

from pos_next.api import invoices
from pos_next.tests import test_a_till_that_allows_no_return_takes_none as base
from pos_next.tests.test_takeaway_tax_category import TakeawayTill
from pos_next.tests.test_till_writes_need_the_till import TILL


class TestAReturnDraftedBeforeTheSwitchIsRefusedAtPayment(TakeawayTill, FrappeTestCase):
	allow_returns = base.TestATillThatAllowsNoReturnTakesNone.allow_returns
	sold = base.TestATillThatAllowsNoReturnTakesNone.sold
	the_return_of = base.TestATillThatAllowsNoReturnTakesNone.the_return_of

	def test_a_return_drafted_before_the_switch_is_not_paid_after_it(self):
		self.allow_returns(1)
		sold = self.sold()
		with as_role(TILL):
			draft = invoices.update_invoice(json.dumps(self.the_return_of(sold)))
		self.assertEqual(frappe.db.get_value("Sales Invoice", draft["name"], "is_return"), 1)
		self.allow_returns(0)
		# what the till sends at payment: the draft by its name, nothing that says it is a return
		payment = {
			"doctype": "Sales Invoice",
			"name": draft["name"],
			"pos_profile": self.till,
			"payments": self.the_return_of(sold)["payments"],
		}
		with as_role(TILL):
			self.assertRaises(
				frappe.ValidationError, invoices.submit_invoice, invoice=json.dumps(payment), data="{}"
			)
		self.assertEqual(frappe.db.get_value("Sales Invoice", draft["name"], "docstatus"), 0)
