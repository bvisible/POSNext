# //// Neoffice — added file (no upstream equivalent).
"""The manager of a restaurant names a supplier and orders from him (the product owner's decision of 22.12.2026).

His role comes with the till manager's level, in every shop: what he orders with is given where the site runs NeoResto, and nowhere else.
Elsewhere the shop's manager orders by the rules of the desk's theme on the till's own role (the product owner's decision of 24.12.2026);
this app gives nothing there, and the theme gives no order here, where « only his own » would be lost.
The suite pins:

- in a restaurant he says where an article is bought, makes the draft order of a supplier, submits and cancels it;
- he reads every order and changes only his own; he writes no supplier. The articles and their prices are his since 30.12.2026, by rules of their
  own (`test_the_manager_of_a_restaurant_makes_the_articles`): these tests are played without them;
- a shop that runs no restaurant gives him nothing, and a restaurant switched off takes it back;
- a rule the site wrote for this role is never changed; playing it again changes nothing.
"""

from unittest.mock import patch

import frappe
from frappe.permissions import setup_custom_perms
from frappe.tests.roles import as_role

from pos_next.restaurant import card_order, neoresto, permissions, shopping, supplier_order
from pos_next.tests.test_the_list_becomes_an_order import EMAIL, SupplierOrderCase
from pos_next.tests.test_till_writes_need_the_till import _user

MANAGER = "essais+gerant-commande@neoemail.ch"
ALONE = "essais+gerant-seul@neoemail.ch"
# The « Retail » space at its Manager level (neoffice_theme.access_model)
LEVEL = ("Restaurant Manager", "POSNext Manager", "POSNext Cashier", "Retail")
ROLE = permissions.MANAGER_ROLE


def write_the_articles_as_at_a_client():
	"""His level writes the articles on every site of ours, by its « Retail » role: a rule of the sites, not of this app. A site that has
	this app alone (the CI's) has neither that role nor that rule, and what this suite pins starts from there: the same right, on his role."""
	if frappe.has_permission("Item", "write", user=MANAGER):
		return
	setup_custom_perms("Item")
	frappe.db.delete("Custom DocPerm", {"parent": "Item", "role": ROLE})
	frappe.get_doc(
		{
			"doctype": "Custom DocPerm",
			"parent": "Item",
			"parenttype": "DocType",
			"parentfield": "permissions",
			"role": ROLE,
			"permlevel": 0,
			"read": 1,
			"write": 1,
		}
	).insert(ignore_permissions=True)
	frappe.clear_cache(doctype="Item")


def rules(doctype):
	return frappe.get_all("Custom DocPerm", filters={"parent": doctype, "role": ROLE}, pluck="name")


