# //// Neoffice — added file (no upstream equivalent).
"""Each cash drawer of a till opens and closes in its own currency, at the rate of the session (asked on 2026-12-21).

A till that accepts euros has two drawers: francs and euros, never added together. The opening asks an amount for each, in its
currency, proposed from what the last closing left in it. The rate is read once, when the session opens, and kept until it closes:
only a till manager moves a fixed one during the day, for the sales that follow. The closing counts each drawer in its currency
and says its difference in it. The amounts the reports already read stay in the company's currency, beside those of the drawer.
The suite rolls everything back.
"""

import json
from unittest.mock import patch

import frappe
from frappe import _
from frappe.tests.utils import FrappeTestCase
from frappe.utils import add_to_date, flt, get_datetime, now_datetime

from pos_next import currency_drawers
from pos_next.api import closing_sheet, open_shifts, shifts
from pos_next.pos_next.doctype.pos_closing_shift import pos_closing_shift as closing_module
from pos_next.tests.test_till_closing_needs_the_till import (
	CASHIER_ROLE,
	MANAGER,
	MANAGER_ROLE,
	OTHER_TILL,
	PROFILE,
	TILL,
	_as,
	_till,
)
from pos_next.tests.test_till_writes_need_the_till import _user
from pos_next.till_settings import currencies

OFFICE = "drawer-currency-office@yopmail.com"
PORTAL_USER = "drawer-currency-portal@yopmail.com"
MODE = "_Test Drawer In The Other Currency"
SECOND_HOME_MODE = "_Test Second Drawer At Home"
RATE = 0.93


class TillWithTwoDrawers(FrappeTestCase):
	"""The till of these tests: a drawer in the company's money and one in another currency, its two cashiers and its manager."""

	def setUp(self):
		frappe.set_user("Administrator")
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		# The day's rate is the network's: never asked by a test
		self.day_rate = 0.9312
		day = patch.object(currencies, "rate_of_the_day", side_effect=lambda *_: self.day_rate)
		day.start()
		self.addCleanup(day.stop)
		for user, roles, kind in (
			(TILL, [CASHIER_ROLE], "System User"),
			(OTHER_TILL, [CASHIER_ROLE], "System User"),
			(MANAGER, [MANAGER_ROLE], "System User"),
			(OFFICE, ["POSNext Manager", "Accounts Manager"], "System User"),
			(PORTAL_USER, ["Customer"], "Website User"),
		):
			_user(user, roles, kind)
			frappe.clear_cache(user=user)
		self.till = _till()
		self.cash = self.till.mode
		self.home = frappe.get_cached_value("Company", self.till.company, "default_currency")
		self.other = "EUR" if self.home != "EUR" else "USD"
		frappe.db.set_value("Currency", self.other, "enabled", 1)
		self.symbol = frappe.db.get_value("Currency", self.other, "symbol") or self.other
		self.accept()

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()

	# ------------------------------------------------------------------------------------------------ helpers
	def accept(self, **choices):
		_as(
			OFFICE,
			lambda: currencies.accept_till_currency(
				PROFILE,
				self.other,
				**{"rate_source": currencies.FIXED, "rate": RATE, "mode_of_payment": MODE, **choices},
			),
		)

	def set_rate(self, source, rate=None, user=OFFICE):
		return _as(user, currencies.set_till_currency_rate, PROFILE, self.other, source, rate)

	def record(self):
		return frappe.get_doc(currencies.RECORD, {"pos_profile": PROFILE, "currency": self.other})

	def open(self, user=TILL, home=200, other=50, extra=None):
		details = [
			{"mode_of_payment": self.cash, "opening_amount": home},
			{"mode_of_payment": MODE, "opening_amount": other, **(extra or {})},
		]
		return self.open_with(details, user)

	def open_with(self, details, user=TILL):
		opened = _as(user, shifts.create_opening_shift, PROFILE, self.till.company, json.dumps(details))
		return frappe.get_doc("POS Opening Shift", opened["pos_opening_shift"]["name"])

	def drawer(self, doc, mode=MODE):
		rows = doc.get("balance_details") or doc.get("payment_reconciliation")
		return next(row for row in rows if row.mode_of_payment == mode)

	def figures(self, shift, user=TILL):
		return frappe._dict(_as(user, shifts.get_closing_shift_data, shift.name))

	def close(self, shift, home=200, other=50, user=TILL, change=None):
		"""Close as the till does: each drawer counted in its currency."""
		figures = self.figures(shift, user)
		for row in figures.payment_reconciliation:
			if row["mode_of_payment"] == MODE:
				row.update({"closing_in_currency": other, "closing_amount": 0, **(change or {})})
			else:
				row["closing_amount"] = (
					home if row["mode_of_payment"] == self.cash else row["expected_amount"]
				)
		figures.cash_withdrawal_amount = 0
		figures.cash_remaining_balance = home
		name = _as(user, shifts.submit_closing_shift, json.dumps(figures))["name"]
		return frappe.get_doc("POS Closing Shift", name)


