# //// Neoffice — added file (no upstream equivalent).
"""« Choose the payment method at each sale » is a setting of the till's settings screen (asked on 2026-12-22).

The till opened its payment window on the method marked « Default », and ERPNext refuses a till without one: a cashier who did not
look could book a card sale as cash. The setting opens the window with none chosen. The suite pins:

- where it is: the Payments tab, beside the methods themselves, of a shop till and of a restaurant till, off until somebody ticks it;
- that a till manager sets it and that the till reads it with its other settings;
- that a cashier of the till and a portal account cannot set it.
"""

import frappe

from pos_next.api.bootstrap import _get_pos_settings
from pos_next.tests.test_till_settings import PORTAL, TILL, TILL_MANAGER, TillSettingsCase, by_key
from pos_next.till_settings.api import get_till_settings, save_till_settings

KEY = "ask_payment_method"


class TestThePaymentMethodMayBeAskedAtEachSale(TillSettingsCase):
	def test_it_is_in_the_payments_tab_of_every_till_and_off_until_ticked(self):
		self.as_user(TILL_MANAGER)
		for till in (self.shop_till, self.restaurant_till):
			with self.subTest(till=till):
				answer = get_till_settings(till)

				setting = by_key(answer)[KEY]
				self.assertEqual(
					(setting["tab"], setting["group"], setting["widget"]),
					("payments", "payment_methods", "check"),
				)
				self.assertTrue(setting["editable"])
				self.assertTrue(setting["label"].strip() and setting["help"].strip())
				self.assertFalse(answer["values"][KEY])

	def test_a_till_manager_sets_it_and_the_till_reads_it(self):
		self.as_user(TILL_MANAGER)

		answer = save_till_settings(self.shop_till, {KEY: 1})

		self.assertEqual(answer["values"][KEY], 1)
		self.assertEqual(self.stored_settings(self.shop_till, KEY)[KEY], 1)
		# What the till is given when it starts
		self.assertEqual(_get_pos_settings(frappe.get_doc("POS Profile", self.shop_till))[KEY], 1)

	def test_a_cashier_of_the_till_and_a_portal_account_cannot_set_it(self):
		for user in (TILL, PORTAL):
			with self.subTest(user=user):
				self.as_user(user)
				with self.assertRaises(frappe.PermissionError):
					save_till_settings(self.shop_till, {KEY: 1})
				frappe.set_user("Administrator")
				self.assertFalse(self.stored_settings(self.shop_till, KEY)[KEY])
