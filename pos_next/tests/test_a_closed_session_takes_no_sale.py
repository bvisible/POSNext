# //// Neoffice — added file (no upstream equivalent).
"""A closed session takes no new sale (14.12.2026).

A screen left open keeps its session in memory: after the till manager closed every session, a cashier's screen still sold, and
the sale was in no closing and no recap. The server now refuses it and the till opens a new session. Money already received is
never refused: a sale made offline before the closing still comes in, and a sale already submitted is still answered.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

from pos_next.api import invoices, shifts
from pos_next.tests.test_till_closing_needs_the_till import _closing
from pos_next.tests.test_till_writes_need_the_till import (
	CASHIER_ROLE,
	OTHER_TILL,
	TILL,
	_sale,
	_till_fixture,
	_user,
)

OFFLINE_ID = "pos_offline_closed_session_test"
REQUEST_ID = "pos_online_closed_session_test"


class TestAClosedSessionTakesNoSale(FrappeTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		self.account_flag = frappe.flags.ignore_account_permission
		# update_invoice commits (restaurant fields): a no-op here keeps the test inside the transaction tearDown rolls back
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		_user(TILL, [CASHIER_ROLE], "System User")
		# The fixture assigns a second till to this account
		_user(OTHER_TILL, ["Blogger"], "System User")
		self.fx = _till_fixture()
		frappe.set_user(TILL)
		self.shift = self._open_session()

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		frappe.flags.ignore_account_permission = self.account_flag

	def _open_session(self):
		opened = shifts.create_opening_shift(
			self.fx.profile,
			self.fx.company,
			json.dumps([{"mode_of_payment": self.fx.mode, "opening_amount": 50}]),
		)
		return opened["pos_opening_shift"]["name"]

	def _close_session(self):
		shifts.submit_closing_shift(json.dumps(_closing(TILL, self.shift, self.fx)))
		frappe.set_user(TILL)
		self.assertEqual(frappe.db.get_value("POS Opening Shift", self.shift, "status"), "Closed")

	def _cart(self, shift=None, **changes):
		return _sale(self.fx, posa_pos_opening_shift=shift or self.shift, **changes)

	def _sales(self):
		return frappe.db.count("Sales Invoice", {"pos_profile": self.fx.profile})

	def _assert_refused_as_closed(self, call, *args, **kwargs):
		before = self._sales()
		with self.assertRaises(frappe.ValidationError) as refused:
			call(*args, **kwargs)
		self.assertEqual(type(refused.exception).__name__, "ShiftClosedError")
		self.assertEqual(self._sales(), before)

	def test_saving_a_sale_on_a_closed_session_is_refused(self):
		self._close_session()

		self._assert_refused_as_closed(invoices.update_invoice, json.dumps(self._cart()))

	def test_a_whole_cart_paid_on_a_closed_session_is_refused(self):
		self._close_session()
		cart = self._cart()

		self._assert_refused_as_closed(
			invoices.submit_invoice,
			invoice=json.dumps(cart),
			data=json.dumps({"client_request_id": REQUEST_ID}),
		)
		# The refusal does not stop the same payment in the next session
		paid = invoices.submit_invoice(
			invoice=json.dumps(self._cart(self._open_session())),
			data=json.dumps({"client_request_id": REQUEST_ID}),
		)
		self.assertEqual(paid["status"], 1)

	def test_a_draft_that_outlived_its_session_is_not_paid_on_it(self):
		draft = invoices.update_invoice(json.dumps(self._cart()))["name"]
		# This till does not delete its drafts at closing: the order stays, as a table's order does
		self._close_session()
		self.assertEqual(frappe.db.get_value("Sales Invoice", draft, "docstatus"), 0)

		self._assert_refused_as_closed(
			invoices.submit_invoice,
			invoice=json.dumps({"doctype": "Sales Invoice", "name": draft}),
			data="{}",
		)
		self.assertEqual(frappe.db.get_value("Sales Invoice", draft, "docstatus"), 0)

		# The same draft, saved again from the new session, is paid in it
		new_shift = self._open_session()
		invoices.update_invoice(json.dumps(self._cart(new_shift, name=draft)))
		invoices.submit_invoice(invoice=json.dumps({"doctype": "Sales Invoice", "name": draft}), data="{}")
		self.assertEqual(
			frappe.db.get_value("Sales Invoice", draft, ["docstatus", "posa_pos_opening_shift"]),
			(1, new_shift),
		)

	def test_a_sale_made_offline_still_comes_in_after_the_closing(self):
		self._close_session()
		replay = {"invoice": self._cart(offline_id=OFFLINE_ID), "data": {"sales_team": []}}

		synced = invoices.submit_invoice(data=json.dumps(replay))

		self.assertEqual(synced["status"], 1)

	def test_a_sale_already_paid_is_still_answered_after_the_closing(self):
		draft = invoices.update_invoice(json.dumps(self._cart()))["name"]
		call = {
			"invoice": json.dumps({"doctype": "Sales Invoice", "name": draft}),
			"data": json.dumps({"client_request_id": REQUEST_ID}),
		}
		invoices.submit_invoice(**call)
		self._close_session()

		# The till lost the answer and asks again
		again = invoices.submit_invoice(**call)

		self.assertEqual(again["name"], draft)
