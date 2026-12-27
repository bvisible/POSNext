# Copyright (c) 2026, BrainWise and contributors
# For license information, please see license.txt

from __future__ import annotations

import ast
import pathlib
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

from pos_next.api import security

# //// Neoffice — upstream's three guards, ours (cash_entry, the closing of a shift) and Frappe's
GUARD_NAMES = {
	"ensure_desk_user",
	"ensure_pos_user",
	"ensure_pos_supervisor",
	"require_till_access",
	"require_system_user",
	"require_till_user",
	"require_till_manager",
	"require_document_till",
	"require_shift_access",
	"require_closing_form_access",
	"require_bound_company",
	"validate_pos_profile_access",
	"has_permission",
	"only_for",
	"check_permission",
}
# //// Neoffice — names a document, a cache or a dict answers to: a call to one of them says nothing of which function of the app it is
METHOD_NAMES = set(
	"get save insert update submit run validate append execute set items delete cancel add load close open create".split()
)
# //// Neoffice — the endpoints whose guard is not one of the names above, and why each is right
ANSWERED_WITHOUT_A_GUARD = {
	("api/localization.py", "get_user_language"): "the caller's own language, refused to a visitor",
	("api/localization.py", "change_user_language"): "the caller's own language, refused to a visitor",
	("api/localization.py", "get_allowed_locales"): "the languages of the till, nothing of the business",
	("api/utilities.py", "get_csrf_token"): "the caller's own token, refused to a visitor",
	("api/restaurant.py", "save_menu"): "menu_edit.save asks for a menu manager",
	("api/restaurant_devices.py", "my_screen"): "devices.own_screen_path answers a tablet's session alone",
	("overrides/sales_invoice.py", "set_missing_values"): "a method of the document: Frappe asks the right on it",
}


def _called(function):
	return getattr(function, "id", None) or getattr(function, "attr", "")


