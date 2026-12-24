# //// Neoffice — added file (no upstream equivalent).
"""The currencies a till accepts besides its own (cash only), and the rate each one is taken at (asked on 2026-12-21).

Prices, invoices and turnover stay in the company's currency; what a customer hands over in euros is a mode of payment of
its own, with its own drawer. This layer is the setting: the till manager alone says which currency is accepted and at which
rate, fixed or read from ERPNext on the day, and every rate is kept with who set it and when. The accounts and the mode of
payment are made only when they are missing, with the ERP's own rights on them. The suite rolls everything back.
"""

from unittest.mock import patch

import frappe
from frappe.utils import flt

from pos_next.tests.test_till_settings import PORTAL, RESTAURANT_MANAGER, TILL_MANAGER, TillSettingsCase
from pos_next.tests.test_till_writes_need_the_till import CASHIER_ROLE, TILL, _user
from pos_next.till_settings import currencies
from pos_next.till_settings.api import create_till, delete_till, save_desk_settings
from pos_next.till_settings.currencies import (
	accept_till_currency,
	get_till_currencies,
	get_till_currency_day_rate,
	get_till_currency_rates,
	propose_till_currency,
	set_till_currency_rate,
	stop_till_currency,
)

# A till manager who also keeps the books: what making accounts and a mode of payment asks of the ERP
OFFICE = "till-currency-office@yopmail.com"
NEW_TILL = "_Test A Till With Two Currencies"
MODE = "_Test Cash In The Other Currency"


