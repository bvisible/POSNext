# //// Neoffice — added file (no upstream equivalent).
"""A manager who may only select the articles makes a spoken shopping list as the list's form lets him (maintenance#2605).

A restaurant manager alone holds no right of the ERP on its articles but `select`, which every desk account has on Item: the
article cell of a line of the shopping list's form offers the articles and saves one by its name, with no packaging, supplier or
price. The spoken list, which Nora calls, read the catalogue under `read` (with its packagings and the prices paid) and refused
him. Now (at every site, no site key since 15.12.2026) the spoken list reads the articles as the form does, by code, name and
family, and the article he confirms goes on the list as the form puts it, with the unit he said (« 2 caisses ») written as said.
What does not change:

  * nothing of a packaging, a supplier, a price or a stock is read for him or told to him, and a supplier or a packaging sent with a
    line is put aside;
  * a user permission on Item still holds back an article;
  * whoever reads the articles gets what he got before, packagings and prices;
  * the Achats screen (`catalogue`, `add_article_line`) still asks for read;
  * the former key `neoresto_list_by_select`, absent or left at 0, is read by nothing.

The acts are played by an account that holds Restaurant Manager only, and by the owner of the module's other tests (the manager
plus the ERP's item and purchase roles), never Administrator, who only lays the scene (the articles, a packaging, a supplier).
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

from pos_next.restaurant import shopping, spoken_list, supplies, supply_catalogue
from pos_next.tests.test_the_supplies_of_a_restaurant_are_written_in_the_erp_fiches import (
	BOTTLE_UOM,
	OWNER,
	OWNER_ROLES,
	_bottle_uom,
	_supplier,
	_user,
)
from pos_next.tests.test_till_writes_need_the_till import _company

MANAGER = "select-only-manager@yopmail.com"
MARKET = "_PNXT select market"
BAG = "_PNXT select Bag of 5 kg"
PRICE = 9.75
KEY = {"neoresto_list_by_select": 1}


class TestAManagerWhoMayOnlySelectTheArticlesMakesASpokenListAsTheFormDoes(FrappeTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		_user(OWNER, OWNER_ROLES)
		_user(MANAGER, ("Restaurant Manager",))
		_supplier(MARKET)
		_bottle_uom()
		cls.company = _company()
		cls.group = frappe.db.sql(
			"""select name from `tabItem Group` family where is_group = 0 and not exists (
				select 1 from `tabItem Default` d where d.parenttype = 'Item Group' and d.parent = family.name
			) order by lft limit 1"""
		)[0][0]
		frappe.set_user(OWNER)
		# distinctive words, so that nothing the site already holds is taken for them
		cls.salsify = supplies.create_supply_item("Salsifis noir de Bâle", cls.group, BOTTLE_UOM)
		supplies.add_supply_pack(cls.salsify, MARKET, BAG, 5, PRICE, None, 1, cls.company)
		cls.cardoon = supplies.create_supply_item("Cardon épineux de Genève", cls.group, BOTTLE_UOM)
		frappe.set_user("Administrator")

	def tearDown(self):
		frappe.set_user("Administrator")

	def as_manager(self):
		frappe.set_user(MANAGER)
		self.assertTrue(
			frappe.has_permission("Item", "select"), "the manager selects the articles, as a link field"
		)
		self.assertFalse(frappe.has_permission("Item", "read"), "the manager does not read the articles")

	def new_list(self):
		frappe.set_user(MANAGER)
		return shopping.new_list(self.company)

	def lines_of(self, name):
		return frappe.get_all(
			"Restaurant Shopping List Line",
			filters={"parent": name},
			fields=["item", "qty", "uom", "supplier", "estimated_rate"],
		)

	def only_the_cardoon_for_the_manager(self):
		permission = frappe.get_doc(
			{"doctype": "User Permission", "user": MANAGER, "allow": "Item", "for_value": self.cardoon}
		).insert(ignore_permissions=True)
		self.addCleanup(
			frappe.delete_doc, "User Permission", permission.name, force=1, ignore_permissions=True
		)
		frappe.clear_cache(user=MANAGER)
		self.addCleanup(frappe.clear_cache, user=MANAGER)

	# -- key on: by name, as the form ------------------------------------------------------------------------------

	def test_key_on_the_manager_is_told_the_article_by_name_and_nothing_of_its_packaging_supplier_or_price(
		self,
	):
		self.as_manager()
		with patch.dict(frappe.conf, KEY):
			proposal = spoken_list.propose([{"text": "salsifis noir", "qty": 3}])
		(line,) = proposal["lines"]
		self.assertEqual((line["status"], line["item"]), ("matched", self.salsify))
		self.assertEqual(line["line"], {"item": self.salsify, "qty": 3, "supplier": None, "uom": None})
		self.assertIsNone(line["pack"])
		said = json.dumps(proposal, default=str)
		for secret in (MARKET, BAG, str(PRICE), "price"):
			self.assertNotIn(secret, said)

	def test_key_on_the_yes_writes_the_line_as_the_form_puts_it(self):
		name = self.new_list()
		with patch.dict(frappe.conf, KEY):
			(line,) = spoken_list.propose([{"text": "salsifis noir", "qty": 3}])["lines"]
			added = spoken_list.add([line["line"]], name)
		self.assertEqual((added["list"], added["articles"]), (name, 1))
		frappe.set_user("Administrator")
		(written,) = self.lines_of(name)
		self.assertEqual(
			(written.item, written.qty, written.uom, written.supplier), (self.salsify, 3, None, None)
		)
		self.assertFalse(written.estimated_rate)

	def test_key_on_a_unit_said_goes_on_the_line_as_said(self):
		name = self.new_list()
		with patch.dict(frappe.conf, KEY):
			(line,) = spoken_list.propose([{"text": "salsifis noir", "qty": 2, "unit": "caisses"}])["lines"]
			self.assertEqual(
				(line["status"], line["item"], line["unit"]), ("matched", self.salsify, "caisses")
			)
			self.assertEqual(line["line"]["unit_text"], "caisses", "what was read back is what is written")
			spoken_list.add([line["line"]], name)
		frappe.set_user("Administrator")
		(written,) = frappe.get_all(
			"Restaurant Shopping List Line",
			filters={"parent": name},
			fields=["item", "qty", "uom", "unit_text"],
		)
		self.assertEqual(
			(written.item, written.qty, written.uom, written.unit_text), (self.salsify, 2, None, "caisses")
		)

	def test_key_on_a_supplier_and_a_packaging_sent_with_the_line_are_put_aside(self):
		name = self.new_list()
		with patch.dict(frappe.conf, KEY):
			spoken_list.add([{"item": self.salsify, "qty": 1, "supplier": MARKET, "uom": BAG}], name)
		frappe.set_user("Administrator")
		(written,) = self.lines_of(name)
		self.assertEqual((written.supplier, written.uom), (None, None))
		self.assertFalse(written.estimated_rate)

	def test_an_article_named_by_anything_but_its_code_is_never_read_by_select(self):
		self.as_manager()
		with patch.dict(frappe.conf, KEY):
			self.assertFalse(supply_catalogue.selects_only({"name": self.salsify}))
			with self.assertRaises(frappe.PermissionError):
				supply_catalogue.packs_for_the_spoken_list({"name": self.salsify})

	def test_key_on_a_quantity_in_a_measure_with_no_packaging_known_stays_a_free_line(self):
		self.as_manager()
		with patch.dict(frappe.conf, KEY):
			(line,) = spoken_list.propose([{"text": "salsifis noir", "qty": 2, "unit": "kg"}])["lines"]
		self.assertEqual(line["status"], "unknown", "a number of packs would be a guess (the app's own rule)")
		self.assertTrue(line["line"]["free"])

	# -- what stays as it was ----------------------------------------------------------------------------------------

	def test_key_on_a_user_permission_still_holds_back_an_article(self):
		self.only_the_cardoon_for_the_manager()
		name = self.new_list()
		with patch.dict(frappe.conf, KEY):
			# the check by select is made on that very article: the user permission holds it back there, before any save
			with self.assertRaises(frappe.PermissionError):
				supply_catalogue.packs_for_the_spoken_list(self.salsify)
			(line,) = spoken_list.propose([{"text": "salsifis noir", "qty": 1}])["lines"]
			self.assertNotEqual(line["item"], self.salsify)
			with self.assertRaises(frappe.PermissionError):
				spoken_list.add([{"item": self.salsify, "qty": 1}], name)
			(allowed,) = spoken_list.propose([{"text": "cardon epineux", "qty": 1}])["lines"]
		self.assertEqual((allowed["status"], allowed["item"]), ("matched", self.cardoon))

	def test_with_no_site_key_the_manager_makes_his_list_as_the_form_does(self):
		name = self.new_list()
		with patch.dict(frappe.conf):
			frappe.conf.pop("neoresto_list_by_select", None)
			(absent,) = spoken_list.propose([{"text": "salsifis noir", "qty": 1}])["lines"]
		with patch.dict(frappe.conf, {"neoresto_list_by_select": 0}):
			(zero,) = spoken_list.propose([{"text": "salsifis noir", "qty": 1}])["lines"]
			added = spoken_list.add([zero["line"]], name)
		for line in (absent, zero):
			self.assertEqual((line["status"], line["item"]), ("matched", self.salsify))
			self.assertIsNone(line["pack"])
		self.assertEqual((added["list"], added["articles"]), (name, 1))

	def test_the_owner_who_reads_the_articles_gets_the_catalogue_s_proposal(self):
		frappe.set_user(OWNER)
		(line,) = spoken_list.propose([{"text": "salsifis noir", "qty": 2}])["lines"]
		self.assertEqual((line["pack"]["supplier"], line["pack"]["price"]), (MARKET, PRICE))

	def test_key_on_the_achats_screen_still_asks_for_read(self):
		name = self.new_list()
		with patch.dict(frappe.conf, KEY):
			with self.assertRaises(frappe.PermissionError):
				supply_catalogue.catalogue()
			with self.assertRaises(frappe.PermissionError):
				shopping.add_article_line(name, self.salsify, 1)
