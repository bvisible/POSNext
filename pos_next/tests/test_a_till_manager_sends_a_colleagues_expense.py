# //// Neoffice — added file (no upstream equivalent).
"""A till manager sends the expense a colleague wrote down without the network and that still waits on the device (26.12.2026).

The expense keeps the sessions of the till from closing, and the site took it from its cashier alone: once she was gone, the
manager could only delete it, although the money had left the drawer. It is booked on the cashier's session, where it stays
hers: her name in the list, in the closing and in the report, and hers to void. The entry says who sent it.
"""

import json
from io import BytesIO
from types import SimpleNamespace

import frappe
from erpnext.accounts.utils import get_fiscal_year
from frappe.tests.held_commits import HeldCommits
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase
from frappe.utils import getdate, now_datetime
from werkzeug.datastructures import FileStorage

from pos_next.api import expenses, shifts
from pos_next.authorization.actions import pos_expense
from pos_next.cash_movement import CashMovementsChanged
from pos_next.expense_test_fixtures import ensure_pos_expense_fixtures
from pos_next.pos_next.report.pos_expense_report import pos_expense_report

ANA = "expense-of-ana@yopmail.com"
BEA = "expense-of-bea@yopmail.com"
MAUD = "expense-sent-by-maud@yopmail.com"


