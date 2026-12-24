# //// Neoffice — added file (no upstream equivalent).
"""Tips at a shop till (NeoCoiffeur study, product owner, 09.11.2026).

Product owner: « les pourboires, comme dans le restaurant […] attribués à la personne qui a servi » and « attention, on en a pour le
resto donc pars de là ». The restaurant's mechanism is the base and stays as it was: the overpayment becomes a line of the TIP item,
booked on the transit account 2211 (a tip is a pass-through for the staff, not turnover), and a `Restaurant Tip` record says whose
it is. A shop till is the same, with three differences the suite pins:

- its settings are its own POS Settings' (a restaurant till keeps its restaurant's), and switching them on makes the account and
  the item of the till's company, the way a restaurant does;
- the tip is the PEOPLE'S of the sale (its sales team, each for their part, to the cent), or a common pot, and goes to the user who
  rang it up when no one is named; a restaurant's stays the user who rang it up;
- the tip earns no commission and belongs to no restaurant, whatever restaurants the site has.
"""

import json
from unittest.mock import patch

import frappe
from frappe.utils import flt, nowdate

from pos_next import till_tips
from pos_next.api import invoices
from pos_next.pos_next.report.tips_by_server import tips_by_server
from pos_next.pos_next.utils import sales_person_commission
from pos_next.tests.internal_items import an_item_can_be_internal
from pos_next.tests.test_till_settings import TILL, TILL_MANAGER, TillSettingsCase, by_key
from pos_next.tests.test_till_writes_need_the_till import CASHIER_ROLE, _sale, _user
from pos_next.till_settings.api import get_till_settings, save_till_settings

KEY = "enable_till_tips"
LUC = "_Test Tip Luc"
SONIA = "_Test Tip Sonia"
MARIE = "_Test Tip Marie"
PEOPLE = {LUC: "TestTipLuc", SONIA: "TestTipSonia", MARIE: "TestTipMarie"}


def an_employee(first_name, company, user_id=None):
	return (
		frappe.get_doc(
			{
				"doctype": "Employee",
				"first_name": first_name,
				"gender": frappe.get_all("Gender", pluck="name", limit=1)[0],
				"date_of_birth": "1990-01-01",
				"date_of_joining": "2024-01-01",
				"company": company,
				"status": "Active",
				"user_id": user_id,
			}
		)
		.insert(ignore_permissions=True)
		.name
	)


def a_sales_person(person_name, employee):
	# On a site where a till asks who did the work, the employee saved just before has a Sales Person already (pos_next.sales_staff): the test names its own
	for made in frappe.get_all("Sales Person", filters={"employee": employee}, pluck="name"):
		frappe.delete_doc("Sales Person", made, ignore_permissions=True, force=True)
	root = frappe.get_all(
		"Sales Person", filters={"is_group": 1, "parent_sales_person": ["is", "not set"]}, pluck="name"
	)[0]
	return (
		frappe.get_doc(
			{
				"doctype": "Sales Person",
				"sales_person_name": person_name,
				"parent_sales_person": root,
				"is_group": 0,
				"enabled": 1,
				"employee": employee,
				"commission_rate": 10,
			}
		)
		.insert(ignore_permissions=True)
		.name
	)


def a_parent_for_the_tip_account(company):
	"""The books of a test company may hold no account to hang the transit account under: a group is made, in the test's transaction."""
	if frappe.db.exists("Account", {"account_number": "2211", "company": company}):
		return
	for number in ("2210", "220"):
		if frappe.db.exists("Account", {"account_number": number, "company": company}):
			return
	root = frappe.db.get_value(
		"Account", {"company": company, "root_type": "Liability", "is_group": 1}, "name"
	)
	frappe.get_doc(
		{
			"doctype": "Account",
			"account_name": "_Test Tip Parent",
			"account_number": "2210",
			"parent_account": root,
			"company": company,
			"is_group": 1,
		}
	).insert(ignore_permissions=True)


