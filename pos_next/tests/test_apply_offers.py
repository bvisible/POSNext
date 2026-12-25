# Copyright (c) 2026, BrainWise and contributors
# For license information, please see license.txt

"""apply_offers: the in-host promotion engine (used when the POSNext Promotions app is absent).

test_promotions.py drives the discount shapes end to end through submit. These tests cover what it does
not: which rules are considered (selection, one-time-per-customer, profile switch), where the customer's
group comes from, what the endpoint accepts and how failures reach the caller.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt

from pos_next.api import invoices
from pos_next.test_promotions import (
	CUSTOMER,
	ITEM_A,
	ITEM_B,
	_cart_payload,
	_ctx,
	_line,
	_make_rule,
)


def _percent_off(title, item, percent, **extra):
	return _make_rule(
		title,
		apply_on="Item Code",
		items=[{"item_code": item}],
		rate_or_discount="Discount Percentage",
		price_or_product_discount="Price",
		discount_percentage=percent,
		**extra,
	)


class _OffersBase(FrappeTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		cls.ctx = _ctx()

	def setUp(self):
		super().setUp()
		frappe.db.savepoint("offers_test")  # a rule or record made here is gone after the test

	def tearDown(self):
		frappe.db.rollback(save_point="offers_test")
		# a rollback does not undo the document cache: a profile changed by a test must be re-read
		frappe.clear_document_cache("POS Profile", self.ctx.pos_profile)
		super().tearDown()

	def _offers(self, payload, selected=None):
		return invoices.apply_offers(
			invoice_data=json.dumps(payload), selected_offers=json.dumps(selected) if selected else None
		)

	def _cart(self, *lines, customer=None):
		payload = _cart_payload(self.ctx, [_line(self.ctx, code, qty=1) for code in lines])
		if customer:
			payload["customer"] = customer
		return payload

	def _discounts(self, response):
		return [flt(row.get("discount_percentage")) for row in response["items"]]


class TestWhichRulesAreConsidered(_OffersBase):
	def test_every_matching_rule_applies_when_none_is_selected(self):
		_percent_off("_PNXT_TEST_OffersA", ITEM_A, 10)
		_percent_off("_PNXT_TEST_OffersB", ITEM_B, 20)

		response = self._offers(self._cart(ITEM_A, ITEM_B))

		self.assertEqual(self._discounts(response), [10, 20])

	def test_only_the_selected_rules_apply(self):
		rule_a = _percent_off("_PNXT_TEST_OffersSelA", ITEM_A, 10)
		_percent_off("_PNXT_TEST_OffersSelB", ITEM_B, 20)

		response = self._offers(self._cart(ITEM_A, ITEM_B), selected=[rule_a])

		self.assertEqual(self._discounts(response), [10, 0])
		self.assertEqual(response["applied_pricing_rules"], [rule_a])

	def test_a_single_rule_name_instead_of_a_json_list_is_accepted(self):
		rule_a = _percent_off("_PNXT_TEST_OffersOne", ITEM_A, 10)
		_percent_off("_PNXT_TEST_OffersOther", ITEM_B, 20)

		response = invoices.apply_offers(
			invoice_data=json.dumps(self._cart(ITEM_A, ITEM_B)), selected_offers=rule_a
		)

		self.assertEqual(self._discounts(response), [10, 0])

	def test_a_profile_that_ignores_pricing_rules_gets_none(self):
		_percent_off("_PNXT_TEST_OffersIgnored", ITEM_A, 10)
		frappe.db.set_value("POS Profile", self.ctx.pos_profile, "ignore_pricing_rule", 1)
		frappe.clear_document_cache("POS Profile", self.ctx.pos_profile)

		response = self._offers(self._cart(ITEM_A))

		self.assertNotIn("applied_pricing_rules", response)
		self.assertEqual(self._discounts(response), [0])


# //// Neoffice — added class (no upstream equivalent), neoffice-maintenance#4305
class TestAnArticleBoughtForAnotherOneAtAReducedPrice(_OffersBase):
	"""« A bought, B at a reduced price »: the line of A keeps its price, whatever the rule gives to B."""

	def test_the_article_bought_is_sold_at_its_own_price(self):
		for gives, discount in (
			({"rate_or_discount": "Rate", "rate": 45}, 35),
			({"rate_or_discount": "Discount Percentage", "discount_percentage": 25}, 20),
			({"rate_or_discount": "Discount Amount", "discount_amount": 8}, 8),
		):
			with self.subTest(gives["rate_or_discount"]):
				rule = _make_rule(
					"_PNXT_TEST_OffersOtherArticle",
					apply_on="Item Code",
					items=[{"item_code": ITEM_A}],
					apply_rule_on_other="Item Code",
					other_item_code=ITEM_B,
					min_qty=1,
					price_or_product_discount="Price",
					**gives,
				)
				bought, reduced = self._offers(self._cart(ITEM_A, ITEM_B))["items"]
				self.assertEqual((flt(bought["price_list_rate"]), flt(bought["discount_amount"])), (50, 0))
				self.assertEqual(
					(flt(reduced["price_list_rate"]), flt(reduced["discount_amount"], 6)), (80, discount)
				)
				self.assertEqual(reduced["pricing_rules"], rule)


class TestNothingToEvaluate(_OffersBase):
	def test_an_empty_cart(self):
		self.assertEqual(self._offers({"items": [], "pos_profile": self.ctx.pos_profile}), {"items": []})

	def test_a_cart_without_a_profile_is_returned_as_it_is(self):
		payload = self._cart(ITEM_A)
		del payload["pos_profile"]

		response = self._offers(payload)

		self.assertEqual(response, {"items": payload["items"]})


class TestOneTimePerCustomer(_OffersBase):
	"""A one-time rule is for a real customer who has not redeemed it yet."""

	def setUp(self):
		super().setUp()
		self.rule = _percent_off("_PNXT_TEST_OffersOnce", ITEM_A, 25, one_time_per_customer=1)
		self.customer = frappe.get_doc(
			{
				"doctype": "Customer",
				"customer_name": "_PNXT Once Customer",
				"customer_group": frappe.db.get_value("Customer", CUSTOMER, "customer_group"),
				"territory": frappe.db.get_value("Customer", CUSTOMER, "territory"),
				"customer_type": "Individual",
			}
		).insert(ignore_permissions=True)

	def _redeem(self, customer, rule):
		"""What the sale's hook records on submit (see sales_invoice_hooks)."""
		frappe.get_doc(
			{
				"doctype": "One Time Customer Offer Usage",
				"customer": customer,
				"pricing_rule": rule,
			}
		).insert(ignore_permissions=True)

	def test_it_applies_to_a_customer_who_has_not_redeemed_it(self):
		response = self._offers(self._cart(ITEM_A, customer=self.customer.name))

		self.assertEqual(self._discounts(response), [25])

	def test_it_does_not_apply_to_the_walk_in_customer_of_the_profile(self):
		response = self._offers(self._cart(ITEM_A, customer=CUSTOMER))

		self.assertEqual(self._discounts(response), [0])

	def test_it_does_not_apply_without_a_customer(self):
		payload = self._cart(ITEM_A)
		payload["customer"] = None

		self.assertEqual(self._discounts(self._offers(payload)), [0])

	def test_it_does_not_apply_again_after_the_customer_redeemed_it(self):
		"""The record is named by ERPNext's autoname, not by the code that looks for it."""
		self._redeem(self.customer.name, self.rule)

		response = self._offers(self._cart(ITEM_A, customer=self.customer.name))

		self.assertEqual(self._discounts(response), [0])

	def test_another_customers_redemption_does_not_count(self):
		other = frappe.get_doc(
			{
				"doctype": "Customer",
				"customer_name": "_PNXT Other Customer",
				"customer_group": self.customer.customer_group,
				"territory": self.customer.territory,
				"customer_type": "Individual",
			}
		).insert(ignore_permissions=True)
		self._redeem(other.name, self.rule)

		response = self._offers(self._cart(ITEM_A, customer=self.customer.name))

		self.assertEqual(self._discounts(response), [25])

	def test_the_redemptions_of_all_rules_are_read_in_one_query(self):
		second = _percent_off("_PNXT_TEST_OffersOnce2", ITEM_B, 30, one_time_per_customer=1)
		self._redeem(self.customer.name, second)
		reads = []
		real = frappe.get_all

		def spy(doctype, *args, **kwargs):
			if doctype == "One Time Customer Offer Usage":
				reads.append(1)
			return real(doctype, *args, **kwargs)

		with patch.object(frappe, "get_all", spy):
			response = self._offers(self._cart(ITEM_A, ITEM_B, customer=self.customer.name))

		self.assertEqual(len(reads), 1)
		self.assertEqual(self._discounts(response), [25, 0])  # A not redeemed, B redeemed


