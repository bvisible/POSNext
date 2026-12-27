# Copyright (c) 2025, BrainWise and contributors
# For license information, please see license.txt

import unittest

# //// Neoffice — MagicMock for the @patch calls below; see the marker in the class (dc55c203).
from unittest.mock import Mock, patch, MagicMock

# //// Neoffice — added (764047c "tests: fixtures must pick rows the test can actually use"): needed by TestGetCustomersSearch below, which runs against the real database
import frappe
from frappe.tests.utils import FrappeTestCase

import frappe

from pos_next.api.customers import (
	_build_customer_search_branches,
	_get_customer_assignment_context,
	create_customer,
	get_customers,
	get_default_loyalty_program_from_settings,
	set_contact_primary_email,
	set_contact_primary_mobile,
	sync_primary_contact,
	update_customer,
)


class TestCustomersAPI(unittest.TestCase):
	# //// Neoffice — removed test_get_customers_applies_indexed_prefix_search_branches (upstream develop 74d22c81): our search keeps the words and their any order (« Dupont
	# //// Jean » finds « Jean Dupont »), which upstream's prefixes cannot; TestGetCustomersSearch below asserts it against real rows
	def test_build_customer_search_branches_escapes_wildcards_and_expands_local_phones(self):
		wild = _build_customer_search_branches("50%_off")
		self.assertEqual(wild[0], ("customer_name", "50\\%\\_off%"))

		email = _build_customer_search_branches("zainab@example.com")
		self.assertEqual(email[0], ("email_id", "zainab@example.com%"))

		phone = _build_customer_search_branches("٠٥٩٩٩٩٨٨٨٨", calling_code="966")
		mobile_patterns = [pattern for field, pattern in phone if field == "mobile_no"]
		self.assertIn("0599998888%", mobile_patterns)
		self.assertIn("+966599998888%", mobile_patterns)
		self.assertIn("+966-599998888%", mobile_patterns)

	@patch("pos_next.api.customers.frappe.db.get_value")
	def test_get_default_loyalty_program_from_settings_uses_explicit_pos_profile(self, mock_get_value):
		mock_get_value.return_value = "LOYALTY-A"

		result = get_default_loyalty_program_from_settings(pos_profile="POS-A")

		self.assertEqual(result, "LOYALTY-A")
		mock_get_value.assert_called_once_with(
			"POS Settings",
			{"enabled": 1, "pos_profile": "POS-A"},
			"default_loyalty_program",
		)

	@patch("pos_next.api.customers.frappe.get_cached_value")
	@patch("pos_next.api.customers.frappe.get_all")
	def test_get_default_loyalty_program_from_settings_skips_ambiguous_company_context(
		self,
		mock_get_all,
		mock_get_cached_value,
	):
		mock_get_all.return_value = [
			Mock(pos_profile="POS-1", default_loyalty_program="LOYALTY-A"),
			Mock(pos_profile="POS-2", default_loyalty_program="LOYALTY-B"),
		]
		mock_get_cached_value.side_effect = ["Company A", "Company A"]

		result = get_default_loyalty_program_from_settings(company="Company A")

		self.assertIsNone(result)

	@patch(
		"pos_next.api.customers.frappe.local",
		new=Mock(form_dict={"company": "Company A", "pos_profile": "POS-A"}),
	)
	@patch(
		"pos_next.api.customers.frappe.flags",
		new=Mock(pos_next_customer_company=None, pos_next_customer_pos_profile=None),
	)
	def test_get_customer_assignment_context_uses_request_context(self):
		company, pos_profile = _get_customer_assignment_context()

		self.assertEqual(company, "Company A")
		self.assertEqual(pos_profile, "POS-A")

	@patch(
		"pos_next.api.customers.frappe.flags",
		new=Mock(pos_next_customer_company=None, pos_next_customer_pos_profile=None),
	)
	@patch("pos_next.api.customers.resolve_existing_customer", return_value=None)
	@patch("pos_next.api.customers.frappe.get_doc")
	@patch("pos_next.api.customers.get_default_loyalty_program_from_settings")
	@patch("pos_next.api.customers.frappe.has_permission")
	def test_create_customer_uses_pos_profile_for_loyalty_assignment(
		self,
		mock_has_permission,
		mock_get_loyalty,
		mock_get_doc,
		_mock_resolve,
	):
		mock_has_permission.return_value = True
		mock_get_loyalty.return_value = "LOYALTY-A"

		customer_doc = Mock()
		customer_doc.as_dict.return_value = {"name": "CUST-0001", "loyalty_program": "LOYALTY-A"}
		mock_get_doc.return_value = customer_doc

		result = create_customer(
			customer_name="John Doe",
			customer_group="Individual",
			territory="All Territories",
			pos_profile="POS-A",
		)

		mock_get_loyalty.assert_called_once_with(company=None, pos_profile="POS-A")
		customer_doc.insert.assert_called_once_with()
		self.assertEqual(result["loyalty_program"], "LOYALTY-A")

	# //// Neoffice — upstream v3.0.0's tests of the existing-customer answer, put after our loyalty test; they pass through the `create_customer` of ours
	@patch(
		"pos_next.api.customers.frappe.flags",
		new=Mock(pos_next_customer_company=None, pos_next_customer_pos_profile=None),
	)
	@patch("pos_next.api.customers.resolve_existing_customer")
	@patch("pos_next.api.customers.frappe.get_doc")
	@patch("pos_next.api.customers.get_default_loyalty_program_from_settings")
	@patch("pos_next.api.customers.validate_customer_create")
	@patch("pos_next.api.customers.frappe.has_permission")
	def test_create_customer_returns_existing_without_insert(
		self,
		mock_has_permission,
		_mock_validate,
		mock_get_loyalty,
		mock_get_doc,
		mock_resolve,
	):
		mock_has_permission.return_value = True
		existing = {
			"name": "CUST-2026-68541",
			"customer_name": "ZZ Test POSSync1",
			"mobile_no": "+964-7754539344",
			"email_id": "pos.9647754539344@pos.miraaya",
		}
		mock_resolve.return_value = {
			"message": "A customer with this email already exists.",
			"existing_customer": existing,
		}

		result = create_customer(
			customer_name="ZZ Test Dup Email Warn",
			email_id="pos.9647754539344@pos.miraaya",
			mobile_no="+964-7011998877",
			customer_group="Individual",
			territory="All Territories",
		)

		self.assertTrue(result["already_exists"])
		self.assertEqual(result["message"], "A customer with this email already exists.")
		self.assertEqual(result["existing_customer"]["name"], "CUST-2026-68541")
		mock_get_loyalty.assert_not_called()
		mock_get_doc.assert_not_called()

	@patch(
		"pos_next.api.customers.frappe.flags",
		new=Mock(pos_next_customer_company=None, pos_next_customer_pos_profile=None),
	)
	@patch("pos_next.api.customers.resolve_existing_customer")
	@patch("pos_next.api.customers.frappe.db.rollback")
	@patch("pos_next.api.customers.after_customer_insert")
	@patch("pos_next.api.customers.prepare_customer_doc", return_value=True)
	@patch("pos_next.api.customers.frappe.get_doc")
	@patch("pos_next.api.customers.get_default_loyalty_program_from_settings")
	@patch("pos_next.api.customers.validate_customer_create")
	@patch("pos_next.api.customers.frappe.has_permission")
	def test_create_customer_rolls_back_when_existing_found_after_insert(
		self,
		mock_has_permission,
		_mock_validate,
		mock_get_loyalty,
		mock_get_doc,
		_mock_prepare,
		mock_after_insert,
		mock_rollback,
		mock_resolve,
	):
		from pos_next.integrations.registry import ExistingCustomerFound

		mock_has_permission.return_value = True
		mock_get_loyalty.return_value = None
		mock_resolve.side_effect = [
			None,
			{
				"message": "A customer with this phone already exists.",
				"existing_customer": {
					"name": "CUST-2026-68541",
					"customer_name": "ZZ Test POSSync1",
					"mobile_no": "+964-7754539344",
				},
			},
		]
		customer_doc = Mock()
		mock_get_doc.return_value = customer_doc
		mock_after_insert.side_effect = ExistingCustomerFound("A customer with this phone already exists.")

		result = create_customer(
			customer_name="Someone Else",
			mobile_no="+964-7754539344",
			customer_group="Individual",
			territory="All Territories",
		)

		mock_rollback.assert_called_once_with()
		self.assertTrue(result["already_exists"])
		self.assertEqual(result["message"], "A customer with this phone already exists.")
		self.assertEqual(result["existing_customer"]["name"], "CUST-2026-68541")

	@patch(
		"pos_next.api.customers.frappe.flags",
		new=Mock(pos_next_customer_company=None, pos_next_customer_pos_profile=None),
	)
	@patch("pos_next.api.customers.resolve_existing_customer")
	@patch("pos_next.api.customers.frappe.get_doc")
	@patch("pos_next.api.customers.get_default_loyalty_program_from_settings")
	@patch("pos_next.api.customers.validate_customer_create")
	@patch("pos_next.api.customers.frappe.has_permission")
	def test_create_customer_returns_existing_phone_without_insert(
		self,
		mock_has_permission,
		_mock_validate,
		mock_get_loyalty,
		mock_get_doc,
		mock_resolve,
	):
		mock_has_permission.return_value = True
		existing = {
			"name": "CUST-2026-68541",
			"customer_name": "ZZ Test POSSync1",
			"mobile_no": "+964-7754539344",
			"email_id": "pos.9647754539344@pos.miraaya",
		}
		mock_resolve.return_value = {
			"message": "A customer with this phone already exists.",
			"existing_customer": existing,
		}

		result = create_customer(
			customer_name="ZZ Test Dup Phone",
			email_id="other@example.com",
			mobile_no="+964-7754539344",
			customer_group="Individual",
			territory="All Territories",
		)

		self.assertTrue(result["already_exists"])
		self.assertEqual(result["message"], "A customer with this phone already exists.")
		self.assertEqual(result["existing_customer"]["name"], "CUST-2026-68541")
		mock_get_loyalty.assert_not_called()
		mock_get_doc.assert_not_called()

	@patch(
		"pos_next.api.customers.frappe.flags",
		new=Mock(pos_next_customer_company=None, pos_next_customer_pos_profile=None),
	)
	@patch("pos_next.api.customers.resolve_existing_customer", return_value=None)
	@patch("pos_next.api.customers.frappe.db.rollback")
	@patch("pos_next.api.customers.after_customer_insert")
	@patch("pos_next.api.customers.prepare_customer_doc", return_value=True)
	@patch("pos_next.api.customers.frappe.get_doc")
	@patch("pos_next.api.customers.get_default_loyalty_program_from_settings")
	@patch("pos_next.api.customers.validate_customer_create")
	@patch("pos_next.api.customers.frappe.has_permission")
	def test_create_customer_rolls_back_duplicate_email_after_insert(
		self,
		mock_has_permission,
		_mock_validate,
		mock_get_loyalty,
		mock_get_doc,
		_mock_prepare,
		mock_after_insert,
		mock_rollback,
		_mock_resolve,
	):
		from pos_next.integrations.registry import ExistingCustomerFound

		mock_has_permission.return_value = True
		mock_get_loyalty.return_value = None
		existing = {
			"name": "CUST-2026-68541",
			"customer_name": "ZZ Test POSSync1",
			"email_id": "pos.9647754539344@pos.miraaya",
		}
		customer_doc = Mock()
		customer_doc.name = "CUST-NEW"
		mock_get_doc.return_value = customer_doc
		mock_after_insert.side_effect = ExistingCustomerFound(
			"A customer with this email already exists.",
			existing_customer=existing,
		)

		result = create_customer(
			customer_name="Someone Else",
			email_id="pos.9647754539344@pos.miraaya",
			customer_group="Individual",
			territory="All Territories",
		)

		mock_rollback.assert_called_once_with()
		self.assertTrue(result["already_exists"])
		self.assertEqual(result["message"], "A customer with this email already exists.")
		self.assertEqual(result["existing_customer"]["name"], "CUST-2026-68541")
		self.assertNotEqual(result.get("name"), "CUST-NEW")


