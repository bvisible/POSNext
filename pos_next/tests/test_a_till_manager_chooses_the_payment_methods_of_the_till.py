# //// Neoffice — added file (no upstream equivalent).
"""A till manager chooses, at the till, which of the payment methods the office prepared his till offers (asked on 2026-12-22).

The payment methods were set on the office's page only, by somebody who may write the accounts: a manager who wanted to take Twint
off his till, or another method first, had to ask. The till's settings now have a tab « Payments » where he chooses among the methods
the office prepared. The suite pins:

- what he is offered: the till's own methods, and the ones in use that hold money in an account of the company; never a gift card or a
  customer's balance, a method without account, the one a restaurant writes a loss off with, nor another till's drawer in euros;
- that his choice is what the payment window offers, and that what the office set on a method that stays is kept;
- what is refused, whole: a method not offered to him, none at all, one listed twice, no default or two, and the till's cash;
- who: not a cashier, not a restaurant's manager, not a portal account; and the office's page still asks for the ERP's right.
- a printer that is gone from the site, still named on the till, does not keep his choice from being saved (seen on 2026-12-23).
"""

from unittest.mock import patch

import frappe

from pos_next.api.pos_profile import get_payment_methods
from pos_next.restaurant.settlement import LOSS_FIELD
from pos_next.tests.test_till_settings import (
	PORTAL,
	RESTAURANT_MANAGER,
	TILL,
	TILL_MANAGER,
	TillSettingsCase,
	by_key,
)
from pos_next.till_settings import api, currencies
from pos_next.till_settings.api import get_desk_settings, get_till_settings, save_till_settings

KEY = "payments"
CARD = "_Test Choice Card"
PHONE = "_Test Choice Phone"
GIFT = "_Test Choice Gift"
UNUSED = "_Test Choice Not In Use"
NO_ACCOUNT = "_Test Choice Without Account"
LOSS = "_Test Choice Loss"
EURO = "_Test Choice Euro Drawer"


