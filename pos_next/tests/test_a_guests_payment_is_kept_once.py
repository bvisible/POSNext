# //// Neoffice — added file (no upstream equivalent).
"""What a guest paid from the phone stays on the order once, whatever the waiter adds afterwards (NeoResto, 24.12.2026).

The till saves a table's order with « Validate », whose payload says nothing of the payments: the payments are taken at the end. The save keeps what a guest paid meanwhile
(`invoices._guest_payments_to_keep`) and puts it back after the order was rewritten. When the payload names no payment, nothing had been rewritten.

The suite builds its own restaurant, till, menu and orders and rolls everything back.
"""

import json

import frappe
from frappe.tests.roles import as_role
from frappe.utils import flt

from pos_next.api import invoices
from pos_next.tests.test_the_notes_of_a_table import NotesCase
from pos_next.tests.test_till_writes_need_the_till import TILL, _sale


class TestAGuestsPaymentIsKeptOnce(NotesCase):
	def setUp(self):
		super().setUp()
		self.order = self.validate([self.line(self.soup), self.line(self.penne)])
		# A guest of the table pays 8 of the 20 from the phone: the row the payment books on the draft
		doc = frappe.get_doc("Sales Invoice", self.order)
		doc.append("payments", {"mode_of_payment": self.fx.mode, "amount": 8})
		doc.flags.ignore_permissions = True
		doc.save()

	def validate(self, lines, name=None):
		"""« Validate », as the till sends it: the lines, and no word about the payments."""
		payload = _sale(self.fx, items=lines, restaurant_table=self.table_a, kds_status="Pending")
		payload.pop("payments", None)
		if name:
			payload["name"] = name
		with as_role("cashier", email=TILL):
			return invoices.update_invoice(json.dumps(payload))["name"]

	def paid(self):
		return [
			flt(row.amount)
			for row in frappe.get_doc("Sales Invoice", self.order).payments
			if flt(row.amount)
		]

	def test_a_round_added_after_the_payment_leaves_it_as_it_was(self):
		self.assertEqual(self.paid(), [8])

		self.validate([self.line(self.soup, "Pending"), self.line(self.penne, "Pending"), self.line(self.cola)], self.order)

		self.assertEqual(self.items_of(self.order), [self.soup, self.penne, self.cola])
		self.assertEqual(self.paid(), [8])

	def test_two_rounds_after_the_payment_leave_it_as_it_was(self):
		lines = [self.line(self.soup, "Pending"), self.line(self.penne, "Pending"), self.line(self.cola)]
		self.validate(lines, self.order)
		self.validate([*lines[:2], self.line(self.cola, "Pending"), self.line(self.soup)], self.order)

		self.assertEqual(self.paid(), [8])

	def test_a_payload_that_names_the_tills_own_payments_keeps_the_guests_beside_them(self):
		"""The draft step of a payment names what the till takes: the guest's stays, once."""
		account = frappe.db.get_value(
			"Mode of Payment Account", {"parent": self.fx.mode, "company": self.fx.company}, "default_account"
		)
		card = {
			"doctype": "Mode of Payment",
			"mode_of_payment": "_Test GP Card",
			"type": "Bank",
			"accounts": [{"company": self.fx.company, "default_account": account}],
		}
		other = frappe.get_doc(card).insert(ignore_permissions=True)
		payload = _sale(
			self.fx,
			items=[self.line(self.soup, "Pending"), self.line(self.penne, "Pending")],
			restaurant_table=self.table_a,
			payments=[{"mode_of_payment": other.name, "amount": 12}],
			name=self.order,
		)
		with as_role("cashier", email=TILL):
			invoices.update_invoice(json.dumps(payload))

		self.assertCountEqual(self.paid(), [8, 12])
