# //// Neoffice — added file (no upstream equivalent).
"""The purchase catalogue gives the packagings and prices of the articles the person reads, no others (maintenance#3565).

The right to read the doctype can come from one article alone; the catalogue must then answer for that article only,
its filters included. Administrator only lays the scene.
"""

import frappe
from frappe.tests.utils import FrappeTestCase

from pos_next.restaurant import supplies, supply_catalogue
from pos_next.tests.test_the_supplies_of_a_restaurant_are_written_in_the_erp_fiches import (
	BOTTLE_UOM,
	OWNER,
	OWNER_ROLES,
	_bottle_uom,
	_supplier,
	_user,
)
from pos_next.tests.test_till_writes_need_the_till import _company

MANAGER = "one-article-manager@yopmail.com"
SHOP = "_PNXT one article shop"
OTHER_SHOP = "_PNXT one article other shop"
PREFIX = "_PNXT one article "


class TestTheCatalogueShowsOnlyTheArticlesThePersonReads(FrappeTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		_user(OWNER, OWNER_ROLES)
		_user(MANAGER, ("Restaurant Manager",))
		_supplier(SHOP)
		_supplier(OTHER_SHOP)
		_bottle_uom()
		group = frappe.db.sql(
			"""select name from `tabItem Group` family where is_group = 0 and not exists (
				select 1 from `tabItem Default` d where d.parenttype = 'Item Group' and d.parent = family.name
			) order by lft limit 1"""
		)[0][0]
		company = _company()
		frappe.set_user(OWNER)
		cls.mine = supplies.create_supply_item(PREFIX + "mine", group, BOTTLE_UOM)
		supplies.add_supply_pack(cls.mine, SHOP, PREFIX + "Bag", 5, 9.75, None, 1, company)
		cls.other = supplies.create_supply_item(PREFIX + "other", group, BOTTLE_UOM)
		supplies.add_supply_pack(cls.other, OTHER_SHOP, PREFIX + "Crate", 12, 31.5, None, 1, company)
		frappe.set_user("Administrator")
		frappe.share.add_docshare("Item", cls.mine, MANAGER, read=1, flags={"ignore_share_permission": True})

	def tearDown(self):
		frappe.set_user("Administrator")

	def test_one_article_read_is_one_article_given(self):
		frappe.set_user(MANAGER)
		result = supply_catalogue.catalogue()
		self.assertEqual([row["item"] for row in result["rows"]], [self.mine])
		self.assertEqual([supplier["name"] for supplier in result["suppliers"]], [SHOP])
		self.assertEqual(sum(family["count"] for family in result["families"]), 1)

	def test_asking_for_the_other_article_gives_nothing(self):
		frappe.set_user(MANAGER)
		self.assertEqual(supply_catalogue.catalogue(search=PREFIX + "other")["rows"], [])
		self.assertEqual(supply_catalogue.catalogue(supplier=OTHER_SHOP)["rows"], [])

	def test_a_role_that_reads_the_articles_still_gets_them_all(self):
		frappe.set_user(OWNER)
		given = {row["item"] for row in supply_catalogue.catalogue(search=PREFIX)["rows"]}
		self.assertEqual(given, {self.mine, self.other})
