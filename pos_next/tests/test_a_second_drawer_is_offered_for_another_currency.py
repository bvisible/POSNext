# //// Neoffice — added file (no upstream equivalent).
"""What a second cash drawer of a till can hold (asked on 2026-12-22): the money of each other currency the till takes.

The setting lives on the printer rows of the cloudprnt app; POS Next only says which modes of payment it can name. A till
that takes one currency has none to offer, and its screen then says nothing of a second drawer. The suite rolls everything
back.
"""

from unittest.mock import patch

import frappe

from pos_next.tests.test_a_till_accepts_another_currency import MODE, OFFICE
from pos_next.tests.test_till_settings import TILL_MANAGER, TillSettingsCase, by_key
from pos_next.tests.test_till_writes_need_the_till import _user
from pos_next.till_settings import currencies
from pos_next.till_settings.api import get_desk_settings, get_till_settings


class TestASecondDrawerIsOfferedForAnotherCurrency(TillSettingsCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		_user(OFFICE, ["POSNext Manager", "Accounts Manager"], "System User")
		frappe.clear_cache(user=OFFICE)
		cls.other = "EUR" if cls.fx.currency != "EUR" else "USD"
		frappe.db.set_value("Currency", cls.other, "enabled", 1)

	def accept(self):
		self.as_user(OFFICE)
		currencies.accept_till_currency(
			self.shop_till, self.other, rate_source=currencies.FIXED, rate=0.93, mode_of_payment=MODE
		)

	def offered(self, till=None):
		self.as_user(TILL_MANAGER)
		return get_till_settings(till or self.shop_till)["choices"]["second_drawer"]

	def test_a_till_that_takes_one_currency_is_offered_none(self):
		self.assertEqual(self.offered(), [])

	def test_the_money_of_an_accepted_currency_is_offered_at_that_till_only(self):
		self.accept()
		self.assertEqual(self.offered(), [{"value": MODE, "label": MODE}])
		self.assertEqual(self.offered(self.restaurant_till), [])

	def test_a_currency_the_till_no_longer_takes_is_not_offered(self):
		self.accept()
		self.as_user(OFFICE)
		currencies.stop_till_currency(self.shop_till, self.other)
		self.assertEqual(self.offered(), [])

	def test_a_site_whose_code_is_newer_than_its_tables_still_opens_the_settings(self):
		# Between the pull of the code and the migration, the table of the currencies is not there yet
		self.accept()
		exists = frappe.db.exists

		def before_the_migration(doctype, *args, **kwargs):
			return (
				None
				if (doctype, *args) == ("DocType", currencies.RECORD)
				else exists(doctype, *args, **kwargs)
			)

		with patch.object(frappe.db, "exists", side_effect=before_the_migration):
			self.assertEqual(self.offered(), [])

	def test_the_setting_waits_for_the_printer_and_stays_off_the_page_of_the_office(self):
		self.as_user(TILL_MANAGER)
		setting = by_key(get_till_settings(self.shop_till))["second_drawer"]
		self.assertEqual((setting["store"], setting["group"]), ("cloudprnt", "network_printer"))
		self.assertEqual([when["key"] for when in setting["depends_on"]], ["receipt_printer"])
		self.assertTrue(setting["help"])
		self.assertNotIn("second_drawer", by_key(get_desk_settings(self.shop_till)))