class TestTheManagerOfARestaurantOrders(SupplierOrderCase):
	def setUp(self):
		super().setUp()
		# The rules a test gave leave the cache once the rollback has taken them from the table (registered first, run last)
		self.addCleanup(
			lambda: [
				frappe.clear_cache(doctype=doctype)
				for doctype in (*permissions.MANAGER_ORDERS, *permissions.MANAGER_ARTICLES)
			]
		)
		self.addCleanup(frappe.db.rollback)
		self.addCleanup(frappe.set_user, "Administrator")
		for doctype in (*permissions.MANAGER_ORDERS, *permissions.MANAGER_ARTICLES):
			frappe.db.delete("Custom DocPerm", {"parent": doctype, "role": ROLE})
			frappe.clear_cache(doctype=doctype)
		_user(MANAGER, LEVEL, "System User")
		frappe.clear_cache(user=MANAGER)

	def as_the_manager(self, act):
		frappe.set_user(MANAGER)
		try:
			return act()
		finally:
			frappe.set_user("Administrator")

	def order(self, supplier=None, mode="Phone", email=None):
		return supplier_order.make(self.list, supplier or self.supplier_a, self.tomorrow, mode, email)[
			"order"
		]

	def test_he_says_where_an_article_is_bought_and_is_asked_no_price(self):
		write_the_articles_as_at_a_client()
		permissions.open_the_orders_to_the_manager()
		shown = self.as_the_manager(lambda: card_order.overview(self.card))
		self.assertTrue(shown["can_set_supply"])
		self.assertIn(self.supplier_a, [supplier["name"] for supplier in shown["suppliers"]])
		self.assertFalse(shown["can_set_price"])
		self.as_the_manager(
			lambda: card_order.set_supply(self.roast, self.supplier_a, "_Test CO Carton gerant", "12")
		)
		self.assertEqual(self.article(self.roast)["pack"]["supplier"], self.supplier_a)
		with self.assertRaises(frappe.PermissionError):
			self.as_the_manager(
				lambda: card_order.set_supply(
					self.roast, self.supplier_a, "_Test CO Carton gerant", "12", "9"
				)
			)

	def test_he_makes_an_order_submits_it_and_cancels_it(self):
		permissions.open_the_orders_to_the_manager()
		# The company has an address, as every real one: the order shows it, and reads it under his rights
		if not frappe.db.exists(
			"Dynamic Link", {"link_doctype": "Company", "link_name": self.buyer, "parenttype": "Address"}
		):
			frappe.get_doc(
				{
					"doctype": "Address",
					"address_title": self.buyer,
					"address_type": "Shipping",
					"address_line1": "1 Test Street",
					"city": "Test",
					"country": frappe.get_cached_value("Company", self.buyer, "country"),
					"is_your_company_address": 1,
					"links": [{"link_doctype": "Company", "link_name": self.buyer}],
				}
			).insert(ignore_permissions=True)
		self.assertTrue(
			self.as_the_manager(lambda: supplier_order.sheet(self.list, self.supplier_a))["can_order"]
		)
		name = self.as_the_manager(lambda: self.order(mode="Email", email=EMAIL))
		self.assertEqual(frappe.db.get_value("Purchase Order", name, ["owner", "docstatus"]), (MANAGER, 0))
		self.assertEqual(frappe.db.get_value("Supplier", self.supplier_a, "order_email"), EMAIL)
		self.as_the_manager(lambda: frappe.get_doc("Purchase Order", name).submit())
		self.as_the_manager(lambda: frappe.get_doc("Purchase Order", name).cancel())
		self.assertEqual(self.lines()[self.coffee].line_state, "To order")

	def test_he_reads_every_order_and_changes_only_his_own(self):
		permissions.open_the_orders_to_the_manager()
		theirs, his = self.make()["order"], self.as_the_manager(lambda: self.order(self.supplier_b))
		allowed = {
			name: self.as_the_manager(
				lambda name=name: {
					right: bool(frappe.has_permission("Purchase Order", right, doc=name))
					for right in ("read", "print", "email", "write", "submit", "cancel", "delete")
				}
			)
			for name in (theirs, his)
		}
		self.assertEqual(
			[right for right, given in allowed[theirs].items() if given], ["read", "print", "email"]
		)
		self.assertTrue(all(allowed[his].values()), allowed[his])

	def test_what_he_orders_with_gives_no_supplier_no_price_and_no_purchase_invoice(self):
		permissions.open_the_orders_to_the_manager()
		for doctype, right in (
			("Supplier", "write"),
			("Supplier", "create"),
			("Item Price", "write"),
			("Address", "write"),
			("Purchase Invoice", "read"),
		):
			with self.subTest(doctype=doctype, right=right):
				self.assertFalse(self.as_the_manager(lambda: frappe.has_permission(doctype, right)))

	def test_a_shop_that_runs_no_restaurant_gives_him_nothing(self):
		with patch.dict(frappe.conf, {"neoresto_active": 0}):
			self.assertEqual(permissions.open_the_orders_to_the_manager(), [])
			neoresto.setup()
		for doctype in permissions.MANAGER_ORDERS:
			self.assertEqual(rules(doctype), [])
		# This role alone: the till's own may order by a rule of the site
		_user(ALONE, (ROLE,), "System User")
		for doctype in ("Purchase Order", "Supplier"):
			self.assertFalse(frappe.has_permission(doctype, "read", user=ALONE))

	def test_a_restaurant_switched_off_takes_it_back_and_nothing_else(self):
		before = frappe.db.count("Custom DocPerm", {"parent": "Purchase Order"})
		given = permissions.open_the_orders_to_the_manager()
		self.assertEqual(sorted(given), sorted(permissions.MANAGER_ORDERS))
		self.assertEqual(permissions.open_the_orders_to_the_manager(), [], "played again, it changes nothing")
		with patch.dict(frappe.conf, {"neoresto_active": 0}):
			self.assertEqual(
				sorted(permissions.open_the_orders_to_the_manager()), sorted(permissions.MANAGER_ORDERS)
			)
		self.assertEqual(rules("Purchase Order"), [])
		if before:
			self.assertEqual(frappe.db.count("Custom DocPerm", {"parent": "Purchase Order"}), before)

	def test_a_rule_the_site_wrote_for_him_is_never_changed(self):
		permissions.open_the_orders_to_the_manager()
		for name in rules("Supplier"):
			frappe.db.set_value("Custom DocPerm", name, "export", 1)
		self.assertNotIn("Supplier", permissions.open_the_orders_to_the_manager())
		with patch.dict(frappe.conf, {"neoresto_active": 0}):
			self.assertNotIn("Supplier", permissions.open_the_orders_to_the_manager())
		self.assertEqual(len(rules("Supplier")), 1)

	def test_the_other_roles_keep_what_they_had(self):
		with as_role("purchase_user"):
			before = [
				frappe.has_permission("Purchase Order", right) for right in ("write", "submit", "cancel")
			]
		permissions.open_the_orders_to_the_manager()
		with as_role("purchase_user"):
			after = [
				frappe.has_permission("Purchase Order", right) for right in ("write", "submit", "cancel")
			]
		self.assertEqual(after, before)
		with as_role("cashier"):
			self.assertFalse(frappe.has_permission("Purchase Order", "read"))
			self.assertFalse(frappe.has_permission("Supplier", "read"))
