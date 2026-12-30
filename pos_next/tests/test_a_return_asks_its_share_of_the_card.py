# //// Neoffice — added file (no upstream equivalent).
"""Each return of a ticket paid by card or TWINT is given back by the provider that took it, for its share (26.12.2026).

The till asked its provider once per ticket: a customer who brought one article back, then another, was told nothing, and the second
article was never refunded, the credit note saying it was. What the provider did was written in a message the till's window never shows.
Each return now asks for its own share, of the payments that still hold money, never more than they hold; a press sent twice asks once;
and the answer says what became of the money, in the till's words. The provider is the one of `payments`' tests: all the rest is real,
in the cashier's session. The suite rolls everything back.
"""

import json
from datetime import timedelta
from unittest.mock import patch

import frappe
from frappe.utils import flt, now_datetime
from payments.tests.a_gateway import CHANNEL, PROVIDER, RAW, Gateway, a_payment, installed_provider

from pos_next.api import invoices
from pos_next.tests.test_a_refund_goes_back_in_the_currency_it_was_paid_in import TillThatRefunds
from pos_next.tests.test_each_drawer_opens_and_closes_in_its_currency import MODE as OTHER_CASH
from pos_next.tests.test_till_closing_needs_the_till import PROFILE, TILL, _as

CARD = "_Test Card Of The Till"
EACH = 6.25
SOLD = 3


