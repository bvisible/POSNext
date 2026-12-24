# //// Neoffice — added file (no upstream equivalent).
"""The till is told what earns each offer as the server judges it (asked on 24.12.2026): the step of a promotion that each rule stands for, and whether the articles of the
cart are added up. The till applies the offers itself without the network, and with it asks only for those it thinks are earned: a condition told wrong is a wrong price in both cases.
"""

import frappe

from pos_next.api import offers
from pos_next.test_promotions import ITEM_A, ITEM_B, _cart_payload, _line, _make_rule
from pos_next.tests.test_apply_offers import _OffersBase, _percent_off

ASKS = ("min_qty", "max_qty", "min_amt", "max_amt")


class TestTheTillIsToldWhatEarnsAnOffer(_OffersBase):
	def told(self):
		return {row["name"]: row for row in offers.get_offers(self.ctx.pos_profile)}

	def cart(self, **quantities):
		lines = [_line(self.ctx, {"a": ITEM_A, "b": ITEM_B}[key], qty=qty) for key, qty in quantities.items()]
		return _cart_payload(self.ctx, lines)

	def scheme(self, name, table, *slabs):
		return frappe.get_doc(
			{
				"doctype": "Promotional Scheme",
				"__newname": f"_PNXT_TEST {name}",
				"apply_on": "Item Code",
				"items": [{"item_code": ITEM_A}],
				"selling": 1,
				"company": self.ctx.company,
				"currency": self.ctx.currency,
				table: [{"rule_description": f"step {at}", **slab} for at, slab in enumerate(slabs)],
			}
		).insert(ignore_permissions=True)

	def rules_of(self, scheme):
		return frappe.get_all(
			"Pricing Rule",
			{"promotional_scheme": scheme.name},
			["name", *ASKS, "discount_percentage", "free_qty"],
			order_by="min_qty",
		)

	def test_each_step_of_a_promotion_is_told_with_its_own_condition_and_discount(self):
		percent = {"rate_or_discount": "Discount Percentage"}
		scheme = self.scheme(
			"Steps",
			"price_discount_slabs",
			{"min_qty": 2, "max_qty": 4, "discount_percentage": 10, **percent},
			{"min_qty": 5, "discount_percentage": 20, **percent},
		)
		rules, told = self.rules_of(scheme), self.told()
		self.assertEqual([rule.discount_percentage for rule in rules], [10, 20])
		for rule in rules:
			for field in (*ASKS, "discount_percentage"):
				self.assertEqual(told[rule.name][field], rule[field], (rule.name, field))

		# The till asks for those the quantity earns: each quantity has the discount the server gives when it is asked for all of them
		names = [rule.name for rule in rules]
		for quantity in (1, 2, 4, 5):
			earned = [
				name
				for name in names
				if told[name]["min_qty"] <= quantity <= (told[name]["max_qty"] or quantity)
			]
			asked = self._discounts(self._offers(self.cart(a=quantity), selected=earned)) if earned else [0]
			self.assertEqual(
				asked, self._discounts(self._offers(self.cart(a=quantity), selected=names)), quantity
			)

	def test_each_step_of_a_promotion_with_a_gift_is_told_with_its_own_gift(self):
		gift = {"same_item": 1}
		scheme = self.scheme(
			"Gifts",
			"product_discount_slabs",
			{"min_qty": 3, "max_qty": 5, "free_qty": 1, **gift},
			{"min_qty": 6, "free_qty": 3, **gift},
		)
		told = self.told()
		self.assertEqual(
			[(told[rule.name]["min_qty"], told[rule.name]["free_qty"]) for rule in self.rules_of(scheme)],
			[(3, 1), (6, 3)],
		)

	def test_the_till_knows_whether_the_articles_are_added_up(self):
		both = [{"item_code": ITEM_A}, {"item_code": ITEM_B}]
		for what, fields, one_of_each in (
			("each line alone", {}, [0, 0]),
			("added up", {"mixed_conditions": 1}, [20, 20]),
		):
			rule = _percent_off(f"_PNXT_TEST {what}", ITEM_A, 20, min_qty=2, **fields)
			doc = frappe.get_doc("Pricing Rule", rule)
			doc.set("items", both)
			doc.save(ignore_permissions=True)
			self.assertEqual(self.told()[rule]["mixed_conditions"], int(bool(fields)), what)
			self.assertEqual(
				self._discounts(self._offers(self.cart(a=1, b=1), selected=[rule])), one_of_each, what
			)
			frappe.db.set_value("Pricing Rule", rule, "disable", 1)

	def test_a_rule_that_counts_past_purchases_is_left_to_the_whole_cart(self):
		rule = _percent_off(
			"_PNXT_TEST Cumulative",
			ITEM_A,
			20,
			min_qty=2,
			is_cumulative=1,
			valid_upto=frappe.utils.add_days(frappe.utils.nowdate(), 1),
		)
		self.assertEqual(self.told()[rule]["mixed_conditions"], 1)

	def group(self, name, parent):
		return (
			frappe.get_doc(
				{
					"doctype": "Item Group",
					"item_group_name": f"_PNXT_TEST {name}",
					"parent_item_group": parent,
					"is_group": 1,
				}
			)
			.insert(ignore_permissions=True)
			.name
		)

	def test_an_offer_on_a_group_is_told_with_the_groups_under_it(self):
		"""The till looks for the group of the article by its name: an article two groups below had no offer, though ERPNext gives it one."""
		root = frappe.db.get_value("Item Group", {"parent_item_group": ("in", ("", None))}, "name")
		shelf = self.group("Shelf", root)
		care = self.group("Care", shelf)
		hair, beside = self.group("Hair", care), self.group("Beside", root)
		for item, group in ((ITEM_A, hair), (ITEM_B, beside)):
			frappe.db.set_value("Item", item, "item_group", group)
			frappe.clear_document_cache("Item", item)
			self.addCleanup(frappe.clear_document_cache, "Item", item)
		on = {
			"apply_on": "Item Group",
			"rate_or_discount": "Discount Percentage",
			"price_or_product_discount": "Price",
			"discount_percentage": 20,
		}
		rule = _make_rule("_PNXT_TEST On a shelf", item_groups=[{"item_group": shelf}], **on)
		self.assertEqual(sorted(self.told()[rule]["eligible_item_groups"]), sorted([shelf, care, hair]))
		self.assertEqual(self._discounts(self._offers(self.cart(a=1, b=1), selected=[rule])), [20, 0])
		# one that names a group and one of those under it says each of them once
		both = [{"item_group": shelf}, {"item_group": care}]
		rule = _make_rule("_PNXT_TEST On a shelf and its care", item_groups=both, **on)
		self.assertEqual(sorted(self.told()[rule]["eligible_item_groups"]), sorted([shelf, care, hair]))