class _Row(dict):
	def __getattr__(self, key):
		try:
			return self[key]
		except KeyError as exc:
			raise AttributeError(key) from exc

	def __setattr__(self, key, value):
		self[key] = value


class _Contact:
	def __init__(self, email="old@example.com", mobile="+964-7000000000"):
		self.email_ids = [_Row(email_id=email, is_primary=1)]
		self.phone_nos = [_Row(phone=mobile, is_primary_mobile_no=1)]
		self.email_id = email
		self.mobile_no = mobile
		self.first_name = "Old"
		self.last_name = "Name"
		self.saved = False

	def append(self, field, values):
		row = _Row(**values)
		getattr(self, field).append(row)
		return row

	def remove(self, row):
		for field in ("email_ids", "phone_nos"):
			rows = getattr(self, field)
			if row in rows:
				rows.remove(row)

	def save(self, ignore_permissions=False):
		self.saved = True


class TestContactPrimaryHelpers(unittest.TestCase):
	def test_set_contact_primary_email_replaces_existing_primary(self):
		contact = _Contact(email="old@example.com")
		changed = set_contact_primary_email(contact, "new@example.com")
		self.assertTrue(changed)
		self.assertEqual(len(contact.email_ids), 1)
		self.assertEqual(contact.email_ids[0].email_id, "new@example.com")
		self.assertEqual(contact.email_ids[0].is_primary, 1)

	def test_set_contact_primary_mobile_replaces_existing_primary(self):
		contact = _Contact(mobile="+964-7000000000")
		changed = set_contact_primary_mobile(contact, "+964-7111111111")
		self.assertTrue(changed)
		self.assertEqual(len(contact.phone_nos), 1)
		self.assertEqual(contact.phone_nos[0].phone, "+964-7111111111")
		self.assertEqual(contact.phone_nos[0].is_primary_mobile_no, 1)