class TestCustomerGroup(_OffersBase):
	"""The cart carries a customer, not its group: the rule's group is matched through the Customer."""

	def test_a_rule_for_a_customer_group_applies_to_its_members_only(self):
		own_group = frappe.db.get_value("Customer", CUSTOMER, "customer_group")
		other_group = (
			frappe.db.get_value("Customer Group", {"is_group": 0, "name": ["!=", own_group]}, "name")
			or frappe.get_doc(
				{
					"doctype": "Customer Group",
					"customer_group_name": "_PNXT Other Group",
					"parent_customer_group": "All Customer Groups",
				}
			)
			.insert(ignore_permissions=True)
			.name
		)
		_percent_off(
			"_PNXT_TEST_OffersGroup", ITEM_A, 15, applicable_for="Customer Group", customer_group=own_group
		)
		outsider = frappe.get_doc(
			{
				"doctype": "Customer",
				"customer_name": "_PNXT Outsider",
				"customer_group": other_group,
				"territory": frappe.db.get_value("Customer", CUSTOMER, "territory"),
				"customer_type": "Individual",
			}
		).insert(ignore_permissions=True)

		member = self._offers(self._cart(ITEM_A, customer=CUSTOMER))
		other = self._offers(self._cart(ITEM_A, customer=outsider.name))

		self.assertEqual(self._discounts(member), [15])
		self.assertEqual(self._discounts(other), [0])


