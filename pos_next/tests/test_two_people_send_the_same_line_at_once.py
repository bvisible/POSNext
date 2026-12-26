# //// Neoffice — added file (no upstream equivalent).
"""Two people send the same line of the till at the same moment (26.12.2026).

What a cashier wrote down without the network leaves with her when she comes back, or with a till manager who presses
« Send ». Both can happen in the same second. The one who comes second waits for the first, then reads what the first
wrote: one entry, one word about who sent it, and the same answer for both, with the right amount.

One connection cannot show it: a request reads the books as they were when it began, so what the first commits while the
second waits is invisible to the second's plain reads. Each sender here is a thread with its own connection and its own
transaction. What they commit is real, and is removed when the class ends.
"""

import json
from threading import Barrier, BrokenBarrierError, Event, Thread
from time import time_ns
from unittest.mock import patch

import frappe
from erpnext.accounts.utils import get_fiscal_year
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt, getdate, now_datetime

from pos_next import cash_movement
from pos_next.api import cash_entry, expenses, shifts
from pos_next.cash_movement import CashMovementsChanged
from pos_next.expense_test_fixtures import ensure_pos_expense_fixtures
from pos_next.tests.test_till_cash_movements import _fixture_fields

# The shared accounts of these roles: made once on a site, and kept there
CASHIER, MANAGER = "cashier", "till_manager"
OUT, IN = "_PNXT same line out", "_PNXT same line in"
YEAR = "_PNXT same line year"
SETTINGS = (
	"posa_allow_pos_expense",
	"posa_maximum_expense_amount",
	"posa_cash_mode_of_payment",
	"posa_cash_movement_out_limit",
)
# Seconds: what a sender may take, and what is enough to see that it waits
PATIENCE, A_MOMENT = 30, 1


class _Sender(Thread):
	"""One request of the till, as the site serves it. It says when its view of the books is fixed (`began`) and when it
	has written (`wrote`), and commits when it is told to."""

	def __init__(self, send, *args):
		super().__init__(daemon=True)
		self.site, self.send, self.args = frappe.local.site, send, args
		self.began, self.wrote, self.may_commit = Event(), Event(), Event()
		self.answer = self.error = None

	def run(self):
		frappe.init(site=self.site)
		try:
			frappe.connect()
			frappe.flags.in_test = True
			frappe.db.sql("select name from `tabPOS Opening Shift` limit 1")
			self.began.set()
			self.answer = self.send(*self.args)
			self.wrote.set()
			self.may_commit.wait(PATIENCE)
			frappe.db.commit()
		except Exception as error:
			self.error = error
			frappe.db.rollback()
		finally:
			self.began.set()
			self.wrote.set()
			frappe.destroy()