class TestUpdateCustomer(unittest.TestCase):
	def setUp(self):
		# @frappe.whitelist() reads frappe.local.flags.in_test
		from types import SimpleNamespace

		import frappe

		if not hasattr(frappe.local, "flags"):
			frappe.local.flags = SimpleNamespace(in_test=True)
		else:
			frappe.local.flags.in_test = True

		# //// Neoffice — added: a till does not change its own walk-in customer (pos_next/system_records.py), a question asked of the
		# //// database before anything else, while these tests simulate the whole framework (its hooks and its definitions included)
		of_no_till = patch("pos_next.api.customers.refuse_a_change_of_the_customer")
		of_no_till.start()
		self.addCleanup(of_no_till.stop)

	def _customer_doc(self):
		doc = Mock()
		doc.name = "CUST-2026-68545"
		doc.customer_name = "ZZ Test"
		doc.email_id = "old@example.com"
		doc.mobile_no = "+964-7000000000"
		doc.customer_primary_contact = "CONTACT-1"
		doc.customer_group = "Individual"
		doc.territory = "All Territories"
		doc.custom_first_name = "ZZ"
		doc.custom_last_name = "Test"
		doc.custom_email = "old@example.com"
		doc.custom_is_publish = 1
		doc.get = lambda key, default=None: getattr(doc, key, default)
		doc.has_permission.return_value = True
		doc.as_dict.return_value = {
			"name": doc.name,
			"customer_name": "ZZ Test New",
			"email_id": "new@example.com",
		}
		return doc

	@patch("pos_next.api.customers.resolve_existing_customer", return_value=None)
	@patch("pos_next.api.customers.get_customer_sync_error", return_value=None)
	@patch("pos_next.api.customers.after_customer_update")
	@patch("pos_next.api.customers.sync_primary_contact")
	@patch("pos_next.api.customers.validate_customer_create")
	@patch("pos_next.api.customers.frappe.get_hooks", return_value=["magento.after_update"])
	@patch("pos_next.api.customers.frappe.get_meta")
	@patch("pos_next.api.customers.frappe.get_doc")
	@patch("pos_next.api.customers.frappe.has_permission", return_value=True)
	def test_update_customer_syncs_contact_then_saves(
		self,
		_perm,
		mock_get_doc,
		mock_get_meta,
		_hooks,
		mock_validate,
		mock_sync,
		mock_after,
		_sync_error,
		mock_resolve,
	):
		customer = self._customer_doc()
		mock_get_doc.return_value = customer
		mock_get_meta.return_value = Mock(has_field=lambda name: True)
		flags = Mock(skip_magento_customer_sync=False)
		with patch("pos_next.api.customers.frappe.flags", flags):
			result = update_customer(
				name="CUST-2026-68545",
				customer_name="ZZ Test New",
				email_id="new@example.com",
				mobile_no="+964-7111111111",
				custom_first_name="ZZ",
				custom_last_name="Test New",
			)

		mock_sync.assert_called_once()
		kwargs = mock_sync.call_args.kwargs
		self.assertEqual(kwargs["email_id"], "new@example.com")
		self.assertEqual(kwargs["mobile_no"], "+964-7111111111")
		self.assertEqual(kwargs["first_name"], "ZZ")
		self.assertEqual(kwargs["last_name"], "Test New")
		customer.save.assert_called_once_with()
		self.assertEqual(customer.email_id, "new@example.com")
		self.assertEqual(customer.custom_email, "new@example.com")
		self.assertEqual(customer.mobile_no, "+964-7111111111")
		self.assertEqual(customer.custom_first_name, "ZZ")
		self.assertEqual(customer.custom_last_name, "Test New")
		self.assertTrue(flags.skip_magento_customer_sync is False)
		mock_after.assert_called_once()
		self.assertEqual(result["email_id"], "new@example.com")
		customer.reload.assert_called_once_with()
		# The changed email/phone is checked against other customers, never this one.
		self.assertEqual(mock_resolve.call_args.kwargs["exclude_customer"], "CUST-2026-68545")

	@patch("pos_next.api.customers.frappe.get_doc")
	def test_sync_primary_contact_updates_and_saves_contact(self, mock_get_doc):
		customer = self._customer_doc()
		contact = _Contact()
		mock_get_doc.return_value = contact
		changed = sync_primary_contact(
			customer,
			email_id="new@example.com",
			mobile_no="+964-7111111111",
			first_name="New",
			last_name="Person",
		)
		self.assertTrue(changed)
		self.assertTrue(contact.saved)
		self.assertEqual(contact.email_ids[0].email_id, "new@example.com")
		self.assertEqual(contact.phone_nos[0].phone, "+964-7111111111")
		self.assertEqual(contact.first_name, "New")
		self.assertEqual(contact.last_name, "Person")
		self.assertEqual(contact.email_id, "new@example.com")
		self.assertEqual(contact.mobile_no, "+964-7111111111")

	@patch("pos_next.api.customers.resolve_existing_customer", return_value=None)
	@patch("pos_next.api.customers.get_customer_sync_error", return_value=None)
	@patch("pos_next.api.customers.after_customer_update")
	@patch("pos_next.api.customers.sync_primary_contact")
	@patch("pos_next.api.customers.validate_customer_create")
	@patch("pos_next.api.customers.frappe.get_hooks", return_value=["magento.after_update"])
	@patch("pos_next.api.customers.frappe.get_meta")
	@patch("pos_next.api.customers.frappe.get_doc")
	@patch("pos_next.api.customers.frappe.has_permission", return_value=True)
	def test_update_customer_raises_magento_rejection(
		self,
		_perm,
		mock_get_doc,
		mock_get_meta,
		_hooks,
		_validate,
		mock_sync,
		mock_after,
		_sync_error,
		mock_resolve,
	):
		from pos_next.integrations.registry import ExternalCustomerRejected

		customer = self._customer_doc()
		mock_get_doc.return_value = customer
		mock_get_meta.return_value = Mock(has_field=lambda name: True)
		mock_after.side_effect = ExternalCustomerRejected(
			"A customer with the same email already exists in an associated website."
		)
		flags = Mock(skip_magento_customer_sync=False)
		with patch("pos_next.api.customers.frappe.flags", flags):
			with self.assertRaises(ExternalCustomerRejected) as ctx:
				update_customer(
					name="CUST-2026-68545",
					email_id="taken@example.com",
					custom_first_name="ZZ",
					custom_last_name="Test",
				)
		self.assertIn("already exists", str(ctx.exception))
		customer.save.assert_called_once_with()
		# Flag must be restored even when Magento rejects the update.
		self.assertFalse(flags.skip_magento_customer_sync)