class TestATillAcceptsAnotherCurrency(TillSettingsCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		_user(OFFICE, ["POSNext Manager", "Accounts Manager"], "System User")
		frappe.clear_cache(user=OFFICE)
		cls.home = cls.fx.currency
		cls.other = "EUR" if cls.home != "EUR" else "USD"
		frappe.db.set_value("Currency", cls.other, "enabled", 1)

	def setUp(self):
		super().setUp()
		# The day's rate is the network's: never asked by a test
		self.day_rate = 0.9312
		day = patch.object(currencies, "rate_of_the_day", side_effect=lambda *_: self.day_rate)
		day.start()
		self.addCleanup(day.stop)

	def accept(self, till=None, user=OFFICE, **choices):
		self.as_user(user)
		return accept_till_currency(
			till or self.shop_till,
			self.other,
			**{"rate_source": currencies.FIXED, "rate": 0.93, "mode_of_payment": MODE, **choices},
		)

	def record(self, till=None):
		return frappe.get_doc(
			currencies.RECORD, {"pos_profile": till or self.shop_till, "currency": self.other}
		)

	def modes(self, till=None):
		return [row.mode_of_payment for row in frappe.get_doc("POS Profile", till or self.shop_till).payments]

	# ------------------------------------------------------------------------------------------ what is made

	def test_accepting_a_currency_makes_its_two_accounts_and_its_mode_and_gives_it_to_the_till(self):
		answer = self.accept()

		record = self.record()
		drawer, transit = (
			frappe.get_doc("Account", name) for name in (record.cash_account, record.transit_account)
		)
		# The drawer is kept in the currency; what the sales book stands in the company's money until the closing
		self.assertEqual((drawer.account_currency, drawer.account_type), (self.other, "Cash"))
		self.assertEqual((transit.account_currency, transit.account_type), (self.home, "Cash"))
		self.assertEqual({drawer.company, transit.company}, {self.fx.company})
		mode = frappe.get_doc("Mode of Payment", record.mode_of_payment)
		self.assertEqual((mode.name, mode.type), (MODE, "Cash"))
		self.assertEqual(
			[(row.company, row.default_account) for row in mode.accounts], [(self.fx.company, transit.name)]
		)
		self.assertIn(MODE, self.modes())
		# This till only
		self.assertNotIn(MODE, self.modes(self.restaurant_till))
		shown = answer["accepted"][0]
		self.assertEqual((shown["currency"], shown["rate"]), (self.other, 0.93))
		self.assertEqual(shown["rate_source"], currencies.FIXED)

	def test_what_erpnext_says_of_the_users_of_a_till_is_not_shown_with_its_currency(self):
		# A user with no default till: ERPNext says so at each save of the till, over the card that has just changed
		profile = frappe.get_doc("POS Profile", self.shop_till)
		self.assertTrue([row for row in profile.applicable_for_users if not row.default])
		frappe.local.message_log = []
		self.accept()
		stop_till_currency(self.shop_till, self.other)
		self.assertEqual(frappe.local.message_log, [])

	def test_nothing_is_made_twice_a_second_till_takes_what_the_first_one_uses(self):
		self.accept()
		first = self.record()
		accounts = frappe.db.count("Account")

		self.as_user(OFFICE)
		proposal = propose_till_currency(self.restaurant_till, self.other)
		self.assertFalse(
			any(proposal[key]["to_create"] for key in ("cash_account", "transit_account", "mode_of_payment"))
		)
		self.accept(
			self.restaurant_till,
			cash_account=proposal["cash_account"]["value"],
			transit_account=proposal["transit_account"]["value"],
			mode_of_payment=proposal["mode_of_payment"]["value"],
		)

		second = self.record(self.restaurant_till)
		for field in ("cash_account", "transit_account", "mode_of_payment"):
			with self.subTest(field=field):
				self.assertEqual(second.get(field), first.get(field))
		self.assertEqual(frappe.db.count("Account"), accounts)

	def test_an_account_closed_since_is_not_proposed_again(self):
		self.accept()
		record = self.record()
		for account in (record.cash_account, record.transit_account):
			frappe.db.set_value("Account", account, "disabled", 1)

		self.as_user(OFFICE)
		proposal = propose_till_currency(self.restaurant_till, self.other)

		for key in ("cash_account", "transit_account"):
			with self.subTest(key=key):
				self.assertNotEqual(proposal[key]["value"], record.get(key))

	def test_a_drawer_the_books_already_have_is_proposed_first(self):
		cash = frappe.db.get_value(
			"Mode of Payment Account",
			{"parent": self.fx.mode, "company": self.fx.company},
			"default_account",
		)
		existing = (
			frappe.get_doc(
				{
					"doctype": "Account",
					"account_name": "_Test Foreign Drawer",
					"parent_account": frappe.db.get_value("Account", cash, "parent_account"),
					"company": self.fx.company,
					"account_type": "Cash",
					"account_currency": self.other,
				}
			)
			.insert(ignore_permissions=True)
			.name
		)
		self.as_user(OFFICE)

		proposal = propose_till_currency(self.shop_till, self.other)

		self.assertIn(existing, [choice["value"] for choice in proposal["cash_account"]["choices"]])
		self.assertFalse(proposal["cash_account"]["to_create"])

	def test_a_proposed_number_is_free(self):
		self.as_user(OFFICE)
		proposal = propose_till_currency(self.shop_till, self.other)
		for key in ("cash_account", "transit_account"):
			number = proposal[key]["number"]
			with self.subTest(account=key, number=number):
				self.assertFalse(
					number
					and frappe.db.exists("Account", {"account_number": number, "company": self.fx.company})
				)
		numbers = [proposal[key]["number"] for key in ("cash_account", "transit_account")]
		self.assertFalse(numbers[0] and numbers[0] == numbers[1])

	def test_the_transit_account_of_a_currency_is_nobody_else_s(self):
		cash = frappe.db.get_value(
			"Mode of Payment Account",
			{"parent": self.fx.mode, "company": self.fx.company},
			"default_account",
		)
		# The closing empties the transit account into the drawer: the till's own cash account must never be it
		with self.assertRaises(frappe.ValidationError):
			self.accept(transit_account=cash)

	def test_an_account_in_the_wrong_currency_is_refused(self):
		cash = frappe.db.get_value(
			"Mode of Payment Account",
			{"parent": self.fx.mode, "company": self.fx.company},
			"default_account",
		)
		with self.assertRaises(frappe.ValidationError):
			self.accept(cash_account=cash)

	def test_a_mode_that_already_books_elsewhere_is_not_taken_over(self):
		with self.assertRaises(frappe.ValidationError):
			self.accept(mode_of_payment=self.fx.mode)

	def test_the_company_s_own_currency_is_never_another_currency(self):
		self.as_user(OFFICE)
		with self.assertRaises(frappe.ValidationError):
			accept_till_currency(self.shop_till, self.home, rate_source=currencies.FIXED, rate=1)
		self.assertNotIn(self.home, [row["value"] for row in get_till_currencies(self.shop_till)["offered"]])

	# ------------------------------------------------------------------------------------------ the rate

	def test_a_rate_is_a_number_above_zero(self):
		for rate in (0, -1, "", None, "abc", "nan"):
			# a refused request leaves nothing behind: the accounts made before the rate was read go with it, as over HTTP
			frappe.db.savepoint("a_refused_rate")
			with self.subTest(rate=rate), self.assertRaises(frappe.ValidationError):
				self.accept(rate=rate)
			frappe.db.rollback(save_point="a_refused_rate")
		self.assertFalse(frappe.db.exists(currencies.RECORD, {"pos_profile": self.shop_till}))

	def test_every_rate_is_kept_with_who_set_it_and_the_last_one_is_the_till_s(self):
		self.accept()
		self.as_user(TILL_MANAGER)

		answer = set_till_currency_rate(self.shop_till, self.other, currencies.FIXED, 0.95)

		self.assertEqual(answer["accepted"][0]["rate"], 0.95)
		rates = get_till_currency_rates(self.shop_till, self.other)
		self.assertEqual([flt(row["rate"], 6) for row in rates], [0.95, 0.93])
		self.assertEqual([row["set_by"] for row in rates], [TILL_MANAGER, OFFICE])
		self.assertTrue(all(row["valid_from"] for row in rates))

	def test_the_same_rate_saved_again_adds_no_line(self):
		self.accept()
		self.as_user(TILL_MANAGER)
		set_till_currency_rate(self.shop_till, self.other, currencies.FIXED, 0.93)
		self.assertEqual(len(get_till_currency_rates(self.shop_till, self.other)), 1)

	def test_a_rate_already_written_is_never_rewritten(self):
		self.accept()
		frappe.set_user("Administrator")
		for change in ("rate", "removed"):
			record = self.record()
			if change == "rate":
				record.rates[0].rate = 0.5
			else:
				record.rates = []
			with self.subTest(change=change), self.assertRaises(frappe.ValidationError):
				record.save()

	def test_the_rate_of_the_day_comes_from_the_erp(self):
		self.accept(rate_source=currencies.DAY, rate=None)
		self.assertEqual(flt(self.record().rate, 6), 0.9312)
		self.day_rate = 0.94
		shown = get_till_currencies(self.shop_till)["accepted"][0]
		self.assertEqual((shown["rate"], shown["read"]), (0.94, True))

	def test_a_rate_of_the_day_that_cannot_be_read_shows_the_last_one_known_and_says_so(self):
		self.accept(rate_source=currencies.DAY, rate=None)
		self.day_rate = None
		shown = get_till_currencies(self.shop_till)["accepted"][0]
		self.assertEqual((shown["rate"], shown["read"]), (0.9312, False))

	def test_the_rate_of_the_day_is_not_chosen_while_it_cannot_be_read(self):
		self.day_rate = None
		with self.assertRaises(frappe.ValidationError):
			self.accept(rate_source=currencies.DAY, rate=None)

	# ------------------------------------------------------------------------------------------ who

	def test_the_till_manager_changes_the_rate_and_leaves_the_books_to_the_accountant(self):
		self.accept()
		self.as_user(TILL_MANAGER)
		can = get_till_currencies(self.shop_till)["can"]
		self.assertEqual((can["rate"], can["set_up"]), (True, False))
		with self.assertRaises(frappe.PermissionError):
			accept_till_currency(self.restaurant_till, self.other, currencies.FIXED, 0.93)
		with self.assertRaises(frappe.PermissionError):
			stop_till_currency(self.shop_till, self.other)

	def test_a_cashier_a_restaurant_manager_a_portal_account_and_a_visitor_are_refused(self):
		self.accept(self.restaurant_till)
		doors = (
			lambda till: get_till_currencies(till),
			lambda till: get_till_currency_rates(till, self.other),
			lambda till: propose_till_currency(till, self.other),
			lambda till: get_till_currency_day_rate(till, self.other),
			lambda till: accept_till_currency(till, self.other, currencies.FIXED, 0.5),
			lambda till: set_till_currency_rate(till, self.other, currencies.FIXED, 0.5),
			lambda till: currencies.set_till_currency_change(till, self.other, 1),
			lambda till: stop_till_currency(till, self.other),
		)
		for user in (TILL, RESTAURANT_MANAGER, PORTAL, "Guest"):
			self.as_user(user)
			for index, door in enumerate(doors):
				with self.subTest(user=user, door=index), self.assertRaises(frappe.PermissionError):
					door(self.restaurant_till)
		self.assertEqual(flt(self.record(self.restaurant_till).rate, 6), 0.93)

	def test_a_cashier_cannot_change_the_rate_through_the_record_itself(self):
		# POS Settings, where a cashier may write, is not where the rate lives
		self.accept()
		self.as_user(TILL)
		self.assertIn(CASHIER_ROLE, frappe.get_roles())
		record = self.record()
		record.rate = 0.5
		with self.assertRaises(frappe.PermissionError):
			record.save()
		self.as_user(TILL_MANAGER)
		record = self.record()
		record.cash_account = None
		with self.assertRaises(frappe.PermissionError):
			record.save()

	# ------------------------------------------------------------------------------------------ in step with the till

	def test_a_currency_no_longer_accepted_leaves_the_till_and_keeps_its_rates(self):
		self.accept()
		answer = stop_till_currency(self.shop_till, self.other)
		self.assertEqual(answer["accepted"], [])
		self.assertNotIn(MODE, self.modes())
		self.assertEqual(self.record().enabled, 0)

		self.accept(rate=0.96)

		self.assertEqual(self.record().enabled, 1)
		self.assertIn(MODE, self.modes())
		self.assertEqual([flt(row.rate, 6) for row in self.record().rates], [0.93, 0.96])

	def test_a_currency_stays_while_a_session_counts_its_drawer(self):
		self.accept()
		frappe.set_user("Administrator")
		shift = frappe.get_doc(
			{
				"doctype": "POS Opening Shift",
				"pos_profile": self.shop_till,
				"company": self.fx.company,
				"user": OFFICE,
				"period_start_date": frappe.utils.now_datetime(),
				"balance_details": [{"mode_of_payment": MODE, "amount": 50}],
			}
		)
		shift.insert(ignore_permissions=True)
		shift.submit()
		self.as_user(OFFICE)
		with self.assertRaises(frappe.ValidationError):
			stop_till_currency(self.shop_till, self.other)
		self.assertIn(MODE, self.modes())

	def test_a_mode_taken_off_the_table_of_payments_takes_its_currency_with_it(self):
		self.accept()
		payments = [
			{"mode_of_payment": row.mode_of_payment, "default": row.default, "allow_in_returns": 0}
			for row in frappe.get_doc("POS Profile", self.shop_till).payments
			if row.mode_of_payment != MODE
		]
		save_desk_settings(self.shop_till, {"payments": payments})
		self.assertEqual(self.record().enabled, 0)
		self.assertEqual(get_till_currencies(self.shop_till)["accepted"], [])

	def test_a_till_copied_from_this_one_accepts_the_same_currency_at_the_same_rate(self):
		# Without its record the copied mode would count euros as francs
		self.accept()
		self.as_user(OFFICE)
		create_till(NEW_TILL, "", copy_from=self.shop_till)
		copy, first = self.record(NEW_TILL), self.record()
		self.assertIn(MODE, self.modes(NEW_TILL))
		for field in ("mode_of_payment", "cash_account", "transit_account", "rate_source", "rate", "enabled"):
			with self.subTest(field=field):
				self.assertEqual(copy.get(field), first.get(field))
		self.assertEqual(len(copy.rates), 1)

	def test_the_mode_of_a_currency_is_not_the_one_that_gives_the_change(self):
		self.accept()
		with self.assertRaises(frappe.ValidationError):
			save_desk_settings(self.shop_till, {"posa_cash_mode_of_payment": MODE})

	def test_a_till_deleted_takes_its_currencies_with_it(self):
		self.accept()
		self.as_user(OFFICE)
		create_till(NEW_TILL, "", copy_from=self.shop_till)
		frappe.set_user("Administrator")
		delete_till(NEW_TILL)
		self.assertFalse(frappe.db.exists(currencies.RECORD, {"pos_profile": NEW_TILL}))
		self.assertTrue(frappe.db.exists(currencies.RECORD, {"pos_profile": self.shop_till}))


class TestTheRateOfTheDay(TillSettingsCase):
	"""What ERPNext answers, read without letting its silence stop a window for ten seconds at each click."""

	def setUp(self):
		super().setUp()
		frappe.cache().delete_value(currencies.UNREAD_KEY.format("EUR", "CHF"))
		self.addCleanup(frappe.cache().delete_value, currencies.UNREAD_KEY.format("EUR", "CHF"))

	def test_a_rate_is_read_as_erpnext_gives_it(self):
		with patch("erpnext.setup.utils.get_exchange_rate", return_value=0.9312345678):
			self.assertEqual(currencies.rate_of_the_day("EUR", "CHF"), 0.931235)

	def test_no_answer_is_none_without_a_message_and_is_not_asked_again_at_once(self):
		def silent(*_args, **_kwargs):
			frappe.msgprint("Unable to find exchange rate")
			return 0.0

		said = list(frappe.local.message_log)
		with patch("erpnext.setup.utils.get_exchange_rate", side_effect=silent) as asked:
			self.assertIsNone(currencies.rate_of_the_day("EUR", "CHF"))
			self.assertIsNone(currencies.rate_of_the_day("EUR", "CHF"))
		self.assertEqual(asked.call_count, 1)
		self.assertEqual(frappe.local.message_log, said)
