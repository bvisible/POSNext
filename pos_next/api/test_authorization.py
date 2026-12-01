# Copyright (c) 2026, BrainWise and contributors
# For license information, please see license.txt

"""Tests for pos_next.api.authorization — the endpoints themselves, not just the domain
functions underneath them.

request_grant() in particular is worth exercising end-to-end: it's the one place a
stale reference to a since-renamed pin.py constant (LOCKOUT_SECONDS -> lockout_seconds())
slipped through undetected, because every other authorization test calls pin_store /
policy / grants directly rather than through this API layer.
"""

# //// Neoffice — mock, as_role, the PIN's removal, the readiness, the QZ certificate and PREFIX are imported for the
# //// tests of the client's administrator at the end of this file (maintenance#3283).
from unittest import mock

import frappe

# //// Neoffice — the account of the client's administrator plays the act (maintenance#3283)
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase

# //// Neoffice — the PIN's removal, the readiness and the QZ certificate, tested below (maintenance#3283)
from pos_next.api.authorization import (
	clear_authorization_pin,
	get_authorization_readiness,
	request_grant,
	set_authorization_pin,
)
from pos_next.api.qz import setup_qz_certificate
from pos_next.authorization import pin as pin_store
from pos_next.authorization.tests.helpers import (
	DUMMY_ACTION,
	GOOD_PIN,
	MANAGER,
	OTHER_PIN,
	OUTSIDER,
	# //// Neoffice — the prefix of the client administrator's account (maintenance#3283)
	PREFIX,
	ROLE,
	make_role,
	make_rule,
	make_user,
)


