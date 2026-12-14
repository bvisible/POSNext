# //// Neoffice — added file (no upstream equivalent).
"""The tickets of a session, listed so that a person can search them (14.12.2026).

After the X ticket a cashier finds that the card total of the till is not the one of the card terminal that is not wired to the till: the
person typed an amount on the outside device and chose the wrong mode in the till. Finding the ticket needs the list of what the session
sold: time, number, amount, mode of payment and cashier, newest first. A cashier lists their own session, a till manager lists every
session of the till, open or closed. A till that hides the expected amounts (the blind count) gives the list to a till manager only: the
list adds up to what the drawer should hold.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import nowdate

from pos_next.api import shift_tickets, shifts
from pos_next.tests.test_the_closing_report_belongs_to_its_cashier import _open
from pos_next.tests.test_till_closing_needs_the_till import (
	CASHIER_ROLE,
	DESK,
	MANAGER,
	MANAGER_ROLE,
	OTHER_TILL,
	PROFILE,
	TILL,
	_as,
	_closing,
	_draft,
	_till,
)
from pos_next.tests.test_till_writes_need_the_till import _customer, _item, _user

CARD = "_PNXT tickets card"


def _card_mode(company):
	"""A bank mode of payment with an account of the company, so that a sale paid with it can be submitted.

	The account is in the company's currency: ERPNext's test company (INR) has bank accounts in EUR and USD too, and a sale
	paid on one of them is refused (« Account Currency must be INR »)."""
	if not frappe.db.exists("Mode of Payment", CARD):
		currency = frappe.get_cached_value("Company", company, "default_currency")
		default = frappe.get_cached_value("Company", company, "default_bank_account")
		account = (
			(
				default
				if default and frappe.db.get_value("Account", default, "account_currency") == currency
				else None
			)
			or frappe.db.get_value(
				"Account",
				{"company": company, "account_type": "Bank", "is_group": 0, "account_currency": currency},
				"name",
			)
			or frappe.get_cached_value("Company", company, "default_cash_account")
		)
		frappe.get_doc(
			{
				"doctype": "Mode of Payment",
				"mode_of_payment": CARD,
				"type": "Bank",
				"enabled": 1,
				"accounts": [{"company": company, "default_account": account}],
			}
		).insert(ignore_permissions=True)
	return CARD


def _sold(till, shift, total, pays, at="10:00:00", **more):
	"""A submitted sale of one line on ``shift`` at ``at`` today; ``pays`` is {mode of payment: amount}."""
	currency = frappe.get_cached_value("Company", till.company, "default_currency")
	sale = {
		"doctype": "Sales Invoice",
		"is_pos": 1,
		"pos_profile": PROFILE,
		"company": till.company,
		"currency": currency,
		"customer": _customer(),
		"posa_pos_opening_shift": shift,
		"set_posting_time": 1,
		"posting_date": nowdate(),
		"posting_time": at,
		"items": [{"item_code": _item(till.company), "qty": 1, "rate": total, "price_list_rate": total}],
		"payments": [{"mode_of_payment": mode, "amount": amount} for mode, amount in pays.items()],
	}
	sale.update(more)
	# Rung up by the person whose session it is, with their own rights: the act is theirs, not Administrator's
	frappe.set_user(frappe.db.get_value("POS Opening Shift", shift, "user"))
	try:
		doc = frappe.get_doc(sale).insert()
		doc.submit()
	finally:
		frappe.set_user("Administrator")
	return doc


def _tip(invoice, amount, mode, status="Collected"):
	tip = frappe.get_doc(
		{
			"doctype": "Restaurant Tip",
			"tip_date": nowdate(),
			"amount": amount,
			"sales_invoice": invoice,
			"payment_method": mode,
			"server": TILL,
			"pos_profile": PROFILE,
			"status": status,
		}
	)
	tip.flags.ignore_links = True
	return tip.insert(ignore_permissions=True)


class TestTheTicketsOfASessionAreListedForSearching(FrappeTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		_user(TILL, [CASHIER_ROLE], "System User")
		_user(OTHER_TILL, [CASHIER_ROLE], "System User")
		# A desk account that works at no till
		_user(DESK, ["Blogger"], "System User")
		_user(MANAGER, [MANAGER_ROLE], "System User")
		self.till = _till()
		self.cash = self.till.mode
		self.card = _card_mode(self.till.company)
		self.shift = _open(TILL, self.till)
		self.other_shift = _open(OTHER_TILL, self.till)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()

	def _list(self, user=TILL, shifts_asked=None):
		return _as(user, shift_tickets.get_shift_tickets, PROFILE, shifts_asked)

	def _names(self, listed):
		return [ticket["name"] for ticket in listed["tickets"]]

	# ------------------------------------------------------------------------------------------------ what a cashier sees
	def test_a_cashier_lists_their_own_open_session_newest_first(self):
		early = _sold(self.till, self.shift, 30, {self.cash: 30}, at="10:05:00")
		late = _sold(self.till, self.shift, 12.5, {self.card: 12.5}, at="11:40:00")
		_sold(self.till, self.other_shift, 8, {self.cash: 8}, at="12:00:00")

		listed = self._list()

		self.assertEqual(self._names(listed), [late.name, early.name])
		newest = listed["tickets"][0]
		self.assertEqual((newest["time"], newest["total"], newest["user"]), ("11:40", 12.5, TILL))
		self.assertEqual(
			newest["payments"], [{"mode_of_payment": self.card, "amount": 12.5, "online": False}]
		)
		self.assertEqual(newest["cashier"], frappe.db.get_value("User", TILL, "full_name"))
		self.assertEqual(newest["opening_shift"], self.shift)
		self.assertFalse(listed["truncated"])

	def test_a_draft_and_a_cancelled_sale_are_not_tickets(self):
		kept = _sold(self.till, self.shift, 10, {self.cash: 10}, at="09:00:00")
		cancelled = _sold(self.till, self.shift, 11, {self.cash: 11}, at="09:30:00")
		cancelled.cancel()
		_draft(self.shift, self.till)

		self.assertEqual(self._names(self._list()), [kept.name])

	def test_the_cash_of_a_ticket_is_what_stayed_in_the_drawer(self):
		account = frappe.get_cached_value("Company", self.till.company, "default_cash_account")
		given = _sold(
			self.till, self.shift, 15, {self.cash: 20}, at="10:00:00", account_for_change_amount=account
		)

		ticket = self._list()["tickets"][0]

		self.assertEqual(given.change_amount, 5)
		self.assertEqual(ticket["total"], 15)
		self.assertEqual([(p["mode_of_payment"], p["amount"]) for p in ticket["payments"]], [(self.cash, 15)])

	def test_a_ticket_says_its_tips_and_leaves_out_a_cancelled_one(self):
		sale = _sold(self.till, self.shift, 33, {self.card: 33})
		_tip(sale.name, 3, self.card)
		_tip(sale.name, 9, self.card, status="Cancelled")

		self.assertEqual(self._list()["tickets"][0]["tips"], 3)

	def test_a_sale_paid_in_two_modes_lists_both(self):
		_sold(self.till, self.shift, 40, {self.cash: 25, self.card: 15})

		payments = self._list()["tickets"][0]["payments"]

		self.assertEqual(
			{p["mode_of_payment"]: p["amount"] for p in payments}, {self.cash: 25, self.card: 15}
		)

	def test_a_guests_payment_is_said_to_be_online(self):
		sale = _sold(self.till, self.shift, 20, {self.card: 20})
		frappe.db.set_value("Sales Invoice Payment", {"parent": sale.name}, "reference_no", "pi_online_1")

		with patch.object(
			shift_tickets, "guest_settled_references", return_value={sale.name: {"pi_online_1"}}
		):
			payments = self._list()["tickets"][0]["payments"]

		self.assertEqual([p["online"] for p in payments], [True])

	def test_a_morning_ticket_keeps_its_leading_zero(self):
		# The database gives a time as 8:05:00 (no zero before the hour): the list must still say 08:05, as the search types it
		breakfast = _sold(self.till, self.shift, 12, {self.cash: 12}, at="08:05:00")
		just_after_midnight = _sold(self.till, self.shift, 9, {self.cash: 9}, at="00:05:00")
		noon = _sold(self.till, self.shift, 6, {self.cash: 6}, at="12:30:00")

		times = {ticket["name"]: ticket["time"] for ticket in self._list()["tickets"]}

		self.assertEqual(times[breakfast.name], "08:05")
		self.assertEqual(times[just_after_midnight.name], "00:05")
		self.assertEqual(times[noon.name], "12:30")

	def test_a_return_is_listed_with_its_negative_amount(self):
		sale = _sold(self.till, self.shift, 30, {self.cash: 30}, at="10:00:00")
		given_back = _sold(
			self.till,
			self.shift,
			30,
			{self.cash: -30},
			at="10:30:00",
			is_return=1,
			return_against=sale.name,
			items=[{"item_code": _item(self.till.company), "qty": -1, "rate": 30, "price_list_rate": 30}],
		)

		tickets = {ticket["name"]: ticket for ticket in self._list()["tickets"]}

		self.assertEqual(tickets[given_back.name]["is_return"], 1)
		self.assertEqual(tickets[given_back.name]["return_against"], sale.name)
		self.assertLess(tickets[given_back.name]["total"], 0)
		self.assertEqual(tickets[sale.name]["is_return"], 0)

	def test_a_cashier_with_no_open_session_has_an_empty_list(self):
		_as(TILL, shifts.submit_closing_shift, json.dumps(_closing(TILL, self.shift, self.till)))

		listed = self._list()

		self.assertEqual((listed["tickets"], listed["sessions"]), ([], []))

	def test_a_long_list_is_cut_and_says_so(self):
		for minute in range(3):
			_sold(self.till, self.shift, 5 + minute, {self.cash: 5 + minute}, at=f"10:0{minute}:00")

		with patch.object(shift_tickets, "TICKET_LIMIT", 2):
			listed = self._list()

		self.assertEqual(len(listed["tickets"]), 2)
		self.assertTrue(listed["truncated"])

	# ------------------------------------------------------------------------------------------------ the filters
	def test_the_list_names_the_modes_and_the_cashiers_to_filter_on(self):
		_sold(self.till, self.shift, 30, {self.cash: 30})
		_sold(self.till, self.other_shift, 12, {self.card: 12})

		listed = self._list(MANAGER, json.dumps([self.shift, self.other_shift]))

		self.assertEqual(set(listed["modes"]), {self.cash, self.card})
		self.assertEqual({row["user"] for row in listed["cashiers"]}, {TILL, OTHER_TILL})
		self.assertEqual({row["opening_shift"] for row in listed["sessions"]}, {self.shift, self.other_shift})

	# ------------------------------------------------------------------------------------------------ who may read
	def test_a_till_manager_lists_every_session_of_the_till_open_or_closed(self):
		mine = _sold(self.till, self.shift, 30, {self.cash: 30})
		theirs = _sold(self.till, self.other_shift, 12, {self.card: 12})
		_as(
			OTHER_TILL,
			shifts.submit_closing_shift,
			json.dumps(_closing(OTHER_TILL, self.other_shift, self.till)),
		)

		listed = self._list(MANAGER, json.dumps([self.shift, self.other_shift]))

		self.assertEqual({ticket["name"] for ticket in listed["tickets"]}, {mine.name, theirs.name})
		self.assertEqual(
			{row["opening_shift"]: row["open"] for row in listed["sessions"]},
			{self.shift: True, self.other_shift: False},
		)

	def test_a_cashier_cannot_list_another_persons_session(self):
		_sold(self.till, self.other_shift, 12, {self.card: 12})

		with self.assertRaises(frappe.PermissionError):
			self._list(TILL, json.dumps([self.other_shift]))
		with self.assertRaises(frappe.PermissionError):
			self._list(TILL, json.dumps([self.shift, self.other_shift]))

	def test_a_session_of_another_till_is_not_in_this_list(self):
		frappe.db.set_value("POS Opening Shift", self.other_shift, "pos_profile", "Another till")

		with self.assertRaises(frappe.PermissionError):
			self._list(MANAGER, json.dumps([self.other_shift]))

	def test_a_till_that_does_not_exist_and_a_desk_account_with_no_till_are_refused(self):
		with self.assertRaises(frappe.PermissionError):
			_as(MANAGER, shift_tickets.get_shift_tickets, "No such till")
		with self.assertRaises(frappe.PermissionError):
			self._list(DESK)

	def test_a_till_that_hides_the_expected_amounts_gives_the_list_to_its_manager_only(self):
		_sold(self.till, self.shift, 30, {self.cash: 30})
		frappe.db.set_value(
			"POS Settings", {"pos_profile": PROFILE}, {"enabled": 1, "hide_expected_amount": 1}
		)

		with self.assertRaises(frappe.PermissionError):
			self._list(TILL)
		self.assertEqual(len(self._list(MANAGER, json.dumps([self.shift]))["tickets"]), 1)

	def test_the_list_changes_nothing(self):
		_sold(self.till, self.shift, 30, {self.cash: 30})
		before = (
			frappe.db.count("Sales Invoice"),
			frappe.db.count("POS Closing Shift"),
			frappe.db.get_value("POS Opening Shift", self.shift, "status"),
		)

		self._list(MANAGER, json.dumps([self.shift, self.other_shift]))

		self.assertEqual(
			before,
			(
				frappe.db.count("Sales Invoice"),
				frappe.db.count("POS Closing Shift"),
				frappe.db.get_value("POS Opening Shift", self.shift, "status"),
			),
		)
