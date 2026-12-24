# //// Neoffice — added file (no upstream equivalent).
"""The customer's ticket of a sale paid in another currency (asked on 2026-12-24).

It read « Cash in euros: 12.50 » for a note of 20 with 6.55 given back: nothing the customer could check. It now says what was asked in that
currency, what was handed over, what went back and in which money, and the rate. A ticket paid in the company's money is as it was.

`on_the_ticket` is the one rule: the till's print formats, the receipt printer (cloudprnt) and the A4 print (neoffice_theme) all read it. The
suite rolls everything back.
"""

import json
from pathlib import Path
from unittest.mock import patch

import frappe
from frappe import _
from frappe.tests.utils import FrappeTestCase

from pos_next import currency_payments
from pos_next.currency_payments import on_the_ticket
from pos_next.tests.test_each_drawer_opens_and_closes_in_its_currency import MODE
from pos_next.tests.test_the_change_is_given_in_the_other_currency import (
	TillThatGivesChangeInTheOtherCurrency,
)

APP = Path(__file__).resolve().parents[1]
FORMATS = {
	"the format of the site": APP / "fixtures" / "print_format.json",
	"the format of the app": APP / "pos_next" / "print_format" / "pos_next_receipt" / "pos_next_receipt.json",
}


def euros(amount, stays, back=0, rate=0.93, **changes):
	return frappe._dict(
		mode_of_payment="Cash in euros",
		amount=amount,
		drawer_currency="EUR",
		drawer_amount=stays,
		drawer_change=back,
		drawer_rate=rate,
		**changes,
	)


def francs(amount, mode="Card"):
	return frappe._dict(mode_of_payment=mode, amount=amount)


class TestWhatTheTicketSays(FrappeTestCase):
	def setUp(self):
		self.enterContext(patch.object(currency_payments, "_home", return_value="CHF"))
		lang = frappe.local.lang
		self.addCleanup(setattr, frappe.local, "lang", lang)
		frappe.local.lang = "en"

	def said(self, *payments, total=12.5, **sale):
		return on_the_ticket(frappe._dict(payments=list(payments), grand_total=total, **sale))

	def lines(self, *payments, **sale):
		return [
			row and [f"{line.label}: {line.value}" for line in row]
			for row in self.said(*payments, **sale).rows
		]

	def test_what_was_asked_the_notes_and_the_change_in_the_same_currency(self):
		self.assertEqual(
			self.lines(euros(12.5, 13.45, 6.55)),
			[["That is in euros: 13.45 EUR", "Cash in euros: 20.00 EUR", "Change given back: 6.55 EUR"]],
		)
		said = self.said(euros(12.5, 13.45, 6.55))
		self.assertEqual((said.change, said.rates), (None, ["1 EUR = 0.93 CHF"]))

	def test_what_the_notes_are_worth_when_the_change_is_in_the_company_s_money(self):
		self.assertEqual(
			self.lines(euros(18.6, 20), change_amount=6.1),
			[["Cash in euros: 20.00 EUR", "That is in francs: 18.60 CHF"]],
		)
		self.assertEqual(self.said(euros(18.6, 20), change_amount=6.1).change, "6.10 CHF")

	def test_the_exact_amount_says_no_more_than_the_notes(self):
		self.assertEqual(self.lines(euros(12.5, 13.45)), [["Cash in euros: 13.45 EUR"]])

	def test_the_other_payments_stay_as_they_were_and_a_part_says_its_worth(self):
		self.assertEqual(
			self.lines(francs(6.25), euros(6.25, 6.75, 3.25)),
			[
				None,
				["Cash in euros: 10.00 EUR", "Change given back: 3.25 EUR", "That is in francs: 6.25 CHF"],
			],
		)

	def test_each_rate_is_said_once_as_it_is_read(self):
		said = self.said(euros(5, 5.4, rate=0.9312), euros(5, 5.4, rate=0.9312), euros(2.5, 2.8, rate=0.9))
		self.assertEqual(said.rates, ["1 EUR = 0.9312 CHF", "1 EUR = 0.90 CHF"])

	def test_the_whole_sale_is_its_rounded_total(self):
		rounded = self.lines(euros(12.5, 13.45, 6.55), total=12.51, rounded_total=12.5)
		self.assertEqual(rounded[0][0], "That is in euros: 13.45 EUR")
		self.assertEqual(
			self.lines(euros(12.5, 13.45, 6.55), total=12.6)[0][-1], "That is in francs: 12.50 CHF"
		)

	def test_another_currency_is_named_by_its_code(self):
		row = euros(12.5, 15, 5)
		row.drawer_currency = "USD"
		self.assertEqual(self.lines(row)[0][0], "That is in USD: 15.00 USD")

	def test_a_sale_paid_in_the_company_s_money_is_left_as_it_is(self):
		self.assertIsNone(self.said(francs(12.5)))
		self.assertIsNone(self.said(francs(12.5), euros(0, 0)))
		self.assertIsNone(on_the_ticket(frappe._dict()))


class TestTheTicketOfARealSale(TillThatGivesChangeInTheOtherCurrency):
	def printed(self, invoice):
		"""{print format: its text}, each as the file of the app has it."""
		texts = {}
		for name, path in FORMATS.items():
			found = json.loads(path.read_text(encoding="utf-8"))
			html = (found[0] if isinstance(found, list) else found)["html"]
			texts[name] = " ".join(
				frappe.utils.strip_html(frappe.render_template(html, {"doc": invoice})).split()
			)
		return texts

	def test_the_ticket_of_a_change_given_in_that_currency(self):
		invoice = self.pay(self.open(), self.paid())
		((asked, notes, change),) = on_the_ticket(invoice).rows
		self.assertEqual(
			(asked.value, notes.value, change.value),
			(f"13.45 {self.other}", f"20.00 {self.other}", f"6.55 {self.other}"),
		)
		for name, text in self.printed(invoice).items():
			with self.subTest(name):
				self.assertIn(f"{asked.label}: 13.45 {self.other} {MODE}: 20.00 {self.other}", text)
				self.assertIn(f"{change.label}: 6.55 {self.other}", text)
				self.assertEqual(text.count(f"1 {self.other} = 0.93 {self.home}"), 1)

	def test_the_ticket_of_a_change_given_in_the_company_s_money(self):
		invoice = self.pay(self.open(), self.notes())
		for name, text in self.printed(invoice).items():
			with self.subTest(name):
				self.assertIn(f"{MODE}: 20.00 {self.other}", text)
				self.assertIn(f": 18.60 {self.home}", text)
				self.assertIn(
					f"{_('Change given back')}: 6.10 {self.home} 1 {self.other} = 0.93 {self.home}", text
				)

	# « Change » alone is « Modifier » in the French of another application: the change of every sale read so (2026-12-24)
	def test_the_change_is_never_the_word_change_alone(self):
		for name, path in FORMATS.items():
			with self.subTest(name):
				self.assertNotIn('_(\\"Change\\")', path.read_text(encoding="utf-8"))

	def test_a_sale_in_the_company_s_money_says_no_currency_and_no_rate(self):
		cash = {"mode_of_payment": self.cash, "amount": 12.5, "type": "Cash"}
		invoice = self.pay(self.open(), cash)
		for name, text in self.printed(invoice).items():
			with self.subTest(name):
				self.assertIn(cash["mode_of_payment"], text)
				self.assertNotIn(f" {self.other}", text)
				self.assertNotIn(" = ", text)
