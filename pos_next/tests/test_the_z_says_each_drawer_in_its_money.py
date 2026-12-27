# //// Neoffice — added file (no upstream equivalent).
"""The Z of a day with two moneys says each drawer in its own (asked on 2026-12-24, on a drawing of the roll before and after).

A till that takes euros counts 65 € and its roll said 60.45: what those notes are worth, in the company's money, with no word of it. The
manager could not check her drawer against her paper. Every paper of the closing now says the euros in euros, then what they are worth;
what came in during the day, what the books took it for and at which rate, a rate changed meanwhile with its hour. The totals stay in the
company's money, and the paper of a till with one money does not change by a letter. The suite rolls everything back.
"""

import json
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch

import frappe
from babel.messages.pofile import read_po
from frappe import _
from frappe.utils import add_to_date, flt, get_datetime

import pos_next
from pos_next import closing_figures, currency_payments
from pos_next.api import eod_report, open_shifts
from pos_next.pos_next.report.neopos_register import cash_report
from pos_next.tests import test_the_notes_of_a_closed_session_are_converted as conversion_scene
from pos_next.tests.test_a_sale_is_paid_in_another_currency import TillPaidInAnotherCurrency
from pos_next.tests.test_each_drawer_opens_and_closes_in_its_currency import MODE, OFFICE
from pos_next.tests.test_till_closing_needs_the_till import MANAGER, PROFILE, TILL, _as
from pos_next.till_settings import currencies


