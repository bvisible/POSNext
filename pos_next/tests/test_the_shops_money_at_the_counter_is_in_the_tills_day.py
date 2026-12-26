# //// Neoffice — added file (no upstream equivalent).
"""The shop's order collected in store is paid at the counter (24.12.2026, pos_next.counter_payments).

Commera writes one payment on its own order, and that payment names the open session:

- the closing counts it in the drawer: 62.00 in cash, counted right, is a closing without a difference;
- what is given back at the counter in the same session leaves the drawer;
- a payment written while the closing's window was open is never lost: the closing asks to be opened again;
- a cashier puts money in her own session only, a till manager in any, and nobody in a closed one, in another company's, or with a mode of
  payment the till does not take.
"""

import json
from unittest.mock import patch

import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_field
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt, nowdate

from pos_next import counter_payments
from pos_next.api import open_shifts, shifts
from pos_next.cash_movement import CashMovementsChanged
from pos_next.db_errors import ER_CHECKREAD
from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import closing_figures_of_opening
from pos_next.pos_next.report.neopos_register import neopos_register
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
	_till,
)
from pos_next.tests.test_till_writes_need_the_till import _customer, _user


def _the_field():
	"""The field from the app's fixture, for a site that lacks it. The schema change commits: it runs before any write of the test."""
	if frappe.db.exists("Custom Field", {"dt": "Payment Entry", "fieldname": counter_payments.SESSION_FIELD}):
		return
	fixture = frappe.get_file_json(frappe.get_app_path("pos_next", "fixtures", "custom_field.json"))
	row = next(row for row in fixture if row["name"] == f"Payment Entry-{counter_payments.SESSION_FIELD}")
	kept = (
		"fieldname",
		"label",
		"fieldtype",
		"options",
		"insert_after",
		"read_only",
		"no_copy",
		"search_index",
	)
	create_custom_field("Payment Entry", {key: row[key] for key in kept}, is_system_generated=False)


