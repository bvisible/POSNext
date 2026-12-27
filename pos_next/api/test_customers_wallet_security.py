# Copyright (c) 2026, BrainWise and contributors
# For license information, please see license.txt

from __future__ import annotations

from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

# //// Neoffice — upstream's wallet trials are out: our wallet has its own suites
from pos_next.api import customers


class TestCustomersAndWalletSecurity(FrappeTestCase):
	# //// Neoffice — upstream's test_get_customers_rejects_non_positive_and_caps_large_limit is out: our till asks for every customer (test_customer_search_security)

	def test_get_customers_enforces_pos_profile_and_customer_read_permission(self):
		with (
			patch("pos_next.api.customers.ensure_desk_user", return_value="cashier@example.com"),
			patch(
				"pos_next.api.customers.ensure_pos_user",
				side_effect=frappe.PermissionError("No access"),
			),
		):
			# //// Neoffice — the list of customers has its own gate (test_customer_search_security)
			with self.assertRaises(frappe.PermissionError):
				customers.create_customer("Jane Doe", pos_profile="Other POS")
			with self.assertRaises(frappe.PermissionError):
				customers.update_customer("CUST-001", customer_name="Jane Doe", pos_profile="Other POS")

		with (
			patch("pos_next.api.customers.ensure_desk_user", return_value="cashier@example.com"),
			patch("pos_next.api.customers.ensure_pos_user", return_value="cashier@example.com"),
			patch("pos_next.api.customers.frappe.has_permission", return_value=False),
		):
			with self.assertRaises(frappe.PermissionError):
				customers.get_customers(pos_profile="Main POS")

	def test_get_customer_details_enforces_permission_and_filters_fields(self):
		full_doc = frappe._dict(
			name="CUST-001",
			customer_name="Jane Doe",
			mobile_no="123456",
			email_id="jane@example.com",
			disabled=0,
			tax_id="SECRET-TAX-999",
			credit_limits=[{"credit_limit": 50000}],
			accounts=[{"account": "Secret AR"}],
			owner="Administrator",
		)
		with (
			patch("pos_next.api.customers.ensure_desk_user", return_value="cashier@example.com"),
			patch(
				"pos_next.api.customers.ensure_pos_user",
				side_effect=frappe.PermissionError("Denied"),
			),
		):
			with self.assertRaises(frappe.PermissionError):
				customers.get_customer_details("CUST-001", pos_profile="Other POS")

		with (
			patch("pos_next.api.customers.ensure_desk_user", return_value="cashier@example.com"),
			patch("pos_next.api.customers.ensure_pos_user", return_value="cashier@example.com"),
			patch("pos_next.api.customers.frappe.has_permission", return_value=False),
		):
			with self.assertRaises(frappe.PermissionError):
				customers.get_customer_details("CUST-001", pos_profile="Main POS")

		with (
			patch("pos_next.api.customers.ensure_desk_user", return_value="cashier@example.com"),
			patch("pos_next.api.customers.ensure_pos_user", return_value="cashier@example.com"),
			patch("pos_next.api.customers.frappe.has_permission", return_value=True),
			patch("pos_next.api.customers.frappe.get_doc", return_value=full_doc),
			patch("pos_next.api.customers.frappe.get_cached_doc", return_value=frappe._dict()),
		):
			result = customers.get_customer_details("CUST-001", pos_profile="Main POS")
			self.assertEqual(result["name"], "CUST-001")
			self.assertEqual(result["customer_name"], "Jane Doe")
			self.assertNotIn("tax_id", result)
			self.assertNotIn("credit_limits", result)
			self.assertNotIn("accounts", result)
			self.assertNotIn("owner", result)

	# //// Neoffice — upstream's test_wallet_endpoints_enforce_profile_and_customer_permissions is out: our wallet has its own gates (cash_entry.require_till_user), called one by one as a portal account in tests/test_till_endpoints_sweep

	# //// Neoffice — upstream's test_wallet_doctype_and_transaction_endpoints_enforce_permissions is out: same reason