class TestTheZSaysEachDrawerInItsMoney(TillPaidInAnotherCurrency):
	# Its helpers only: a class of tests named in this module would be played here too
	two_sessions = conversion_scene.TestTheNotesOfAClosedSessionAreConverted.two_sessions
	close_all = conversion_scene.TestTheNotesOfAClosedSessionAreConverted.close_all
	entries = conversion_scene.TestTheNotesOfAClosedSessionAreConverted.entries
	the_entry = conversion_scene.TestTheNotesOfAClosedSessionAreConverted.the_entry

	def setUp(self):
		super().setUp()
		self.accounts = self.record()
		self.in_francs = currency_payments.that_is_in(self.home)
		self.rate = f"1 {self.other} = 0.93 {self.home}"

	# ------------------------------------------------------------------------------------------------ helpers
	def a_day(self, counted=65):
		"""50 at the opening, a sale of 12.50 paid with 20 at 0.93 (18.60, the change in the company's money), then the count."""
		shift = self.open()
		self.pay(shift, self.notes())
		return self.close(shift, home=193.9, other=counted)

	def section(self, report, title):
		return next(section["rows"] for section in report["sections"] if section["title"] == title)

	def said(self, rows):
		return [(row.get("text") or row["label"], row.get("value")) for row in rows]

	def of_the_mode(self, rows, mode=MODE):
		"""The lines under the name of a mode of payment, up to the next name."""
		said = self.said(rows)
		start = said.index((mode, None)) + 1
		names = [i for i, line in enumerate(rows) if i >= start and "text" in line and line.get("bold")]
		return said[start : names[0] if names else None]

	def x_of(self, shift, counted=None):
		return _as(TILL, eod_report._the_shift_so_far, shift.name, json.dumps(counted) if counted else None)

	def layout(self):
		path = frappe.get_app_path(
			"pos_next", "pos_next", "print_format", "pos_next_eod_report", "pos_next_eod_report.json"
		)
		with open(path) as handle:
			return json.load(handle)["html"]

	def lines_of_the_format(self, doc, **given):
		"""Each « label … value » of the A4 print format, as one text; what follows a line in the page is not of it."""
		html = frappe.render_template(self.layout(), {"doc": doc, "no_letterhead": 1, **given})
		return [
			frappe.utils.strip_html(line).strip().split("\n")[0]
			for line in html.split('<div class="eod-row')[1:]
		]

	# ------------------------------------------------------------------------------------------------ the roll of one session
	def test_the_roll_says_the_drawer_in_its_money_then_what_it_is_worth(self):
		rows = self.section(eod_report.build_ticket_report(self.a_day()), _("Payments"))

		self.assertEqual(
			self.of_the_mode(rows),
			[
				(_("Opening"), f"50.00 {self.other}"),
				(_("Expected"), f"70.00 {self.other}"),
				(_("Counted"), f"65.00 {self.other}"),
				(_("Difference"), f"-5.00 {self.other} {_('SHORT')}"),
				(self.in_francs, f"60.45 {self.home}"),
			],
		)

	def test_the_company_s_drawer_keeps_its_lines(self):
		rows = self.section(eod_report.build_ticket_report(self.a_day()), _("Payments"))

		self.assertEqual(
			self.of_the_mode(rows, self.cash)[:4],
			[
				(_("Opening"), "200.00"),
				(_("Expected"), "193.90"),
				(_("Counted"), "193.90"),
				(_("Difference"), "0.00"),
			],
		)

	def test_the_roll_says_what_came_in_what_the_books_took_it_for_and_the_rate(self):
		closing = self.a_day(counted=70)
		closing.cash_withdrawal_amount, closing.cash_remaining_balance = 150, 43.9
		self.drawer(closing).withdrawn_in_currency = 60

		rows = self.section(eod_report.build_ticket_report(closing), _("Cash Withdrawal"))

		self.assertEqual(
			self.said(rows),
			[
				(_("Cash Withdrawal"), "150.00"),
				(_("Remaining Cash Balance"), "43.90"),
				(MODE, None),
				(_("Cash Withdrawal"), f"60.00 {self.other}"),
				(_("Remaining Cash Balance"), f"10.00 {self.other}"),
				(_("Taken during the day"), f"20.00 {self.other}"),
				(_("Booked for"), f"18.60 {self.home}"),
				(self.rate, None),
			],
		)
		self.assertEqual(flt(self.the_entry().total_debit, 2), 18.6)

	def test_a_day_with_nothing_taken_out_says_it_too(self):
		closing = self.a_day(counted=70)
		self.assertFalse(flt(closing.cash_withdrawal_amount))

		rows = self.said(self.section(eod_report.build_ticket_report(closing), _("Cash Withdrawal")))

		self.assertIn((_("Remaining Cash Balance"), f"70.00 {self.other}"), rows)
		self.assertIn((_("Booked for"), f"18.60 {self.home}"), rows)

	def test_the_totals_stay_in_the_company_s_money(self):
		rows = self.section(eod_report.build_ticket_report(self.a_day()), _("Final Summary"))

		self.assertEqual(
			self.said(rows),
			[(_("Total Expected"), "259.00"), (_("Total Counted"), "254.35"), (_("Short / Over"), "-4.65")],
		)

	# ------------------------------------------------------------------------------------------------ the rates
	def test_a_rate_changed_during_the_day_has_its_hour_and_one_changed_since_is_not_of_that_day(self):
		shift = self.open()
		self.pay(shift, self.notes())
		self.set_rate(currencies.FIXED, 0.95)
		self.pay(shift, self.notes(10, rate=0.95), price=9)
		closing = self.close(shift, home=193.4, other=80)
		self.set_rate(currencies.FIXED, 0.97)
		changes = frappe.get_all(
			"POS Till Currency Rate",
			filters={"parent": self.accounts.name},
			fields=["name", "rate"],
			order_by="idx asc",
		)
		at = get_datetime(closing.period_end_date)
		for change in changes:
			# Each rate has its moment, the first one before the opening: a quick machine plays the whole day within the second,
			# and that rate then came after the one that replaces it.
			moved = {
				0.93: add_to_date(at, hours=-4),
				0.95: add_to_date(at, seconds=-1),
				0.97: add_to_date(at, hours=1),
			}[flt(change.rate)]
			frappe.db.set_value("POS Till Currency Rate", change.name, "valid_from", moved)
		frappe.db.set_value("POS Opening Shift", shift.name, "period_start_date", add_to_date(at, hours=-3))

		rows = self.said(self.section(eod_report.build_ticket_report(closing), _("Cash Withdrawal")))

		hour = f"{add_to_date(at, seconds=-1):%H:%M}"
		self.assertEqual(
			rows[-4:],
			[
				(_("Taken during the day"), f"30.00 {self.other}"),
				(_("Booked for"), f"28.10 {self.home}"),
				(self.rate, None),
				(_("{0} from {1}").format(f"1 {self.other} = 0.95 {self.home}", hour), None),
			],
		)

	# ------------------------------------------------------------------------------------------------ the X
	def test_the_x_says_the_drawer_so_far_and_the_rate(self):
		shift = self.open()
		self.pay(shift, self.notes())

		report = eod_report.build_ticket_report(self.x_of(shift))

		self.assertEqual(
			self.of_the_mode(self.section(report, _("Payments"))),
			[
				(_("Opening"), f"50.00 {self.other}"),
				(_("Expected"), f"70.00 {self.other}"),
				(self.in_francs, f"65.10 {self.home}"),
				(self.rate, None),
			],
		)
		self.assertNotIn(_("Cash Withdrawal"), [section["title"] for section in report["sections"]])

	def test_a_count_typed_so_far_is_said_in_the_money_of_the_drawer(self):
		shift = self.open()
		self.pay(shift, self.notes())

		rows = self.section(eod_report.build_ticket_report(self.x_of(shift, {MODE: 71})), _("Payments"))

		said = dict(self.of_the_mode(rows))
		self.assertEqual(said[_("Counted (provisional)")], f"71.00 {self.other}")
		self.assertEqual(said[_("Difference")], f"1.00 {self.other} {_('OVER')}")
		self.assertEqual(said[self.in_francs], f"66.03 {self.home}")

	def test_the_tips_of_a_drawer_in_another_money_say_theirs(self):
		"""They are added up in the company's money: « 2.00 » among euros would read as euros."""
		closing = self.a_day()
		figures = closing_figures.figures_of([])
		figures.tips_by_mode = {MODE: 2, self.cash: 3}

		with patch("pos_next.closing_figures.get_closing_figures", return_value=figures):
			rows = self.section(eod_report.build_ticket_report(closing), _("Payments"))
		# The page takes the function from its own environment, made once: it is given with the document
		lines = self.lines_of_the_format(closing, get_closing_figures=lambda doc: figures)

		self.assertIn((_("of which tips"), f"2.00 {self.home}"), self.of_the_mode(rows))
		self.assertIn((_("of which tips"), "3.00"), self.of_the_mode(rows, self.cash))
		self.assertTrue(any(line.endswith(f"{_('of which tips')}2.00 {self.home}") for line in lines), lines)

	# ------------------------------------------------------------------------------------------------ every session on one roll
	def test_the_roll_of_every_session_says_each_drawer_and_their_sum_in_its_money(self):
		first, second, counts = self.two_sessions()
		self.assertEqual(self.close_all(*counts)["failed"], [])
		closings = [
			frappe.get_doc("POS Closing Shift", {"pos_opening_shift": shift.name})
			for shift in (first, second)
		]

		report = open_shifts.build_recap_report(closings, False, PROFILE)

		who = [frappe.db.get_value("User", closing.user, "full_name") for closing in closings]
		for name, notes, worth in zip(who, ("70.00", "30.00"), ("65.10", "27.90"), strict=True):
			lines = dict(self.of_the_mode(self.section(report, name)))
			self.assertEqual(lines[_("Expected")], f"{notes} {self.other}")
			self.assertEqual(lines[_("Counted")], f"{notes} {self.other}")
			self.assertEqual(lines[_("Difference")], f"0.00 {self.other}")
			self.assertEqual(lines[self.in_francs], f"{worth} {self.home}")
		self.assertEqual(
			self.of_the_mode(self.section(report, _("Payments"))),
			[
				(_("Expected"), f"100.00 {self.other}"),
				(_("Counted"), f"100.00 {self.other}"),
				(_("Difference"), f"0.00 {self.other}"),
				(self.in_francs, f"93.00 {self.home}"),
			],
		)
		self.assertEqual(
			self.said(self.section(report, _("Cash Withdrawal")))[-4:],
			[
				(_("Remaining Cash Balance"), f"100.00 {self.other}"),
				(_("Taken during the day"), f"30.00 {self.other}"),
				(_("Booked for"), f"27.90 {self.home}"),
				(self.rate, None),
			],
		)

	def test_the_roll_of_every_session_still_open_says_the_rate_under_the_sum(self):
		self.two_sessions()

		report = _as(MANAGER, open_shifts.get_recap_report, PROFILE)

		self.assertEqual(
			self.of_the_mode(self.section(report, _("Payments"))),
			[
				(_("Expected"), f"100.00 {self.other}"),
				(self.in_francs, f"93.00 {self.home}"),
				(self.rate, None),
			],
		)

	def test_a_sum_that_balances_is_never_minus_zero(self):
		self.assertEqual(eod_report._figure(86.05 - 86.05 - 1.4e-14), "0.00")
		self.assertEqual(eod_report._figure(-0.05), "-0.05")

	# ------------------------------------------------------------------------------------------------ the A4 sheets
	def test_the_sheet_says_what_the_notes_were_booked_for_and_the_rate(self):
		closing = self.a_day(counted=70)

		report = _as(MANAGER, open_shifts.get_recap_report, PROFILE, json.dumps([closing.name]))

		(drawer,) = report["sheet"]["drawers_in_currency"]
		received = next(step for step in drawer["steps"] if step["label"] == _("Received in cash"))
		self.assertEqual(received["amount"], 20)
		self.assertEqual(received["note"], f"{_('Booked for')} 18.60 {self.home} \u00b7 {self.rate}")
		self.assertIn(f"<small>{received['note']}</small>", open_shifts.render_report_html(report))

	def test_the_sheet_of_an_open_session_says_what_they_are_worth(self):
		shift = self.open()
		self.pay(shift, self.notes())

		sheet = _as(MANAGER, open_shifts.get_recap_report, PROFILE)["sheet"]

		(drawer,) = sheet["drawers_in_currency"]
		received = next(step for step in drawer["steps"] if step["label"] == _("Received in cash"))
		self.assertEqual(received["note"], f"{self.in_francs} 18.60 {self.home} \u00b7 {self.rate}")

	def test_the_print_format_says_what_the_roll_says(self):
		closing = self.a_day(counted=65)

		lines = self.lines_of_the_format(closing)

		for label, value in (
			(_("Opening"), f"50.00 {self.other}"),
			(_("Expected"), f"70.00 {self.other}"),
			(_("Counted"), f"65.00 {self.other}"),
			(_("Difference"), f"-5.00 {self.other} {_('SHORT')}"),
			(self.in_francs, f"60.45 {self.home}"),
			(_("Remaining Cash Balance"), f"65.00 {self.other}"),
			(_("Taken during the day"), f"20.00 {self.other}"),
			(_("Booked for"), f"18.60 {self.home}"),
			(self.rate, ""),
		):
			with self.subTest(label=label, value=value):
				self.assertTrue(any(line.endswith(f">{label}{value}") for line in lines), lines)
		# Once per drawer: the francs' figures do not stand beside the euros'
		for label in (_("Opening"), _("Expected"), _("Counted"), _("Difference")):
			with self.subTest(label=label):
				self.assertEqual(len([line for line in lines if line.startswith(f'">{label}')]), 2, lines)

	def test_the_print_format_of_the_x_says_the_rate_and_takes_nothing_out(self):
		shift = self.open()
		self.pay(shift, self.notes())

		lines = self.lines_of_the_format(self.x_of(shift))

		self.assertTrue(any(line.endswith(f">{_('Expected')}70.00 {self.other}") for line in lines), lines)
		self.assertTrue(any(line.endswith(f">{self.rate}") for line in lines), lines)
		self.assertFalse(any(_("Remaining Cash Balance") in line for line in lines), lines)

	def test_the_cash_control_of_a_closing_says_the_drawer_in_its_money_and_its_worth(self):
		html = cash_report.reconciliation_block(self.a_day(), self.home)

		for amount, worth in (("50.00", "46.50"), ("70.00", "65.10"), ("65.00", "60.45")):
			self.assertIn(f"{amount} {self.symbol}<br><small>{worth}</small>", html)
		self.assertIn(f"-5.00 {self.symbol}", html)
		# The total adds the company's money
		self.assertIn(cash_report.money(254.35), html)

	# ------------------------------------------------------------------------------------------------ a till with one money
	def test_the_paper_of_a_till_with_one_money_does_not_change(self):
		_as(OFFICE, currencies.stop_till_currency, PROFILE, self.other)
		shift = self.open_with([{"mode_of_payment": self.cash, "opening_amount": 200}])
		closing = self.close(shift, home=200)

		report = eod_report.build_ticket_report(closing)

		self.assertEqual(
			self.of_the_mode(self.section(report, _("Payments")), self.cash)[:4],
			[
				(_("Opening"), "200.00"),
				(_("Expected"), "200.00"),
				(_("Counted"), "200.00"),
				(_("Difference"), "0.00"),
			],
		)
		self.assertNotIn(_("Cash Withdrawal"), [section["title"] for section in report["sections"]])
		values = [value for section in report["sections"] for _label, value in self.said(section["rows"])]
		self.assertFalse([value for value in values if value and value.endswith(f" {self.home}")])
		self.assertFalse(
			any(_("Remaining Cash Balance") in line for line in self.lines_of_the_format(closing))
		)


class TestTheFieldsOfADrawerReadInFrench(TestCase):
	"""Beside the papers, the desk: a payment made in euros and the entry of a closing said « Received In », « Till Operation »."""

	def test_each_of_their_labels_and_descriptions_has_its_french(self):
		here = Path(pos_next.__file__).parent
		fields = [
			field
			for field in json.loads((here / "fixtures" / "custom_field.json").read_text(encoding="utf-8"))
			if field["fieldname"].startswith(("drawer_", "posa_cash_"))
		]
		self.assertGreaterEqual(len(fields), 8)
		with (here / "locale" / "fr.po").open("rb") as catalogue:
			french = {message.id: message.string for message in read_po(catalogue)}

		erpnexts_word = "Exchange Rate"  # in its own catalogue
		said = {field[part] for field in fields for part in ("label", "description") if field.get(part)}

		self.assertEqual([text for text in sorted(said - {erpnexts_word}) if not french.get(text)], [])