class TestAReturnAsksItsShareOfTheCard(TillThatRefunds):
	def setUp(self):
		super().setUp()
		self.gateway = Gateway()
		self.enterContext(self.gateway.installed())
		self._card_mode()
		self.shift = self.open_with(
			[
				{"mode_of_payment": self.cash, "opening_amount": 200},
				{"mode_of_payment": OTHER_CASH, "opening_amount": 50},
				{"mode_of_payment": CARD, "opening_amount": 0},
			]
		)

	def _card_mode(self):
		installed_provider()
		company = self.till.company
		account = frappe.db.get_value(
			"Mode of Payment Account", {"parent": self.cash, "company": company}, "default_account"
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
		profile = frappe.get_doc("POS Profile", PROFILE)
		profile.append("payments", {"mode_of_payment": CARD, "allow_in_returns": 1})
		profile.save(ignore_permissions=True)
		frappe.get_doc(
			{
				"doctype": "POS Payment Driver Mapping",
				"pos_profile": PROFILE,
				"mode_of_payment": CARD,
				"provider": PROVIDER,
				"channel": CHANNEL,
				"enabled": 1,
			}
		).insert(ignore_permissions=True)

	# ------------------------------------------------------------------------------------------------ helpers
	def by_card(self, amount, **more):
		return {"mode_of_payment": CARD, "amount": amount, "type": "Card", **more}

	def in_cash(self, amount):
		return {"mode_of_payment": self.cash, "amount": amount, "type": "Cash"}

	def sold(self, *payments, reference="card-1", **changes):
		"""Three articles of 6.25, paid as said (all by card when nothing is): what the card pays is taken by the terminal first."""
		payments = payments or (self.by_card(SOLD * EACH),)
		for row in payments:
			if row["mode_of_payment"] == CARD:
				self.intent = a_payment(None, row["amount"], reference)
		items = [{"item_code": self.item, "qty": SOLD, "rate": EACH, "price_list_rate": EACH}]
		return self.pay(self.shift, *payments, price=EACH, items=items, **changes)

	def brought_back(self, ticket, *payments, qty=1, key=None, **changes):
		"""What the till is answered when its cashier takes `qty` articles back, the money by the card unless it says so."""
		sent = self.sale(
			self.shift,
			list(payments or [self.by_card(qty * EACH)]),
			is_return=1,
			return_against=ticket.name,
			update_outstanding_for_self=0,
			items=[
				{
					"item_code": self.item,
					"qty": -qty,
					"rate": EACH,
					"price_list_rate": EACH,
					"sales_invoice_item": ticket.items[0].name,
				}
			],
			**changes,
		)
		return _as(TILL, invoices.submit_invoice, json.dumps(sent), json.dumps({"client_request_id": key}))

	def said(self, answer):
		return [(row["said"], flt(row["amount"], 2)) for row in answer.get("card_refunds") or []]

	def went_back(self, intent=None):
		return flt(
			(frappe.db.get_value("Payment Intent", intent or self.intent, "refunded_amount") or 0) / 100, 2
		)

	# ------------------------------------------------------------------------------------------------ the share of each return
	def test_three_returns_ask_three_times_their_own_share(self):
		ticket = self.sold()
		answers, went = [], []
		for _article in range(SOLD):
			answers.append(self.brought_back(ticket))
			went.append(self.went_back())
		self.assertEqual(self.gateway.gave_back(), SOLD * EACH)
		self.assertEqual(self.gateway.asked, [EACH] * SOLD)
		self.assertEqual(went, [EACH, 2 * EACH, 3 * EACH])
		self.assertEqual([self.said(answer) for answer in answers], [[("refunded", EACH)]] * SOLD)

	def test_everything_that_is_left_after_a_first_return(self):
		ticket = self.sold()
		self.brought_back(ticket)
		answer = self.brought_back(ticket, qty=2)
		self.assertEqual(self.gateway.gave_back("card-1"), SOLD * EACH)
		self.assertEqual(self.said(answer), [("refunded", 2 * EACH)])

	def test_a_ticket_paid_in_cash_and_by_card_gives_back_what_each_took(self):
		ticket = self.sold(self.in_cash(EACH), self.by_card(2 * EACH))
		in_cash = self.brought_back(ticket, self.in_cash(EACH))
		self.assertEqual((self.gateway.asked, self.said(in_cash)), ([], []))
		self.brought_back(ticket)
		answer = self.brought_back(ticket)
		self.assertEqual(self.gateway.gave_back("card-1"), 2 * EACH)
		self.assertEqual(self.said(answer), [("refunded", EACH)])

	def test_more_than_the_card_took_is_given_back_by_hand_for_the_rest(self):
		ticket = self.sold(self.in_cash(EACH), self.by_card(2 * EACH))
		answer = self.brought_back(ticket, qty=SOLD)
		self.assertEqual(self.gateway.gave_back(), 2 * EACH)
		self.assertEqual(self.said(answer), [("refunded", 2 * EACH), ("by_hand", EACH)])

	def test_two_cards_on_one_ticket_each_give_back_what_they_took(self):
		first = a_payment(None, EACH, "card-a")
		second = a_payment(None, 2 * EACH, "card-b")
		ticket = self.pay(
			self.shift,
			self.by_card(EACH),
			self.by_card(2 * EACH),
			price=EACH,
			items=[{"item_code": self.item, "qty": SOLD, "rate": EACH, "price_list_rate": EACH}],
		)
		self.brought_back(ticket, qty=SOLD)
		self.assertEqual((self.went_back(first), self.went_back(second)), (EACH, 2 * EACH))

	def test_a_gift_card_that_paid_a_part_leaves_the_card_its_own(self):
		"""The gift card is the discount of the sale: the card took 12.75 of 18.75, and gives back no more."""
		ticket = self.sold(self.by_card(12.75), discount_amount=6, apply_discount_on="Grand Total")
		self.brought_back(ticket, self.by_card(4.25))
		answer = self.brought_back(ticket, self.by_card(8.5), qty=2)
		self.assertEqual(self.gateway.gave_back(), 12.75)
		self.assertEqual(self.said(answer), [("refunded", 8.5)])

	# ------------------------------------------------------------------------------------------------ once, and said
	def test_a_press_sent_twice_asks_once_and_is_told_the_same(self):
		ticket = self.sold()
		first = self.brought_back(ticket, key="press-1")
		again = self.brought_back(ticket, key="press-1")
		self.assertEqual(again["name"], first["name"])
		self.assertEqual(self.gateway.asked, [EACH])
		self.assertEqual(self.said(first), [("refunded", EACH)])
		self.assertEqual(again.get("card_refunds"), first["card_refunds"])

	def test_a_press_that_died_after_the_provider_sent_the_money_does_not_send_it_again(self):
		"""The site undoes the whole return; the provider does not."""
		ticket = self.sold()
		self.gateway.sent["card-1"] = {(int(EACH * 100), 0): int(EACH * 100)}
		answer = self.brought_back(ticket)
		self.assertEqual((self.gateway.asked, self.gateway.gave_back(), self.went_back()), ([], EACH, EACH))
		self.assertEqual(self.said(answer), [("refunded", EACH)])

	def test_a_return_undone_once_its_card_was_asked_is_not_sent_again_by_itself(self):
		"""The till sends again what it reads as a blockage (retryOnDeadlock.js). The database undoes the return, the provider does not: other
		words are said, and the cashier looks there first (31.12.2026). In cash nothing has left the house: the blockage is said as it is."""
		blocked = frappe.QueryDeadlockError(1213, "Deadlock found when trying to get lock; try restarting transaction")
		ticket = self.sold()
		self.enterContext(patch.object(invoices, "_complete_offline_sync", side_effect=blocked))

		with self.assertRaises(frappe.ValidationError) as refused:
			self.brought_back(ticket, key="press-2")
		self.assertEqual(self.gateway.asked, [EACH])
		self.assertNotIsInstance(refused.exception, frappe.QueryDeadlockError)
		self.assertIn(PROVIDER, str(refused.exception))
		self.assertNotIn("1213", str(refused.exception))

		with self.assertRaises(frappe.QueryDeadlockError):
			self.brought_back(ticket, self.in_cash(EACH), key="press-3")

	def test_money_given_back_from_the_providers_own_page_is_looked_for_there_first(self):
		"""Said « by hand », the customer was paid twice: once on the provider's page, once out of the drawer (26.12.2026)."""
		ticket = self.sold()
		frappe.db.set_value("Payment Intent", self.intent, "status", "refunded")
		answer = self.brought_back(ticket)
		self.assertEqual(self.said(answer), [("unknown", EACH)])
		self.assertEqual((self.gateway.asked, self.gateway.gave_back()), ([], 0))

	def test_what_the_provider_refuses_is_given_back_by_hand_and_said_without_its_code(self):
		ticket = self.sold()
		self.gateway.refuses = True
		answer = self.brought_back(ticket)
		self.assertEqual(self.said(answer), [("by_hand", EACH)])
		self.assertIn(PROVIDER, answer["card_refunds"][0]["text"])
		self.assertNotIn(RAW, answer["card_refunds"][0]["text"])
		# A cashier gives money back on these words: they carry its currency, also where the site hides the symbol
		self.assertIn(f" {ticket.currency} 6.25 ", answer["card_refunds"][0]["text"])
		self.assertEqual(self.went_back(), 0)
		# The day it accepts again, the next article is asked of it as any other
		self.gateway.refuses = False
		self.assertEqual(self.said(self.brought_back(ticket)), [("refunded", EACH)])

	def test_the_network_cut_while_the_money_was_asked(self):
		"""Nobody knows whether it left: it is asked of no other payment, and the counter is told to check before giving it back."""
		ticket = self.sold()
		self.gateway.loses_the_answer = True
		answer = self.brought_back(ticket)
		self.assertEqual(self.said(answer), [("unknown", EACH)])
		self.gateway.loses_the_answer = False
		# The next article asks for its own share: the first one, found at the provider, is not taken for it
		self.assertEqual(self.said(self.brought_back(ticket)), [("refunded", EACH)])
		self.assertEqual((self.gateway.gave_back(), self.went_back()), (2 * EACH, 2 * EACH))

	def test_a_provider_that_answers_nothing_sends_nothing(self):
		ticket = self.sold()
		self.gateway.is_down = True
		self.assertEqual(self.said(self.brought_back(ticket)), [("unknown", EACH)])
		self.gateway.is_down = False
		self.assertEqual(self.said(self.brought_back(ticket, qty=2)), [("refunded", 2 * EACH)])
		self.assertEqual((self.gateway.gave_back(), self.went_back()), (2 * EACH, 2 * EACH))

	# ------------------------------------------------------------------------------------------------ the payment of this customer
	def test_the_payment_the_terminal_took_is_the_one_of_the_sale(self):
		"""Two tills take the same amount at once: the row names its payment, the latest of that amount is somebody else's."""
		ours = a_payment(None, SOLD * EACH, "card-ours")
		theirs = a_payment(None, SOLD * EACH, "card-theirs", creation=now_datetime() + timedelta(seconds=5))
		ticket = self.pay(
			self.shift,
			self.by_card(SOLD * EACH, card_payment_intent=ours),
			price=EACH,
			items=[{"item_code": self.item, "qty": SOLD, "rate": EACH, "price_list_rate": EACH}],
		)
		self.assertEqual(frappe.db.get_value("Payment Intent", ours, "reference_name"), ticket.name)
		self.assertIsNone(frappe.db.get_value("Payment Intent", theirs, "reference_name"))
		self.brought_back(ticket)
		self.assertEqual((self.went_back(ours), self.went_back(theirs)), (EACH, 0))

	def test_a_sale_whose_payment_is_not_known_never_takes_somebody_elses(self):
		ticket = self.sold()
		frappe.db.set_value(
			"Payment Intent", self.intent, {"reference_doctype": None, "reference_name": None}
		)
		frappe.db.set_value(
			"Payment Intent",
			self.intent,
			"creation",
			now_datetime() + timedelta(days=1),
			update_modified=False,
		)
		answer = self.brought_back(ticket, qty=SOLD)
		self.assertEqual(self.gateway.asked, [])
		self.assertEqual(self.said(answer), [("by_hand", SOLD * EACH)])
