# //// Neoffice — added file (no upstream equivalent).
"""The customer a till sells to when nobody gives a name, and the articles the site keeps for itself, are not changed from a till (asked on 26.12.2026).

At a restaurant the walk-in customer was renamed from the pencil of the cart, three times in two days, to keep the tab of a guest under his
name: the tickets of everybody else carried that name until somebody put the old one back. A new customer can always be made at the counter;
the one of a till keeps its name, its address and its contact, whoever asks, the manager of the till included. The suite rolls everything back.
"""

import json
from unittest.mock import patch

import frappe

from pos_next import system_records
from pos_next.api import customers, product_management
from pos_next.tests.test_audit_guards_n1 import MANAGER, TillCase
from pos_next.tests.test_till_writes_need_the_till import CASHIER_ROLE, TILL, _user

GUEST = "_PNXT A Guest With A Name"
REFUSED = "used by the till"
KEPT = "used by the system"


class TestTheWalkInCustomer(TillCase):
	def setUp(self):
		super().setUp()
		self.walk_in = self.fx.customer
		# Both may change a customer, as the people of a restaurant do: what refuses them here is the customer, not their rights
		for user, role in ((TILL, CASHIER_ROLE), (MANAGER, "POSNext Manager")):
			_user(user, [role, "Sales Manager"], "System User")

	def name_of(self, customer):
		return frappe.db.get_value("Customer", customer, "customer_name")

	def refused(self, door, **asked):
		for user in (TILL, MANAGER):
			with (
				self.subTest(door=door.__name__, user=user),
				self.assertRaisesRegex(frappe.ValidationError, REFUSED),
			):
				self.as_user(user, door, **asked)

	def test_its_name_is_not_changed_from_a_till(self):
		before = self.name_of(self.walk_in)
		self.refused(
			customers.save_customer_form,
			customer=self.walk_in,
			values=json.dumps({"customer_name": "_Test Pierre"}),
		)
		self.refused(customers.update_customer, name=self.walk_in, customer_name="_Test Pierre")
		self.assertEqual(self.name_of(self.walk_in), before)

	def test_nobodys_address_nor_contact_is_given_to_it(self):
		self.refused(
			customers.save_customer_address,
			customer=self.walk_in,
			fields=json.dumps({"address_line1": "Rue 1", "city": "Sion"}),
		)
		self.refused(
			customers.save_customer_contact,
			customer=self.walk_in,
			fields=json.dumps({"first_name": "_Test Pierre"}),
		)

	def test_the_cart_is_told_which_customer_it_is(self):
		"""The till offers no pencil on a customer the site works with: each row of the customers says so."""
		self.as_user(TILL, customers.create_customer, customer_name=GUEST, pos_profile=self.fx.profile)
		for asked in ({}, {"search_term": "_PNXT"}):
			rows = self.as_user(TILL, customers.get_customers, pos_profile=self.fx.profile, limit=0, **asked)
			said = {row["customer_name"]: row.get("used_by_system") for row in rows}
			self.assertEqual((said[self.name_of(self.walk_in)], said[GUEST]), (1, 0), asked)

	def test_a_new_customer_is_made_and_changed_at_the_counter(self):
		made = self.as_user(TILL, customers.create_customer, customer_name=GUEST, pos_profile=self.fx.profile)
		self.as_user(
			TILL,
			customers.save_customer_form,
			customer=made["name"],
			values=json.dumps({"customer_name": f"{GUEST} Two"}),
		)
		self.assertTrue(frappe.db.exists("Customer", {"customer_name": f"{GUEST} Two"}))


class TestTheArticlesTheSiteKeeps(TillCase):
	"""The article of the tips, the default article: a site without the theme has not their flags, a switch of the article's own stands for them here."""

	def setUp(self):
		super().setUp()
		_user(MANAGER, ["POSNext Manager", "Item Manager", "Sales Manager"], "System User")
		profile = frappe.get_doc("POS Profile", self.fx.profile)
		profile.append("applicable_for_users", {"user": MANAGER})
		profile.save(ignore_permissions=True)
		flags = patch.object(system_records, "ITEM_FLAGS", ("allow_alternative_item",))
		flags.start()
		self.addCleanup(flags.stop)
		self.item = frappe.db.get_value(
			"Item", self.fx.item, ["name as item_code", "item_name", "item_group", "stock_uom"], as_dict=True
		)

	def keep_it(self):
		frappe.db.set_value("Item", self.fx.item, "allow_alternative_item", 1)

	def shown(self):
		rows = self.as_user(
			MANAGER, product_management.get_products, self.fx.profile, search_term=self.item.item_name
		)
		return self.fx.item in [row["name"] for row in rows]

	def save(self):
		return self.as_user(
			MANAGER,
			product_management.save_product,
			self.fx.profile,
			json.dumps({**self.item, "item_name": "_Test Another Name"}),
		)

	def test_an_article_of_the_shop_is_shown_and_changed(self):
		self.assertTrue(self.shown())
		self.save()
		self.assertEqual(frappe.db.get_value("Item", self.fx.item, "item_name"), "_Test Another Name")

	def test_one_the_site_keeps_is_neither_shown_nor_changed(self):
		self.keep_it()
		self.assertFalse(self.shown())
		with self.assertRaisesRegex(frappe.ValidationError, KEPT):
			self.save()
		with self.assertRaisesRegex(frappe.ValidationError, KEPT):
			self.as_user(
				MANAGER,
				product_management.update_product_image,
				self.fx.profile,
				self.fx.item,
				"/files/x.png",
			)
