# //// Neoffice — added file (no upstream equivalent).
"""The recap of every session is one upright A4 sheet, and it is found again from any of the closings it was made with (20.12.2026).

The sheet was printed on two pages with its last column cut off, in a size of text no accounting paper has, with a note that
explained what the table already says. It is now laid out like the cash report: a company head, a row of tiles, a dense table of the
people, then the detail in two columns (a block per person, the payments of the till, the tips, the taxes, the cash taken out), made
by Chrome on one A4 sheet with a margin on every side.

The closings made in the same « close every session » share a batch, so that once the window is closed the sheet is still one click
away from the closing of any of the people: the closing form offers « Recap of all sessions (PDF) », a till manager's.
"""

import json
from unittest.mock import patch

import frappe
from frappe import _
from frappe.tests.utils import FrappeTestCase

from pos_next.api import eod_report, open_shifts
from pos_next.tests.test_the_closing_report_belongs_to_its_cashier import _open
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

TEMPLATE = "Takings to the safe"
PDF = b"%PDF-1.4 the recap"


class TestTheRecapSheetIsOneUprightSheetFoundAgainFromAClosing(FrappeTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		_user(TILL, [CASHIER_ROLE], "System User")
		_user(OTHER_TILL, [CASHIER_ROLE], "System User")
		_user(MANAGER, [MANAGER_ROLE], "System User")
		self.till = _till()
		self.cash = self.till.mode
		self.shift = _open(TILL, self.till)
		self.other_shift = _open(OTHER_TILL, self.till)
		settings = frappe.db.get_value("POS Settings", {"pos_profile": PROFILE}) or (
			frappe.get_doc({"doctype": "POS Settings", "pos_profile": PROFILE})
			.insert(ignore_permissions=True)
			.name
		)
		frappe.db.set_value("POS Settings", settings, {"enabled": 1, "closing_withdrawal_template": TEMPLATE})
		# What the template books is not proved here (cash_movement has its own tests): what the sheet says of it is.
		for name, kwargs in (
			("book", {}),
			("withdrawal_problem", {"return_value": None}),
			("template_definition", {"return_value": object()}),
			("till_cash_account", {"return_value": "Cash in the till"}),
		):
			patcher = patch(f"pos_next.cash_movement.{name}", **kwargs)
			patcher.start()
			self.addCleanup(patcher.stop)
		self.sheets = []
		chrome = patch.object(
			eod_report, "chrome_pdf", side_effect=lambda html, options: self.sheets.append(html) or PDF
		)
		chrome.start()
		self.addCleanup(chrome.stop)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		frappe.local.response.pop("filecontent", None)

	def _close_all(self, first=25, second=20, withdrawal=10):
		counted = {self.shift: {self.cash: first}, self.other_shift: {self.cash: second}}
		result = _as(MANAGER, open_shifts.close_open_shifts, PROFILE, json.dumps(counted), withdrawal)
		return [row["closing_shift"] for row in result["closed"]]

	def _names(self):
		return {frappe.db.get_value("User", user, "full_name") or user for user in (TILL, OTHER_TILL)}

	# ------------------------------------------------------------------------------------------------ the batch
	def test_the_closings_made_together_share_one_batch(self):
		closings = self._close_all()

		batches = {frappe.db.get_value("POS Closing Shift", name, "closing_batch") for name in closings}

		self.assertEqual(len(closings), 2)
		self.assertEqual(len(batches), 1)
		self.assertTrue(batches.pop())

	def test_two_closings_of_the_till_do_not_share_a_batch(self):
		first = self._close_all()
		second_shift = _open(TILL, self.till)
		counted = {second_shift: {self.cash: 20}}
		second = _as(MANAGER, open_shifts.close_open_shifts, PROFILE, json.dumps(counted))["closed"]

		batch = lambda name: frappe.db.get_value("POS Closing Shift", name, "closing_batch")  # noqa: E731
		self.assertNotEqual(batch(first[0]), batch(second[0]["closing_shift"]))

	# ------------------------------------------------------------------------------------------------ found again from a closing
	def test_the_recap_is_found_again_from_either_closing(self):
		closings = self._close_all()

		for name in closings:
			with self.subTest(closing=name):
				self.sheets.clear()
				_as(MANAGER, open_shifts.get_closing_recap_pdf, name)

				self.assertEqual(frappe.local.response.type, "pdf")
				self.assertEqual(frappe.local.response.filecontent, PDF)
				self.assertIn(_("RECAP OF ALL SESSIONS"), self.sheets[0])
				for person in self._names():
					self.assertIn(person, self.sheets[0])
				for closing in closings:
					self.assertIn(closing, self.sheets[0])

	def test_a_closing_made_alone_has_no_recap_to_find(self):
		closing = self._close_all()[0]
		frappe.db.set_value("POS Closing Shift", closing, "closing_batch", "")

		with self.assertRaises(frappe.ValidationError):
			_as(MANAGER, open_shifts.get_closing_recap_pdf, closing)
		self.assertEqual(self.sheets, [])

	def test_a_cashier_does_not_find_the_sheet_of_everyones_money(self):
		closing = self._close_all()[0]

		with self.assertRaises(frappe.PermissionError):
			_as(TILL, open_shifts.get_closing_recap_pdf, closing)
		self.assertEqual(self.sheets, [])

	def test_the_closing_of_another_till_does_not_bring_this_tills_sheet(self):
		closings = self._close_all()
		frappe.db.set_value("POS Closing Shift", closings[0], "pos_profile", "Another till")

		_as(MANAGER, open_shifts.get_closing_recap_pdf, closings[1])

		self.assertNotIn(closings[0], self.sheets[0])
		self.assertIn(closings[1], self.sheets[0])

	# ------------------------------------------------------------------------------------------------ what the sheet says
	def test_the_tiles_say_the_cash_taken_out_and_the_difference_of_the_count(self):
		closings = self._close_all(first=25, second=20, withdrawal=10)

		sheet = _as(MANAGER, open_shifts.get_recap_report, PROFILE, json.dumps(closings))["sheet"]

		tiles = {tile["label"]: tile for tile in sheet["tiles"]}
		self.assertTrue(tiles[_("Cash Withdrawal")]["value"].startswith("10.00"))
		self.assertTrue(tiles[_("Cash Withdrawal")]["note"].endswith("35.00"))
		self.assertTrue(tiles[_("Cash difference")]["value"].startswith("5.00"))
		self.assertEqual(tiles[_("Cash difference")]["note"], _("To check"))
		self.assertTrue(tiles[_("Cash difference")]["negative"])

	def test_the_roll_says_the_cash_taken_out_too(self):
		closings = self._close_all(withdrawal=10)

		report = _as(MANAGER, open_shifts.get_recap_report, PROFILE, json.dumps(closings))

		section = next(s for s in report["sections"] if s.get("kind") == "withdrawal")
		self.assertEqual(section["rows"][0], {"label": _("Cash Withdrawal"), "value": "10.00", "bold": True})

	def test_a_recap_with_no_withdrawal_has_no_withdrawal_block(self):
		closings = self._close_all(withdrawal=0)

		report = _as(MANAGER, open_shifts.get_recap_report, PROFILE, json.dumps(closings))

		self.assertNotIn("withdrawal", [section.get("kind") for section in report["sections"]])
		self.assertNotIn(_("Cash Withdrawal"), [tile["label"] for tile in report["sheet"]["tiles"]])

	def test_the_sheet_is_made_for_a_single_upright_page(self):
		closings = self._close_all()

		html = _as(MANAGER, open_shifts.get_recap_html, PROFILE, json.dumps(closings))["html"]

		self.assertIn("size: A4", html)
		self.assertIn("column-count: 2", html)
		self.assertEqual(
			(open_shifts.RECAP_PDF_OPTIONS["page-width"], open_shifts.RECAP_PDF_OPTIONS["page-height"]),
			("210mm", "297mm"),
		)
		# The tiles come first, then the table, then the detail
		self.assertLess(html.index("cr-kpi-label"), html.index('<table class="recap-table">'))
		self.assertLess(html.index('<table class="recap-table">'), html.index(_("Detail by person")))

	def test_the_sheet_leaves_out_the_status_and_the_note_the_table_already_says(self):
		closings = self._close_all()
		report = _as(MANAGER, open_shifts.get_recap_report, PROFILE, json.dumps(closings))

		html = open_shifts.render_report_html(report)

		self.assertNotIn(_("Session closed"), html)
		self.assertNotIn(f">{_('Status')}<", html)
		self.assertNotIn(report["table"]["note"], html)
		# The screen keeps both
		self.assertTrue(report["table"]["note"])
		self.assertIn(_("Status"), [column["label"] for column in report["table"]["columns"]])

	def test_the_sheet_draws_the_blocks_it_is_given_and_tags_a_short_count(self):
		report = {
			"title": "RECAP",
			"lines": ["A company", "A street"],
			"table": {
				"columns": [{"label": "Person"}, {"label": "Sales", "numeric": True}],
				"rows": [["A", "1.00"]],
				"total": ["Total", "1.00"],
				"note": "a note",
			},
			"sheet": {
				"subtitle": "A street",
				"closed": True,
				"tiles": [{"label": "Sales", "value": "1.00 CHF", "note": ""}],
				"people": [
					{
						"name": "A",
						"closing": "C-1",
						"opened": "20.12.2026",
						"modes": [{"mode": "Card", "expected": 10, "counted": 5, "difference": -5}],
					}
				],
				"payments": [{"mode": "Card", "expected": 10, "counted": 5, "difference": -5}],
			},
			"sections": [
				{"title": "Taxes", "kind": "taxes", "rows": [{"label": "VAT (8.1 %)", "value": "0.81"}]},
				{
					"title": "Cash Withdrawal",
					"kind": "withdrawal",
					"rows": [{"label": "Out", "value": "5.00", "bold": True}],
				},
			],
			"footer": ["Printed at now"],
		}

		html = open_shifts.render_report_html(report)

		for said in ("VAT (8.1 %)", "0.81", "Out", "C-1 · 20.12.2026", _("SHORT"), "Printed at now"):
			with self.subTest(said=said):
				self.assertIn(said, html)
		self.assertNotIn("a note", html)
