# //// Neoffice — added file (no upstream equivalent). The till's door to the shop's discounts (pos_next/shop_discounts.py): what it asks of a
# //// provider, what it adds to the answer of the offers, and when it refuses a sale. The provider here is a stand-in: the shop's own calculation
# //// is tested in the shop's app (commera/tests/test_till_discounts.py), and the two together in test_a_shop_discount_is_the_same_at_the_till.py.

"""POS Next computes none of the shop's discounts: a provider answers, and the sale is refused if the shop prices it otherwise at the save."""

import json
from types import SimpleNamespace
from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt

from pos_next import shop_discounts
from pos_next.api import invoices, offers
from pos_next.test_promotions import (
	CUSTOMER,
	ITEM_A,
	ITEM_B,
	_cart_payload,
	_ctx,
	_line,
	_resolve_customer_group,
	_resolve_territory,
	_till_cashier,
)

PROVIDER = "pos_next.shop_discounts.provider"


class _Shop:
	"""A provider as a shop app would declare it: five off each unit of the first line, two off the order, a code `SHOP10`."""

	def __init__(self, total=0.0):
		self.carts = []
		self.prepared = []
		self.total = total

	def functions(self):
		return {
			"price_cart": self.price_cart,
			"is_shop_code": lambda code: code.strip().upper() == "SHOP10",
			"check_code": lambda code, customer, walk_in: {
				"valid": not walk_in,
				"code": code,
				"title": "Ten off",
				"message": None if not walk_in else "needs a customer",
			},
			"prepare_invoice": lambda doc, codes, walk_in: self.prepared.append((list(codes), walk_in)),
			"shop_total": lambda doc: self.total,
		}

	def price_cart(self, cart):
		self.carts.append(cart)
		lines = []
		if cart["items"]:
			lines.append(
				{"index": 0, "qty": cart["items"][0]["qty"], "unit_discount": 5.0, "discount": "PRLE-1"}
			)
		return {
			"lines": lines,
			"order_discount": 2.0,
			"apply_discount_on": "Grand Total",
			"allocations": [],
			"codes": [{"code": code, "applied": True, "message": None} for code in cart["codes"]],
		}