class TestEachDrawerOpensAndClosesInItsCurrency(TillWithTwoDrawers):
	# ------------------------------------------------------------------------------------------------ the opening
	def test_the_opening_asks_each_drawer_in_its_currency_in_the_order_of_the_till(self):
		data = _as(TILL, shifts.get_opening_dialog_data)

		modes = [row for row in data["payments_method"] if row["parent"] == PROFILE]
		self.assertEqual([row["mode_of_payment"] for row in modes], [self.cash, MODE])
		self.assertEqual([row["currency"] for row in modes], [self.home, self.other])
		self.assertEqual([row["currency_symbol"] for row in modes], ["", self.symbol])
		self.assertEqual([row["is_cash"] for row in modes], [1, 1])

	def test_what_is_counted_in_a_currency_is_kept_in_it_with_its_worth_and_the_rate(self):
		shift = self.open()

		other = self.drawer(shift)
		self.assertEqual((other.currency, flt(other.amount_in_currency)), (self.other, 50))
		self.assertEqual((flt(other.exchange_rate, 6), flt(other.amount, 2)), (RATE, 46.5))
		self.assertTrue(other.rate_since)
		home = self.drawer(shift, self.cash)
		self.assertEqual((flt(home.amount), home.currency or ""), (200, ""))
		self.assertEqual((flt(home.exchange_rate), flt(home.amount_in_currency)), (0, 0))

	def test_the_rate_a_till_sends_is_not_believed(self):
		shift = self.open(extra={"exchange_rate": 5, "amount": 900, "currency": self.home})
		self.assertEqual(flt(self.drawer(shift).exchange_rate, 6), RATE)
		self.assertEqual(flt(self.drawer(shift).amount, 2), 46.5)

		# Nor through the document itself, which a cashier may write
		draft = frappe.get_doc(
			{
				"doctype": "POS Opening Shift",
				"pos_profile": PROFILE,
				"company": self.till.company,
				"user": OTHER_TILL,
				"period_start_date": now_datetime(),
				"balance_details": [
					{"mode_of_payment": MODE, "amount_in_currency": 10, "exchange_rate": 5, "amount": 50}
				],
			}
		)
		_as(OTHER_TILL, lambda: draft.insert(ignore_permissions=True))
		self.assertEqual(flt(self.drawer(draft).exchange_rate, 6), RATE)
		self.assertEqual(flt(self.drawer(draft).amount, 2), 9.3)

	def test_a_drawer_the_till_forgot_opens_at_zero_with_its_rate(self):
		shift = self.open_with([{"mode_of_payment": self.cash, "opening_amount": 200}])

		other = self.drawer(shift)
		self.assertEqual((other.currency, flt(other.amount_in_currency)), (self.other, 0))
		self.assertEqual(flt(other.exchange_rate, 6), RATE)

	def test_an_opening_written_in_the_company_s_money_says_the_same_in_the_currency(self):
		# The form of the desk asks one amount per mode, in the company's currency
		shift = frappe.get_doc(
			{
				"doctype": "POS Opening Shift",
				"pos_profile": PROFILE,
				"company": self.till.company,
				"user": TILL,
				"period_start_date": now_datetime(),
				"balance_details": [{"mode_of_payment": MODE, "amount": 46.5}],
			}
		)
		_as(MANAGER, lambda: shift.insert(ignore_permissions=True))
		self.assertEqual(flt(self.drawer(shift).amount_in_currency, 2), 50)

		# Once the drawer says its currency, zero is an amount as any other: the first one does not come back
		self.drawer(shift).amount_in_currency = 0
		_as(MANAGER, lambda: shift.save(ignore_permissions=True))
		self.assertEqual((flt(self.drawer(shift).amount_in_currency), flt(self.drawer(shift).amount)), (0, 0))

	def test_a_session_takes_the_rate_of_the_day_when_it_opens(self):
		self.set_rate(currencies.DAY)
		self.day_rate = 0.9411
		shift = self.open()

		self.assertEqual(flt(self.drawer(shift).exchange_rate, 6), 0.9411)
		# The day's rate moves: the session keeps the one it opened with
		self.day_rate = 0.95
		self.assertEqual([row["rate"] for row in currency_drawers.session_rates(shift)[self.other]], [0.9411])

	def test_a_day_whose_rate_cannot_be_read_takes_the_last_one_known(self):
		self.set_rate(currencies.DAY)
		self.day_rate = 0.9411
		first = self.open()
		self.close(first)
		# As read yesterday
		yesterday = add_to_date(now_datetime(), days=-1).replace(microsecond=0)
		frappe.db.set_value(
			"POS Opening Shift Detail",
			self.drawer(first).name,
			"rate_since",
			yesterday,
			update_modified=False,
		)
		frappe.db.set_value(
			currencies.RECORD, self.record().name, "rate_since", add_to_date(yesterday, days=-5)
		)
		self.day_rate = None

		shown = _as(TILL, currency_drawers.get_opening_rates, PROFILE)[0]
		self.assertEqual((shown["rate"], shown["read"]), (0.9411, False))
		self.assertEqual(get_datetime(shown["since"]), yesterday)
		second = self.open()
		self.assertEqual(flt(self.drawer(second).exchange_rate, 6), 0.9411)
		# With its own date, so that the next day does not take it for a fresh one
		self.assertEqual(get_datetime(self.drawer(second).rate_since), yesterday)

	def test_the_cashier_reads_the_rate_and_the_till_manager_alone_may_change_it(self):
		shown = _as(TILL, currency_drawers.get_opening_rates, PROFILE)
		self.assertEqual(len(shown), 1)
		rate = shown[0]
		self.assertEqual((rate["currency"], rate["symbol"]), (self.other, self.symbol))
		self.assertEqual((rate["rate"], rate["company_currency"]), (RATE, self.home))
		self.assertEqual((rate["mode_of_payment"], rate["may_change"]), (MODE, False))
		self.assertTrue(_as(MANAGER, currency_drawers.get_opening_rates, PROFILE)[0]["may_change"])

		# A rate of the day comes by itself: nobody changes it from the opening
		self.set_rate(currencies.DAY)
		self.assertFalse(_as(MANAGER, currency_drawers.get_opening_rates, PROFILE)[0]["may_change"])

		with self.assertRaises(frappe.PermissionError):
			self.set_rate(currencies.FIXED, 0.5, user=TILL)

	def test_the_rates_of_a_till_are_not_told_to_a_portal_account_nor_to_a_visitor(self):
		for user in (PORTAL_USER, "Guest"):
			with self.subTest(user=user), self.assertRaises(frappe.PermissionError):
				_as(user, currency_drawers.get_opening_rates, PROFILE)

	def test_a_rate_changed_during_the_day_adds_to_the_session_and_opens_the_next_one(self):
		shift = self.open()
		frappe.db.set_value(
			"POS Opening Shift", shift.name, "period_start_date", add_to_date(now_datetime(), hours=-2)
		)
		shift.reload()

		self.set_rate(currencies.FIXED, 0.96, user=MANAGER)

		rates = currency_drawers.session_rates(shift)[self.other]
		self.assertEqual([row["rate"] for row in rates], [RATE, 0.96])
		self.assertLess(get_datetime(rates[0]["since"]), get_datetime(rates[1]["since"]))
		# The same rate written again is no change
		self.set_rate(currencies.FIXED, 0.96, user=MANAGER)
		self.assertEqual(len(currency_drawers.session_rates(shift)[self.other]), 2)
		self.assertEqual(flt(self.drawer(shift).exchange_rate, 6), RATE)
		self.assertEqual(flt(self.drawer(self.open(OTHER_TILL)).exchange_rate, 6), 0.96)

	# ------------------------------------------------------------------------------------------------ the closing
	def test_the_closing_shows_each_drawer_in_its_currency(self):
		figures = self.figures(self.open())

		rows = {row["mode_of_payment"]: frappe._dict(row) for row in figures.payment_reconciliation}
		other, home = rows[MODE], rows[self.cash]
		self.assertEqual(
			(other.currency, other.opening_in_currency, other.expected_in_currency), (self.other, 50, 50)
		)
		self.assertEqual((flt(other.expected_amount, 2), flt(other.exchange_rate, 6)), (46.5, RATE))
		self.assertEqual((home.currency or "", home.expected_amount), ("", 200))
		self.assertEqual(figures.company_currency, self.home)
		self.assertEqual(
			[
				(row["currency"], row["symbol"], [one["rate"] for one in row["rates"]])
				for row in figures.drawer_currencies
			],
			[(self.other, self.symbol, [RATE])],
		)

	def test_the_difference_of_a_drawer_is_said_in_its_currency_and_worth_its_rate(self):
		closing = self.close(self.open(), other=45)

		other = self.drawer(closing)
		self.assertEqual((flt(other.closing_in_currency), flt(other.difference_in_currency)), (45, -5))
		self.assertEqual((flt(other.closing_amount, 2), flt(other.difference, 2)), (41.85, -4.65))
		home = self.drawer(closing, self.cash)
		self.assertEqual((flt(home.closing_amount), flt(home.difference)), (200, 0))
		# Frappe fills an empty currency with the site's default: the company's own drawer says none
		self.assertEqual((home.currency or "", flt(home.exchange_rate)), ("", 0))

	def test_the_drawer_in_another_currency_is_never_the_one_of_the_change_and_the_withdrawal(self):
		# The till names no cash mode of its own, and the drawer in the other currency stands first in its table
		profile = frappe.get_doc("POS Profile", PROFILE)
		profile.set("payments", sorted(profile.payments, key=lambda row: row.mode_of_payment != MODE))
		for at, row in enumerate(profile.payments, start=1):
			row.idx = at
		profile.save(ignore_permissions=True)
		self.assertEqual(profile.payments[0].mode_of_payment, MODE)
		self.assertFalse(profile.get("posa_cash_mode_of_payment"))

		self.assertEqual(closing_module._get_cash_mode_of_payment(PROFILE), self.cash)
		self.assertEqual(self.figures(self.open()).cash_mode_of_payment, self.cash)

	def test_a_drawer_counted_right_leaves_no_centime_in_the_company_s_money(self):
		self.set_rate(currencies.FIXED, 0.933719)
		closing = self.close(self.open(other=33.35), other=33.35)

		other = self.drawer(closing)
		self.assertEqual((flt(other.difference_in_currency), flt(other.difference)), (0, 0))
		self.assertEqual(flt(other.closing_amount, 2), flt(other.expected_amount, 2))

	def test_an_empty_drawer_counted_is_a_count(self):
		closing = self.close(self.open(), other=0)
		other = self.drawer(closing)
		self.assertEqual((flt(other.difference_in_currency), flt(other.closing_amount, 2)), (-50, 0))

	def test_the_closing_keeps_the_rate_and_the_float_of_its_opening(self):
		closing = self.close(
			self.open(),
			other=45,
			change={"exchange_rate": 9, "currency": self.home, "opening_in_currency": 1},
		)
		other = self.drawer(closing)
		self.assertEqual((other.currency, flt(other.exchange_rate, 6)), (self.other, RATE))
		self.assertEqual((flt(other.opening_in_currency), flt(other.difference, 2)), (50, -4.65))

	def test_a_closing_counted_in_the_company_s_money_says_the_same_in_the_currency(self):
		# The form of the desk counts every mode in the company's currency
		closing = self.close(
			self.open(), other=0, change={"closing_amount": 41.85, "expected_in_currency": 0}
		)
		other = self.drawer(closing)
		self.assertEqual((flt(other.closing_in_currency, 2), flt(other.difference_in_currency, 2)), (45, -5))

	def test_an_amount_with_no_word_of_its_currency_enters_the_drawer_at_the_rate_of_the_session(self):
		payments = [
			frappe._dict(
				mode_of_payment=MODE,
				expected_amount=46.5,
				currency=self.other,
				exchange_rate=RATE,
				expected_in_currency=50.0,
			),
			frappe._dict(mode_of_payment=self.cash, expected_amount=200.0),
		]
		closing_module._aggregate_payment(payments, MODE, 18.6)
		self.assertEqual(
			(flt(payments[0].expected_amount, 2), flt(payments[0].expected_in_currency, 2)), (65.1, 70)
		)
		# What was really handed over is taken as it is
		closing_module._aggregate_payment(payments, MODE, 18.6, in_currency=20.05)
		self.assertEqual(flt(payments[0].expected_in_currency, 2), 90.05)
		closing_module._aggregate_payment(payments, self.cash, -6.1)
		self.assertEqual(flt(payments[1].expected_amount, 2), 193.9)
		self.assertNotIn("expected_in_currency", payments[1])

	# ------------------------------------------------------------------------------------------------ the next opening
	def test_the_next_opening_proposes_what_was_left_in_each_drawer(self):
		self.close(self.open(), home=180, other=45)

		proposed = _as(TILL, shifts.get_suggested_opening_balance, PROFILE)
		self.assertEqual(proposed["by_mode"], {self.cash: 180, MODE: 45})
		self.assertEqual((proposed["suggested_amount"], proposed["cash_mode_of_payment"]), (180, self.cash))

	def test_the_other_drawer_is_proposed_when_the_first_one_was_emptied(self):
		self.close(self.open(), home=0, other=45)
		self.assertEqual(_as(TILL, shifts.get_suggested_opening_balance, PROFILE)["by_mode"], {MODE: 45})

	def test_a_drawer_counted_in_another_currency_since_is_not_proposed(self):
		closing = self.close(self.open(), home=180, other=45)
		frappe.db.set_value(
			"POS Closing Shift Detail", self.drawer(closing).name, "currency", None, update_modified=False
		)
		self.assertEqual(
			_as(TILL, shifts.get_suggested_opening_balance, PROFILE)["by_mode"], {self.cash: 180}
		)

	def test_a_second_drawer_in_the_company_s_money_is_proposed_too(self):
		account = frappe.db.get_value(
			"Mode of Payment Account", {"parent": self.cash, "company": self.till.company}, "default_account"
		)
		frappe.get_doc(
			{
				"doctype": "Mode of Payment",
				"mode_of_payment": SECOND_HOME_MODE,
				"type": "Cash",
				"accounts": [{"company": self.till.company, "default_account": account}],
			}
		).insert(ignore_permissions=True)
		profile = frappe.get_doc("POS Profile", PROFILE)
		profile.append("payments", {"mode_of_payment": SECOND_HOME_MODE})
		profile.save(ignore_permissions=True)
		shift = self.open_with(
			[
				{"mode_of_payment": self.cash, "opening_amount": 200},
				{"mode_of_payment": MODE, "opening_amount": 50},
				{"mode_of_payment": SECOND_HOME_MODE, "opening_amount": 30},
			]
		)
		self.close(shift)
		self.assertEqual(
			_as(TILL, shifts.get_suggested_opening_balance, PROFILE)["by_mode"],
			{self.cash: 200, MODE: 50, SECOND_HOME_MODE: 30},
		)

	# ------------------------------------------------------------------------------------------------ the recap, and every session
	def test_the_recap_never_adds_two_currencies(self):
		table = _as(TILL, open_shifts.get_shift_recap_table, self.open().name)

		row = dict(zip([column["label"] for column in table["columns"]], table["rows"][0], strict=True))
		self.assertEqual(row[_("Opening float")], f"200.00\n50.00 {self.symbol}")
		self.assertEqual(row[_("Drawer total")], f"200.00\n50.00 {self.symbol}")
		self.assertEqual(row[self.cash], "0.00")
		self.assertEqual(row[MODE], f"0.00 {self.symbol}")
		self.assertEqual(table["total"][-2], f"200.00\n50.00 {self.symbol}")

	def test_the_recap_of_a_sale_in_a_currency_says_what_came_in_and_its_worth(self):
		line = {
			"name": "Ana",
			"tickets": 1,
			"grand_total": 12.5,
			"tips_total": 0,
			"average_ticket": 12.5,
			"payments": [
				{
					"mode_of_payment": MODE,
					"currency": self.other,
					"symbol": self.symbol,
					"opening_amount": 46.5,
					"expected_amount": 65.1,
					"opening_in_currency": 50,
					"expected_in_currency": 70,
				},
				{"mode_of_payment": self.cash, "opening_amount": 200, "expected_amount": 233.9},
			],
		}
		table = open_shifts.recap_table([line, line], is_x=True, home=self.home)
		labels = [column["label"] for column in table["columns"]]
		row = dict(zip(labels, table["rows"][0], strict=True))
		self.assertEqual(row[MODE], f"20.00 {self.symbol}\n18.60 {self.home}")
		self.assertEqual(row[_("Drawer total")], f"233.90\n70.00 {self.symbol}")
		total = dict(zip(labels, table["total"], strict=True))
		self.assertEqual(total[_("Drawer total")], f"467.80\n140.00 {self.symbol}")
		# On paper each amount has its own line
		self.assertIn(f"233.90<br>70.00 {self.symbol}", closing_sheet._people(table))

	def the_sheet(self, shift, counted):
		"""The X of a session with what is typed so far, each amount in the currency of its drawer (22.12.2026)."""
		typed = json.dumps({shift.name: counted})
		report = _as(MANAGER, open_shifts.get_recap_report, PROFILE, None, 0, typed)
		return report["sheet"], closing_sheet.render(report)

	def test_the_x_takes_the_count_of_a_drawer_in_its_currency(self):
		sheet, html = self.the_sheet(self.open(), {self.cash: 200, MODE: 45})

		line = next(mode for mode in sheet["people"][0]["modes"] if mode["mode"] == MODE)
		self.assertEqual(line["in_currency"], {"expected": 50, "counted": 45, "difference": -5})
		self.assertEqual((line["expected"], line["counted"], line["difference"]), (46.5, 41.85, -4.65))
		self.assertIn(f"45.00 {self.symbol}<br><small>41.85</small>", html)

	def test_the_sheet_tells_each_drawer_apart_and_never_adds_them(self):
		sheet, html = self.the_sheet(self.open(), {self.cash: 200, MODE: 45})

		def said(steps):
			return {step["label"]: step["amount"] for step in steps}

		counted = _("Counted (provisional)")
		self.assertEqual(said(sheet["drawer"])[_("Expected in the drawer")], 200)
		self.assertEqual(said(sheet["drawer"])[counted], 200)
		(other,) = sheet["drawers_in_currency"]
		self.assertEqual((other["currency"], other["symbol"]), (self.other, self.symbol))
		self.assertEqual(
			(said(other["steps"])[_("Expected in the drawer")], said(other["steps"])[counted]), (50, 45)
		)
		self.assertIn(f"{_('Cash drawer')} {self.other}", html)

	def test_a_drawer_not_counted_yet_holds_only_its_own_total_back(self):
		sheet, _html = self.the_sheet(self.open(), {self.cash: 200})

		self.assertIn(_("Counted (provisional)"), [step["label"] for step in sheet["drawer"]])
		(other,) = sheet["drawers_in_currency"]
		self.assertNotIn(_("Counted (provisional)"), [step["label"] for step in other["steps"]])

	def test_the_z_says_the_gap_of_each_currency(self):
		shift = self.open()
		_as(
			MANAGER,
			open_shifts.close_open_shifts,
			PROFILE,
			json.dumps({shift.name: {self.cash: 200, MODE: 45}}),
		)
		closing = frappe.get_last_doc("POS Closing Shift", {"pos_opening_shift": shift.name})

		sheet = open_shifts.build_recap_report([closing], False, PROFILE)["sheet"]

		tile = sheet["tiles"][-1]
		self.assertTrue(tile["negative"])
		self.assertTrue(tile["value"].startswith("0.00"), tile["value"])
		self.assertIn(f"-5.00 {self.symbol}", tile["note"])

	def test_closing_every_session_counts_each_drawer_in_its_currency(self):
		first, second = self.open(), self.open(OTHER_TILL, home=100, other=20)
		recap = _as(MANAGER, open_shifts.get_open_shifts_recap, PROFILE)
		payment = next(row for row in recap["shifts"][0]["payments"] if row["mode_of_payment"] == MODE)
		self.assertEqual((payment["currency"], payment["symbol"]), (self.other, self.symbol))
		self.assertEqual((payment["expected_in_currency"], payment["exchange_rate"]), (50, RATE))

		result = _as(
			MANAGER,
			open_shifts.close_open_shifts,
			PROFILE,
			json.dumps({first.name: {self.cash: 200, MODE: 45}, second.name: {self.cash: 101, MODE: 20}}),
		)

		self.assertEqual(result["failed"], [])
		by_shift = {row["opening_shift"]: row for row in result["closed"]}
		self.assertEqual(
			by_shift[first.name]["differences"],
			[
				{"currency": self.home, "symbol": "", "amount": 0},
				{"currency": self.other, "symbol": self.symbol, "amount": -5},
			],
		)
		self.assertEqual([row["amount"] for row in by_shift[second.name]["differences"]], [1, 0])
		closing = frappe.get_doc("POS Closing Shift", by_shift[first.name]["closing_shift"])
		self.assertEqual(flt(self.drawer(closing).closing_in_currency), 45)
		self.assertEqual(flt(self.drawer(closing).difference, 2), -4.65)

	# ------------------------------------------------------------------------------------------------ a till with its own currency only
	def test_a_till_that_takes_its_own_currency_only_is_as_before(self):
		_as(OFFICE, currencies.stop_till_currency, PROFILE, self.other)

		self.assertEqual(_as(TILL, currency_drawers.get_opening_rates, PROFILE), [])
		shift = self.open_with([{"mode_of_payment": self.cash, "opening_amount": 200}])
		self.assertEqual([row.mode_of_payment for row in shift.balance_details], [self.cash])
		figures = self.figures(shift)
		self.assertEqual(figures.drawer_currencies, [])
		table = _as(TILL, open_shifts.get_shift_recap_table, shift.name)
		self.assertIn(_("Drawer total"), [column["label"] for column in table["columns"]])
		self.assertNotIn("\n", "".join(table["rows"][0]))