class TestTheShopsMoneyAtTheCounterIsInTheTillsDay(FrappeTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		_the_field()

	def setUp(self):
		frappe.set_user("Administrator")
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		self.addCleanup(frappe.db.rollback)
		self.addCleanup(frappe.set_user, "Administrator")
		for user in (TILL, OTHER_TILL, DESK):
			_user(user, [CASHIER_ROLE], "System User")
		_user(MANAGER, [MANAGER_ROLE], "System User")
		self.till = _till()
		self.currency = frappe.get_cached_value("Company", self.till.company, "default_currency")
		self.shift = _open(TILL, self.till)

	def money(self, amount, way="Receive", shift=None):
		"""The payment Commera writes, as its accountant would by hand."""
		company = self.till.company
		drawer = frappe.db.get_value(
			"Mode of Payment Account", {"parent": self.till.mode, "company": company}, "default_account"
		)
		customers = frappe.get_cached_value("Company", company, "default_receivable_account")
		entry = frappe.get_doc(
			{
				"doctype": "Payment Entry",
				"payment_type": way,
				"company": company,
				"posting_date": nowdate(),
				"mode_of_payment": self.till.mode,
				"party_type": "Customer",
				"party": _customer(),
				"paid_from": customers if way == "Receive" else drawer,
				"paid_to": drawer if way == "Receive" else customers,
				"paid_amount": amount,
				"received_amount": amount,
				"source_exchange_rate": 1,
				"target_exchange_rate": 1,
				"reference_no": "SAL-ORD-2026-00062",
				counter_payments.SESSION_FIELD: shift or self.shift,
				"reference_date": nowdate(),
			}
		)
		with as_role("accountant"):
			entry.insert()
			entry.submit()
		return entry

	def take(self, user=TILL, **changes):
		asked = {
			"session": self.shift,
			"company": self.till.company,
			"mode_of_payment": self.till.mode,
			"currency": self.currency,
			**changes,
		}
		return _as(user, lambda: counter_payments.take_session(**asked))

	def expected(self, closing):
		return next(
			flt(row["expected_amount"])
			for row in closing["payment_reconciliation"]
			if row["mode_of_payment"] == self.till.mode
		)

	# ------------------------------------------------------------------------------------------------ the closing
	def test_what_a_buyer_pays_at_the_counter_is_in_the_drawer_to_count(self):
		self.money(62)

		closing = _closing(TILL, self.shift, self.till)

		self.assertEqual(self.expected(closing), 82, "the float of 20 and the order of 62")
		name = _as(TILL, shifts.submit_closing_shift, json.dumps(closing))["name"]
		row = frappe.db.get_value(
			"POS Closing Shift Detail",
			{"parent": name, "mode_of_payment": self.till.mode},
			["expected_amount", "closing_amount", "difference"],
			as_dict=True,
		)
		self.assertEqual((row.expected_amount, row.closing_amount, row.difference), (82, 82, 0))

	def test_what_is_given_back_at_the_counter_leaves_the_drawer(self):
		self.money(62)
		given_back = self.money(12, "Pay")

		closing = _closing(TILL, self.shift, self.till)

		self.assertEqual(self.expected(closing), 70)
		listed = {row["payment_entry"]: row["amount"] for row in closing["external_payments"]}
		self.assertEqual(listed[given_back.name], -12)
		name = _as(TILL, shifts.submit_closing_shift, json.dumps(closing))["name"]
		self.assertEqual(
			frappe.db.get_value(
				"POS Payment Entry Reference",
				{"parent": name, "payment_entry": given_back.name},
				"paid_amount",
			),
			-12,
		)

	def test_the_register_shows_what_was_given_back_below_zero(self):
		given_back = self.money(12, "Pay")

		rows = neopos_register.get_invoice_collections(
			frappe._dict(from_date=nowdate(), to_date=nowdate(), company=self.till.company), None
		)

		amounts = {row["sales_invoice"]: row["paid_amount"] for row in rows}
		self.assertEqual(amounts[given_back.name], -12)

	def test_the_register_says_whose_drawer_and_which_till_before_the_closing_too(self):
		"""The shop writes the payment in its own name: the session says the cashier and the till."""
		taken = self.money(62)

		def register(**filters):
			asked = {"from_date": nowdate(), "to_date": nowdate(), "company": self.till.company, **filters}
			rows = neopos_register.get_invoice_collections(frappe._dict(asked), None)
			return {row["sales_invoice"]: (row["owner"], row["pos_profile"]) for row in rows}

		self.assertEqual(register()[taken.name], (TILL, PROFILE))
		self.assertIn(taken.name, register(cashier=TILL, pos_profile=PROFILE))
		self.assertNotIn(taken.name, register(cashier=OTHER_TILL))
		self.assertNotIn(taken.name, register(pos_profile="Another till"))

	def test_a_site_not_migrated_yet_closes_and_reads_its_register(self):
		before = self.money(62)
		has_column = frappe.db.has_column

		def without(doctype, column):
			return column != counter_payments.SESSION_FIELD and has_column(doctype, column)

		with patch.object(frappe.local.db, "has_column", side_effect=without):
			offered = _as(TILL, counter_payments.open_sessions, self.till.company, self.currency)
			closing = _closing(TILL, self.shift, self.till)
			rows = neopos_register.get_invoice_collections(
				frappe._dict(from_date=nowdate(), to_date=nowdate(), company=self.till.company), None
			)

		self.assertEqual(offered, {"sessions": [], "others": 0})
		self.assertEqual(self.expected(closing), 20)
		self.assertNotIn(before.name, [row["sales_invoice"] for row in rows])

	def test_a_payment_written_while_the_window_was_open_is_never_lost(self):
		closing = _closing(TILL, self.shift, self.till)
		self.money(62)

		with self.assertRaises(CashMovementsChanged):
			_as(TILL, shifts.submit_closing_shift, json.dumps(closing))

		self.assertEqual(frappe.db.get_value("POS Opening Shift", self.shift, "status"), "Open")
		again = _closing(TILL, self.shift, self.till)
		self.assertEqual(self.expected(again), 82)
		_as(TILL, shifts.submit_closing_shift, json.dumps(again))

	def test_a_payment_cancelled_meanwhile_is_not_counted(self):
		entry = self.money(62)
		closing = _closing(TILL, self.shift, self.till)
		with as_role("head_accountant"):
			frappe.get_doc("Payment Entry", entry.name).cancel()

		with self.assertRaises(CashMovementsChanged):
			_as(TILL, shifts.submit_closing_shift, json.dumps(closing))

	def at_the_desk(self):
		"""The closing as the desk's form fills it, saved by whoever keeps the tills: the payments it read are its lines, and no figures come
		apart."""
		closing = closing_figures_of_opening(frappe.get_doc("POS Opening Shift", self.shift).as_dict())
		for row in closing.payment_reconciliation:
			row.closing_amount = row.expected_amount
		return frappe.get_doc(closing)

	def test_a_closing_made_at_the_desk_lists_every_payment_of_the_counter(self):
		read_before = self.at_the_desk()
		entry = self.money(62)

		with self.assertRaises(CashMovementsChanged):
			_as(MANAGER, read_before.insert)

		saved = _as(MANAGER, self.at_the_desk().insert)
		self.assertIn(entry.name, [row.payment_entry for row in saved.pos_payments])
		read_since = self.at_the_desk()
		with as_role("head_accountant"):
			frappe.get_doc("Payment Entry", entry.name).cancel()
		with self.assertRaises((CashMovementsChanged, frappe.CancelledLinkError)):
			_as(MANAGER, read_since.insert)

	def test_a_closing_begun_before_the_payment_was_committed_is_refused_too(self):
		"""Its snapshot does not hold the payment, nor the stamp `take_session` left on the session: only the read under the lock sees it."""
		read_value = frappe.db.get_value
		seen = read_value("POS Opening Shift", self.shift, "modified")
		counter_payments.refuse_a_payment_not_counted(self.shift, [], frappe._dict(modified=seen))
		self.take()
		stamped = frappe._dict(modified=read_value("POS Opening Shift", self.shift, "modified"))

		def of_the_snapshot(doctype, name=None, fieldname="name", *args, **kwargs):
			if (doctype, name, fieldname) == ("POS Opening Shift", self.shift, "modified"):
				return seen
			return read_value(doctype, name, fieldname, *args, **kwargs)

		with (
			patch.object(frappe.local.db, "get_value", side_effect=of_the_snapshot),
			self.assertRaises(CashMovementsChanged),
		):
			counter_payments.refuse_a_payment_not_counted(self.shift, [], stamped)

	def test_a_session_changed_since_the_closing_began_is_said_in_the_tills_words(self):
		"""MariaDB 11.6 and later refuses the locking read itself, and undoes the whole request: the sessions closed together all stay open."""
		closing = _closing(TILL, self.shift, self.till)
		counted = json.dumps({self.shift: {self.till.mode: 20}})
		run_sql = frappe.db.sql

		def changed_since(query, *args, **kwargs):
			if "tabPOS Opening Shift" in str(query) and "for update" in str(query).lower():
				raise frappe.QueryDeadlockError(Exception(ER_CHECKREAD, "Record has changed since last read"))
			return run_sql(query, *args, **kwargs)

		with (
			patch.object(frappe.local.db, "sql", side_effect=changed_since),
			self.assertRaises(CashMovementsChanged),
		):
			_as(TILL, shifts.submit_closing_shift, json.dumps(closing))
		with (
			patch.object(frappe.local.db, "sql", side_effect=changed_since),
			patch.object(
				frappe.local.db, "rollback", side_effect=Exception(1305, "SAVEPOINT does not exist")
			),
			self.assertRaises(CashMovementsChanged),
		):
			_as(MANAGER, open_shifts.close_open_shifts, PROFILE, counted)

	# ------------------------------------------------------------------------------------------------ who, and where
	def test_a_cashier_is_offered_her_own_session_and_told_there_are_others(self):
		other = _open(OTHER_TILL, self.till)

		offered = _as(TILL, counter_payments.open_sessions, self.till.company, self.currency)

		names = [session["name"] for session in offered["sessions"]]
		self.assertIn(self.shift, names)
		self.assertNotIn(other, names)
		self.assertGreaterEqual(offered["others"], 1)
		mine = next(session for session in offered["sessions"] if session["name"] == self.shift)
		self.assertTrue(mine["is_mine"])
		self.assertEqual(mine["till"], PROFILE)
		self.assertEqual([mode["name"] for mode in mine["modes"] if mode["is_cash"]], [self.till.mode])

	def test_a_till_manager_is_offered_every_session_his_own_first(self):
		_open(OTHER_TILL, self.till)
		# assigned to the till for this session: only an assigned person opens one
		profile = frappe.get_doc("POS Profile", PROFILE)
		profile.append("applicable_for_users", {"user": MANAGER})
		profile.save(ignore_permissions=True)
		his = _open(MANAGER, self.till)

		offered = _as(MANAGER, counter_payments.open_sessions, self.till.company, self.currency)

		names = [session["name"] for session in offered["sessions"]]
		self.assertEqual(names[0], his)
		self.assertIn(self.shift, names)

	def test_a_till_manager_kept_to_another_till_is_offered_none_of_this_one(self):
		frappe.get_doc(
			{
				"doctype": "User Permission",
				"name": frappe.generate_hash(length=10),
				"user": MANAGER,
				"allow": "POS Profile",
				"for_value": f"{PROFILE} next door",
				"apply_to_all_doctypes": 1,
			}
		).db_insert()
		frappe.cache.hdel("user_permissions", MANAGER)
		self.addCleanup(frappe.cache.hdel, "user_permissions", MANAGER)

		offered = _as(MANAGER, counter_payments.open_sessions, self.till.company, self.currency)

		self.assertNotIn(self.shift, [session["name"] for session in offered["sessions"]])
		with self.assertRaises(frappe.PermissionError):
			self.take(user=MANAGER)

	def test_an_account_with_no_session_is_offered_none(self):
		offered = _as(DESK, counter_payments.open_sessions, self.till.company, self.currency)

		self.assertEqual(offered["sessions"], [])
		self.assertGreaterEqual(offered["others"], 1)

	def test_a_till_in_another_currency_is_not_offered(self):
		other = "EUR" if self.currency != "EUR" else "USD"

		offered = _as(TILL, counter_payments.open_sessions, self.till.company, other)

		self.assertNotIn(self.shift, [session["name"] for session in offered["sessions"]])
		with self.assertRaises(frappe.ValidationError):
			self.take(currency=other)

	def test_the_session_taken_is_hers_open_and_of_this_company(self):
		self.assertEqual(self.take(), {"posa_pos_opening_shift": self.shift})
		self.assertEqual(self.take(user=MANAGER), {"posa_pos_opening_shift": self.shift})
		for user in (OTHER_TILL, DESK):
			with self.subTest(user=user), self.assertRaises(frappe.PermissionError):
				self.take(user=user)
		other_company = frappe.db.get_value("Company", {"name": ("!=", self.till.company)}, "name")
		with self.assertRaises(frappe.ValidationError):
			self.take(company=other_company or "Another company")

	def test_a_mode_the_till_does_not_take_is_refused(self):
		with self.assertRaises(frappe.ValidationError):
			self.take(mode_of_payment="A mode of another shop")

	def test_a_closed_session_takes_nothing(self):
		_as(TILL, shifts.submit_closing_shift, json.dumps(_closing(TILL, self.shift, self.till)))

		with self.assertRaises(frappe.ValidationError):
			self.take()
		offered = _as(TILL, counter_payments.open_sessions, self.till.company, self.currency)
		self.assertNotIn(self.shift, [session["name"] for session in offered["sessions"]])
