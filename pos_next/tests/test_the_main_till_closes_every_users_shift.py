# //// Neoffice — added file (no upstream equivalent).
"""The main till: a till manager sees every open shift of a till at once and closes them all in one go (14.12.2026).

A restaurant has several people working on one till, each on their own device and their own shift. Someone with the right of a
till manager (the « main till ») asked to close what was rung up on all of them and to get one recap with the amount per person.
Each shift closes under its own cashier's name, from the amount counted for that person; nothing is closed until every person
who holds money has been counted; a shift that cannot be closed stays open and is said, the others close anyway. A cashier sees
and closes their own shift only.
"""

import json
import sys
import types
from unittest.mock import patch

import frappe
from frappe import _
from frappe.tests.utils import FrappeTestCase

from pos_next.api import open_shifts, shifts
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
from pos_next.tests.test_till_writes_need_the_till import _user

CLOSING_MODULE = "pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift"


class TestTheMainTillClosesEveryUsersShift(FrappeTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		_user(TILL, [CASHIER_ROLE], "System User")
		_user(OTHER_TILL, [CASHIER_ROLE], "System User")
		_user(DESK, [CASHIER_ROLE], "System User")
		_user(MANAGER, [MANAGER_ROLE], "System User")
		self.till = _till()
		self.shift = _open(TILL, self.till)
		self.other_shift = _open(OTHER_TILL, self.till)
		self.cash = self.till.mode

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()

	def _counted(self, first=20, second=20):
		return {self.shift: {self.cash: first}, self.other_shift: {self.cash: second}}

	def _close_all(self, counted=None, user=MANAGER):
		return _as(user, open_shifts.close_open_shifts, PROFILE, json.dumps(counted or self._counted()))

	def _status(self, shift):
		return frappe.db.get_value("POS Opening Shift", shift, ["status", "pos_closing_shift"], as_dict=True)

	# ------------------------------------------------------------------------------------------------ the recap
	def test_the_recap_lists_every_open_shift_person_by_person(self):
		recap = _as(MANAGER, open_shifts.get_open_shifts_recap, PROFILE)

		self.assertEqual({row["user"] for row in recap["shifts"]}, {TILL, OTHER_TILL})
		for row in recap["shifts"]:
			with self.subTest(user=row["user"]):
				self.assertEqual(
					[(p["mode_of_payment"], p["expected_amount"]) for p in row["payments"]], [(self.cash, 20)]
				)
				self.assertTrue(row["full_name"])
		self.assertEqual(recap["totals"]["sessions"], 2)
		self.assertEqual(recap["totals"]["expected_by_mode"], {self.cash: 40})

	def test_a_shift_already_closed_leaves_the_recap(self):
		_as(TILL, shifts.submit_closing_shift, json.dumps(_closing(TILL, self.shift, self.till)))

		recap = _as(MANAGER, open_shifts.get_open_shifts_recap, PROFILE)

		self.assertEqual([row["user"] for row in recap["shifts"]], [OTHER_TILL])

	def test_the_recap_counts_the_drafts_left_open_per_person(self):
		_draft(self.shift, self.till)

		recap = _as(MANAGER, open_shifts.get_open_shifts_recap, PROFILE)

		by_user = {row["user"]: row["open_drafts"] for row in recap["shifts"]}
		self.assertEqual(by_user, {TILL: 1, OTHER_TILL: 0})

	def test_a_cashier_sees_and_closes_their_own_shift_only(self):
		for user in (TILL, DESK):
			with self.subTest(user=user):
				with self.assertRaises(frappe.PermissionError):
					_as(user, open_shifts.get_open_shifts_recap, PROFILE)
				with self.assertRaises(frappe.PermissionError):
					self._close_all(user=user)
		self.assertEqual(self._status(self.shift).status, "Open")
		self.assertEqual(self._status(self.other_shift).status, "Open")

	# ------------------------------------------------------------------------------------------------ the table of one shift
	def test_one_shift_gets_the_recap_table_for_itself_with_the_opening_float(self):
		table = _as(TILL, open_shifts.get_shift_recap_table, self.shift)

		labels = [column["label"] for column in table["columns"]]
		self.assertEqual(len(table["rows"]), 1)
		row = table["rows"][0]
		self.assertEqual(row[0], frappe.db.get_value("User", TILL, "full_name") or TILL)
		self.assertEqual(row[labels.index(_("Opening float"))], "20.00")
		self.assertEqual(row[labels.index(_("Drawer total"))], "20.00")
		self.assertEqual(row[-1], _("Session open"))

	def test_a_cashier_gets_the_table_of_their_own_shift_only_and_a_manager_of_any(self):
		with self.assertRaises(frappe.PermissionError):
			_as(TILL, open_shifts.get_shift_recap_table, self.other_shift)

		table = _as(MANAGER, open_shifts.get_shift_recap_table, self.other_shift)
		self.assertEqual(len(table["rows"]), 1)

	def test_a_till_that_hides_the_expected_amounts_gives_the_table_to_a_manager_only(self):
		frappe.db.set_value(
			"POS Settings", {"pos_profile": PROFILE}, {"enabled": 1, "hide_expected_amount": 1}
		)

		with self.assertRaises(frappe.PermissionError):
			_as(TILL, open_shifts.get_shift_recap_table, self.shift)
		self.assertEqual(len(_as(MANAGER, open_shifts.get_shift_recap_table, self.shift)["rows"]), 1)

	def test_a_closed_shift_has_no_table_to_give(self):
		_as(TILL, shifts.submit_closing_shift, json.dumps(_closing(TILL, self.shift, self.till)))

		with self.assertRaises(frappe.ValidationError):
			_as(TILL, open_shifts.get_shift_recap_table, self.shift)

	def test_a_till_that_does_not_exist_is_refused(self):
		with self.assertRaises(frappe.PermissionError):
			_as(MANAGER, open_shifts.get_open_shifts_recap, "No such till")

	# ------------------------------------------------------------------------------------------------ the closing of all
	def test_it_closes_every_shift_under_its_cashiers_name(self):
		result = self._close_all(self._counted(first=25, second=20))

		self.assertEqual(result["failed"], [])
		self.assertEqual({row["user"] for row in result["closed"]}, {TILL, OTHER_TILL})
		for row in result["closed"]:
			with self.subTest(user=row["user"]):
				closing = frappe.get_doc("POS Closing Shift", row["closing_shift"])
				self.assertEqual((closing.docstatus, closing.user), (1, row["user"]))
				opening = self._status(row["opening_shift"])
				self.assertEqual((opening.status, opening.pos_closing_shift), ("Closed", closing.name))
		# Five more than expected in the first person's drawer: said on their own closing, nowhere else
		differences = {row["user"]: row["difference"] for row in result["closed"]}
		self.assertEqual(differences, {TILL: 5, OTHER_TILL: 0})

	def test_it_counts_each_person_from_what_was_counted_for_them(self):
		result = self._close_all(self._counted(first=18, second=22))

		counted = {
			row["user"]: frappe.db.get_value(
				"POS Closing Shift Detail",
				{"parent": row["closing_shift"], "mode_of_payment": self.cash},
				"closing_amount",
			)
			for row in result["closed"]
		}
		self.assertEqual(counted, {TILL: 18, OTHER_TILL: 22})

	def test_nothing_is_closed_until_every_person_is_counted(self):
		closings = frappe.db.count("POS Closing Shift", {"pos_profile": PROFILE})

		with self.assertRaises(frappe.ValidationError) as refused:
			self._close_all({self.shift: {self.cash: 20}})

		self.assertIn(
			frappe.db.get_value("User", OTHER_TILL, "full_name") or OTHER_TILL, str(refused.exception)
		)
		self.assertEqual(frappe.db.count("POS Closing Shift", {"pos_profile": PROFILE}), closings)
		self.assertEqual(self._status(self.shift).status, "Open")
		self.assertEqual(self._status(self.other_shift).status, "Open")

	def test_a_shift_that_cannot_be_closed_stays_open_and_the_others_close(self):
		from pos_next.pos_next.doctype.pos_closing_shift.pos_closing_shift import submit_closing_shift as real

		def refuses_one(closing_shift):
			closing = real(closing_shift)
			# The closing is made and submitted, then something goes wrong: what it wrote must not stay
			if json.loads(closing_shift)["pos_opening_shift"] == self.other_shift:
				frappe.throw("The cash drawer moved")
			return closing

		with patch(f"{CLOSING_MODULE}.submit_closing_shift", refuses_one):
			result = self._close_all()

		self.assertEqual([row["user"] for row in result["closed"]], [TILL])
		self.assertEqual([row["user"] for row in result["failed"]], [OTHER_TILL])
		self.assertIn("The cash drawer moved", result["failed"][0]["error"])
		self.assertEqual(self._status(self.shift).status, "Closed")
		self.assertEqual(self._status(self.other_shift).status, "Open")
		self.assertEqual(frappe.db.count("POS Closing Shift", {"pos_opening_shift": self.other_shift}), 0)

	def test_a_second_call_has_nothing_left_to_close(self):
		self._close_all()

		again = self._close_all(counted={})

		# The closing of every session also answers what it took out of the till in cash: nothing, when nothing was closed
		# nor from any drawer, and each of them is said (23.12.2026: a till has one drawer per currency)
		drawer = {"mode_of_payment": self.cash, "symbol": "", "withdrawn": 0.0, "left": 0.0}
		self.assertEqual(
			again,
			{"closed": [], "failed": [], "cash_withdrawn": 0.0, "drawers": [drawer], "tips_paid": 0.0},
		)


class TestTheMainTillRecapIsOneSheetForTheWholeTill(FrappeTestCase):
	"""One recap for the whole till (14.12.2026): the X recap while the sessions are open, the recap of the closings after them, person by
	person with the totals of the till, on the till's receipt printer or an A4 sheet. A till manager's sheet: it shows everyone's money."""

	def setUp(self):
		frappe.set_user("Administrator")
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		_user(TILL, [CASHIER_ROLE], "System User")
		_user(OTHER_TILL, [CASHIER_ROLE], "System User")
		_user(DESK, [CASHIER_ROLE], "System User")
		_user(MANAGER, [MANAGER_ROLE], "System User")
		self.till = _till()
		self.shift = _open(TILL, self.till)
		self.other_shift = _open(OTHER_TILL, self.till)
		self.cash = self.till.mode

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()

	def _close_all(self, first=25, second=20):
		counted = {self.shift: {self.cash: first}, self.other_shift: {self.cash: second}}
		return _as(MANAGER, open_shifts.close_open_shifts, PROFILE, json.dumps(counted))

	def _closings(self, result):
		return [row["closing_shift"] for row in result["closed"]]

	def _names(self):
		return {frappe.db.get_value("User", user, "full_name") or user for user in (TILL, OTHER_TILL)}

	def _words(self, report):
		return [
			row.get("label") or row.get("text") for section in report["sections"] for row in section["rows"]
		] + [section["title"] for section in report["sections"]]

	# ------------------------------------------------------------------------------------------------ the X recap
	def test_the_x_recap_says_every_open_session_and_closes_nothing(self):
		report = _as(MANAGER, open_shifts.get_recap_report, PROFILE)
		words = self._words(report)

		self.assertEqual(report["title"], _("X RECAP OF ALL SESSIONS (NOT CLOSED)"))
		for name in self._names():
			with self.subTest(name=name):
				self.assertIn(name, words)
		self.assertIn(_("Expected"), words)
		for said in ("Counted", "Difference", "Total Counted", "Short / Over"):
			with self.subTest(said=said):
				self.assertNotIn(_(said), words)
		self.assertIn(_("The sessions are still open: nothing was closed."), report["footer"])
		self.assertEqual(self._status(self.shift), "Open")
		self.assertEqual(self._status(self.other_shift), "Open")

	def test_the_x_recap_adds_up_the_whole_till(self):
		report = _as(MANAGER, open_shifts.get_recap_report, PROFILE)

		final = next(s for s in report["sections"] if s["title"] == _("Final Summary"))
		self.assertEqual(final["rows"][0], {"label": _("Total Expected"), "value": "40.00", "bold": True})
		payments = next(s for s in report["sections"] if s["title"] == _("Payments"))
		self.assertIn({"label": _("Expected"), "value": "40.00"}, payments["rows"])

	# ------------------------------------------------------------------------------------------------ the recap of the closings
	def test_the_recap_of_the_closings_says_the_count_and_the_difference_of_each_person(self):
		closings = self._closings(self._close_all(first=25, second=20))

		report = _as(MANAGER, open_shifts.get_recap_report, PROFILE, json.dumps(closings))
		words = self._words(report)

		self.assertEqual(report["title"], _("RECAP OF ALL SESSIONS"))
		for said in ("Counted", "Difference", "Total Counted", "Short / Over"):
			with self.subTest(said=said):
				self.assertIn(_(said), words)
		final = next(s for s in report["sections"] if s["title"] == _("Final Summary"))
		self.assertEqual(
			final["rows"],
			[
				{"label": _("Total Expected"), "value": "40.00"},
				{"label": _("Total Counted"), "value": "45.00"},
				{"label": _("Short / Over"), "value": "5.00", "bold": True},
			],
		)
		self.assertNotIn(_("The sessions are still open: nothing was closed."), report["footer"])

	def test_each_person_has_their_own_block(self):
		closings = self._closings(self._close_all(first=25, second=20))

		report = _as(MANAGER, open_shifts.get_recap_report, PROFILE, json.dumps(closings))

		titles = [section["title"] for section in report["sections"]]
		for name in self._names():
			with self.subTest(name=name):
				self.assertIn(name, titles)

	def test_the_closings_of_another_till_are_not_in_this_recap(self):
		closings = self._closings(self._close_all())
		frappe.db.set_value("POS Closing Shift", closings[0], "pos_profile", "Another till")

		with self.assertRaises(frappe.PermissionError):
			_as(MANAGER, open_shifts.get_recap_report, PROFILE, json.dumps(closings))

	# ------------------------------------------------------------------------------------------------ the sheet and the roll
	def test_the_a4_sheet_says_the_same_names(self):
		closings = self._closings(self._close_all())

		html = _as(MANAGER, open_shifts.get_recap_html, PROFILE, json.dumps(closings))["html"]

		self.assertIn(_("Till closing (Z)"), html)
		self.assertIn("size: A4", html)
		for name in self._names():
			with self.subTest(name=name):
				self.assertIn(name, html)

	def test_the_roll_gets_the_recap_for_the_till_it_was_worked_at(self):
		closings = self._closings(self._close_all())
		queued = []
		module = types.ModuleType("cloudprnt.report_ticket")
		module.print_report = lambda *args, **kwargs: queued.append((args, kwargs)) or {"success": True}
		with patch.dict(
			sys.modules, {"cloudprnt": types.ModuleType("cloudprnt"), "cloudprnt.report_ticket": module}
		):
			_as(MANAGER, open_shifts.print_recap_on_till_printer, PROFILE, json.dumps(closings))
			_as(MANAGER, open_shifts.print_recap_on_till_printer, PROFILE)

		(closed_args, _closed_kwargs), (x_args, _x_kwargs) = queued
		self.assertEqual(closed_args[0]["title"], _("RECAP OF ALL SESSIONS"))
		self.assertEqual(closed_args[1], PROFILE)
		self.assertEqual(x_args[0]["title"], _("X RECAP OF ALL SESSIONS (NOT CLOSED)"))
		self.assertEqual(x_args[1], PROFILE)

	def test_a_cashier_does_not_get_the_sheet_of_everyone_s_money(self):
		for user in (TILL, DESK):
			with self.subTest(user=user):
				with self.assertRaises(frappe.PermissionError):
					_as(user, open_shifts.get_recap_report, PROFILE)
				with self.assertRaises(frappe.PermissionError):
					_as(user, open_shifts.get_recap_html, PROFILE)
				with self.assertRaises(frappe.PermissionError):
					_as(user, open_shifts.print_recap_on_till_printer, PROFILE)

	def _status(self, shift):
		return frappe.db.get_value("POS Opening Shift", shift, "status")

	# ------------------------------------------------------------------------------------------------ the recap as a table
	def test_the_x_recap_is_a_table_with_a_row_per_person_and_a_total(self):
		table = _as(MANAGER, open_shifts.get_recap_report, PROFILE)["table"]

		labels = [column["label"] for column in table["columns"]]
		self.assertEqual(labels[:4], [_("Person"), _("Tickets"), _("Sales"), _("Average", context="Closing")])
		# The opening float is a column of its own (20.12.2026): what each drawer was opened with, before what the day brought
		self.assertEqual(
			labels[-4:], [_("Tips", context="Closing"), _("Opening float"), _("Drawer total"), _("Status")]
		)
		self.assertNotIn(_("Difference"), labels)
		self.assertEqual({row[0] for row in table["rows"]}, self._names())
		for row in table["rows"]:
			self.assertEqual(len(row), len(labels))
			self.assertEqual(row[-1], _("Session open"))
		# Each drawer holds the 20 it opened with; nothing was sold, so nothing came in by the mode
		drawer = labels.index(_("Drawer total"))
		self.assertEqual([row[drawer] for row in table["rows"]], ["20.00", "20.00"])
		self.assertEqual(table["total"][0], _("Total"))
		self.assertEqual(table["total"][drawer], "40.00")
		opening_float = labels.index(_("Opening float"))
		# The screen finds the column by its key, not by its translated label
		self.assertEqual(table["columns"][opening_float]["key"], "opening_float")
		self.assertEqual([row[opening_float] for row in table["rows"]], ["20.00", "20.00"])
		self.assertEqual(table["total"][opening_float], "40.00")
		cash = labels.index(self.cash)
		self.assertEqual(table["total"][cash], "0.00")

	def test_the_recap_tells_the_tips_in_the_drawer_from_those_gone_to_the_bank(self):
		"""Asked on 22.12.2026. A till with no tip keeps its one column (the test above)."""
		tips = [
			frappe._dict(sales_invoice="_PNXT tip a", amount=2, payment_method=self.cash, server=TILL),
			frappe._dict(sales_invoice="_PNXT tip b", amount=5, payment_method="_PNXT a card", server=TILL),
		]
		# Each of the two sessions holds these two tips
		with patch("pos_next.closing_figures._tip_records", return_value=tips):
			recap = _as(MANAGER, open_shifts.get_open_shifts_recap, PROFILE)

		table = recap["table"]
		at = {column["key"]: index for index, column in enumerate(table["columns"]) if column.get("key")}
		for row in table["rows"]:
			self.assertEqual(len(row), len(table["columns"]))
			self.assertEqual(
				[row[at[key]] for key in ("tips", "tips_cash", "tips_other")], ["7.00", "2.00", "5.00"]
			)
		self.assertEqual(
			[table["total"][at[key]] for key in ("tips", "tips_cash", "tips_other")],
			["14.00", "4.00", "10.00"],
		)
		self.assertEqual((recap["totals"]["tips_total"], recap["totals"]["tips_in_cash"]), (14, 4))
		for shift in recap["shifts"]:
			by_mode = {row["mode_of_payment"]: row["tips_amount"] for row in shift["payments"]}
			self.assertEqual(by_mode[self.cash], 2)

	def test_the_recap_of_the_closings_says_each_persons_difference(self):
		closings = self._closings(self._close_all(first=25, second=20))

		table = _as(MANAGER, open_shifts.get_recap_report, PROFILE, json.dumps(closings))["table"]

		labels = [column["label"] for column in table["columns"]]
		difference = labels.index(_("Difference"))
		by_name = {row[0]: row for row in table["rows"]}
		self.assertEqual(
			sorted(row[difference] for row in by_name.values()),
			["0.00", "5.00"],
		)
		self.assertEqual(table["total"][difference], "5.00")
		self.assertTrue(all(row[-1] == _("Session closed") for row in table["rows"]))

	def test_the_a4_sheet_draws_the_table_before_the_detail(self):
		html = _as(MANAGER, open_shifts.get_recap_html, PROFILE)["html"]

		self.assertIn('<table class="people"', html)
		self.assertLess(html.index('<table class="people"'), html.index(f"<h2>{_('Cash drawer')}</h2>"))
		self.assertIn(_("Drawer total"), html)

	def test_the_screen_gets_the_same_table_as_the_sheet(self):
		on_screen = _as(MANAGER, open_shifts.get_open_shifts_recap, PROFILE)["table"]
		on_the_sheet = _as(MANAGER, open_shifts.get_recap_report, PROFILE)["table"]

		self.assertEqual(on_screen["columns"], on_the_sheet["columns"])
		self.assertEqual(sorted(on_screen["rows"]), sorted(on_the_sheet["rows"]))
		self.assertEqual(on_screen["total"], on_the_sheet["total"])