# //// Neoffice ▼▼▼ — added TestGetCustomersSearch (764047c "tests: fixtures must pick rows the test can actually use"): asserts the get_customers search contract (word order, per-word AND, mobile/email match, disabled exclusion) against real rows, replacing the mock-based test above that pinned a call path the code no longer takes
class TestGetCustomersSearch(FrappeTestCase):
	"""get_customers search path, against the database.

	The search runs through frappe.qb (AND across words, OR across fields) so it
	cannot be observed on frappe.get_all, and asserting the generated SQL would
	pin the query builder rather than the promise. These tests assert the promise:
	word order does not matter, every word has to match something, and disabled
	customers stay out. FrappeTestCase rolls the class back, so nothing is left
	behind on the site.
	"""

	MARKER = "ZzsearchfixtureQq"

	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		group = frappe.get_all("Customer Group", filters={"is_group": 0}, limit=1)[0].name
		territory = frappe.get_all("Territory", filters={"is_group": 0}, limit=1)[0].name

		def make(customer_name, **kwargs):
			doc = frappe.get_doc(
				{
					"doctype": "Customer",
					"customer_name": customer_name,
					"customer_group": group,
					"territory": territory,
					"customer_type": "Individual",
					**kwargs,
				}
			)
			doc.insert(ignore_permissions=True)
			return doc.name

		cls.dupont = make(f"Jean Dupont {cls.MARKER}")
		cls.muster = make(
			f"Sophie Muster {cls.MARKER}",
			mobile_no="0791234567",
			email_id="sophie.muster@yopmail.com",
		)
		cls.retired = make(f"Retired Person {cls.MARKER}", disabled=1)

	def names(self, search_term):
		return [row["name"] for row in get_customers(search_term=search_term, limit=50)]

	def test_search_ignores_word_order(self):
		"""A search for "Dupont Jean" finds a customer stored as "Jean Dupont"."""
		# This is the case one or_filters group cannot express, and the reason the
		# search left frappe.get_all for the query builder.
		self.assertIn(self.dupont, self.names(f"Dupont Jean {self.MARKER}"))

	def test_every_word_must_match(self):
		"""Words taken from two different customers match neither."""
		found = self.names(f"Jean Muster {self.MARKER}")
		self.assertNotIn(self.dupont, found)
		self.assertNotIn(self.muster, found)

	def test_search_matches_a_partial_word(self):
		self.assertIn(self.dupont, self.names(f"Jea {self.MARKER}"))

	def test_search_matches_mobile_and_email(self):
		self.assertIn(self.muster, self.names("0791234"))
		self.assertIn(self.muster, self.names("sophie.muster@yopmail.com"))

	def test_search_excludes_disabled_customers(self):
		self.assertNotIn(self.retired, self.names(f"Retired {self.MARKER}"))

	def test_listing_without_a_search_term_excludes_disabled_customers(self):
		"""The no-search-term branch still goes through frappe.get_all."""
		found = [row["name"] for row in get_customers(limit=0)]
		self.assertIn(self.dupont, found)
		self.assertNotIn(self.retired, found)


# //// Neoffice ▲▲▲


class TestDuplicateDisplayName(unittest.TestCase):
	def tearDown(self):
		for name in getattr(self, "created", []):
			frappe.delete_doc("Customer", name, force=True)
		frappe.db.commit()

	def test_duplicate_display_name_created_without_message(self):
		display = f"Dup Name {frappe.generate_hash(length=6)}"
		self.created = []
		first = create_customer(
			customer_name=display, customer_group="Individual", territory="All Territories"
		)
		self.created.append(first["name"])
		frappe.local.message_log = []
		second = create_customer(
			customer_name=display, customer_group="Individual", territory="All Territories"
		)
		self.created.append(second["name"])

		self.assertTrue(second["name"].endswith(" - 1"))
		self.assertEqual(second["customer_name"], display)
		self.assertEqual(first["customer_name"], display)
		rename_note = frappe._("Changed customer name to '{}' as '{}' already exists.").format(
			second["name"], display
		)
		self.assertNotIn(rename_note, str(frappe.local.message_log))