def a_zero_rate_template(company, title="_Test Tip VAT 0", rate=0):
	"""An item tax template of the company with one rate (0 % unless said), made in the test's transaction: a site made for the tests holds none,
	and tips are refused, in words, where the company has no template at 0 % to propose."""
	abbr = frappe.get_cached_value("Company", company, "abbr")
	name = f"{title} - {abbr}"
	if frappe.db.exists("Item Tax Template", name):
		return name
	group = frappe.db.get_value(
		"Account", {"company": company, "account_type": "Tax", "is_group": 1}, "name"
	) or frappe.db.get_value("Account", {"company": company, "root_type": "Liability", "is_group": 1}, "name")
	account_name = f"{title} Account"
	account = frappe.db.get_value("Account", {"account_name": account_name, "company": company}, "name")
	if not account:
		account = (
			frappe.get_doc(
				{
					"doctype": "Account",
					"account_name": account_name,
					"parent_account": group,
					"company": company,
					"account_type": "Tax",
					"is_group": 0,
				}
			)
			.insert(ignore_permissions=True)
			.name
		)
	return (
		frappe.get_doc(
			{
				"doctype": "Item Tax Template",
				"title": title,
				"company": company,
				"taxes": [{"tax_type": account, "tax_rate": rate}],
			}
		)
		.insert(ignore_permissions=True)
		.name
	)


