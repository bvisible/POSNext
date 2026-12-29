# //// Neoffice — added file (no upstream equivalent). The name of a gift card no longer says its code (24.12.2026).
"""A gift card is spent by its code. Carts, orders, invoices and tickets say the card by its name, so a name that holds the code
gives the card to whoever reads them. A new card is named without its code, whoever makes it; a card already sold is renamed, and
it is found, spent and given back as before.
"""

import json
import unittest
from unittest.mock import patch as replaced

import frappe
from frappe.tests.roles import as_role
from frappe.utils import flt, nowdate

from pos_next.api import gift_cards
from pos_next.patches.gift_cards import the_name_of_a_gift_card_no_longer_says_its_code as patch


class TestTheNameOfAGiftCardDoesNotSayItsCode(unittest.TestCase):
	def setUp(self):
		self.company = frappe.get_all("Company", limit=1)[0].name
		self.key = frappe.generate_hash(length=8).upper()
		self.created = []
		self.addCleanup(self.clean)
		# Of this test alone: a new site, as the CI's, has no customer until another suite makes one
		customer = {"doctype": "Customer", "customer_name": f"ZZ Name {self.key}", "customer_type": "Individual"}
		self.customer = frappe.get_doc(customer).insert(ignore_permissions=True).name
		self.created.append(("Customer", self.customer))

	def clean(self):
		mine = ["like", f"ZZ-NAME-{self.key}-%"]
		for doctype in ("Sales Invoice", "Quotation"):
			frappe.db.delete(doctype, {"name": mine})
			frappe.db.delete("Version", {"ref_doctype": doctype, "docname": mine})
		rules = [name for doctype, name in self.created if doctype == "Pricing Rule"]
		cards = frappe.get_all("Coupon Code", {"pricing_rule": ["in", rules or [""]]}, pluck="name")
		for doctype, name in [("Coupon Code", card) for card in cards] + self.created[::-1]:
			frappe.delete_doc(doctype, name, force=True, ignore_permissions=True, delete_permanently=True)
		frappe.db.commit()

	def rule(self, title="ZZ Name Rule"):
		rule = frappe.get_doc(
			{
				"doctype": "Pricing Rule",
				"title": title,
				"apply_on": "Transaction",
				"price_or_product_discount": "Price",
				"rate_or_discount": "Discount Amount",
				"discount_amount": 50,
				"selling": 1,
				"company": self.company,
				"currency": frappe.get_cached_value("Company", self.company, "default_currency"),
				"valid_from": nowdate(),
				"coupon_code_based": 1,
				"priority": "1",
			}
		).insert(ignore_permissions=True)
		self.created.append(("Pricing Rule", rule.name))
		return rule.name

	def card(self, name, code, /, **more):
		"""A card as the shop makes it; `more` turns it into one of the till, or into the code of a promotion."""
		card = frappe.get_doc(
			{
				"doctype": "Coupon Code",
				"coupon_name": name,
				"coupon_type": "Gift Card",
				"coupon_code": code,
				"pricing_rule": self.rule(),
				"valid_from": nowdate(),
				"maximum_use": 9999,
				"gift_card_amount": 50,
				"original_gift_card_amount": 50,
				"customer": self.customer,
				**more,
			}
		).insert(ignore_permissions=True)
		self.created.append(("Coupon Code", card.name))
		return card

	def sold_before(self, code, typed=None):
		"""A card of the till as it was made until now, and the submitted sale it paid 20 of: the till wrote the name of the card on
		it, or the code `typed`."""
		old = f"Gift Card {code}"
		card = self.card(
			f"ZZ Name {code[:4]} {self.key}", code, coupon_type="Promotional", pos_next_gift_card=1
		)
		frappe.rename_doc("Coupon Code", card.name, old, force=True, show_alert=False)
		frappe.db.set_value("Pricing Rule", card.pricing_rule, "title", old)
		sale = self.stored("Sales Invoice", code, docstatus=1, coupon_code=old, posa_coupon_code=typed or old)
		frappe.db.set_value("Sales Invoice", sale, {"posa_gift_card_amount_used": 20, "discount_amount": 20})
		return card.pricing_rule, sale

	def stored(self, doctype, code, **values):
		"""A document as an earlier day left it, with no check of today's."""
		doc = frappe.new_doc(doctype)
		doc.update({"company": self.company, **values})
		doc.name = f"ZZ-NAME-{self.key}-{code[:4]}"
		doc.db_insert()
		return doc.name

	def history(self, doctype, name, *changed):
		row = frappe.new_doc("Version")
		row.update({"ref_doctype": doctype, "docname": name, "data": json.dumps({"changed": changed})})
		row.insert(ignore_permissions=True)

	def renamed(self, *codes):
		"""The names the cards of `codes` have once the patch has run."""
		patch.rename_cards({"coupon_code": ["in", codes]})
		names = [frappe.db.get_value("Coupon Code", {"coupon_code": code}) for code in codes]
		for name, code in zip(names, codes, strict=True):
			self.assertNotIn(code, name)
		return names

	def spends_and_gives_back(self, code, sale):
		"""The sale takes its 20 off the card of 50 when it is submitted, and gives them back when it is cancelled."""
		paid = frappe._dict(
			frappe.db.get_value("Sales Invoice", sale, "*", as_dict=True), doctype="Sales Invoice"
		)
		gift_cards.process_gift_card_on_submit(paid)
		self.assertEqual(self.balance(code), 30)
		gift_cards.process_gift_card_on_cancel(paid)
		self.assertEqual(self.balance(code), 50)

	def balance(self, code):
		return flt(frappe.db.get_value("Coupon Code", {"coupon_code": code}, "gift_card_amount"))

	# -- a new card -----------------------------------------------------------------------------------------------

	def test_a_card_made_at_the_till_is_named_without_its_code(self):
		with as_role("accountant"):
			made = gift_cards.create_gift_card_manual(50, self.company)
		self.assertTrue(made["success"], made.get("message"))
		card = frappe.get_doc("Coupon Code", made["name"])
		self.created += [("Pricing Rule", card.pricing_rule), ("Coupon Code", card.name)]
		title = frappe.db.get_value("Pricing Rule", card.pricing_rule, "title")
		for text in (card.name, card.coupon_name, title):
			self.assertNotIn(card.coupon_code, text)
		self.assertIn(card.coupon_code[-4:], card.name)

	def test_whoever_makes_it_the_card_keeps_its_wording_and_loses_the_code(self):
		code = f"ZZNA-{self.key}-WXYZ"
		shop = self.card(f"Carte cadeau CHF 50.00 - Someone - {code}", code)
		self.assertRegex(shop.name, r"^Carte cadeau CHF 50\.00 - Someone - WXYZ [0-9a-z]{6}$")
		self.assertEqual(shop.coupon_name, shop.name)
		imported = f"ZZIM-{self.key}-WXYZ"
		self.assertRegex(self.card(imported.lower(), imported).name, r"^Gift Card WXYZ [0-9a-z]{6}$")

	def test_two_cards_that_end_alike_are_two_names(self):
		names = {self.card(f"ZZ {n}-{self.key}-WXYZ", f"{n}-{self.key}-WXYZ").name for n in ("AAAA", "BBBB")}
		self.assertEqual(len(names), 2)

	def test_the_code_of_a_promotion_stays_in_its_name(self):
		code = f"ZZPROMO{self.key}"
		self.assertEqual(self.card(code, code, coupon_type="Promotional").name, code)

	def test_a_name_that_does_not_say_the_code_is_left_alone(self):
		name = f"ZZ Neutral {self.key}"
		self.assertEqual(self.card(name, f"ZZNE-{self.key}-WXYZ").name, name)

	def test_an_import_that_names_the_document_itself_does_not_say_the_code(self):
		code = f"ZZID-{self.key}-WXYZ"
		with replaced.dict(frappe.flags, {"in_import": True}):
			card = self.card(f"Card {code}", code, name=f"Card {code}")
		self.assertRegex(card.name, r"^Card WXYZ [0-9a-z]{6}$")
		self.assertEqual(card.coupon_name, card.name)

	def test_a_card_typed_at_the_desk_without_a_code_does_not_take_it_from_its_name(self):
		name = f"ZZNOEL{self.key}"
		card = self.card(name, None, coupon_type="Promotional", pos_next_gift_card=1)
		self.assertTrue(card.coupon_code.startswith("GC-"), "the code comes out of the name of the card")
		self.assertNotIn(card.coupon_code, card.name)

	# -- a card already sold ----------------------------------------------------------------------------------------

	def test_nothing_that_says_a_card_already_sold_says_its_code(self):
		code = f"ZZOL-{self.key}-WXYZ"
		old = f"Gift Card {code}"
		rule, sale = self.sold_before(code)
		self.history("Sales Invoice", sale, ["posa_coupon_code", old, code], ["coupon_code", None, old])
		# a cart the card was taken off since: only its history says it
		cart = self.stored("Quotation", code)
		self.history("Quotation", cart, ["coupon_code", old, None])
		held = frappe.db.has_column("Quotation", "temp_coupon_code")
		if held:
			frappe.db.set_value("Quotation", cart, "temp_coupon_code", old)
		[name] = self.renamed(code)
		self.assertRegex(name, r"^Gift Card WXYZ [0-9a-z]{6}$")
		self.assertEqual(frappe.db.get_value("Coupon Code", name, "coupon_name"), name)
		self.assertEqual(
			frappe.db.get_value("Sales Invoice", sale, ["coupon_code", "posa_coupon_code"]), (name, name)
		)
		if held:
			self.assertEqual(frappe.db.get_value("Quotation", cart, "temp_coupon_code"), name)
		history = frappe.get_all("Version", {"docname": ["in", [sale, cart]]}, pluck="data")
		self.assertEqual(len(history), 2)
		notes = {"reference_doctype": "Coupon Code", "reference_name": name}
		for text in (
			frappe.db.get_value("Pricing Rule", rule, "title"),
			frappe.as_json(frappe.db.get_value("Sales Invoice", sale, "*", as_dict=True)),
			frappe.as_json(frappe.db.get_value("Quotation", cart, "*", as_dict=True)),
			*history,
			*frappe.get_all("Comment", notes, pluck="content"),
		):
			self.assertNotIn(code, text)

	def test_the_history_loses_the_code_and_nothing_else(self):
		"""The code of an old shop can be four signs long, and read like an amount or a number."""
		code = self.key[:4]
		_rule, sale = self.sold_before(code)
		self.history("Sales Invoice", sale, ["po_no", None, code], ["coupon_code", None, f"Gift Card {code}"])
		self.renamed(code)
		data = json.loads(frappe.db.get_value("Version", {"docname": sale}, "data"))
		self.assertEqual(
			data["changed"], [["po_no", None, code], ["coupon_code", None, f"Gift Card {code[2:]}"]]
		)

	def test_a_card_already_sold_is_found_spent_and_given_back_as_before(self):
		by_name, by_code = f"ZZSN-{self.key}-WXYZ", f"ZZSC-{self.key}-WXYZ"
		sales = {by_name: self.sold_before(by_name)[1], by_code: self.sold_before(by_code, typed=by_code)[1]}
		self.renamed(by_name, by_code)
		for code, sale in sales.items():
			with self.subTest(code[:4]):
				with as_role("cashier"):
					held = gift_cards.apply_gift_card(code.lower(), 80, company=self.company)
				self.assertTrue(held["success"], held.get("message"))
				self.assertEqual((held["available_balance"], held["discount_amount"]), (50, 50))
				self.spends_and_gives_back(code, sale)

	def test_cut_short_and_run_again_no_sale_loses_its_card(self):
		codes = [f"ZZ{n}-{self.key}-WXYZ" for n in ("C1", "C2")]
		sales = {code: self.sold_before(code)[1] for code in codes}
		frappe.db.commit()
		rename, done = patch.rename_card, []

		def cut(card):
			if done:
				raise RuntimeError("cut short")
			done.append(rename(card))

		with replaced.object(patch, "rename_card", cut), self.assertRaises(RuntimeError):
			patch.rename_cards({"coupon_code": ["in", codes]})
		frappe.db.rollback()
		self.renamed(*codes)
		for code in codes:
			self.spends_and_gives_back(code, sales[code])

	def test_run_again_it_changes_nothing(self):
		code = f"ZZAG-{self.key}-WXYZ"
		self.sold_before(code)
		self.assertEqual(self.renamed(code), self.renamed(code))