class TestATillManagerSendsAColleaguesExpense(HeldCommits, FrappeTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		cls.till = ensure_pos_expense_fixtures()
		cls._opens_the_books_of(cls.till.company)
		frappe.db.set_value(
			"POS Profile",
			cls.till.pos_profile,
			{
				"posa_allow_pos_expense": 1,
				"posa_maximum_expense_amount": 100,
				"posa_allow_cancel_pos_expense": 1,
			},
		)
		for persona, email in (("cashier", ANA), ("cashier", BEA), ("till_manager", MAUD)):
			with as_role(persona, email):
				pass
		frappe.db.commit()  # held: what each test goes back to

	@classmethod
	def _opens_the_books_of(cls, company):
		"""On a copy of a real site the test company has no open year."""
		cls.addClassCleanup(frappe.cache().delete_value, "fiscal_years")
		if get_fiscal_year(getdate(), company=company, boolean=True, verbose=0):
			return
		year = getdate().year
		frappe.get_doc(
			{
				"doctype": "Fiscal Year",
				"year": f"_PNXT expense {year}",
				"year_start_date": f"{year}-01-01",
				"year_end_date": f"{year}-12-31",
				"companies": [{"company": company}],
			}
		).insert(ignore_permissions=True)

	def setUp(self):
		super().setUp()
		self.addCleanup(frappe.db.rollback)
		self.session = self._opens_a_session(ANA)
		self.offline_id = f"pos_expense_{frappe.generate_hash(length=10)}"

	def _opens_a_session(self, user):
		with as_role(user):
			session = frappe.get_doc(
				{
					"doctype": "POS Opening Shift",
					"period_start_date": now_datetime(),
					"posting_date": now_datetime().date(),
					"company": self.till.company,
					"pos_profile": self.till.pos_profile,
					"user": user,
					"balance_details": [{"mode_of_payment": self.till.mode_of_payment, "amount": 100}],
				}
			)
			session.insert()
			session.submit()
		return session.name

	def _send(self, amount=12, offline_id=None, session=None):
		return expenses.create_pos_expense(
			session or self.session,
			self.till.pos_profile,
			self.till.expense_account,
			amount,
			self.till.mode_of_payment,
			remarks="Soap",
			offline_id=self.offline_id if offline_id is None else offline_id,
		)["journal_entry"]

	def _said_of(self, entry):
		return frappe.get_all(
			"Comment",
			{"reference_doctype": "Journal Entry", "reference_name": entry, "comment_type": "Info"},
			pluck="content",
		)

	def _attach(self, entry, session=None):
		saved = getattr(frappe.local, "request", None)
		frappe.local.request = SimpleNamespace(
			files={"file": FileStorage(BytesIO(b"a receipt"), "receipt.txt", content_type="text/plain")},
			host="localhost",
			scheme="http",
			headers={},
			path="",
		)
		try:
			return expenses.attach_pos_expense_file(entry, session or self.session, self.till.pos_profile)[
				"name"
			]
		finally:
			if saved is None:
				del frappe.local.request
			else:
				frappe.local.request = saved

	def test_it_is_booked_on_the_cashiers_session_and_says_who_sent_it(self):
		with as_role(MAUD):
			entry = frappe.get_doc("Journal Entry", self._send())

		self.assertEqual(entry.docstatus, 1)
		self.assertEqual(entry.posa_pos_opening_shift, self.session)
		self.assertEqual(entry.owner, ANA)
		said = self._said_of(entry.name)
		self.assertEqual(len(said), 1)
		self.assertIn(frappe.utils.get_fullname(ANA), said[0])
		self.assertIn(frappe.utils.get_fullname(MAUD), said[0])

	def test_it_is_booked_once_whoever_sends_it_again(self):
		with as_role(MAUD):
			first = self._send()
		with as_role(ANA):
			self.assertEqual(self._send(), first)
		with as_role(MAUD):
			self.assertEqual(self._send(), first)
		self.assertEqual(
			frappe.db.count("Journal Entry", {"posa_pos_opening_shift": self.session, "docstatus": 1}), 1
		)

	def test_the_cashier_who_sends_her_own_leaves_no_word_about_it(self):
		with as_role(ANA):
			entry = self._send()
		self.assertEqual(self._said_of(entry), [])

	def test_its_receipt_follows(self):
		with as_role(MAUD):
			entry = self._send()
			receipt = self._attach(entry)
		self.assertEqual(frappe.db.get_value("File", receipt, "attached_to_name"), entry)

	def test_another_cashier_sends_neither_the_expense_nor_its_receipt(self):
		with as_role(ANA):
			entry = self._send()
		with as_role(BEA):
			with self.assertRaises(frappe.PermissionError):
				self._send(offline_id=f"{self.offline_id}-2")
			with self.assertRaises(frappe.PermissionError):
				self._attach(entry)

	def test_another_cashier_does_not_learn_whether_it_is_booked(self):
		of_bea = self._opens_a_session(BEA)

		def answers():
			with as_role(BEA):
				for session in (self.session, of_bea):
					with self.assertRaises(frappe.PermissionError) as refused:
						self._send(session=session)
					yield str(refused.exception)
				yield expenses.check_offline_expense_synced(self.offline_id)

		with as_role(ANA):
			entry = self._send()
		self.assertNotIn(entry, str(list(answers())))
		with as_role(MAUD):
			self.assertEqual(expenses.check_offline_expense_synced(self.offline_id)["journal_entry"], entry)

	def test_a_colleagues_entry_is_refused_as_one_nobody_has(self):
		"""Its void, its receipt and the approval of its void: the refusal names nothing and says nothing of the entry."""
		of_bea, till = self._opens_a_session(BEA), self.till.pos_profile
		with as_role(ANA):
			entry = self._send()

		def refusals(name):
			with as_role(BEA):
				for act in (
					lambda: expenses.cancel_pos_expense(name, of_bea, till),
					lambda: self._attach(name, of_bea),
					lambda: pos_expense.resolve_void_context(name),
				):
					with self.assertRaises(frappe.PermissionError) as refused:
						act()
					yield str(refused.exception)

		of_ana = list(refusals(entry))
		self.assertEqual(of_ana, list(refusals("ACC-JV-NOBODY-HAS")))
		self.assertNotIn(entry, str(of_ana))

	def test_a_manager_writes_no_new_expense_on_a_colleagues_session(self):
		with as_role(MAUD), self.assertRaisesRegex(frappe.ValidationError, "your own open shift"):
			self._send(offline_id="")

	def _keep_to_another_till(self, user):
		other = frappe.db.get_value("POS Profile", {"name": ("!=", self.till.pos_profile)})
		if not other:
			other = frappe.copy_doc(frappe.get_doc("POS Profile", self.till.pos_profile))
			other.name = other.__newname = "_PNXT expense other till"
			other = other.insert(ignore_permissions=True).name
		frappe.permissions.add_user_permission("POS Profile", other, user, ignore_permissions=True)

	def test_a_manager_kept_to_another_till_sends_nothing(self):
		self._keep_to_another_till(MAUD)
		with as_role(MAUD), self.assertRaises(frappe.PermissionError):
			self._send()

	def test_a_cashier_moved_to_another_till_still_learns_what_became_of_hers(self):
		"""Told that nobody booked it, she would write it down a second time."""
		with as_role(ANA):
			entry = self._send()
		self._keep_to_another_till(ANA)
		with as_role(ANA):
			self.assertEqual(expenses.check_offline_expense_synced(self.offline_id)["journal_entry"], entry)

	def test_a_manager_of_another_company_sends_nothing(self):
		frappe.get_doc(
			{
				"doctype": "User Permission",
				"name": frappe.generate_hash(length=10),
				"user": MAUD,
				"allow": "Company",
				"for_value": "_Test Other Company 2838",
				"apply_to_all_doctypes": 1,
			}
		).db_insert()
		frappe.cache.hdel("user_permissions", MAUD)
		self.addCleanup(frappe.cache.hdel, "user_permissions", MAUD)
		with as_role(MAUD), self.assertRaises(frappe.PermissionError):
			self._send()

	def test_the_limit_of_the_cashiers_session_holds(self):
		with as_role(ANA):
			self._send(amount=95, offline_id=f"{self.offline_id}-0")
		with as_role(MAUD), self.assertRaises(frappe.ValidationError):
			self._send(amount=12)

	def test_once_her_session_is_closed_it_is_refused_and_says_what_can_be_done(self):
		"""« POS Opening Shift must be open to record or cancel an expense » left the manager with nothing to do (26.12.2026)."""
		frappe.db.set_value("POS Opening Shift", self.session, "status", "Closed")
		with (
			as_role(MAUD),
			self.assertRaisesRegex(
				frappe.ValidationError, "session is closed.*can reopen the day.*through the accounting"
			),
		):
			self._send()

	def test_it_stays_the_cashiers_in_the_list_and_in_the_report(self):
		with as_role(MAUD):
			entry = self._send()
			[line] = expenses.get_pos_expenses(self.session)
			self.assertEqual(line.cashier, frappe.utils.get_fullname(ANA))
			of_ana, of_maud = (
				[
					(row.journal_entry, row.cashier)
					for row in pos_expense_report.get_data(
						{"company": self.till.company, "pos_opening_shift": self.session, "cashier": who}
					)
				]
				for who in (ANA, MAUD)
			)
		self.assertEqual(of_ana, [(entry, ANA)])
		self.assertEqual(of_maud, [])

	def test_the_cashier_can_still_void_it(self):
		with as_role(MAUD):
			entry = self._send()
		with as_role(ANA):
			expenses.cancel_pos_expense(entry, self.session, self.till.pos_profile)
		self.assertEqual(frappe.db.get_value("Journal Entry", entry, "docstatus"), 2)

	def _opens_the_closing(self):
		with as_role(ANA):
			figures = shifts.get_closing_shift_data(self.session)
		for row in figures["payment_reconciliation"]:
			row["closing_amount"] = row["expected_amount"]
		return figures

	def _closes(self, figures):
		with as_role(ANA):
			return shifts.submit_closing_shift(json.dumps(figures))["name"]

	def test_one_sent_while_her_closing_is_open_is_counted_once_it_is_opened_again(self):
		"""The figures of the window miss it: closed on them, a drawer counted right is said to be short of it."""
		figures = self._opens_the_closing()
		with as_role(MAUD):
			entry = self._send(15)

		with self.assertRaisesRegex(CashMovementsChanged, "An expense was recorded or cancelled"):
			self._closes(figures)
		self.assertEqual(frappe.db.get_value("POS Opening Shift", self.session, "status"), "Open")

		closing = frappe.get_doc("POS Closing Shift", self._closes(self._opens_the_closing()))
		self.assertEqual([row.journal_entry for row in closing.pos_expenses], [entry])
		self.assertEqual([row.expected_amount for row in closing.payment_reconciliation], [85])

	def test_one_voided_while_her_closing_is_open_is_no_longer_counted(self):
		with as_role(ANA):
			entry = self._send(15)
		figures = self._opens_the_closing()
		with as_role(ANA):
			expenses.cancel_pos_expense(entry, self.session, self.till.pos_profile)

		with self.assertRaisesRegex(CashMovementsChanged, "An expense was recorded or cancelled"):
			self._closes(figures)

		closing = frappe.get_doc("POS Closing Shift", self._closes(self._opens_the_closing()))
		self.assertEqual(closing.pos_expenses, [])