class TestATillManagerChoosesThePaymentMethodsOfTheTill(TillSettingsCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		self.cash = frappe.get_doc("POS Profile", self.shop_till).payments[0].mode_of_payment
		account = frappe.db.get_value(
			"Mode of Payment Account", {"parent": self.cash, "company": self.fx.company}, "default_account"
		)
		for name, kind, enabled, with_account in (
			(CARD, "Bank", 1, True),
			(PHONE, "Phone", 1, True),
			(GIFT, "General", 1, True),
			(UNUSED, "Bank", 0, True),
			(NO_ACCOUNT, "Bank", 1, False),
			(LOSS, "Bank", 1, True),
			(EURO, "Cash", 1, True),
		):
			mode = frappe.get_doc(
				{"doctype": "Mode of Payment", "mode_of_payment": name, "type": kind, "enabled": enabled}
			)
			if with_account:
				mode.append("accounts", {"company": self.fx.company, "default_account": account})
			mode.insert(ignore_permissions=True)

	def offered(self):
		self.as_user(TILL_MANAGER)
		return {
			choice["value"]: choice["fixed"] for choice in get_till_settings(self.shop_till)["choices"][KEY]
		}

	def save(self, *rows, till=None):
		return save_till_settings(
			till or self.shop_till,
			{KEY: [{"mode_of_payment": mode, "default": default} for mode, default in rows]},
		)

	def stored(self):
		return [
			(row.mode_of_payment, row.default)
			for row in frappe.get_doc("POS Profile", self.shop_till).payments
		]

	# ------------------------------------------------------------------------------------------------ what he is offered
	def test_the_payments_tab_shows_the_methods_of_the_till_and_what_the_office_prepared(self):
		self.as_user(TILL_MANAGER)
		answer = get_till_settings(self.shop_till)

		setting = by_key(answer)[KEY]
		self.assertEqual((setting["tab"], setting["widget"]), ("payments", "payment_methods"))
		self.assertTrue(setting["editable"])
		self.assertEqual(answer["values"][KEY], [{"mode_of_payment": self.cash, "default": 1}])
		offered = self.offered()
		self.assertTrue({self.cash, CARD, PHONE} <= set(offered))
		self.assertEqual((offered[self.cash], offered[CARD]), (True, False))
		self.assertFalse({GIFT, UNUSED, NO_ACCOUNT} & set(offered))

	def test_a_loss_and_the_euros_of_another_till_are_never_offered(self):
		self.assertTrue({LOSS, EURO} <= set(self.offered()))
		frappe.set_user("Administrator")
		frappe.db.set_value("Restaurant", self.restaurant, LOSS_FIELD, LOSS)
		frappe.get_doc(
			{
				"doctype": currencies.RECORD,
				"name": "_Test Choice Record",
				"pos_profile": self.restaurant_till,
				"currency": "EUR",
				"mode_of_payment": EURO,
				"enabled": 1,
			}
		).db_insert()

		self.assertFalse({LOSS, EURO} & set(self.offered()))

	# ------------------------------------------------------------------------------------------------ his choice
	def test_his_choice_is_what_the_payment_window_offers(self):
		frappe.db.set_value(
			"POS Payment Method",
			{"parent": self.shop_till, "mode_of_payment": self.cash},
			"allow_in_returns",
			1,
		)
		frappe.clear_document_cache("POS Profile", self.shop_till)
		self.as_user(TILL_MANAGER)

		answer = self.save((self.cash, 0), (CARD, 1))

		self.assertEqual(self.stored(), [(self.cash, 0), (CARD, 1)])
		self.assertEqual([row["mode_of_payment"] for row in answer["values"][KEY]], [self.cash, CARD])
		self.assertEqual(
			[
				(row.mode_of_payment, row.default, row.allow_in_returns)
				for row in get_payment_methods(self.shop_till)
			],
			[(self.cash, 0, 1), (CARD, 1, 0)],
		)
		self.save((self.cash, 1))
		self.assertEqual(self.stored(), [(self.cash, 1)])

	def test_a_printer_that_is_gone_does_not_keep_his_choice_from_being_saved(self):
		# A site without the printing app has no such field: there the two cases below say it
		named = frappe.get_meta("POS Profile").has_field("cloudprnt_printer_name")
		if named:
			frappe.db.set_value(
				"POS Profile", self.shop_till, "cloudprnt_printer_name", "_test printer that is gone"
			)
		self.as_user(TILL_MANAGER)
		self.save((self.cash, 1), (CARD, 0))
		self.assertEqual(self.stored(), [(self.cash, 1), (CARD, 0)])
		if named:
			self.assertFalse(frappe.db.get_value("POS Profile", self.shop_till, "cloudprnt_printer_name"))

		for exists, kept in ((None, None), ("printer", "printer")):
			profile = frappe._dict(cloudprnt_printer_name="printer")
			with patch.object(frappe.db, "exists", return_value=exists):
				api._let_go_of_a_printer_that_is_gone(profile)
			self.assertEqual(profile.cloudprnt_printer_name, kept)

	def test_a_choice_that_cannot_work_is_refused_and_nothing_changes(self):
		self.as_user(TILL_MANAGER)
		self.save((self.cash, 1), (CARD, 0))
		before = self.stored()

		for reason, rows in (
			("not offered", [(self.cash, 1), (GIFT, 0)]),
			("unknown", [(self.cash, 1), ("_Test Choice Nowhere", 0)]),
			("without account", [(self.cash, 1), (NO_ACCOUNT, 0)]),
			("none", []),
			("twice", [(self.cash, 1), (CARD, 0), (CARD, 0)]),
			("no default", [(self.cash, 0), (CARD, 0)]),
			("two defaults", [(self.cash, 1), (CARD, 1)]),
			("the till's cash taken off", [(CARD, 1)]),
		):
			with self.subTest(reason=reason):
				with self.assertRaises(frappe.ValidationError):
					self.save(*rows)
				self.assertEqual(self.stored(), before)
		for value in ("Cash", [self.cash], [{"mode_of_payment": ["like", "%"], "default": 1}]):
			with self.subTest(value=value), self.assertRaises(frappe.ValidationError):
				save_till_settings(self.shop_till, {KEY: value})

	# ------------------------------------------------------------------------------------------------ who
	def test_nobody_else_chooses_them(self):
		for user in (TILL, PORTAL):
			with self.subTest(user=user):
				self.as_user(user)
				with self.assertRaises(frappe.PermissionError):
					self.save((self.cash, 0), (CARD, 1))
		self.as_user(RESTAURANT_MANAGER)
		answer = get_till_settings(self.restaurant_till)
		self.assertNotIn(KEY, by_key(answer))
		self.assertNotIn("payments", [tab["key"] for tab in answer["tabs"]])
		with self.assertRaises(frappe.PermissionError):
			self.save((self.cash, 0), (CARD, 1), till=self.restaurant_till)
		self.assertEqual(self.stored(), [(self.cash, 1)])

	def test_the_office_s_page_still_asks_for_the_right_on_the_accounts(self):
		self.as_user(TILL_MANAGER)

		setting = by_key(get_desk_settings(self.shop_till))[KEY]

		self.assertEqual((setting["widget"], setting["editable"]), ("table", False))