class TestTwoPeopleSendTheSameLineAtOnce(FrappeTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		_fixture_fields()
		cls.till = ensure_pos_expense_fixtures()
		cls.addClassCleanup(
			cls._leave_nothing,
			frappe.db.get_value("POS Profile", cls.till.pos_profile, SETTINGS, as_dict=True),
		)
		cls._opens_the_books()
		cls._opens_the_till()
		cls.session_of, cls.email_of = {}, {}
		for role in (CASHIER, MANAGER):
			with as_role(role) as user:
				cls.session_of[role] = cls._opens_a_session(user)
				cls.email_of[role] = user
		frappe.db.commit()

	@classmethod
	def _opens_the_books(cls):
		"""On a copy of a real site the test company has no open year."""
		if get_fiscal_year(getdate(), company=cls.till.company, boolean=True, verbose=0):
			return
		year = getdate().year
		frappe.get_doc(
			{
				"doctype": "Fiscal Year",
				"year": YEAR,
				"year_start_date": f"{year}-01-01",
				"year_end_date": f"{year}-12-31",
				"companies": [{"company": cls.till.company}],
			}
		).insert(ignore_permissions=True)

	@classmethod
	def _opens_the_till(cls):
		till, spent = cls.till, cls.till.expense_account
		frappe.db.set_value(
			"POS Profile",
			till.pos_profile,
			dict(zip(SETTINGS, (1, 1000, till.mode_of_payment, 0), strict=True)),
		)
		cash = cash_movement.till_cash_account(till.pos_profile, till.company)
		cls.operations = {}
		for title, side in ((OUT, "Credit"), (IN, "Debit")):
			frappe.get_doc(
				{
					"doctype": "Journal Entry Template",
					"template_title": title,
					"company": till.company,
					"voucher_type": "Journal Entry",
					"naming_series": "ACC-JV-.YYYY.-",
					"accounts": [{"account": cash}, {"account": spent}],
				}
			).insert(ignore_permissions=True)
			frappe.get_doc(
				{
					"doctype": "POS Cash Entry Template",
					"parent": till.pos_profile,
					"parenttype": "POS Profile",
					"parentfield": "posa_cash_entry_templates",
					"journal_entry_template": title,
				}
			).db_insert()
			cls.operations[title] = frappe._dict(
				name=title,
				title=title,
				company=till.company,
				voucher_type="Journal Entry",
				totalization=cash,
				counterparty=spent,
				counterparty_count=1,
				credit_or_debit=side,
				disable_calculation=1,
			)

	@classmethod
	def _opens_a_session(cls, user):
		session = frappe.get_doc(
			{
				"doctype": "POS Opening Shift",
				"period_start_date": now_datetime(),
				"posting_date": getdate(),
				"company": cls.till.company,
				"pos_profile": cls.till.pos_profile,
				"user": user,
				"balance_details": [{"mode_of_payment": cls.till.mode_of_payment, "amount": 100}],
			}
		)
		session.insert()
		session.submit()
		return session.name

	@classmethod
	def _leave_nothing(cls, settings):
		"""The senders commit: every row of theirs, and the scenery they needed, goes."""
		frappe.set_user("Administrator")
		frappe.db.rollback()
		sessions = [*cls.session_of.values(), "none"]
		entries = set()
		for field in ("posa_pos_opening_shift", "posa_cash_movement_shift"):
			entries |= set(frappe.get_all("Journal Entry", {field: ("in", sessions)}, pluck="name"))
		of_them = ("in", list(entries) or ["none"])
		for doctype, rows in (
			("GL Entry", {"voucher_no": of_them}),
			("Comment", {"reference_doctype": "Journal Entry", "reference_name": of_them}),
			("Journal Entry Account", {"parent": of_them}),
			("Journal Entry", {"name": of_them}),
			("Offline Expense Sync", {"pos_opening_shift": ("in", sessions)}),
			("POS Opening Shift Detail", {"parent": ("in", sessions)}),
			("POS Opening Shift", {"name": ("in", sessions)}),
			("POS Cash Entry Template", {"journal_entry_template": ("in", (OUT, IN))}),
			("Journal Entry Template Account", {"parent": ("in", (OUT, IN))}),
			("Journal Entry Template", {"name": ("in", (OUT, IN))}),
			("Fiscal Year Company", {"parent": YEAR}),
			("Fiscal Year", {"name": YEAR}),
			("Series", {"name": f"JE-{YEAR}-"}),
		):
			frappe.db.delete(doctype, rows)
		frappe.db.set_value("POS Profile", cls.till.pos_profile, settings)
		frappe.db.commit()
		frappe.cache().delete_value("fiscal_years")

	def setUp(self):
		super().setUp()
		read = cash_movement.template_definition
		known = patch.object(
			cash_movement,
			"template_definition",
			side_effect=lambda name: self.operations.get(name) or read(name),
		)
		known.start()
		self.addCleanup(known.stop)

	def _line(self, kind, amount, of=CASHIER):
		"""One line of the till's queue: the id it is known by, and the request that sends it, the same whoever does."""
		# Each id comes right after the one before, as two new ones do in a table that holds few
		offline_id = f"pos_same_line_{time_ns()}"
		session, till = self.session_of[of], self.till
		moment = int(now_datetime().timestamp() * 1000)

		def send(user):
			with as_role(user):
				if kind != "expense":
					return cash_entry.create_cash_entry(
						session, kind, amount, offline_id=offline_id, moved_at=moment
					)
				return expenses.create_pos_expense(
					session,
					till.pos_profile,
					till.expense_account,
					amount,
					till.mode_of_payment,
					remarks="Soap",
					offline_id=offline_id,
				)

		return offline_id, send

	def _second_asks_while_the_first_has_not_finished(self, first, second):
		first.start()
		self.assertTrue(first.wrote.wait(PATIENCE))
		second.start()
		self.assertTrue(second.began.wait(PATIENCE))
		waits = not second.wrote.wait(A_MOMENT)
		self._finish(first, second)
		return waits

	def _finish(self, *senders):
		for sender in senders:
			sender.may_commit.set()
		for sender in senders:
			sender.join(PATIENCE)
			self.assertFalse(sender.is_alive())
		frappe.db.rollback()  # this connection's own view of the books begins again

	def _entries_of(self, session):
		return {
			name
			for field in ("posa_pos_opening_shift", "posa_cash_movement_shift")
			for name in frappe.get_all("Journal Entry", {field: session, "docstatus": 1}, pluck="name")
		}

	def test_one_entry_one_word_and_the_same_answer(self):
		for kind, amount in (("expense", 15), (OUT, 20), (IN, 30)):
			for first_user, second_user in ((MANAGER, CASHIER), (CASHIER, MANAGER)):
				with self.subTest(kind=kind, first=first_user):
					before = self._entries_of(self.session_of[CASHIER])
					offline_id, send = self._line(kind, amount)
					first, second = _Sender(send, first_user), _Sender(send, second_user)
					self.assertTrue(self._second_asks_while_the_first_has_not_finished(first, second))

					self.assertEqual((first.error, second.error), (None, None))
					booked = self._entries_of(self.session_of[CASHIER]) - before
					self.assertEqual(booked, {first.answer["journal_entry"]})
					for sender in (first, second):
						self.assertEqual(sender.answer["journal_entry"], first.answer["journal_entry"])
						self.assertEqual(flt(sender.answer["amount"]), amount)
						self.assertEqual(sender.answer["offline_id"], offline_id)
					[entry] = booked
					self.assertEqual(
						frappe.db.get_value("Journal Entry", entry, "owner"), self.email_of[CASHIER]
					)
					said = {
						"reference_doctype": "Journal Entry",
						"reference_name": entry,
						"comment_type": "Info",
					}
					self.assertEqual(frappe.db.count("Comment", said), 1 if first_user == MANAGER else 0)

	def test_a_line_whose_first_sender_fails_leaves_with_the_second(self):
		for kind, amount in (("expense", 15), (OUT, 20)):
			with self.subTest(kind=kind):
				before = self._entries_of(self.session_of[CASHIER])
				_offline_id, send = self._line(kind, amount)

				def writes_then_fails(user, send=send):
					send(user)
					first.wrote.set()
					first.may_commit.wait(PATIENCE)
					raise RuntimeError("the answer never left")

				first, second = _Sender(writes_then_fails, MANAGER), _Sender(send, CASHIER)
				self._second_asks_while_the_first_has_not_finished(first, second)

				self.assertIsNone(second.error)
				self.assertEqual(
					self._entries_of(self.session_of[CASHIER]) - before, {second.answer["journal_entry"]}
				)

	def test_a_session_closed_while_a_line_waited_refuses_it(self):
		session = self.session_of[CASHIER]
		self.addCleanup(frappe.db.commit)
		self.addCleanup(frappe.db.set_value, "POS Opening Shift", session, "status", "Open")
		for kind, amount in (("expense", 15), (OUT, 20)):
			with self.subTest(kind=kind):
				before = self._entries_of(session)
				_offline_id, send = self._line(kind, amount)
				closing = _Sender(frappe.db.set_value, "POS Opening Shift", session, "status", "Closed")
				late = _Sender(send, MANAGER)
				self.assertTrue(self._second_asks_while_the_first_has_not_finished(closing, late))

				self.assertIsInstance(late.error, frappe.ValidationError)
				self.assertEqual(self._entries_of(session), before)
				frappe.db.set_value("POS Opening Shift", session, "status", "Open")
				frappe.db.commit()

	def test_a_closing_that_began_before_a_line_left_does_not_close_without_it(self):
		"""It waits for the line, and its view of the books is the one from before."""
		session = self.session_of[CASHIER]
		for kind, amount, why in (
			("expense", 15, "A payment or an expense was"),
			(OUT, 20, "A cash movement was"),
		):
			with self.subTest(kind=kind):
				_offline_id, send = self._line(kind, amount)
				with as_role(CASHIER):
					figures = json.dumps(shifts.get_closing_shift_data(session))

				def closes(user, figures=figures):
					with as_role(user):
						shifts.submit_closing_shift(figures)
					raise AssertionError("closed without the line")  # and nothing of it is kept

				first, closing = _Sender(send, MANAGER), _Sender(closes, CASHIER)
				self.assertTrue(self._second_asks_while_the_first_has_not_finished(first, closing))

				self.assertIsNone(first.error)
				self.assertIsInstance(closing.error, CashMovementsChanged)
				self.assertIn(why, str(closing.error))

	def test_two_tills_that_come_back_together_do_not_stop_each_other(self):
		"""Each looks for an id nobody has yet before either writes: a look that locks would lock the place of the other's."""
		for kind, amount in (("expense", 15), (OUT, 20)):
			with self.subTest(kind=kind):
				both_have_looked = Barrier(2, timeout=5)
				insert = frappe.model.document.Document.insert

				def together(doc, *args, both=both_have_looked, **kwargs):
					if doc.doctype in ("Offline Expense Sync", "Journal Entry"):
						try:
							both.wait()
						except BrokenBarrierError:  # the other one is past, or waits for this one
							pass
					return insert(doc, *args, **kwargs)

				senders = [_Sender(self._line(kind, amount, of)[1], of) for of in (CASHIER, MANAGER)]
				with patch.object(frappe.model.document.Document, "insert", together):
					for sender in senders:
						sender.may_commit.set()
						sender.start()
					self._finish(*senders)
				self.assertEqual([sender.error for sender in senders], [None, None])