class _TillBase(FrappeTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		cls.ctx = _ctx()

	def setUp(self):
		super().setUp()
		frappe.db.savepoint("shop_till_test")
		self.shop = _Shop()

	def tearDown(self):
		frappe.db.rollback(save_point="shop_till_test")
		frappe.clear_document_cache("POS Profile", self.ctx.pos_profile)
		super().tearDown()

	def cart(self, *lines, **extra):
		payload = _cart_payload(self.ctx, [_line(self.ctx, code, qty=qty) for code, qty in lines])
		payload.update(extra)
		return payload

	def offers(self, payload):
		with as_role(_till_cashier(self.ctx.pos_profile)):
			return invoices.apply_offers(invoice_data=json.dumps(payload))


class TestWhatTheTillAsksOfTheShop(_TillBase):
	def test_a_till_that_does_not_ask_is_not_answered_with_the_shop(self):
		# The guest QR order and the shop scan read apply_offers as the system: their answer is what it always was.
		with patch(PROVIDER, return_value=self.shop.functions()):
			result = self.offers(self.cart((ITEM_A, 2)))
		self.assertNotIn("shop", result)
		self.assertEqual(self.shop.carts, [])

	def test_a_site_without_a_provider_answers_what_it_always_did(self):
		with patch(PROVIDER, return_value=None):
			result = self.offers(self.cart((ITEM_A, 2), price_shop_discounts=1))
		self.assertNotIn("shop", result)
		self.assertNotIn("shop_discount", result["items"][0])

	def test_the_answer_carries_the_shops_share_of_each_line_and_of_the_order(self):
		with patch(PROVIDER, return_value=self.shop.functions()):
			result = self.offers(
				self.cart((ITEM_A, 2), (ITEM_B, 1), price_shop_discounts=1, shop_codes=["spring"])
			)

		self.assertEqual(result["items"][0]["shop_discount"], 5.0)
		self.assertEqual(result["items"][0]["shop_discount_rule"], "PRLE-1")
		self.assertNotIn("shop_discount", result["items"][1])
		self.assertEqual(result["shop"]["order_discount"], 2.0)
		self.assertEqual(result["shop"]["codes"], [{"code": "spring", "applied": True, "message": None}])
		# the shop is asked for the lines at their list price, the codes typed and the company of the till
		cart = self.shop.carts[0]
		self.assertEqual(cart["company"], self.ctx.company)
		self.assertEqual(cart["codes"], ["spring"])
		self.assertEqual([row["item_code"] for row in cart["items"]], [ITEM_A, ITEM_B])
		self.assertEqual(cart["items"][0]["price_list_rate"], 50.0)
		self.assertEqual(cart["items"][0]["rate"], 50.0)

	def test_a_line_the_cashier_priced_by_hand_is_not_the_shops_to_discount(self):
		payload = self.cart((ITEM_A, 1), price_shop_discounts=1)
		payload["items"][0]["is_rate_manually_edited"] = 1
		with patch(PROVIDER, return_value=self.shop.functions()):
			result = self.offers(payload)
		self.assertEqual(self.shop.carts[0]["items"], [])
		self.assertNotIn("shop_discount", result["items"][0])

	def test_the_shop_discounts_from_what_the_cashier_gave_by_hand(self):
		payload = self.cart((ITEM_A, 2), price_shop_discounts=1)
		payload["items"][0]["discount_percentage"] = 10
		with patch(PROVIDER, return_value=self.shop.functions()):
			self.offers(payload)
		self.assertEqual(self.shop.carts[0]["items"][0]["rate"], 45.0)

	def test_the_shop_discounts_from_what_was_announced_at_booking(self):
		"""A service at 50.00 today, announced at 40.00 (28.12.2026): the shop's share is counted on 40.00, unless today's price is the better one."""
		for discount, asked in ((0, 40.0), (10, 40.0), (30, 35.0)):
			with self.subTest(discount=discount), patch(PROVIDER, return_value=self.shop.functions()):
				payload = self.cart((ITEM_A, 2), price_shop_discounts=1)
				payload["items"][0].update(announced_price=40, discount_percentage=discount)
				self.offers(payload)
				self.assertEqual(self.shop.carts[-1]["items"][0]["rate"], asked)

	def test_a_shop_that_fails_leaves_the_sale_priced_without_it(self):
		def broken(cart):
			raise RuntimeError("the shop is down")

		functions = {**self.shop.functions(), "price_cart": broken}
		with patch(PROVIDER, return_value=functions):
			result = self.offers(self.cart((ITEM_A, 1), price_shop_discounts=1))
		self.assertTrue(result["shop"]["error"])
		self.assertNotIn("shop_discount", result["items"][0])


class TestACodeTypedAtTheTill(_TillBase):
	def validate(self, code, customer):
		with as_role(_till_cashier(self.ctx.pos_profile)):
			return offers.validate_coupon(code, customer, self.ctx.company)

	def test_a_code_the_shop_knows_is_answered_by_the_shop(self):
		with patch(PROVIDER, return_value=self.shop.functions()):
			answer = self.validate(" shop10", None)
		# nobody is the customer of passage: what the shop keeps for a customer is refused to it
		self.assertFalse(answer["valid"])
		self.assertEqual(answer["shop_code"], "SHOP10")
		with patch(PROVIDER, return_value=self.shop.functions()):
			named = frappe.get_doc(
				{
					"doctype": "Customer",
					"customer_name": "_PNXT_TEST_SHOP_BUYER",
					"customer_group": _resolve_customer_group(),
					"territory": _resolve_territory(),
				}
			).insert(ignore_permissions=True)
			answer = self.validate("shop10", named.name)
		self.assertTrue(answer["valid"])
		self.assertEqual(answer["title"], "Ten off")

	def test_a_code_the_shop_does_not_know_is_the_erps_as_it_was(self):
		with (
			patch(PROVIDER, return_value=self.shop.functions()),
			patch.object(
				offers, "_validate_erp_coupon", return_value={"valid": False, "message": "erp"}
			) as erp,
		):
			answer = self.validate("OTHER", CUSTOMER)
		self.assertEqual(answer, {"valid": False, "message": "erp"})
		erp.assert_called_once()

	def test_without_a_provider_every_code_is_the_erps(self):
		with (
			patch(PROVIDER, return_value=None),
			patch.object(offers, "_validate_erp_coupon", return_value={"valid": True}) as erp,
		):
			self.validate("SHOP10", CUSTOMER)
		erp.assert_called_once()


class TestASaleTheTillPricedWithTheShop(_TillBase):
	def save(self, expected, codes=("SPRING",)):
		payload = self.cart(
			(ITEM_A, 2),
			shop_priced=1,
			shop_codes=list(codes),
			shop_expected_total=expected,
		)
		payload["payments"] = []
		with as_role(_till_cashier(self.ctx.pos_profile)):
			return invoices.update_invoice(json.dumps(payload))

	def test_the_draft_is_marked_for_the_shop_with_the_codes_and_the_customer_of_passage(self):
		self.shop.total = 12.0
		with patch(PROVIDER, return_value=self.shop.functions()):
			draft = self.save(12.0)
		self.assertEqual(frappe.db.get_value("Sales Invoice", draft["name"], "docstatus"), 0)
		# the till of the test sells to its profile's own customer: the customer of passage
		self.assertEqual(self.shop.prepared, [(["SPRING"], True)])

	def test_a_sale_is_refused_when_the_shop_prices_it_otherwise_at_the_save(self):
		# a code used up, a budget reached or a rule ended between the cart and the payment
		self.shop.total = 3.0
		with patch(PROVIDER, return_value=self.shop.functions()):
			# the till reads this class name to price the cart again
			with self.assertRaises(shop_discounts.ShopDiscountsChanged) as caught:
				self.save(12.0)
		self.assertIn("discounts of this sale have changed", str(caught.exception).lower().replace("  ", " "))

	def test_a_cent_of_rounding_is_not_a_change(self):
		self.shop.total = 12.03
		with patch(PROVIDER, return_value=self.shop.functions()):
			draft = self.save(12.0)
		self.assertTrue(draft["name"])

	def test_a_sale_the_till_did_not_price_with_the_shop_is_left_as_it_was(self):
		payload = self.cart((ITEM_A, 1))
		payload["payments"] = []
		with (
			patch(PROVIDER, return_value=self.shop.functions()),
			as_role(_till_cashier(self.ctx.pos_profile)),
		):
			draft = invoices.update_invoice(json.dumps(payload))
		self.assertEqual(self.shop.prepared, [])
		self.assertEqual(flt(frappe.db.get_value("Sales Invoice", draft["name"], "grand_total")), 50.0)

	def test_a_sale_priced_with_the_shop_on_a_site_that_has_none_is_refused(self):
		with patch(PROVIDER, return_value=None):
			with self.assertRaises(frappe.ValidationError):
				self.save(12.0)


class TestTheErpsOfferList(_TillBase):
	def offers_named(self, *names):
		return [SimpleNamespace(name=name) for name in names]

	def test_the_shops_own_rules_are_not_listed_among_the_erps_offers(self):
		functions = {**self.shop.functions(), "is_shop_rule": lambda name: name == "PRLE-SHOP"}
		with patch(PROVIDER, return_value=functions):
			kept = shop_discounts.without_the_shops_rules(self.offers_named("PRLE-SHOP", "PRLE-ERP"))
		self.assertEqual([offer.name for offer in kept], ["PRLE-ERP"])

	def test_without_a_provider_every_offer_is_listed(self):
		with patch(PROVIDER, return_value=None):
			kept = shop_discounts.without_the_shops_rules(self.offers_named("PRLE-SHOP", "PRLE-ERP"))
		self.assertEqual(len(kept), 2)


class TestThePayloadKeys(FrappeTestCase):
	def test_what_the_till_says_of_the_shop_is_taken_out_before_the_invoice_is_built(self):
		data = {"customer": "X", "shop_priced": 1, "shop_codes": ["A"], "shop_expected_total": 4.5}
		asked = shop_discounts.take_the_payload_keys(data)
		self.assertEqual(data, {"customer": "X"})
		self.assertEqual(asked, {"shop_priced": True, "shop_codes": ["A"], "shop_expected_total": 4.5})

	def test_a_till_that_says_nothing_asks_nothing(self):
		asked = shop_discounts.take_the_payload_keys({})
		self.assertFalse(asked["shop_priced"])