class TestTipsAtAShopTill(TillSettingsCase):
	@classmethod
	def setUpClass(cls):
		an_item_can_be_internal()
		super().setUpClass()
		a_parent_for_the_tip_account(cls.fx.company)
		a_zero_rate_template(cls.fx.company)

	def setUp(self):
		super().setUp()
		self.company = self.fx.company
		for person, first_name in PEOPLE.items():
			for doctype, filters in (
				("Sales Person", {"sales_person_name": person}),
				("Employee", {"first_name": first_name}),
			):
				for name in frappe.get_all(doctype, filters=filters, pluck="name"):
					frappe.delete_doc(doctype, name, ignore_permissions=True, force=True)
		self.luc_employee = an_employee(PEOPLE[LUC], self.company, user_id=TILL)
		self.sonia_employee = an_employee(PEOPLE[SONIA], self.company)
		self.marie_employee = an_employee(PEOPLE[MARIE], self.company)
		self.luc = a_sales_person(LUC, self.luc_employee)
		self.sonia = a_sales_person(SONIA, self.sonia_employee)
		self.marie = a_sales_person(MARIE, self.marie_employee)

	# ------------------------------------------------------------------------------------------------ helpers
	def tips_on(self, goes_to="Person who served", auto_detect=0):
		"""The shop till takes tips, saved the way a till manager saves them."""
		self.as_user(TILL_MANAGER)
		save_till_settings(
			self.shop_till, {KEY: 1, "till_tips_auto_detect": auto_detect, "till_tip_goes_to": goes_to}
		)
		frappe.set_user("Administrator")

	def a_sale(self, team=None, pos_profile=None):
		"""A draft sale of the shop till, with the sales team the till would have built for it."""
		sale = _sale(self.fx, pos_profile=pos_profile or self.shop_till)
		invoice = frappe.get_doc(sale).insert(ignore_permissions=True)
		for sales_person, percentage in team or ():
			invoice.append("sales_team", {"sales_person": sales_person, "allocated_percentage": percentage})
		return invoice

	def tips_of(self, invoice):
		return frappe.get_all(
			"Restaurant Tip",
			filters={"sales_invoice": invoice.name},
			fields=[
				"amount",
				"server",
				"sales_person",
				"employee",
				"common_pot",
				"pos_profile",
				"restaurant",
				"status",
				"payment_method",
			],
			order_by="creation asc, name asc",
		)

	# ------------------------------------------------------------------------------------------------ settings
	def test_switching_tips_on_makes_the_tip_account_and_the_tip_item_of_the_tills_company(self):
		self.tips_on()

		row = self.stored_settings(self.shop_till, "till_tip_item", "till_tip_account", KEY)

		self.assertEqual(row[KEY], 1)
		self.assertEqual(row.till_tip_item, "TIP")
		self.assertEqual(
			frappe.db.get_value("Account", row.till_tip_account, ["account_number", "company"], as_dict=True),
			{"account_number": "2211", "company": self.company},
		)

	def test_the_tip_item_grants_no_commission_and_stays_off_the_lists(self):
		self.tips_on()

		item = frappe.db.get_value(
			"Item", "TIP", ["grant_commission", "is_internal_item", "is_stock_item"], as_dict=True
		)

		self.assertEqual((item.grant_commission, item.is_internal_item, item.is_stock_item), (0, 1, 0))

	def test_tips_switch_on_where_the_default_warehouse_is_another_companys(self):
		# The nightly CI of 10.11: the site's default warehouse (Stock Settings) belonged to another of its companies.
		# Frappe gives that warehouse to the new row of the item's defaults, ERPNext refuses the row ("Warehouse …
		# doesn't belong to Company …"), and no till and no restaurant of this company could switch tips on.
		other = frappe.db.get_value("Warehouse", {"company": ["!=", self.company], "is_group": 0}, "name")
		if not other:
			self.skipTest("the site has one company only")
		original = frappe.defaults.get_defaults

		def defaults_with_another_companys_warehouse(*args, **kwargs):
			return {**original(*args, **kwargs), "default_warehouse": other}

		frappe.local.new_doc_templates.pop("Item Default", None)
		self.addCleanup(frappe.local.new_doc_templates.pop, "Item Default", None)
		with (
			patch.object(till_tips, "TIP_ITEM", "_Test Tip Item Of One Company"),
			patch("frappe.defaults.get_defaults", defaults_with_another_companys_warehouse),
		):
			self.tips_on()

		item = self.stored_settings(self.shop_till, "till_tip_item").till_tip_item
		self.assertEqual(item, "_Test Tip Item Of One Company")
		row = frappe.get_doc("Item", item).item_defaults[0]
		self.assertEqual(row.company, self.company)
		self.assertEqual(frappe.db.get_value("Warehouse", row.default_warehouse, "company"), self.company)

	def test_a_tip_item_the_client_set_to_grant_a_commission_is_left_as_it_is(self):
		# 13.11.2026: whether a tip enters a commission is the client's to say; the code no longer sets the item back
		till_tips.ensure_tip_item(self.company, None)
		frappe.db.set_value("Item", "TIP", "grant_commission", 1)

		till_tips.ensure_tip_item(self.company, None)

		self.assertEqual(frappe.db.get_value("Item", "TIP", "grant_commission"), 1)

	def test_the_patch_sets_the_tip_item_of_a_restaurant_right(self):
		from pos_next.patches.tips import keep_the_tip_item_out_of_commissions

		till_tips.ensure_tip_item(self.company, None)
		frappe.db.set_value("Item", "TIP", "grant_commission", 1)

		keep_the_tip_item_out_of_commissions.execute()

		self.assertEqual(frappe.db.get_value("Item", "TIP", "grant_commission"), 0)

	def test_the_tip_settings_of_a_shop_till_come_in_the_shape_of_a_restaurants(self):
		self.tips_on(goes_to="Common pot", auto_detect=1)

		settings = till_tips.tip_settings_of_till(self.shop_till)

		stored = self.stored_settings(self.shop_till, "till_tip_item", "till_tip_account")
		self.assertEqual(settings.kind, till_tips.KIND_TILL)
		self.assertEqual(
			(
				settings.enable_tips,
				settings.tip_item,
				settings.tip_account,
				settings.auto_detect_tip,
				settings.goes_to,
			),
			(1, stored.till_tip_item, stored.till_tip_account, 1, "Common pot"),
		)
		self.assertIsNone(settings.name)

	def test_a_till_that_takes_no_tips_has_no_tip_settings(self):
		self.assertFalse(till_tips.tip_settings_of_till(self.shop_till))
		self.assertFalse(till_tips.tip_settings_of_till(None))

		self.tips_on()
		self.as_user(TILL_MANAGER)
		save_till_settings(self.shop_till, {KEY: 0})
		frappe.set_user("Administrator")

		self.assertFalse(till_tips.tip_settings_of_till(self.shop_till))

	def test_the_tip_settings_are_listed_for_a_shop_till_and_not_for_a_restaurant_till(self):
		self.as_user(TILL_MANAGER)

		shop = by_key(get_till_settings(self.shop_till))
		restaurant = by_key(get_till_settings(self.restaurant_till))

		for key in (KEY, "till_tips_auto_detect", "till_tip_goes_to"):
			with self.subTest(key=key):
				self.assertEqual((shop[key]["tab"], shop[key]["group"]), ("sales", "till_tips"))
				self.assertTrue(shop[key]["label"].strip() and shop[key]["help"].strip())
				self.assertNotIn(key, restaurant)
		self.assertNotIn("till_tip_item", shop)
		# The account, the VAT and the commission are the client's: listed, with their sources where there is one to cite
		for key in ("till_tip_account", "till_tip_tax_template", "till_tip_commission"):
			with self.subTest(key=key):
				self.assertEqual((shop[key]["tab"], shop[key]["group"]), ("sales", "till_tips"))
				self.assertTrue(shop[key]["label"].strip() and shop[key]["help"].strip())
				self.assertNotIn(key, restaurant)

	def test_a_value_the_tip_goes_to_does_not_offer_is_refused(self):
		self.as_user(TILL_MANAGER)

		with self.assertRaises(frappe.ValidationError):
			save_till_settings(self.shop_till, {KEY: 1, "till_tip_goes_to": "The boss"})

		self.assertEqual(self.stored_settings(self.shop_till, KEY)[KEY], 0)

	def test_the_till_reads_the_two_settings_with_the_rest_of_its_settings(self):
		from pos_next.api.constants import DEFAULT_POS_SETTINGS, POS_SETTINGS_FIELDS

		for key in (KEY, "till_tips_auto_detect"):
			with self.subTest(key=key):
				self.assertIn(key, POS_SETTINGS_FIELDS)
		self.assertEqual(DEFAULT_POS_SETTINGS[KEY], 0)

	def test_the_overpayment_becomes_the_tip_by_default_as_in_a_restaurant(self):
		"""Tips are off until a till turns them on; once on, the overpayment is the tip and the cashier can decline it (product owner, 09.11.2026)."""
		from pos_next.api.constants import DEFAULT_POS_SETTINGS

		field = frappe.get_meta("POS Settings").get_field("till_tips_auto_detect")

		self.assertEqual(str(field.default), "1")
		self.assertEqual(DEFAULT_POS_SETTINGS["till_tips_auto_detect"], 1)
		self.assertEqual(frappe.get_meta("POS Settings").get_field(KEY).default, "0")

	# ------------------------------------------------------------------------------------------------ whose settings
	def test_an_invoice_reads_the_tip_settings_of_its_till(self):
		self.tips_on()
		frappe.db.set_value("Restaurant", self.restaurant, {"enable_tips": 1, "tip_item": "TIP"})
		frappe.clear_document_cache("Restaurant", self.restaurant)

		shop = invoices._tip_settings_of(frappe._dict(pos_profile=self.shop_till))
		restaurant = invoices._tip_settings_of(frappe._dict(pos_profile=self.restaurant_till))

		self.assertEqual(shop.kind, till_tips.KIND_TILL)
		self.assertEqual(restaurant.name, self.restaurant)
		self.assertFalse(restaurant.get("kind"))

	def test_a_restaurant_till_does_not_take_the_tips_of_its_own_pos_settings(self):
		"""The restaurant's switch is the one that counts for a restaurant till: a tick on the till's row changes nothing."""
		frappe.db.set_value("POS Settings", {"pos_profile": self.restaurant_till}, KEY, 1)
		frappe.db.set_value("Restaurant", self.restaurant, "enable_tips", 0)
		frappe.clear_document_cache("Restaurant", self.restaurant)

		settings = invoices._tip_settings_of(frappe._dict(pos_profile=self.restaurant_till))

		self.assertFalse(settings.get("enable_tips"))
		self.assertFalse(settings.get("kind"))

	# ------------------------------------------------------------------------------------------------ the tip line
	def test_the_overpayment_becomes_a_tip_line_booked_on_the_transit_account(self):
		self.tips_on()
		invoice = self.a_sale([(self.luc, 100)])
		before = flt(invoice.grand_total)

		invoices._add_tip_to_invoice(invoice, 5, {}, record_amount=5)

		stored = self.stored_settings(self.shop_till, "till_tip_item", "till_tip_account")
		line = [row for row in invoice.items if row.item_code == stored.till_tip_item]
		self.assertEqual(len(line), 1)
		self.assertEqual((line[0].rate, line[0].income_account), (5, stored.till_tip_account))
		self.assertEqual(flt(invoice.grand_total), before + 5)

	def test_a_tip_the_till_does_not_take_is_dropped(self):
		"""The screen offers a tip only where the till takes them; a payload that carries one anyway changes nothing."""
		invoice = self.a_sale([(self.luc, 100)])
		before = flt(invoice.grand_total)

		invoices._add_tip_to_invoice(invoice, 5, {}, record_amount=5)

		self.assertEqual(flt(invoice.grand_total), before)
		self.assertEqual(len(invoice.items), 1)
		self.assertEqual(self.tips_of(invoice), [])

	# ------------------------------------------------------------------------------------------------ a sale made offline
	# 24.12.2026 (neoffice-maintenance#4252): the queue kept no word of the tip, so the drawer held 5.00 that no line of the books explained
	# and that nobody was to be given.
	def the_sale_as_the_queue_replays_it(self, tip, **data):
		"""A sale of 10.00 paid 15.00 while the site was away, replayed by the cashier of the till in the shape of POS/src/utils/offline/sync.js:
		the tip is on the sale, the data hold the sales team."""
		profile = frappe.get_doc("POS Profile", self.shop_till)
		if TILL not in [row.user for row in profile.applicable_for_users]:
			profile.append("applicable_for_users", {"user": TILL})
			profile.save(ignore_permissions=True)
			self.addCleanup(frappe.clear_document_cache, "POS Profile", self.shop_till)
		sale = _sale(
			self.fx,
			pos_profile=self.shop_till,
			payments=[{"mode_of_payment": self.fx.mode, "amount": 15}],
			offline_id="tip-offline-sale-1",
			tip_amount=tip,
		)
		frappe.set_user(TILL)
		try:
			return invoices.submit_invoice(
				data=json.dumps({"invoice": sale, "data": {"sales_team": [], **data}})
			)
		finally:
			frappe.set_user("Administrator")

	def booked(self, synced):
		"""What the books hold of a replayed sale: its total, what it was paid, the change given back, what it owes, and its tip lines."""
		invoice = frappe.get_doc("Sales Invoice", synced["name"])
		stored = self.stored_settings(self.shop_till, "till_tip_item", "till_tip_account")
		lines = [
			(flt(row.amount), row.income_account == stored.till_tip_account)
			for row in invoice.items
			if stored.till_tip_item and row.item_code == stored.till_tip_item
		]
		self.assertEqual(invoice.docstatus, 1)
		return (
			flt(invoice.grand_total),
			flt(invoice.paid_amount),
			flt(invoice.change_amount),
			flt(invoice.outstanding_amount),
			lines,
		)

	def test_the_tip_of_a_sale_made_offline_arrives_with_the_sale(self):
		self.tips_on()

		synced = self.the_sale_as_the_queue_replays_it(5)

		self.assertEqual(self.booked(synced), (15, 15, 0, 0, [(5, True)]))
		tips = self.tips_of(frappe._dict(name=synced["name"]))
		self.assertEqual([(t.server, t.amount, t.status) for t in tips], [(TILL, 5, "Collected")])

	def test_a_sale_made_offline_and_sent_twice_has_one_tip(self):
		self.tips_on()

		first = self.the_sale_as_the_queue_replays_it(5)
		again = self.the_sale_as_the_queue_replays_it(5)

		self.assertEqual(first["name"], again["name"])
		self.assertEqual([t.amount for t in self.tips_of(frappe._dict(name=first["name"]))], [5])

	def test_a_tip_said_on_the_sale_and_in_the_data_is_one_tip(self):
		self.tips_on()

		synced = self.the_sale_as_the_queue_replays_it(5, tip_amount=5)

		self.assertEqual(self.booked(synced), (15, 15, 0, 0, [(5, True)]))

	def test_the_change_of_a_sale_made_offline_with_no_tip_stays_change(self):
		"""The queue of a till that was not brought up to date says nothing of a tip: its sale is booked as before."""
		self.tips_on()

		synced = self.the_sale_as_the_queue_replays_it(0)

		self.assertEqual(self.booked(synced), (10, 15, 5, 0, []))
		self.assertEqual(self.tips_of(frappe._dict(name=synced["name"])), [])

	# ------------------------------------------------------------------------------------------------ whose tip
	def test_the_tip_is_shared_between_the_people_of_the_sale_each_for_their_part(self):
		self.tips_on()
		invoice = self.a_sale([(self.luc, 60), (self.sonia, 40)])

		invoices._add_tip_to_invoice(invoice, 5, {}, record_amount=5)

		tips = self.tips_of(invoice)
		self.assertEqual(
			[(t.sales_person, t.employee, t.server, t.amount) for t in tips],
			[(self.luc, self.luc_employee, TILL, 3), (self.sonia, self.sonia_employee, None, 2)],
		)
		for tip in tips:
			self.assertEqual(
				(tip.pos_profile, tip.restaurant, tip.status, tip.common_pot),
				(self.shop_till, None, "Collected", 0),
			)

	def test_the_shares_add_up_to_the_cent(self):
		self.tips_on()
		invoice = self.a_sale([(self.luc, 33.33), (self.sonia, 33.33), (self.marie, 33.34)])

		invoices._add_tip_to_invoice(invoice, 10, {}, record_amount=10)

		amounts = [t.amount for t in self.tips_of(invoice)]
		self.assertEqual(len(amounts), 3)
		self.assertEqual(round(sum(amounts), 2), 10)
		self.assertEqual(amounts, [3.33, 3.33, 3.34])

	def test_percentages_that_do_not_make_a_hundred_still_share_the_whole_tip(self):
		"""ERPNext refuses such a sales team on a document, so it never comes from a sale: the split holds all the same."""
		self.tips_on()
		team = [
			frappe._dict(sales_person=self.luc, allocated_percentage=50),
			frappe._dict(sales_person=self.sonia, allocated_percentage=25),
		]
		invoice = frappe._dict(pos_profile=self.shop_till, sales_team=team)

		shares = till_tips.shares_of(invoice, 6, till_tips.tip_settings_of_till(self.shop_till))

		self.assertEqual([share["amount"] for share in shares], [4, 2])

	def test_only_the_tip_of_the_till_is_shared_not_a_guests_tip_already_on_the_invoice(self):
		self.tips_on()
		invoice = self.a_sale([(self.luc, 100)])

		# 7 on the line (2 of them already there), 5 taken now: the record is for the 5
		invoices._add_tip_to_invoice(invoice, 7, {}, record_amount=5)

		self.assertEqual([t.amount for t in self.tips_of(invoice)], [5])

	def test_a_common_pot_is_one_tip_that_is_nobodys(self):
		self.tips_on(goes_to="Common pot")
		invoice = self.a_sale([(self.luc, 60), (self.sonia, 40)])

		invoices._add_tip_to_invoice(invoice, 5, {}, record_amount=5)

		tips = self.tips_of(invoice)
		self.assertEqual(len(tips), 1)
		self.assertEqual(
			(tips[0].amount, tips[0].common_pot, tips[0].sales_person, tips[0].server, tips[0].pos_profile),
			(5, 1, None, None, self.shop_till),
		)

	def test_a_sale_with_no_one_named_goes_to_the_user_who_rang_it_up(self):
		self.tips_on()
		invoice = self.a_sale()
		frappe.set_user(TILL)

		invoices._add_tip_to_invoice(invoice, 5, {}, record_amount=5)

		tips = self.tips_of(invoice)
		self.assertEqual([(t.server, t.sales_person, t.amount) for t in tips], [(TILL, None, 5)])

	def test_a_restaurants_tip_is_still_the_users_who_rang_it_up_and_names_no_till(self):
		settings = frappe._dict(name=self.restaurant, enable_tips=1)
		invoice = self.a_sale([(self.luc, 60), (self.sonia, 40)], pos_profile=self.restaurant_till)

		shares = till_tips.shares_of(invoice, 5, settings)

		self.assertEqual(shares, [{"server": frappe.session.user, "amount": 5}])

	def test_the_tip_of_a_shop_till_belongs_to_no_restaurant_whatever_restaurants_the_site_has(self):
		self.tips_on()
		invoice = self.a_sale([(self.luc, 100)])
		with (
			patch("pos_next.restaurant.settings.default_restaurant", return_value=self.restaurant),
			patch("pos_next.restaurant.scope.default_restaurant", return_value=self.restaurant),
		):
			invoices._add_tip_to_invoice(invoice, 5, {}, record_amount=5)

		self.assertEqual([t.restaurant for t in self.tips_of(invoice)], [None])

	# ------------------------------------------------------------------------------------------------ commission
	def test_the_tip_earns_no_commission(self):
		"""Luc sold 10.00 at 10 %: his commission is 1.00 whether or not the customer left him 5.00."""
		self.tips_on()
		invoice = self.a_sale()
		for row in invoice.items:
			row.sales_person = self.luc

		invoices._add_tip_to_invoice(invoice, 5, {}, record_amount=5)
		team = sales_person_commission.build_sales_team_from_items(
			invoice, invoice_level_team=[{"sales_person": self.luc, "allocated_percentage": 100}]
		)

		self.assertEqual(len(invoice.items), 2)
		self.assertEqual(
			[(row["sales_person"], flt(row["incentives"], 2)) for row in team], [(self.luc, 1.0)]
		)
		self.assertEqual(invoice.flags.pos_commission_breakdown["allocated_by_sp"], {self.luc: 10.0})

	# ------------------------------------------------------------------------------------------------ the report
	def test_the_report_counts_the_tips_of_a_shop_till_by_person_and_the_common_pot(self):
		self.tips_on()
		shared = self.a_sale([(self.luc, 60), (self.sonia, 40)])
		invoices._add_tip_to_invoice(shared, 5, {}, record_amount=5)
		self.tips_on(goes_to="Common pot")
		pot = self.a_sale([(self.luc, 100)])
		invoices._add_tip_to_invoice(pot, 2, {}, record_amount=2)

		self.as_user(TILL_MANAGER)
		columns, data = tips_by_server.execute(
			{"from_date": nowdate(), "to_date": nowdate(), "pos_profile": self.shop_till}
		)

		self.assertIn("sales_person", [column["fieldname"] for column in columns])
		by_name = {row["server_name"]: row for row in data}
		self.assertEqual(set(by_name), {LUC, SONIA, "Common pot"})
		self.assertEqual(
			(by_name[LUC]["total"], by_name[SONIA]["total"], by_name["Common pot"]["total"]), (3, 2, 2)
		)

	def test_the_report_of_a_restaurant_does_not_count_a_shop_tills_tips(self):
		self.tips_on()
		invoice = self.a_sale([(self.luc, 100)])
		invoices._add_tip_to_invoice(invoice, 5, {}, record_amount=5)

		self.as_user(TILL_MANAGER)
		_columns, data = tips_by_server.execute(
			{"from_date": nowdate(), "to_date": nowdate(), "restaurant": self.restaurant}
		)

		self.assertEqual([row for row in data if row["sales_person"]], [])

	# ------------------------------------------------------------------------------------------------ who sees the tips
	# Product owner, 10.11.2026: « par défaut, on voit tout partout » ; or each sees his own share, a choice asked to the salon.
	def a_shared_sale_with_its_tip(self):
		self.tips_on()
		invoice = self.a_sale([(self.luc, 60), (self.sonia, 40)])
		invoices._add_tip_to_invoice(invoice, 5, {}, record_amount=5)
		return invoice

	def each_sees_their_own(self):
		self.as_user(TILL_MANAGER)
		save_till_settings(self.shop_till, {"till_tips_visible_to": "Each their own share"})
		frappe.set_user("Administrator")

	def listed_for(self, user, invoice):
		frappe.set_user(user)
		try:
			return sorted(
				frappe.get_list(
					"Restaurant Tip", filters={"sales_invoice": invoice.name}, pluck="sales_person"
				)
			)
		finally:
			frappe.set_user("Administrator")

	def test_by_default_the_staff_of_the_till_see_every_tip(self):
		invoice = self.a_shared_sale_with_its_tip()

		self.assertEqual(
			self.stored_settings(self.shop_till, "till_tips_visible_to").till_tips_visible_to, "Everyone"
		)
		self.assertEqual(self.listed_for(TILL, invoice), sorted([self.luc, self.sonia]))

	def test_each_their_own_share_lists_a_cashier_only_his_share(self):
		invoice = self.a_shared_sale_with_its_tip()
		self.each_sees_their_own()

		# TILL is Luc's account: he sees his 3.00 and not Sonia's 2.00
		self.assertEqual(self.listed_for(TILL, invoice), [self.luc])

	def test_each_their_own_share_refuses_to_open_a_colleagues_tip(self):
		invoice = self.a_shared_sale_with_its_tip()
		self.each_sees_their_own()
		tips = {
			t.sales_person: t.name
			for t in frappe.get_all(
				"Restaurant Tip", filters={"sales_invoice": invoice.name}, fields=["name", "sales_person"]
			)
		}

		self.assertTrue(frappe.has_permission("Restaurant Tip", "read", tips[self.luc], user=TILL))
		self.assertFalse(frappe.has_permission("Restaurant Tip", "read", tips[self.sonia], user=TILL))

	def test_the_user_who_rang_a_sale_up_sees_its_tip_when_no_one_is_named(self):
		self.tips_on()
		invoice = self.a_sale()
		frappe.set_user(TILL)
		invoices._add_tip_to_invoice(invoice, 5, {}, record_amount=5)
		frappe.set_user("Administrator")
		self.each_sees_their_own()

		self.assertEqual(len(self.listed_for(TILL, invoice)), 1)

	def test_the_managers_see_every_tip_whatever_the_till_says(self):
		invoice = self.a_shared_sale_with_its_tip()
		self.each_sees_their_own()

		self.assertEqual(self.listed_for(TILL_MANAGER, invoice), sorted([self.luc, self.sonia]))

	def test_a_restaurants_tips_are_not_narrowed_down(self):
		self.each_sees_their_own()
		restaurant_tip = frappe.get_doc(
			{
				"doctype": "Restaurant Tip",
				"restaurant": self.restaurant,
				"tip_date": nowdate(),
				"server": "Administrator",
				"amount": 4,
				"status": "Collected",
			}
		).insert(ignore_permissions=True)
		frappe.set_user(TILL)
		try:
			listed = frappe.get_list("Restaurant Tip", filters={"name": restaurant_tip.name}, pluck="name")
		finally:
			frappe.set_user("Administrator")

		self.assertEqual(listed, [restaurant_tip.name])

	def test_who_sees_the_tips_is_a_setting_of_a_shop_till_with_two_choices(self):
		self.as_user(TILL_MANAGER)

		shop = by_key(get_till_settings(self.shop_till))
		restaurant = by_key(get_till_settings(self.restaurant_till))

		setting = shop["till_tips_visible_to"]
		self.assertEqual(
			(setting["tab"], setting["group"], setting["widget"]), ("sales", "till_tips", "segmented")
		)
		self.assertEqual(
			[option["value"] for option in setting["options"]], ["Everyone", "Each their own share"]
		)
		self.assertNotIn("till_tips_visible_to", restaurant)
		with self.assertRaises(frappe.ValidationError):
			save_till_settings(self.shop_till, {"till_tips_visible_to": "Nobody"})

	# ------------------------------------------------------------------------------------------------ « distributed to »
	# 10.11.2026: Frappe filled « distributed to » with the employee of the cashier (his only Employee user permission) on every tip he
	# rang up, his colleague's share included, and his colleague's own permission then hid it from her.
	def test_a_tip_rung_up_by_a_cashier_names_nobody_it_was_handed_to(self):
		self.tips_on()
		invoice = self.a_sale([(self.luc, 60), (self.sonia, 40)])
		frappe.set_user(TILL)
		try:
			invoices._add_tip_to_invoice(invoice, 5, {}, record_amount=5)
		finally:
			frappe.set_user("Administrator")

		rows = frappe.get_all(
			"Restaurant Tip",
			filters={"sales_invoice": invoice.name},
			fields=["sales_person", "distributed_to", "distribution_date"],
		)
		self.assertEqual(len(rows), 2)
		self.assertEqual({(row.distributed_to, row.distribution_date) for row in rows}, {(None, None)})

	def test_a_colleague_sees_her_share_of_a_sale_the_cashier_rang_up(self):
		sonia_user = "tips-sonia@yopmail.com"
		_user(sonia_user, [CASHIER_ROLE], "System User")
		frappe.db.set_value("Employee", self.sonia_employee, "user_id", sonia_user)
		self.tips_on()
		invoice = self.a_sale([(self.luc, 60), (self.sonia, 40)])
		frappe.set_user(TILL)
		try:
			invoices._add_tip_to_invoice(invoice, 5, {}, record_amount=5)
		finally:
			frappe.set_user("Administrator")

		self.assertEqual(self.listed_for(sonia_user, invoice), sorted([self.luc, self.sonia]))
		self.each_sees_their_own()
		self.assertEqual(self.listed_for(sonia_user, invoice), [self.sonia])

	def test_the_patch_clears_what_was_written_on_the_tips_not_handed_out(self):
		from pos_next.patches.tips import a_tip_not_handed_out_names_nobody_it_was_handed_to as patch_module

		invoice = self.a_shared_sale_with_its_tip()
		names = frappe.get_all("Restaurant Tip", filters={"sales_invoice": invoice.name}, pluck="name")
		frappe.db.set_value(
			"Restaurant Tip", names[0], {"distributed_to": self.luc_employee, "distribution_date": nowdate()}
		)
		frappe.db.set_value(
			"Restaurant Tip",
			names[1],
			{"status": "Distributed", "distributed_to": self.sonia_employee, "distribution_date": nowdate()},
		)

		patch_module.execute()

		self.assertEqual(
			frappe.db.get_value("Restaurant Tip", names[0], ["distributed_to", "distribution_date"]),
			(None, None),
		)
		self.assertEqual(
			frappe.db.get_value("Restaurant Tip", names[1], "distributed_to"), self.sonia_employee
		)
