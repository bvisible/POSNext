# //// Neoffice — added file (no upstream equivalent).
"""A till saved in the office shows its new groups and brands at once (26.12.2026).

The item endpoints keep them five minutes (pos_next.api.items, pos_next/arranged_list.py). Upstream forgets two of the lists when the profile is
saved through its own endpoint, and ERPNext emptied the cache of the whole site at every save of a till, which covered the others. Our ERPNext no
longer empties it: the profile's own save forgets what is kept of it, and nothing of the other tills. The suite rolls everything back.
"""

import frappe
from frappe.tests.utils import FrappeTestCase

from pos_next import arranged_list
from pos_next.api import items
from pos_next.tests.test_till_writes_need_the_till import CASHIER_ROLE, OTHER_TILL, TILL, _till_fixture, _user
from pos_next.till_settings.api import TILL_CACHE_KEYS

SITE = "pos_next_test_kept_by_the_site"
SAVEPOINT = "saved_till_test"


def keys_of(profile):
	return [key.format(profile) for key in TILL_CACHE_KEYS] + [arranged_list._key(profile)]


class TestASavedTillShowsItsNewGroupsAtOnce(FrappeTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		cls.addClassCleanup(frappe.set_user, "Administrator")
		_user(TILL, [CASHIER_ROLE], "System User")
		_user(OTHER_TILL, ["Blogger"], "System User")
		cls.fx = _till_fixture()

	def setUp(self):
		frappe.set_user("Administrator")
		frappe.db.savepoint(SAVEPOINT)
		self.addCleanup(frappe.db.rollback, save_point=SAVEPOINT)
		for key in (*keys_of(self.fx.profile), *keys_of(self.fx.other_profile), SITE):
			frappe.cache().set_value(key, ["as it was"], expires_in_sec=300)
			self.addCleanup(frappe.cache().delete_value, key)

	def kept(self, key):
		# What the other processes read, not the copy of this one
		frappe.local.cache.pop(frappe.cache().make_key(key), None)
		return frappe.cache().get_value(key)

	def test_the_groups_chosen_in_the_office_are_the_ones_the_till_gets(self):
		group = frappe.db.get_value("Item Group", {"is_group": 0}, "name")
		till = frappe.get_doc("POS Profile", self.fx.profile)
		till.set("item_groups", [{"item_group": group}])
		till.save()

		self.assertEqual([row["item_group"] for row in items.get_item_groups(till.name)], [group])

	def test_a_save_forgets_what_is_kept_of_this_till_and_of_no_other(self):
		frappe.get_doc("POS Profile", self.fx.profile).save()

		for key in keys_of(self.fx.profile):
			with self.subTest(key=key):
				self.assertIsNone(self.kept(key))
		for key in keys_of(self.fx.other_profile):
			with self.subTest(key=key):
				self.assertEqual(self.kept(key), ["as it was"])

	def test_a_save_leaves_the_cache_of_the_site(self):
		frappe.get_doc("POS Profile", self.fx.profile).save()

		self.assertEqual(self.kept(SITE), ["as it was"])

	def test_a_deleted_till_leaves_nothing_behind(self):
		till = frappe.copy_doc(frappe.get_doc("POS Profile", self.fx.profile))
		till.name = "_Test A Till Soon Deleted"
		till.insert()
		for key in keys_of(till.name):
			frappe.cache().set_value(key, ["as it was"], expires_in_sec=300)
			self.addCleanup(frappe.cache().delete_value, key)

		frappe.delete_doc("POS Profile", till.name)

		for key in keys_of(till.name):
			with self.subTest(key=key):
				self.assertIsNone(self.kept(key))
