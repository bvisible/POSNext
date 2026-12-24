# //// Neoffice — added file (no upstream equivalent).
"""The end-of-day report, the closing and the shift of a cashier belong to that cashier (13.12.2026).

Measured on a site with several cashiers, each closing their own shift:
- a cashier could not e-mail their own report (Frappe's make() asks the cashier role an « email » right on the closing that it does not
  hold, whatever the permission flags say);
- any cashier who may use the till, and a cashier assigned to no till, read, printed and e-mailed the report of a colleague's closing;
- the desk showed a cashier the shifts and closings of every user, printed a colleague's report, and said yes to cancelling it;
- a sale could name a colleague's shift, which then counted money its owner never took.
A till manager keeps every one of those rights.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

from pos_next.api import eod_report, invoices, shifts
from pos_next.tests.test_till_closing_needs_the_till import (
	ADMIN,
	CASHIER_ROLE,
	DESK,
	MANAGER,
	MANAGER_ROLE,
	OTHER_TILL,
	PROFILE,
	TILL,
	_as,
	_closing,
	_till,
)
from pos_next.tests.test_till_writes_need_the_till import _user


def _open(user, till):
	opened = _as(
		user,
		shifts.create_opening_shift,
		PROFILE,
		till.company,
		json.dumps([{"mode_of_payment": till.mode, "opening_amount": 20}]),
	)
	return opened["pos_opening_shift"]["name"]


class TestTheClosingReportBelongsToItsCashier(FrappeTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		_user(TILL, [CASHIER_ROLE], "System User")
		_user(OTHER_TILL, [CASHIER_ROLE], "System User")
		# A desk account that is assigned to no till
		_user(DESK, [CASHIER_ROLE], "System User")
		_user(MANAGER, [MANAGER_ROLE], "System User")
		self.till = _till()
		self.shift = _open(TILL, self.till)
		self.other_shift = _open(OTHER_TILL, self.till)
		self.closing = _as(
			TILL, shifts.submit_closing_shift, json.dumps(_closing(TILL, self.shift, self.till))
		)["name"]
		# The other cashier's shift is closed by the till manager, who counts for them
		self.other_closing = _as(
			MANAGER, shifts.submit_closing_shift, json.dumps(_closing(MANAGER, self.other_shift, self.till))
		)["name"]

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()

	# ------------------------------------------------------------------------------------------------ the e-mail
	def test_a_cashier_mails_their_own_report(self):
		before = frappe.db.count("Communication", {"reference_name": self.closing})
		done = _as(TILL, eod_report.send_eod_email, self.closing, "closereport-to@yopmail.com")

		self.assertTrue(done["success"])
		self.assertEqual(frappe.db.count("Communication", {"reference_name": self.closing}), before + 1)

	def test_a_till_manager_mails_any_report(self):
		done = _as(MANAGER, eod_report.send_eod_email, self.closing, "closereport-to@yopmail.com")

		self.assertTrue(done["success"])

	# ------------------------------------------------------------------------------------------------ whose report it is
	def test_a_colleague_and_an_unassigned_cashier_read_nothing_of_it(self):
		for user in (OTHER_TILL, DESK):
			for label, call, args in (
				("defaults", eod_report.get_eod_email_defaults, (self.closing,)),
				("mail", eod_report.send_eod_email, (self.closing, "closereport-to@yopmail.com")),
				("printer", eod_report.print_on_till_printer, (self.closing,)),
			):
				with self.subTest(user=user, call=label), self.assertRaises(frappe.PermissionError):
					_as(user, call, *args)
		self.assertEqual(frappe.db.count("Communication", {"reference_name": self.closing}), 0)

	def test_a_cashier_reads_the_defaults_of_their_own_closing_and_a_manager_of_any(self):
		_as(TILL, eod_report.get_eod_email_defaults, self.closing)
		_as(MANAGER, eod_report.get_eod_email_defaults, self.closing)
		_as(MANAGER, eod_report.get_eod_email_defaults, self.other_closing)

	# ------------------------------------------------------------------------------------------------ the desk
	def test_a_cashier_lists_their_own_shifts_and_closings_only(self):
		for doctype, own, others in (
			("POS Closing Shift", self.closing, self.other_closing),
			("POS Opening Shift", self.shift, self.other_shift),
		):
			listed = _as(
				TILL, lambda d=doctype: frappe.get_list(d, filters={"pos_profile": PROFILE}, pluck="name")
			)
			with self.subTest(doctype=doctype):
				self.assertIn(own, listed)
				self.assertNotIn(others, listed)

	def test_a_cashier_opens_neither_cancels_nor_amends_a_colleagues_closing(self):
		for ptype in ("read", "write", "cancel", "print"):
			with self.subTest(ptype=ptype):
				self.assertFalse(
					frappe.has_permission("POS Closing Shift", ptype, self.other_closing, user=TILL),
				)
				# //// Neoffice — a closing is cancelled by reopening its day: a till manager does it, no cashier (24.12.2026)
				self.assertEqual(
					frappe.has_permission("POS Closing Shift", ptype, self.closing, user=TILL),
					ptype != "cancel",
				)
				self.assertTrue(
					frappe.has_permission("POS Closing Shift", ptype, self.closing, user=MANAGER),
				)

	def test_a_closing_a_manager_closed_for_a_cashier_is_the_cashiers(self):
		# The closing's user is the one the shift was opened for, whoever closed it (setUp: the manager closed it)
		self.assertEqual(
			frappe.db.get_value("POS Closing Shift", self.other_closing, ["user", "owner"]),
			(OTHER_TILL, MANAGER),
		)
		listed = _as(
			OTHER_TILL,
			lambda: frappe.get_list("POS Closing Shift", filters={"pos_profile": PROFILE}, pluck="name"),
		)

		self.assertEqual(listed, [self.other_closing])
		_as(OTHER_TILL, eod_report.get_eod_email_defaults, self.other_closing)

	def test_a_till_manager_lists_and_reads_every_closing(self):
		listed = _as(
			MANAGER,
			lambda: frappe.get_list("POS Closing Shift", filters={"pos_profile": PROFILE}, pluck="name"),
		)

		self.assertIn(self.closing, listed)
		self.assertIn(self.other_closing, listed)
		self.assertTrue(frappe.has_permission("POS Closing Shift", "read", self.other_closing, user=MANAGER))

	# ------------------------------------------------------------------------------------------------ the sale
	def _cart(self, shift):
		return {
			"doctype": "Sales Invoice",
			"pos_profile": PROFILE,
			"posa_pos_opening_shift": shift,
			"items": [],
		}

	def test_a_sale_cannot_name_a_colleagues_shift(self):
		written = frappe.db.count("Sales Invoice", {"pos_profile": PROFILE})
		for endpoint in (invoices.update_invoice, invoices.submit_invoice):
			with self.subTest(endpoint=endpoint.__name__), self.assertRaises(frappe.PermissionError):
				_as(TILL, endpoint, json.dumps(self._cart(self.other_shift)))
		self.assertEqual(frappe.db.count("Sales Invoice", {"pos_profile": PROFILE}), written)

	def test_a_sale_may_name_the_shift_of_the_caller_and_a_manager_any(self):
		# The gate lets these through: what comes next is the cart's own business (an empty cart is refused later, for that)
		for user, shift in ((TILL, self.shift), (MANAGER, self.other_shift)):
			with self.subTest(user=user):
				_as(user, invoices._require_till_document, self._cart(shift))