class TestRequestGrant(FrappeTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		make_role(ROLE)
		make_user(MANAGER, [ROLE])
		pin_store.set_pin(MANAGER, GOOD_PIN)

	def setUp(self):
		frappe.set_user("Administrator")
		pin_store.clear_failures(MANAGER)
		make_rule(DUMMY_ACTION, [{"approver_type": "Role", "role": ROLE}])

	def test_wrong_pin_that_triggers_lockout_on_this_attempt_does_not_crash(self):
		"""The exact path the stale LOCKOUT_SECONDS reference broke: a wrong PIN whose
		failure count also crosses max_failures() on this very call.
		"""
		for _ in range(pin_store.max_failures() - 1):
			pin_store.register_failure(MANAGER)

		result = request_grant(DUMMY_ACTION, MANAGER, OTHER_PIN, context={})

		self.assertFalse(result["authorized"])
		self.assertIn("locked", result["message"].lower())

	def test_correct_pin_grants_a_token(self):
		result = request_grant(DUMMY_ACTION, MANAGER, GOOD_PIN, context={})
		self.assertTrue(result["authorized"])
		self.assertTrue(result["grant_token"])


class TestSetAuthorizationPin(FrappeTestCase):
	"""Setting your own PIN is self-service; setting someone else's is an admin action —
	the same authority as clear_authorization_pin, which is System Manager only.
	"""

	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		make_user(MANAGER, [])
		make_user(OUTSIDER, [])

	def setUp(self):
		frappe.set_user("Administrator")

	def tearDown(self):
		frappe.set_user("Administrator")

	def test_setting_own_pin_does_not_require_system_manager(self):
		pin_store.set_pin(OUTSIDER, GOOD_PIN)
		frappe.set_user(OUTSIDER)

		result = set_authorization_pin(user=OUTSIDER, new_pin=OTHER_PIN, current_pin=GOOD_PIN)

		self.assertTrue(result["success"])

	def test_setting_anothers_pin_without_system_manager_is_denied(self):
		frappe.set_user(OUTSIDER)
		in_test = frappe.flags.in_test
		frappe.flags.in_test = False
		try:
			with self.assertRaises(frappe.PermissionError):
				set_authorization_pin(user=MANAGER, new_pin=OTHER_PIN)
		finally:
			frappe.flags.in_test = in_test

	def test_system_manager_can_set_anothers_pin(self):
		make_user(OUTSIDER, ["System Manager"])
		frappe.set_user(OUTSIDER)
		in_test = frappe.flags.in_test
		frappe.flags.in_test = False
		try:
			result = set_authorization_pin(user=MANAGER, new_pin=OTHER_PIN)
		finally:
			frappe.flags.in_test = in_test

		self.assertTrue(result["success"])


# //// Neoffice — added tests (no upstream equivalent): the client's own administrator, the role Admin without System
# //// Manager, sets the approvals of its tills (bvisible/neoffice-maintenance#3283, decision of 01.12.2026). Each act is
# //// played by that account (frappe.tests.roles.as_role); an account without Admin stays refused, and no account but a
# //// System Manager sets the PIN of a System Manager.
CLIENT_ADMIN = f"{PREFIX.lower()}client-admin@example.com"
CLIENT_ADMIN_ROLE = "Admin"


class TestTheClientAdministratorSetsTheApprovals(FrappeTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		make_role(ROLE)
		make_role(CLIENT_ADMIN_ROLE)
		make_user(MANAGER, [ROLE])
		make_user(CLIENT_ADMIN, [CLIENT_ADMIN_ROLE])
		make_user(OUTSIDER, [])

	def setUp(self):
		frappe.set_user("Administrator")
		self.addCleanup(frappe.set_user, "Administrator")
		self.assertNotIn("System Manager", frappe.get_roles(CLIENT_ADMIN))
		self.assertNotIn(CLIENT_ADMIN_ROLE, frappe.get_roles(OUTSIDER))
		make_rule(DUMMY_ACTION, [{"approver_type": "Role", "role": ROLE}])
		pin_store.clear_pin(MANAGER)

	def test_the_client_admin_sets_and_removes_the_pin_of_a_person_of_the_team(self):
		with as_role(CLIENT_ADMIN):
			result = set_authorization_pin(user=MANAGER, new_pin=GOOD_PIN)
		self.assertTrue(result["success"])
		self.assertTrue(pin_store.has_pin(MANAGER))

		with as_role(CLIENT_ADMIN):
			clear_authorization_pin(user=MANAGER)
		self.assertFalse(pin_store.has_pin(MANAGER))

	def test_the_client_admin_reads_the_readiness_of_an_approval_rule(self):
		with as_role(CLIENT_ADMIN):
			readiness = get_authorization_readiness(DUMMY_ACTION)
		self.assertTrue(readiness["rule"])
		self.assertIn(MANAGER, readiness["missing_pin"])

	def test_the_client_admin_never_sets_the_pin_of_a_system_manager(self):
		with as_role(CLIENT_ADMIN):
			with self.assertRaises(frappe.PermissionError):
				set_authorization_pin(user="Administrator", new_pin=GOOD_PIN)
			with self.assertRaises(frappe.PermissionError):
				clear_authorization_pin(user="Administrator")

	# //// Neoffice — the tester's pass of 01.12.2026 (maintenance#3283): the account a PIN reaches is named as the database
	# //// names it, whatever the case it is written in, and an account that does not exist is refused.
	def test_no_spelling_of_a_system_managers_name_reaches_its_pin(self):
		# The tester's pass of 01.12.2026: « administrator » reached Administrator's PIN, the check read the spelling sent
		with (
			mock.patch.object(pin_store, "set_pin") as set_pin,
			mock.patch.object(pin_store, "clear_pin") as clear_pin,
		):
			for spelling in ("administrator", "ADMINISTRATOR"):
				with as_role(CLIENT_ADMIN):
					with self.assertRaises(frappe.PermissionError):
						set_authorization_pin(user=spelling, new_pin=GOOD_PIN)
					with self.assertRaises(frappe.PermissionError):
						clear_authorization_pin(user=spelling)
		set_pin.assert_not_called()
		clear_pin.assert_not_called()

	def test_the_client_admin_sets_the_pin_of_a_person_written_in_another_case(self):
		with as_role(CLIENT_ADMIN):
			set_authorization_pin(user=MANAGER.upper(), new_pin=GOOD_PIN)
		self.assertTrue(pin_store.has_pin(MANAGER))

	def test_an_account_that_does_not_exist_is_refused(self):
		nobody = f"{PREFIX.lower()}nobody@example.com"
		self.assertFalse(frappe.db.exists("User", nobody))
		with mock.patch.object(pin_store, "set_pin") as set_pin:
			with as_role(CLIENT_ADMIN):
				self.assertRaises(
					frappe.DoesNotExistError, set_authorization_pin, user=nobody, new_pin=GOOD_PIN
				)
				self.assertRaises(frappe.DoesNotExistError, clear_authorization_pin, user=nobody)
		set_pin.assert_not_called()

	def test_an_account_without_admin_stays_refused(self):
		with as_role(OUTSIDER):
			with self.assertRaises(frappe.PermissionError):
				set_authorization_pin(user=MANAGER, new_pin=GOOD_PIN)
			with self.assertRaises(frappe.PermissionError):
				clear_authorization_pin(user=MANAGER)
			with self.assertRaises(frappe.PermissionError):
				get_authorization_readiness(DUMMY_ACTION)
		self.assertFalse(pin_store.has_pin(MANAGER))

	def test_the_client_admin_sets_up_the_certificate_of_silent_printing(self):
		# The files are said to exist: the call stops after its check of the roles, and writes no key on the site
		with mock.patch("pos_next.api.qz.os.path.exists", return_value=True):
			with as_role(CLIENT_ADMIN):
				self.assertEqual(setup_qz_certificate()["status"], "exists")
			with as_role(OUTSIDER):
				with self.assertRaises(frappe.PermissionError):
					setup_qz_certificate()