class TestSecurityGuards(FrappeTestCase):
	# //// Neoffice — is_pos_supervisor also asks that the account is a desk one, read from the cache: the people of these cases exist nowhere
	def setUp(self):
		super().setUp()
		self.enterContext(patch("pos_next.api.security.frappe.get_cached_value", return_value="System User"))

	def test_ensure_desk_user_rejects_guest(self):
		with self.assertRaises(frappe.AuthenticationError):
			security.ensure_desk_user("Guest")

	def test_ensure_desk_user_allows_administrator(self):
		self.assertEqual(security.ensure_desk_user("Administrator"), "Administrator")

	def test_ensure_desk_user_rejects_portal_user(self):
		with patch.object(
			frappe.db,
			"get_value",
			return_value=frappe._dict(enabled=1, user_type="Website User"),
		):
			with self.assertRaises(frappe.PermissionError):
				security.ensure_desk_user("portal@example.com")

	def test_ensure_desk_user_rejects_disabled_user(self):
		with patch.object(
			frappe.db,
			"get_value",
			return_value=frappe._dict(enabled=0, user_type="System User"),
		):
			with self.assertRaises(frappe.PermissionError):
				security.ensure_desk_user("disabled@example.com")

	def test_ensure_desk_user_allows_enabled_system_user(self):
		with patch.object(
			frappe.db,
			"get_value",
			return_value=frappe._dict(enabled=1, user_type="System User"),
		):
			self.assertEqual(security.ensure_desk_user("cashier@example.com"), "cashier@example.com")

	def test_is_pos_supervisor_roles(self):
		self.assertTrue(security.is_pos_supervisor("Administrator"))
		self.assertFalse(security.is_pos_supervisor("Guest"))

		# //// Neoffice — the till manager's role bears our name (scripts/rename_the_till_manager_role.py)
		with patch("pos_next.api.security.frappe.get_roles", return_value=["POSNext Manager"]):
			self.assertTrue(security.is_pos_supervisor("mgr@example.com"))

		with patch("pos_next.api.security.frappe.get_roles", return_value=["System Manager"]):
			self.assertTrue(security.is_pos_supervisor("sys@example.com"))

		with patch("pos_next.api.security.frappe.get_roles", return_value=["POSNext Cashier"]):
			self.assertFalse(security.is_pos_supervisor("cashier@example.com"))

	def test_ensure_pos_supervisor_rejects_cashier(self):
		with (
			patch.object(
				frappe.db,
				"get_value",
				return_value=frappe._dict(enabled=1, user_type="System User"),
			),
			patch("pos_next.api.security.frappe.get_roles", return_value=["POSNext Cashier"]),
		):
			with self.assertRaises(frappe.PermissionError):
				security.ensure_pos_supervisor("cashier@example.com")

	def test_ensure_pos_user_requires_profile(self):
		with self.assertRaises(frappe.ValidationError):
			security.ensure_pos_user("", user="Administrator")

	def test_ensure_pos_user_allows_assigned_cashier(self):
		with (
			patch.object(
				frappe.db,
				"get_value",
				return_value=frappe._dict(enabled=1, user_type="System User"),
			),
			patch("pos_next.api.security.frappe.get_roles", return_value=["POSNext Cashier"]),
			patch.object(frappe.db, "exists", return_value="ROW-1") as mock_exists,
		):
			self.assertEqual(
				security.ensure_pos_user("Main POS", user="cashier@example.com"),
				"cashier@example.com",
			)
			mock_exists.assert_called_once_with(
				"POS Profile User", {"parent": "Main POS", "user": "cashier@example.com"}
			)

	def test_ensure_pos_user_rejects_unassigned_cashier(self):
		with (
			patch.object(
				frappe.db,
				"get_value",
				return_value=frappe._dict(enabled=1, user_type="System User"),
			),
			patch("pos_next.api.security.frappe.get_roles", return_value=["POSNext Cashier"]),
			patch.object(frappe.db, "exists", return_value=None),
		):
			with self.assertRaises(frappe.PermissionError):
				security.ensure_pos_user("Other POS", user="cashier@example.com")

	def test_ensure_pos_user_allows_supervisor_without_profile_assignment(self):
		with (
			patch.object(
				frappe.db,
				"get_value",
				return_value=frappe._dict(enabled=1, user_type="System User"),
			),
			# //// Neoffice — the till manager's role bears our name (scripts/rename_the_till_manager_role.py)
			patch("pos_next.api.security.frappe.get_roles", return_value=["POSNext Manager"]),
			patch.object(frappe.db, "exists", return_value=None),
		):
			self.assertEqual(
				security.ensure_pos_user("Any POS", user="manager@example.com"),
				"manager@example.com",
			)

	# //// Neoffice — upstream wants one of its three guards among the first statements of each endpoint. Our endpoints ask the till's own (cash_entry), often through the
	# //// module they hand the work to, so the calls are followed instead. An endpoint that reaches no guard is named here, or it is a hole.
	def test_all_non_guest_whitelisted_endpoints_have_security_guard(self):
		"""Regression guard: every non-guest @frappe.whitelist endpoint must reach a security guard."""
		app_root = pathlib.Path(frappe.get_app_path("pos_next"))
		# //// Neoffice — ours: the guard is looked for by what the method calls, at any depth, since ours stand in cash_entry
		functions, endpoints = {}, []
		for path in sorted(app_root.rglob("*.py")):
			# //// Neoffice — ours: the guard is looked for by what the method calls, at any depth, since ours stand in cash_entry
			rel = path.relative_to(app_root).as_posix()
			if path.name.startswith("test_") or "/tests/" in f"/{rel}":
				continue
			# //// Neoffice — ours: the guard is looked for by what the method calls, at any depth, since ours stand in cash_entry
			for node in ast.walk(ast.parse(path.read_text())):
				if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
					continue
				# //// Neoffice — ours: the guard is looked for by what the method calls, at any depth, since ours stand in cash_entry
				decorators = [ast.unparse(decorator) for decorator in node.decorator_list]
				calls = {_called(call.func) for call in ast.walk(node) if isinstance(call, ast.Call)}
				calls |= {decorator.split("(")[0].split(".")[-1] for decorator in decorators}
				functions.setdefault(node.name, []).append((rel, calls))
				for decorator in decorators:
					if decorator.split("(")[0].endswith("whitelist") and "allow_guest=True" not in decorator:
						endpoints.append((rel, node.name, calls))

		def reaches_a_guard(calls, seen, depth=0):
			if calls & GUARD_NAMES:
				return True
			if depth == 5:
				return False
			return any(
				reaches_a_guard(inner, seen | {(rel, name)}, depth + 1)
				for name in calls - METHOD_NAMES
				for rel, inner in functions.get(name, [])
				if (rel, name) not in seen
			)

		# //// Neoffice — ours: the guard is looked for by what the method calls, at any depth, since ours stand in cash_entry
		self.assertGreater(len(endpoints), 400)
		missing = {
			(rel, name) for rel, name, calls in endpoints if not reaches_a_guard(calls, {(rel, name)})
		}
		self.assertEqual(missing, set(ANSWERED_WITHOUT_A_GUARD), "an endpoint that asks nobody who he is")
