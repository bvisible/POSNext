# //// Neoffice — added file (no upstream equivalent).
"""A discount reserved for some customers is given to them alone by a till without the network, as the server does with it (asked on 24.12.2026).

The till is told whom each rule is for: a group of customers with the groups under it, a territory, one customer, in a rule of its own as in a promotional
scheme. What it has no way to judge (a condition, a sales partner, the warehouse or the price list of another till) it leaves to the server. `the_till_alone` below
reads the answer as the till does offline (stores/posOffers.js `isReservedForAnother`); each case compares it with what `apply_offers` gives online.
"""

import frappe

from pos_next.api import offers
from pos_next.test_promotions import CUSTOMER, ITEM_A
from pos_next.tests.test_apply_offers import _OffersBase, _percent_off


def _under(doctype, name, parent, is_group=0):
	field = frappe.scrub(doctype)
	return (
		frappe.get_doc(
			{"doctype": doctype, f"{field}_name": name, f"parent_{field}": parent, "is_group": is_group}
		)
		.insert(ignore_permissions=True)
		.name
	)


def _root(doctype):
	return frappe.db.get_value(doctype, {f"parent_{frappe.scrub(doctype)}": ("is", "not set"), "is_group": 1})


class TestAReservedDiscountIsReservedWithoutTheNetworkToo(_OffersBase):
	def setUp(self):
		super().setUp()
		# the engine keeps the ancestors of a group for the request: a group made by a test is read again
		frappe.flags.tree_conditions = {}
		self.addCleanup(frappe.flags.pop, "tree_conditions", None)
		self.resellers = _under("Customer Group", "_PNXT_TEST Resellers", _root("Customer Group"), 1)
		self.swiss = _under("Customer Group", "_PNXT_TEST Swiss Resellers", self.resellers)
		self.valley = _under("Territory", "_PNXT_TEST Valley", _root("Territory"), 1)
		self.village = _under("Territory", "_PNXT_TEST Village", self.valley)
		self.reseller = self.customer("Reseller", customer_group=self.swiss)
		self.villager = self.customer("Villager", territory=self.village)

	def customer(self, name, **fields):
		group, territory = frappe.db.get_value("Customer", CUSTOMER, ["customer_group", "territory"])
		row = {"customer_group": group, "territory": territory, "customer_type": "Individual", **fields}
		return (
			frappe.get_doc({"doctype": "Customer", "customer_name": f"_PNXT_TEST {name}", **row})
			.insert(ignore_permissions=True)
			.name
		)

	def told(self):
		return {row["name"]: row for row in offers.get_offers(self.ctx.pos_profile)}

	def the_till_alone(self, rule, customer):
		"""Whether the till, without the network, gives this rule to this customer."""
		row = self.told()[rule]
		if row["only_online"]:
			return False
		group, territory = frappe.db.get_value("Customer", customer, ["customer_group", "territory"])
		return (
			(not row["customer"] or row["customer"] == customer)
			and (row["customer_groups"] is None or group in row["customer_groups"])
			and (row["territories"] is None or territory in row["territories"])
		)

	def the_server(self, customer):
		return self._discounts(self._offers(self._cart(ITEM_A, customer=customer)))[0] > 0

	def assert_given(self, rule, to, not_to):
		for customer in (to, not_to):
			self.assertEqual(
				(self.the_server(customer), self.the_till_alone(rule, customer)),
				(customer == to,) * 2,
				(customer, "with the network, without it"),
			)

	def test_a_group_and_the_groups_under_it(self):
		rule = _percent_off(
			"_PNXT_TEST_Resellers", ITEM_A, 20, applicable_for="Customer Group", customer_group=self.resellers
		)
		self.assert_given(rule, to=self.reseller, not_to=CUSTOMER)

	def test_a_group_gives_nothing_to_the_one_beside_it(self):
		rule = _percent_off(
			"_PNXT_TEST_Swiss", ITEM_A, 20, applicable_for="Customer Group", customer_group=self.swiss
		)
		abroad = _under("Customer Group", "_PNXT_TEST Resellers Abroad", self.resellers)
		self.assert_given(
			rule, to=self.reseller, not_to=self.customer("Reseller Abroad", customer_group=abroad)
		)

	def test_a_territory_and_those_inside_it(self):
		rule = _percent_off(
			"_PNXT_TEST_Valley", ITEM_A, 15, applicable_for="Territory", territory=self.valley
		)
		self.assert_given(rule, to=self.villager, not_to=CUSTOMER)

	def test_a_rule_for_the_whole_tree_of_groups_is_for_everybody(self):
		rule = _percent_off(
			"_PNXT_TEST_All",
			ITEM_A,
			5,
			applicable_for="Customer Group",
			customer_group=_root("Customer Group"),
		)
		self.assertTrue(self.the_server(CUSTOMER))
		self.assertTrue(self.the_till_alone(rule, CUSTOMER))
		self.assertIsNone(self.told()[rule]["customer_groups"])

	def test_a_promotional_scheme_says_whom_it_is_for(self):
		scheme = frappe.get_doc(
			{
				"doctype": "Promotional Scheme",
				"__newname": "_PNXT_TEST Scheme of the resellers",
				"apply_on": "Item Code",
				"items": [{"item_code": ITEM_A}],
				"selling": 1,
				"company": self.ctx.company,
				"currency": self.ctx.currency,
				"applicable_for": "Customer Group",
				"customer_group": [{"customer_group": self.resellers}],
				"price_discount_slabs": [
					{
						"rule_description": "Resellers",
						"min_qty": 1,
						"rate_or_discount": "Discount Percentage",
						"discount_percentage": 20,
					}
				],
			}
		).insert(ignore_permissions=True)
		rule = frappe.db.get_value("Pricing Rule", {"promotional_scheme": scheme.name})
		self.assertIn(rule, self.told())
		self.assert_given(rule, to=self.reseller, not_to=CUSTOMER)

	def of_this_till(self):
		return frappe.db.get_value(
			"POS Profile", self.ctx.pos_profile, ["warehouse", "selling_price_list"], as_dict=1
		)

	def compared(self, rules):
		"""What the server and the till without the network give of each rule, one rule on at a time."""
		seen = {}
		for what, fields in rules.items():
			rule = _percent_off(f"_PNXT_TEST {what}", ITEM_A, 30, **fields)
			seen[what] = (self.the_server(CUSTOMER), self.the_till_alone(rule, CUSTOMER))
			frappe.db.set_value("Pricing Rule", rule, "disable", 1)
		return seen

	def test_the_till_gives_nothing_it_has_no_way_to_judge(self):
		here = self.of_this_till()
		elsewhere = frappe.db.get_value(
			"Warehouse", {"company": self.ctx.company, "is_group": 0, "name": ("!=", here.warehouse)}
		)
		another_list = frappe.copy_doc(frappe.get_doc("Price List", here.selling_price_list))
		another_list.price_list_name = "_PNXT_TEST Another List"
		another_list.insert(ignore_permissions=True)
		partner = frappe.get_doc(
			{
				"doctype": "Sales Partner",
				"partner_name": "_PNXT_TEST Partner",
				"commission_rate": 0,
				"territory": self.village,
			}
		).insert(ignore_permissions=True)
		rules = {
			"another warehouse": {"warehouse": elsewhere},
			"another price list": {"for_price_list": another_list.name, "currency": another_list.currency},
			"a sales partner": {"applicable_for": "Sales Partner", "sales_partner": partner.name},
			"a condition": {"condition": "customer_name == 'Nobody'"},
		}
		self.assertTrue(elsewhere)
		self.assertEqual(self.compared(rules), dict.fromkeys(rules, (False, False)))

	def test_a_rule_of_this_warehouse_and_of_this_price_list_is_given(self):
		here = self.of_this_till()
		rules = {
			"this warehouse": {"warehouse": here.warehouse},
			"the one above it": {
				"warehouse": frappe.db.get_value("Warehouse", here.warehouse, "parent_warehouse")
			},
			"this price list": {
				"for_price_list": here.selling_price_list,
				"currency": frappe.db.get_value("Price List", here.selling_price_list, "currency"),
			},
		}
		self.assertEqual(self.compared(rules), dict.fromkeys(rules, (True, True)))

	def test_the_tills_hear_of_a_customer_with_the_group_and_the_territory(self):
		from unittest.mock import patch

		from pos_next import realtime_events

		with patch.object(realtime_events, "_tell_the_tills") as tell:
			realtime_events.emit_customer_event(frappe.get_doc("Customer", self.reseller))

		event = tell.call_args.args[1]
		self.assertEqual(
			(event["customer_group"], event["territory"]),
			(self.swiss, frappe.db.get_value("Customer", self.reseller, "territory")),
		)
