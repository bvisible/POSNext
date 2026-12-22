# //// Neoffice — added file (no upstream equivalent).
"""The Z of a till is one upright A4 sheet, the same for every closing, and it is found again from any of them (20.12, 22.12.2026).

The sheet was first the recap of the sessions closed together, and of them only: a session closed by itself had other papers and
never this one. It is now the paper of every closing. Its drawer is told step by step, so that the opening float is seen in what the
drawer should hold, and its tiles are always the same ones, so that two sheets can be laid side by side. The list of the tickets is
a page of its own, added when it is asked for.

The closings made in the same « close every session » share a batch: from any of them the sheet of the whole till comes back, for
whoever may read the others' closings; a cashier gets the sheet of their own session.
"""

import json
import re
from contextlib import contextmanager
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


def _name_of(user):
	return frappe.db.get_value("User", user, "full_name") or user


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
				self.assertIn(_("Till closing (Z)"), self.sheets[0])
				self.assertIn(_("{0} till sessions").format(2), self.sheets[0])
				for person in self._names():
					self.assertIn(person, self.sheets[0])
				for closing in closings:
					self.assertIn(closing, self.sheets[0])

	def test_a_closing_made_alone_has_the_same_sheet(self):
		closing = self._close_all()[0]
		frappe.db.set_value("POS Closing Shift", closing, "closing_batch", "")

		_as(MANAGER, open_shifts.get_closing_recap_pdf, closing)

		self.assertEqual(frappe.local.response.filecontent, PDF)
		self.assertTrue(frappe.local.response.filename.startswith("Z-"))
		sheet = self.sheets[0]
		for said in (_("Till closing (Z)"), _("1 till session"), closing, _("Left in the drawer")):
			with self.subTest(said=said):
				self.assertIn(said, sheet)
		# One person is the till: their payments are not written twice
		self.assertNotIn(_("Whole till"), sheet)

	def test_a_cashier_gets_the_sheet_of_their_own_session_and_not_everyones_money(self):
		closings = self._close_all()
		own = next(n for n in closings if frappe.db.get_value("POS Closing Shift", n, "user") == TILL)
		other = next(n for n in closings if n != own)

		_as(TILL, open_shifts.get_closing_recap_pdf, own)

		self.assertIn(own, self.sheets[0])
		self.assertNotIn(other, self.sheets[0])
		self.sheets.clear()
		with self.assertRaises(frappe.PermissionError):
			_as(TILL, open_shifts.get_closing_recap_pdf, other)
		self.assertEqual(self.sheets, [])

	def test_a_draft_closing_has_no_sheet(self):
		closing = self._close_all()[0]
		frappe.db.set_value("POS Closing Shift", closing, "docstatus", 2)

		with self.assertRaises(frappe.PermissionError):
			_as(MANAGER, open_shifts.get_closing_recap_pdf, closing)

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

	def test_the_tiles_are_the_same_ones_whatever_there_is_to_say(self):
		closings = self._close_all(withdrawal=0)

		report = _as(MANAGER, open_shifts.get_recap_report, PROFILE, json.dumps(closings))

		self.assertEqual(
			[tile["label"] for tile in report["sheet"]["tiles"]],
			[
				_("Sales"),
				_("Tickets"),
				_("Tips", context="Closing"),
				_("Cash Withdrawal"),
				_("Cash difference"),
			],
		)
		# The roll keeps no block for a withdrawal nobody made
		self.assertNotIn("withdrawal", [section.get("kind") for section in report["sections"]])

	def test_the_drawer_is_told_step_by_step_from_its_float_to_what_is_left(self):
		closings = self._close_all(first=25, second=20, withdrawal=10)
		docs = [frappe.get_doc("POS Closing Shift", name) for name in closings]
		# What went in and out of the drawer during a session is in its expected cash: 40 of float + 9 - 4
		docs[0].append("cash_movements", {"direction": "In", "amount": 9})
		docs[0].append("cash_movements", {"direction": "Out", "amount": 4})
		docs[0].payment_reconciliation[0].expected_amount += 5

		steps = [
			(step.get("sign", ""), step["label"], round(step["amount"], 2))
			for step in open_shifts._drawer_of(docs, False)
		]

		self.assertEqual(
			steps,
			[
				("", _("Float at the opening"), 40.0),
				("+", _("Received in cash"), 0.0),
				("+", _("Cash put in during the session"), 9.0),
				("\u2212", _("Cash taken out during the session"), 4.0),
				("=", _("Expected in the drawer"), 45.0),
				("", _("Counted in the drawer"), 45.0),
				("", _("Difference"), 0.0),
				("\u2212", _("Taken out of the drawer"), 10.0),
				("=", _("Left in the drawer"), 35.0),
			],
		)

	def test_the_drawer_of_open_sessions_stops_at_what_is_expected(self):
		report = _as(MANAGER, open_shifts.get_recap_report, PROFILE)

		self.assertEqual(
			[step["label"] for step in report["sheet"]["drawer"]],
			[_("Float at the opening"), _("Received in cash"), _("Expected in the drawer")],
		)
		html = open_shifts.render_report_html(report)
		self.assertIn(_("Till so far (X): nothing is closed"), html)
		self.assertNotIn(_("Counted in the drawer"), html)

	def test_the_sheet_says_where_the_tips_of_each_person_are(self):
		"""In the drawer, or gone to the bank with the card and Twint (22.12.2026)."""
		tips = [
			frappe._dict(sales_invoice="_PNXT tip a", amount=2, payment_method=self.cash, server=TILL),
			frappe._dict(sales_invoice="_PNXT tip b", amount=5, payment_method="_PNXT a card", server=TILL),
		]
		closings = self._close_all()
		# Each of the two closings holds these two tips
		with patch("pos_next.closing_figures._tip_records", return_value=tips):
			report = _as(MANAGER, open_shifts.get_recap_report, PROFILE, json.dumps(closings))
		sheet = report["sheet"]

		self.assertEqual(sheet["tips"], [{"person": _name_of(TILL), "cash": 4, "other": 10, "paid": 0}])
		tile = next(tile for tile in sheet["tiles"] if tile["label"] == _("Tips", context="Closing"))
		self.assertEqual(tile["note"], f"{_('in cash')} 4.00")
		received = next(step for step in sheet["drawer"] if step["label"] == _("Received in cash"))
		self.assertEqual(received["note"], f"{_('of which tips')} 4.00")

		html = open_shifts.render_report_html(report)
		block = html[html.index(f"<h2>{_('Tips to hand out')}</h2>") :].split("</section>")[0]
		for said in (_("In cash"), _("Card/Twint"), "4.00", "10.00", "14.00"):
			self.assertIn(said, block)
		# Said once on the sheet: its table of people keeps one column for the tips
		self.assertNotIn(_("Tips in cash"), html)
		# The roll has no room for columns: the parts go under the name
		roll = next(section for section in report["sections"] if section.get("kind") == "tips")["rows"]
		self.assertEqual(
			[(row["label"], row["value"]) for row in roll[:3]],
			[(_name_of(TILL), "14.00"), (_("in cash"), "4.00"), (_("by card/Twint"), "10.00")],
		)

	def test_a_sheet_with_no_tip_has_no_block_nor_a_word_of_them(self):
		report = _as(MANAGER, open_shifts.get_recap_report, PROFILE, json.dumps(self._close_all()))

		self.assertEqual(report["sheet"]["tips"], [])
		self.assertEqual({step.get("note", "") for step in report["sheet"]["drawer"]}, {""})
		html = open_shifts.render_report_html(report)
		self.assertNotIn(_("Tips to hand out"), html)
		self.assertNotIn(_("of which tips"), html)

	# ------------------------------------------------------------------------------------------------ an X printed during the count
	def _x(self, counted):
		return _as(MANAGER, open_shifts.get_recap_report, PROFILE, None, 0, counted)

	def _said(self, report, title):
		"""What a section of the roll says, as (label or text, value)."""
		section = next(section for section in report["sections"] if section["title"] == title)
		return [(row.get("label") or row.get("text"), row.get("value")) for row in section["rows"]]

	def test_an_x_says_the_amounts_typed_so_far_as_provisional_and_a_dash_for_the_others(self):
		report = self._x(json.dumps({self.shift: {self.cash: 18}}))
		sheet, html = report["sheet"], open_shifts.render_report_html(report)
		own = _name_of(TILL)
		count = {
			person["name"]: (person["modes"][0]["counted"], person["modes"][0]["difference"])
			for person in sheet["people"]
		}

		self.assertEqual(count, {own: (18.0, -2.0), _name_of(OTHER_TILL): (None, None)})
		self.assertIn(_("Till so far (X): nothing is closed"), html)
		self.assertIn(_("Provisional count: {0} of {1}").format(1, 2), html)
		self.assertIn(f"<th>{_('Counted (provisional)')}</th>", html)
		self.assertIn("<td>\u2013</td><td>\u2013</td>", html)
		# The till is not added up while a drawer is missing: 18.00 of 40.00 would read as 22.00 gone
		self.assertEqual(
			[(line["counted"], line["difference"]) for line in sheet["payments"]], [(None, None)]
		)
		self.assertEqual(sheet["drawer"][-1]["label"], _("Expected in the drawer"))
		self.assertEqual(self._said(report, _("Final Summary")), [(_("Total Expected"), "40.00")])
		self.assertIn((_("Counted (provisional)"), "18.00"), self._said(report, own))
		self.assertNotIn(_("Counted (provisional)"), dict(self._said(report, _name_of(OTHER_TILL))))
		self.assertNotIn(_("Counted (provisional)"), dict(self._said(report, _("Payments"))))

	def test_an_x_adds_the_count_up_once_every_drawer_has_its_amount(self):
		report = self._x({self.shift: {self.cash: "18.00"}, self.other_shift: {self.cash: 20}})
		sheet = report["sheet"]

		self.assertEqual(
			[(line["counted"], line["difference"]) for line in sheet["payments"]], [(38.0, -2.0)]
		)
		self.assertEqual(
			[(step["label"], step["amount"]) for step in sheet["drawer"]][-2:],
			[(_("Counted (provisional)"), 38.0), (_("Difference"), -2.0)],
		)
		self.assertEqual(
			self._said(report, _("Final Summary")),
			[
				(_("Total Expected"), "40.00"),
				(_("Counted (provisional)"), "38.00"),
				(_("Short / Over"), "-2.00"),
			],
		)
		# The tile keeps what the drawer should hold
		self.assertTrue(sheet["tiles"][-1]["value"].startswith("40.00"))

	def test_a_session_that_expects_nothing_does_not_hold_the_total_back(self):
		frappe.db.set_value("POS Opening Shift Detail", {"parent": self.other_shift}, "amount", 0)

		report = self._x({self.shift: {self.cash: 18}})

		self.assertEqual(
			self._said(report, _("Final Summary"))[1:],
			[(_("Counted (provisional)"), "18.00"), (_("Short / Over"), "-2.00")],
		)
		self.assertEqual(report["sheet"]["drawer"][-2]["amount"], 18.0)

	def test_an_x_with_nothing_typed_says_no_count(self):
		for counted in (None, "", "{}", {self.shift: {self.cash: ""}}, {"another shift": {self.cash: 5}}):
			with self.subTest(counted=counted):
				report = self._x(counted)
				html = open_shifts.render_report_html(report)
				self.assertNotIn(_("Counted (provisional)"), html + json.dumps(report["sections"]))
				self.assertNotIn(f"<th>{_('Difference')}</th>", html)

	def test_printing_an_x_during_the_count_saves_nothing(self):
		self._x({self.shift: {self.cash: 18}, self.other_shift: {self.cash: 20}})

		for shift in (self.shift, self.other_shift):
			self.assertEqual(frappe.db.get_value("POS Opening Shift", shift, "status"), "Open")
			self.assertFalse(frappe.db.exists("POS Closing Shift", {"pos_opening_shift": shift}))

	def test_a_closing_never_takes_an_amount_from_the_window(self):
		closings = self._close_all(first=25, second=20)

		with_it, without = (
			_as(MANAGER, open_shifts.get_recap_report, PROFILE, json.dumps(closings), 0, counted)["sheet"]
			for counted in ({self.shift: {self.cash: 1}}, None)
		)

		self.assertEqual(with_it["people"], without["people"])
		self.assertEqual(with_it["payments"][0]["counted"], 45.0)

	def test_the_sheet_is_made_for_a_single_upright_page(self):
		closings = self._close_all()

		html = _as(MANAGER, open_shifts.get_recap_html, PROFILE, json.dumps(closings))["html"]

		self.assertIn("size: A4", html)
		self.assertEqual(
			(open_shifts.RECAP_PDF_OPTIONS["page-width"], open_shifts.RECAP_PDF_OPTIONS["page-height"]),
			("210mm", "297mm"),
		)
		# The tiles come first, then the people, then the drawer beside the payments
		order = [
			html.index(part)
			for part in ('<div class="tiles">', 'class="people"', _("Cash drawer"), _("Payments"))
		]
		self.assertEqual(order, sorted(order))

	# ------------------------------------------------------------------------------------------------ with the tickets
	def _with_entries(self, *entries):
		"""The register's entries of the first closing asked (the register has its own tests); the next ones hold nothing."""
		register = "pos_next.pos_next.report.neopos_register.neopos_register"
		patcher = patch(f"{register}.get_entries", side_effect=[list(entries), [], [], []])
		patcher.start()
		self.addCleanup(patcher.stop)

	def test_the_tickets_are_a_page_of_their_own_when_they_are_asked_for(self):
		closings = self._close_all()
		self._with_entries(
			{"sales_invoice": "SINV-2", "posting_date": "2026-12-21", "owner": TILL, "mode_of_payment": "Card",
				"grand_total": 1234.5, "transaction_type": _("POS Sale")},
			{"sales_invoice": "SINV-1", "posting_date": "2026-12-21", "owner": TILL, "mode_of_payment": "Cash",
				"grand_total": 12, "transaction_type": _("POS Sale")},
			{"sales_invoice": "JE-1", "posting_date": "2026-12-21", "owner": TILL, "mode_of_payment": "Cash",
				"grand_total": -50, "customer": "Change for the baker", "transaction_type": _("Cash Out")},
		)  # fmt: skip

		_as(MANAGER, open_shifts.get_closing_recap_pdf, closings[0], 1)

		sheet = self.sheets[0]
		self.assertIn(f"{_('Tickets')} (2)", sheet)
		self.assertLess(sheet.index("SINV-1"), sheet.index("SINV-2"))
		# What is no sale is listed apart: the total of the tickets stays the one of the sales
		self.assertIn(f"{_('Other movements')} (1)", sheet)
		self.assertIn("Change for the baker", sheet)
		self.assertIn(open_shifts.money(1246.5), sheet)

	def test_the_sheet_alone_reads_no_ticket(self):
		closings = self._close_all()
		self._with_entries({"sales_invoice": "SINV-1", "transaction_type": _("POS Sale")})

		_as(MANAGER, open_shifts.get_closing_recap_pdf, closings[0])

		self.assertNotIn("SINV-1", self.sheets[0])
		self.assertNotIn('class="tickets"', self.sheets[0])

	def test_the_roll_lists_the_tickets_too_when_they_are_asked_for(self):
		closings = self._close_all()
		entry = {
			"sales_invoice": "SINV-1",
			"mode_of_payment": "Card",
			"grand_total": 12,
			"transaction_type": _("POS Sale"),
		}
		self._with_entries(entry)

		_till, roll = _as(MANAGER, open_shifts.roll_of_the_z, closings[0], 1)

		section = next(s for s in roll["sections"] if s.get("kind") == "tickets")
		self.assertEqual(section["rows"], [{"label": "SINV-1 \u00b7 Card", "value": "12.00"}])
		self.assertNotIn("sheet", roll)

	def test_the_roll_of_a_session_closed_alone_is_its_end_of_day_ticket(self):
		closing = self._close_all()[0]
		together, _roll = _as(MANAGER, open_shifts.roll_of_the_z, closing)
		self.assertEqual((together, _roll["title"]), (PROFILE, _("RECAP OF ALL SESSIONS")))

		frappe.db.set_value("POS Closing Shift", closing, "closing_batch", "")
		_till, alone = _as(MANAGER, open_shifts.roll_of_the_z, closing)
		self.assertEqual(alone["title"], _("END-OF-DAY REPORT"))

	# ------------------------------------------------------------------------------------------------ kept and mailed
	def test_the_z_is_the_paper_mailed_and_kept_on_the_closing(self):
		closings = self._close_all()
		made = []
		with patch(
			"frappe.core.doctype.communication.email._make", side_effect=lambda **kwargs: made.append(kwargs)
		):
			_as(MANAGER, eod_report.send_eod_email, closings[0], "boss@example.com")
		self.assertEqual(made[0]["attachments"][0]["fcontent"], PDF)
		self.assertTrue(made[0]["attachments"][0]["fname"].startswith("Z-"))
		for closing in closings:
			self.assertIn(closing, self.sheets[0])

		self.sheets.clear()
		eod_report.attach_pdf(closings[1])
		# What is kept on a closing is that session's own
		self.assertIn(closings[1], self.sheets[0])
		self.assertNotIn(closings[0], self.sheets[0])

	def test_the_papers_kept_on_the_closings_are_made_one_at_a_time(self):
		"""Closing five sessions asked the shared Chrome for five sheets together: the last one waited too long and was never attached."""
		closings = self._close_all()
		steps = []

		@contextmanager
		def lock(name, **_kwargs):
			steps.append(("taken", name, len(self.sheets)))
			yield
			steps.append(("given back", name, len(self.sheets)))

		self.sheets.clear()
		with patch.object(eod_report, "filelock", lock):
			for closing in closings:
				eod_report.attach_pdf(closing)

		self.assertEqual([step[0] for step in steps], ["taken", "given back"] * len(closings))
		self.assertEqual([step[2] for step in steps[:2]], [0, 1])
		self.assertEqual(len({step[1] for step in steps}), 1)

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

	def _report_of(self, people):
		"""A report as the sheet reads it, for `people` people with two payment methods each."""
		modes = [
			{"mode": "Card", "expected": 10, "counted": 5, "difference": -5},
			{"mode": "Cash", "expected": 1000, "counted": 1000, "difference": 0},
		]
		return {
			"title": "RECAP",
			"lines": ["A company", "A street"],
			"table": {
				"columns": [{"label": "Person"}, {"label": "Sales", "numeric": True}],
				"rows": [["A", "1.00"]],
				"total": ["Total", "1.00"],
				"note": "a note",
			},
			"sheet": {
				"title": "Z",
				"subtitle": "A street",
				"closed": True,
				"tips": [],
				"provisional": False,
				"tiles": [{"label": "Sales", "value": "1.00 CHF", "note": ""}],
				"drawer": [
					{"label": "Float", "amount": 500},
					{"label": "Gap", "amount": -5, "kind": "difference"},
				],
				"people": [
					{"name": f"P{index} <b>", "closing": f"C-{index}", "opened": "20.12.2026", "modes": modes}
					for index in range(people)
				],
				"payments": modes,
				"counts": True,
			},
			"sections": [
				{"title": "Taxes", "kind": "taxes", "rows": [{"label": "VAT (8.1 %)", "value": "0.81"}]},
			],
			"footer": ["Printed at now"],
		}

	def test_the_sheet_draws_what_it_is_given_and_marks_a_short_count(self):
		html = open_shifts.render_report_html(self._report_of(1))

		for said in ("VAT (8.1 %)", "0.81", "C-0", "500.00", "Printed at now", open_shifts.money(1000)):
			with self.subTest(said=said):
				self.assertIn(said, html)
		self.assertIn(f'<span class="bad">{open_shifts.money(-5)}</span>', html)
		self.assertNotIn("a note", html)
		# What a person typed is text, never markup
		self.assertNotIn("P0 <b>", html)

	def _evening_of(self, waiters, modes=3, tips=True):
		"""Waiters who sold by so many methods and have tips, closed with the main till, whose own session is empty."""
		report = self._report_of(waiters)
		sheet = report["sheet"]
		line = {"mode": "Card", "expected": 10, "counted": 10, "difference": 0}
		sheet["payments"] = [dict(line) for _index in range(modes)]
		for person in sheet["people"]:
			person["modes"] = sheet["payments"]
		sheet["people"].append(
			{"name": "Main till", "closing": "C-MAIN", "opened": "20.12.2026", "modes": []}
		)
		# Float, received, expected, counted, gap, tips, after the tips, taken out, left
		sheet["drawer"] = [{"label": f"Step {step}", "amount": 1} for step in range(9)]
		if tips:
			sheet["tips"] = [
				{"person": person["name"], "cash": 12.5, "other": 22, "paid": 12.5}
				for person in sheet["people"][:waiters]
			]
		report["table"]["rows"] = [[person["name"], "1.00"] for person in sheet["people"]]
		return report

	def _size(self, report):
		return re.search(r'<body class="([^"]*)">', open_shifts.render_report_html(report)).group(1)

	def test_a_long_evening_is_set_smaller_to_stay_one_page(self):
		"""Each size was measured in Chrome over 192 sheets on 22.12.2026: four waiters with their tips ran onto a second page, the footer alone."""
		self.assertEqual(self._size(self._report_of(1)), "")
		self.assertEqual(self._size(self._evening_of(4, tips=False)), "many")
		self.assertEqual(self._size(self._evening_of(4)), "many snug")
		self.assertEqual(self._size(self._evening_of(6)), "many tight")
		# Two pages whatever is done: the text goes back to a size that is easy to read
		self.assertEqual(self._size(self._evening_of(12)), "many")
		self.assertIn(_("Whole till"), open_shifts.render_report_html(self._evening_of(4)))

	def test_a_session_with_nothing_in_it_is_in_the_table_and_takes_no_room_among_the_payments(self):
		html = open_shifts.render_report_html(self._evening_of(2))

		self.assertEqual(html.count("Main till"), 1)
		self.assertNotIn("C-MAIN", html)
		self.assertNotIn(_("No sale"), html)
		# Closed alone, it is what the sheet is about
		alone = self._report_of(1)
		alone["sheet"]["people"][0]["modes"] = []
		self.assertIn(_("No sale"), open_shifts.render_report_html(alone))

	def test_what_was_paid_online_is_said_under_the_payments(self):
		"""The guests of a QR order pay by themselves: in the sales of the till, never in its count."""
		for people in (1, 3):
			with self.subTest(people=people):
				report = self._report_of(people)
				self.assertNotIn(_("Paid online, not counted"), open_shifts.render_report_html(report))
				report["sheet"]["paid_online"] = 37.8
				html = open_shifts.render_report_html(report)
				self.assertEqual(html.count(_("Paid online, not counted")), 1)
				self.assertIn("37.80", html)

		closings = self._close_all()
		online = {"label": "Paid online, not counted", "amount": 12.5}
		with patch("pos_next.paid_online.get_paid_online", side_effect=[online, None]):
			report = _as(MANAGER, open_shifts.get_recap_report, PROFILE, json.dumps(closings))
		self.assertEqual(report["sheet"]["paid_online"], 12.5)