# //// Neoffice — added class (no upstream equivalent; 24.12.2026): upstream answered the lines as they were sent when none of the offers is the customer's, the discount of the customer before included.
class TestWhatTheCustomerBeforeLeaves(_OffersBase):
	"""A sale keeps its lines when its customer changes: the answer takes off them what the new one has no right to."""

	def setUp(self):
		super().setUp()
		# An offer on the whole sale, running on the site, hid the fault: no other rule is there
		for name in frappe.get_all("Pricing Rule", {"disable": 0}, pluck="name"):
			frappe.db.set_value("Pricing Rule", name, "disable", 1)
		self.rule = _percent_off(
			"_PNXT_TEST_OffersHers", ITEM_A, 20, applicable_for="Customer", customer=CUSTOMER
		)
		self.next_one = frappe.copy_doc(frappe.get_doc("Customer", CUSTOMER))
		self.next_one.customer_name = "_PNXT Next One"
		self.next_one.insert(ignore_permissions=True)

	def _after_her(self, customer, **line):
		"""The cart as the till sends it: priced for her, then given to `customer`."""
		cart = self._cart(ITEM_A, ITEM_B, customer=customer)
		cart["items"][0].update(
			{"discount_percentage": 20, "discount_amount": 5, "pricing_rules": [self.rule]}
		)
		cart["items"][1].update(line)
		return cart

	def test_the_discount_of_the_customer_before_leaves_the_line(self):
		for selected in ([self.rule], None):
			with self.subTest(selected=selected):
				row = self._offers(self._after_her(self.next_one.name), selected)["items"][0]

				self.assertEqual(flt(row["discount_percentage"]), 0)
				self.assertEqual(flt(row["discount_amount"]), 0)
				self.assertFalse(row["pricing_rules"])
				self.assertEqual(
					flt(row["price_list_rate"]), flt(self._cart(ITEM_A)["items"][0]["price_list_rate"])
				)

	def test_hers_stays_while_she_is_the_customer(self):
		response = self._offers(self._after_her(CUSTOMER), [self.rule])

		self.assertEqual(self._discounts(response), [20, 0])
		self.assertEqual(response["applied_pricing_rules"], [self.rule])

	def test_what_the_cashier_gave_by_hand_stays(self):
		by_hand = {"discount_percentage": 10, "discount_source": "manual_discount"}

		response = self._offers(self._after_her(self.next_one.name, **by_hand), [self.rule])

		self.assertEqual(self._discounts(response), [0, 10])


class TestEndpoint(_OffersBase):
	def test_post_only_and_frappe_checks_the_argument_types(self):
		# //// Neoffice — our frappe fork keeps these methods in a tuple (upstream CI: a list): compared as a list.
		self.assertEqual(list(frappe.allowed_http_methods_for_whitelisted_func[invoices.apply_offers]), ["POST"])
		with self.assertRaises(frappe.exceptions.FrappeTypeError):
			frappe.call(invoices.apply_offers, invoice_data=[1, 2])
		response = frappe.call(invoices.apply_offers, invoice_data=json.dumps(self._cart(ITEM_A)))
		self.assertIn("items", response)

	def test_the_response_keeps_its_shape(self):
		_percent_off("_PNXT_TEST_OffersShape", ITEM_A, 10)

		response = self._offers(self._cart(ITEM_A))

		self.assertEqual(
			set(response),
			{
				"items",
				"free_items",
				"applied_pricing_rules",
				"additional_discount_percentage",
				"discount_amount",
				"apply_discount_on",
				# //// Neoffice — upstream v3.0.0 adds the invoice-level percentage to the answer
				"discount_percentage",
			},
		)

	def test_a_failure_reaches_the_caller_as_what_it_is(self):
		"""Not re-wrapped into a generic validation message: a permission error stays one."""
		with patch.object(invoices, "erpnext_apply_pricing_rule", side_effect=frappe.PermissionError):
			with self.assertRaises(frappe.PermissionError):
				self._offers(self._cart(ITEM_A))
