# //// Neoffice — added file (no upstream equivalent).
"""The customer's ticket of a sale paid in another currency (asked on 2026-12-24).

It read « Cash in euros: 12.50 » for a note of 20 with 6.55 given back: nothing the customer could check. It now says what was asked in that
currency, what was handed over, what went back and in which money, and the rate.

At a till that takes another currency, every ticket says its total in it under the one in the company's money, whatever it was paid with
(asked on 2026-12-25). A till that takes none prints no other currency at all.

`on_the_ticket` is the one rule: the till's print formats, the receipt printer (cloudprnt) and the A4 print (neoffice_theme) all read it. The
suite rolls everything back.
"""

import json
from pathlib import Path
from unittest.mock import patch

import frappe
from frappe import _
from frappe.tests.utils import FrappeTestCase

from pos_next import currency_payments, total_in_currency
from pos_next.currency_payments import on_the_ticket
from pos_next.tests.test_each_drawer_opens_and_closes_in_its_currency import MODE, OFFICE
from pos_next.tests.test_the_change_is_given_in_the_other_currency import (
	TillThatGivesChangeInTheOtherCurrency,
)
from pos_next.tests.test_till_closing_needs_the_till import PROFILE, _as
from pos_next.till_settings import currencies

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
			[["Cash in euros: 20.00 EUR", "Change given back: 6.55 EUR"]],
		)
		said = self.said(euros(12.5, 13.45, 6.55))
		self.assertEqual(self.under(said), ["That is in euros: 13.45 EUR"])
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
		rounded = self.said(euros(12.5, 13.45, 6.55), total=12.51, rounded_total=12.5)
		self.assertEqual(self.under(rounded), ["That is in euros: 13.45 EUR"])
		self.assertEqual(self.under(self.said(euros(12.5, 13.45, 6.55), total=12.6)), [])
		self.assertEqual(
			self.lines(euros(12.5, 13.45, 6.55), total=12.6)[0][-1], "That is in francs: 12.50 CHF"
		)

	def test_another_currency_is_named_by_its_code(self):
		row = euros(12.5, 15, 5)
		row.drawer_currency = "USD"
		self.assertEqual(self.under(self.said(row)), ["That is in USD: 15.00 USD"])

	# ------------------------------------------------------------------------------------------------ at a till that takes it (2026-12-25)
	def at_a_till_that_takes_euros(self, amount=13.45, rate=0.93):
		said = [{"currency": "EUR", "symbol": "€", "amount": amount, "rate": rate}]
		self.enterContext(patch.object(total_in_currency, "of_the_sale", return_value=said))

	def under(self, said):
		return [f"{line.label}: {line.value}" for line in said.under_the_total]

	def test_a_sale_paid_in_francs_says_its_total_and_the_rate(self):
		self.at_a_till_that_takes_euros()
		said = self.said(francs(20, "Cash"), change_amount=7.5)
		self.assertEqual(self.under(said), ["That is in euros: 13.45 EUR"])
		self.assertEqual((said.rows, said.rates), ([None], ["1 EUR = 0.93 CHF"]))

	def test_a_sale_paid_in_euros_says_it_once(self):
		self.at_a_till_that_takes_euros()
		said = self.said(euros(12.5, 13.45, 6.55))
		self.assertEqual(self.under(said), ["That is in euros: 13.45 EUR"])
		self.assertEqual([[line.value for line in row] for row in said.rows], [["20.00 EUR", "6.55 EUR"]])
		self.assertEqual(said.rates, ["1 EUR = 0.93 CHF"])

	def test_what_stays_of_the_notes_is_the_total_they_paid(self):
		# With a tip the drawer keeps 14.00 of a note of 20: 20.00 - 6.00 is what the paper must add up to
		self.at_a_till_that_takes_euros(amount=13.95)
		self.assertEqual(self.under(self.said(euros(13, 14, 6), total=13)), ["That is in euros: 14.00 EUR"])

	def test_a_ticket_paid_in_two_ways_says_the_whole_total(self):
		self.at_a_till_that_takes_euros()
		said = self.said(francs(6.25), euros(6.25, 6.75, 3.25))
		self.assertEqual(self.under(said), ["That is in euros: 13.45 EUR"])
		self.assertEqual(said.rows[1][-1].value, "6.25 CHF")

	def test_a_refund_only_says_what_went_back(self):
		self.at_a_till_that_takes_euros(amount=-13.45)
		self.assertIsNone(self.said(francs(-12.5), total=-12.5, is_return=1))
		self.assertEqual(self.under(self.said(euros(-12.5, -13.45), total=-12.5, is_return=1)), [])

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
		said = on_the_ticket(invoice)
		(asked,), ((notes, change),) = said.under_the_total, said.rows
		self.assertEqual(
			(asked.value, notes.value, change.value),
			(f"13.45 {self.other}", f"20.00 {self.other}", f"6.55 {self.other}"),
		)
		for name, text in self.printed(invoice).items():
			with self.subTest(name):
				self.assertRegex(text, rf"12\.50 {asked.label}: 13\.45 {self.other} {_('Payments')}: ")
				self.assertIn(f"{MODE}: 20.00 {self.other} {change.label}: 6.55 {self.other}", text)
				self.assertEqual(text.count(f"13.45 {self.other}"), 1)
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

	def in_francs(self, handed=20):
		return {"mode_of_payment": self.cash, "amount": handed, "type": "Cash"}

	def test_a_sale_in_the_company_s_money_says_its_total_in_the_other_one_too(self):
		invoice = self.pay(self.open(), self.in_francs())
		label = currency_payments.that_is_in(self.other)
		for name, text in self.printed(invoice).items():
			with self.subTest(name):
				self.assertRegex(text, rf"12\.50 {label}: 13\.45 {self.other} {_('Payments')}: {self.cash}: ")
				# The payment and its change stay in the company's money, written as they were
				self.assertRegex(
					text, rf"{_('Change given back')}: \S+ 7\.50 1 {self.other} = 0\.93 {self.home}"
				)
				self.assertEqual(text.count(f" {self.other}"), 2)

	def test_a_sale_the_device_kept_with_its_total_in_euros_is_booked(self):
		"""Made with no network, it comes with what its paper said (POSSale.vue); what the site says is the site's own."""
		kept = [{"currency": self.other, "symbol": self.symbol, "amount": 99, "rate": 0.5}]
		invoice = self.pay(self.open(), self.in_francs(), in_currencies=kept)
		self.assertEqual(invoice.docstatus, 1)
		(asked,) = on_the_ticket(invoice).under_the_total
		self.assertEqual(asked.value, f"13.45 {self.other}")

	def test_at_a_till_that_takes_no_other_currency_it_says_none(self):
		_as(OFFICE, currencies.stop_till_currency, PROFILE, self.other)
		shift = self.open_with([{"mode_of_payment": self.cash, "opening_amount": 200}])
		for name, text in self.printed(self.pay(shift, self.in_francs())).items():
			with self.subTest(name):
				self.assertIn(self.cash, text)
				self.assertNotIn(f" {self.other}", text)
				self.assertNotIn(" = ", text)
