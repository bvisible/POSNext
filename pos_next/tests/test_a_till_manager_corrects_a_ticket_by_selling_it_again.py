# //// Neoffice — added file (no upstream equivalent).
"""A till manager corrects the payment mode of a ticket by cancelling it and selling it again (14.12.2026).

A card terminal that is not wired to the till takes its amount from the person, who then chose the wrong mode in the till. The ticket is
found in the list of the tickets of the session; the correction is the accounting one: the sale is cancelled and sold again, identical, in
the same session at the same time, with the right modes, and both tickets keep who did it and why. It is for a till manager only, for a
session still open, and never for what a payment provider took (a return refunds the customer through the provider, and the sale is made
again), nor for a ticket that used a coupon, a gift card, loyalty points, a tip already handed out, or a table another order sits at.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt, nowdate

from pos_next.api import shift_tickets, shifts, ticket_correction
from pos_next.tests.test_the_closing_report_belongs_to_its_cashier import _open
from pos_next.tests.test_the_tickets_of_a_session_are_listed_for_searching import _card_mode, _sold, _tip
from pos_next.tests.test_till_closing_needs_the_till import (
	CASHIER_ROLE,
	MANAGER,
	MANAGER_ROLE,
	OTHER_TILL,
	PROFILE,
	TILL,
	_as,
	_closing,
	_till,
)
from pos_next.tests.test_till_writes_need_the_till import _user


class TestATillManagerCorrectsATicketBySellingItAgain(FrappeTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		_user(TILL, [CASHIER_ROLE], "System User")
		_user(OTHER_TILL, [CASHIER_ROLE], "System User")
		# A till manager holds the manager's bundle on top of the cashier's (frappe.tests.roles « till_manager »): the cancel reads the customer
		_user(MANAGER, [MANAGER_ROLE, CASHIER_ROLE, "Retail"], "System User")
		self.till = _till()
		self.cash = self.till.mode
		self.card = _card_mode(self.till.company)
		# The till takes both modes
		profile = frappe.get_doc("POS Profile", PROFILE)
		profile.append("payments", {"mode_of_payment": self.card})
		profile.save(ignore_permissions=True)
		self.shift = _open(TILL, self.till)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()

	def _correct(self, name, rows, reason="Chosen by mistake on the card terminal", user=MANAGER):
		return _as(user, ticket_correction.correct_ticket, name, json.dumps(rows), reason)

	def _sessions_tickets(self):
		return frappe.db.count("Sales Invoice", {"posa_pos_opening_shift": self.shift})

	def _assert_untouched(self, name, before):
		"""The ticket is as it was: submitted, nothing sold again, nothing cancelled."""
		self.assertEqual(frappe.db.get_value("Sales Invoice", name, "docstatus"), 1)
		self.assertEqual(self._sessions_tickets(), before)

	def _expected(self, user=TILL):
		"""What the closing of the session expects, by mode of payment."""
		rows = _as(user, shifts.get_closing_shift_data, self.shift)["payment_reconciliation"]
		return {row["mode_of_payment"]: flt(row["expected_amount"]) for row in rows}

	# ------------------------------------------------------------------------------------------------ what the correction does
	def test_a_till_manager_cancels_a_ticket_and_sells_it_again_with_the_right_mode(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30}, at="12:05:00")

		done = self._correct(sold.name, [{"mode_of_payment": self.card, "amount": 30}])

		old = frappe.get_doc("Sales Invoice", sold.name)
		new = frappe.get_doc("Sales Invoice", done["corrected"])
		self.assertEqual(done["cancelled"], sold.name)
		self.assertEqual((old.docstatus, new.docstatus), (2, 1))
		self.assertTrue(new.name.startswith(f"{sold.name}-"), new.name)
		self.assertEqual(new.amended_from, sold.name)
		self.assertEqual([(p.mode_of_payment, flt(p.amount)) for p in new.payments], [(self.card, 30)])
		# The same sale, at the same time, in the same session, by the same cashier
		for field in ("customer", "grand_total", "company", "pos_profile"):
			self.assertEqual(new.get(field), old.get(field), field)
		# A ticket sold at the till carries its tax rows, and the copy carries them as they were (the fixture sale may have none)
		if old.taxes:
			for field in ("net_total", "total_taxes_and_charges"):
				self.assertEqual(new.get(field), old.get(field), field)
			self.assertEqual(
				[(t.account_head, t.tax_amount) for t in new.taxes],
				[(t.account_head, t.tax_amount) for t in old.taxes],
			)
		self.assertEqual(
			[(i.item_code, i.qty, i.rate, i.amount) for i in new.items],
			[(i.item_code, i.qty, i.rate, i.amount) for i in old.items],
		)
		self.assertEqual((str(new.posting_date), str(new.posting_time)[:5]), (str(old.posting_date), "12:05"))
		self.assertEqual(new.posa_pos_opening_shift, self.shift)
		self.assertEqual(new.owner, TILL)
		self.assertEqual(new.is_pos, 1)
		self.assertEqual(flt(new.outstanding_amount), 0)

	def test_the_list_shows_the_ticket_sold_again_in_place_of_the_cancelled_one(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30}, at="12:05:00")
		done = self._correct(sold.name, [{"mode_of_payment": self.card, "amount": 30}])

		listed = _as(TILL, shift_tickets.get_shift_tickets, PROFILE, None)

		self.assertEqual([t["name"] for t in listed["tickets"]], [done["corrected"]])
		ticket = listed["tickets"][0]
		self.assertEqual((ticket["time"], ticket["total"]), ("12:05", 30))
		self.assertEqual(ticket["payments"], [{"mode_of_payment": self.card, "amount": 30, "online": False}])

	def test_the_closing_follows_the_correction(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30}, at="12:05:00")
		before = self._expected()

		self._correct(sold.name, [{"mode_of_payment": self.card, "amount": 30}])

		after = self._expected()
		self.assertEqual(flt(after.get(self.cash, 0) - before.get(self.cash, 0)), -30)
		self.assertEqual(flt(after.get(self.card, 0) - before.get(self.card, 0)), 30)
		# and the closing is made on the corrected figures, the cancelled ticket being no part of it
		closing = _closing(MANAGER, self.shift, self.till)
		self.assertEqual(len(closing["pos_transactions"]), 1)

	def test_both_tickets_say_who_corrected_and_why(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30}, at="12:05:00")

		done = self._correct(
			sold.name, [{"mode_of_payment": self.card, "amount": 30}], "Typed on the wrong device"
		)

		# each ticket names the other
		for name, other in ((sold.name, done["corrected"]), (done["corrected"], sold.name)):
			texts = frappe.get_all(
				"Comment",
				filters={
					"reference_doctype": "Sales Invoice",
					"reference_name": name,
					"comment_type": "Info",
				},
				pluck="content",
			)
			joined = " ".join(texts)
			self.assertIn("Typed on the wrong device", joined, name)
			self.assertIn(MANAGER, joined, name)
			self.assertIn(other, joined, name)

	def test_a_ticket_paid_in_two_modes_is_corrected_to_the_modes_asked(self):
		sold = _sold(self.till, self.shift, 60, {self.card: 40, self.cash: 20}, at="14:32:00")

		done = self._correct(
			sold.name,
			[{"mode_of_payment": self.card, "amount": 10}, {"mode_of_payment": self.cash, "amount": 50}],
		)

		new = frappe.get_doc("Sales Invoice", done["corrected"])
		self.assertEqual(
			sorted((p.mode_of_payment, flt(p.amount)) for p in new.payments),
			sorted([(self.card, 10), (self.cash, 50)]),
		)

	def test_the_same_mode_asked_twice_is_one_row(self):
		sold = _sold(self.till, self.shift, 60, {self.card: 40, self.cash: 20}, at="14:32:00")

		done = self._correct(
			sold.name,
			[{"mode_of_payment": self.cash, "amount": 25}, {"mode_of_payment": self.cash, "amount": 35}],
		)

		new = frappe.get_doc("Sales Invoice", done["corrected"])
		self.assertEqual([(p.mode_of_payment, flt(p.amount)) for p in new.payments], [(self.cash, 60)])

	def test_the_change_given_back_is_not_a_payment_of_the_corrected_ticket(self):
		cash_account = frappe.db.get_value(
			"Mode of Payment Account", {"parent": self.cash, "company": self.till.company}, "default_account"
		)
		sold = _sold(
			self.till,
			self.shift,
			45,
			{self.cash: 50},
			at="13:10:00",
			paid_amount=50,
			change_amount=5,
			account_for_change_amount=cash_account,
		)
		self.assertEqual(flt(sold.change_amount), 5)

		done = self._correct(sold.name, [{"mode_of_payment": self.card, "amount": 45}])

		new = frappe.get_doc("Sales Invoice", done["corrected"])
		self.assertEqual([(p.mode_of_payment, flt(p.amount)) for p in new.payments], [(self.card, 45)])
		self.assertEqual(flt(new.change_amount), 0)

	def test_the_tip_of_the_ticket_follows_the_ticket_sold_again(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30}, at="12:05:00")
		tip = _tip(sold.name, 3, self.cash)

		done = self._correct(sold.name, [{"mode_of_payment": self.card, "amount": 30}])

		self.assertEqual(frappe.db.get_value("Restaurant Tip", tip.name, "status"), "Cancelled")
		again = frappe.get_all(
			"Restaurant Tip",
			filters={"sales_invoice": done["corrected"]},
			fields=["amount", "payment_method", "status"],
		)
		self.assertEqual(
			[(flt(t.amount), t.payment_method, t.status) for t in again], [(3, self.card, "Collected")]
		)

	# ------------------------------------------------------------------------------------------------ who may
	def test_a_cashier_cannot_correct_a_ticket_not_even_their_own(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30})
		before = self._sessions_tickets()

		for user in (TILL, OTHER_TILL):
			with self.assertRaises(frappe.PermissionError):
				self._correct(sold.name, [{"mode_of_payment": self.card, "amount": 30}], user=user)

		self._assert_untouched(sold.name, before)

	def test_a_visitor_cannot_correct_a_ticket(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30})
		before = self._sessions_tickets()

		with self.assertRaises(frappe.PermissionError):
			self._correct(sold.name, [{"mode_of_payment": self.card, "amount": 30}], user="Guest")

		self._assert_untouched(sold.name, before)

	def test_a_name_that_is_not_a_ticket_of_a_session_is_refused(self):
		for name in ("", "no-such-ticket", ["x"], None):
			with self.assertRaises(frappe.PermissionError):
				self._correct(name, [{"mode_of_payment": self.card, "amount": 30}])

	# ------------------------------------------------------------------------------------------------ what is refused
	def _assert_refused(self, name, rows, says, reason="Chosen by mistake", **kwargs):
		before = self._sessions_tickets()
		with self.assertRaises(frappe.ValidationError) as caught:
			self._correct(name, rows, reason, **kwargs)
		self.assertIn(says, str(caught.exception))
		self._assert_untouched(name, before)

	def test_a_ticket_of_a_closed_session_is_not_corrected(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30})
		_as(TILL, shifts.submit_closing_shift, json.dumps(_closing(TILL, self.shift, self.till)))

		self._assert_refused(sold.name, [{"mode_of_payment": self.card, "amount": 30}], "closed")

	def test_a_ticket_already_cancelled_says_so_and_not_that_its_session_is_closed(self):
		# A second send of the same correction (a stale window): the ticket is gone, the session is open
		sold = _sold(self.till, self.shift, 30, {self.cash: 30})
		self._correct(sold.name, [{"mode_of_payment": self.card, "amount": 30}])

		with self.assertRaises(frappe.ValidationError) as caught:
			self._correct(sold.name, [{"mode_of_payment": self.card, "amount": 30}])

		self.assertIn("cancelled", str(caught.exception))
		self.assertNotIn("closed", str(caught.exception))
		self.assertEqual(frappe.db.get_value("Sales Invoice", sold.name, "docstatus"), 2)

	def test_a_reason_that_is_too_long_is_refused_not_cut_short(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30})
		rows = [{"mode_of_payment": self.card, "amount": 30}]

		self._assert_refused(sold.name, rows, "too long", reason="x" * 141)

		# The limit itself is fine, and kept whole
		done = self._correct(sold.name, rows, "y" * 140)
		texts = frappe.get_all(
			"Comment",
			filters={
				"reference_doctype": "Sales Invoice",
				"reference_name": done["corrected"],
				"comment_type": "Info",
			},
			pluck="content",
		)
		self.assertIn("y" * 140, " ".join(texts))

	def test_the_sums_in_the_messages_are_written_with_two_decimals(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30})

		self._assert_refused(sold.name, [{"mode_of_payment": self.card, "amount": 25}], "25.00")
		self._assert_refused(sold.name, [{"mode_of_payment": self.card, "amount": 25}], "30.00")
		done = self._correct(sold.name, [{"mode_of_payment": self.card, "amount": 30}])
		texts = frappe.get_all(
			"Comment",
			filters={
				"reference_doctype": "Sales Invoice",
				"reference_name": done["corrected"],
				"comment_type": "Info",
			},
			pluck="content",
		)
		self.assertIn(f"{self.card} 30.00", " ".join(texts))

	def test_a_return_is_not_corrected_and_neither_is_a_ticket_that_was_returned(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30}, at="10:00:00")
		back = _sold(
			self.till,
			self.shift,
			30,
			{self.cash: -30},
			at="10:30:00",
			is_return=1,
			return_against=sold.name,
			items=[{"item_code": sold.items[0].item_code, "qty": -1, "rate": 30, "price_list_rate": 30}],
		)

		self._assert_refused(back.name, [{"mode_of_payment": self.card, "amount": -30}], "return")
		self._assert_refused(sold.name, [{"mode_of_payment": self.card, "amount": 30}], "return")

	def test_what_a_payment_provider_took_is_refunded_by_a_return_not_corrected(self):
		sold = _sold(self.till, self.shift, 30, {self.card: 30})

		with patch.object(ticket_correction, "_provider_modes", return_value={self.card}):
			self._assert_refused(
				sold.name, [{"mode_of_payment": self.cash, "amount": 30}], "payment provider"
			)

	def test_a_payment_linked_to_a_provider_intent_is_not_corrected(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30})

		with patch.object(ticket_correction, "_invoices_with_an_intent", return_value={sold.name}):
			self._assert_refused(
				sold.name, [{"mode_of_payment": self.card, "amount": 30}], "payment provider"
			)

	def test_a_guests_payment_made_online_is_not_corrected(self):
		sold = _sold(self.till, self.shift, 30, {self.card: 30}, at="12:00:00")
		reference = frappe.db.get_value("Sales Invoice Payment", {"parent": sold.name}, "reference_no")

		def settled(names):
			return {sold.name: {reference or "ref-1"}}

		with (
			patch.object(ticket_correction, "guest_settled_references", settled),
			patch.object(ticket_correction, "is_paid_online", return_value=True),
		):
			self._assert_refused(
				sold.name, [{"mode_of_payment": self.cash, "amount": 30}], "payment provider"
			)

	def test_a_ticket_that_used_a_coupon_a_gift_card_or_loyalty_points_is_not_corrected(self):
		for field, value in (
			("posa_gift_card_amount_used", 5),
			("redeem_loyalty_points", 1),
			("posa_coupon_code", "SUMMER"),
		):
			sold = _sold(self.till, self.shift, 30, {self.cash: 30})
			frappe.db.set_value("Sales Invoice", sold.name, field, value, update_modified=False)

			self._assert_refused(
				sold.name,
				[{"mode_of_payment": self.card, "amount": 30}],
				"coupon",
			)

	def test_a_ticket_not_paid_in_full_is_not_corrected(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30})
		frappe.db.set_value("Sales Invoice", sold.name, "outstanding_amount", 10, update_modified=False)

		self._assert_refused(sold.name, [{"mode_of_payment": self.card, "amount": 30}], "not paid in full")

	def test_a_ticket_whose_tip_was_handed_out_is_not_corrected(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30})
		_tip(sold.name, 3, self.cash, status="Distributed")

		self._assert_refused(sold.name, [{"mode_of_payment": self.card, "amount": 30}], "tip")

	def test_a_ticket_of_a_table_where_another_order_is_open_is_not_corrected(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30})
		frappe.db.set_value("Sales Invoice", sold.name, "restaurant_table", "_PNXT T1", update_modified=False)
		other = frappe.get_doc(
			{
				"doctype": "Sales Invoice",
				"company": self.till.company,
				"customer": sold.customer,
				"currency": sold.currency,
				"posa_pos_opening_shift": self.shift,
				"restaurant_table": "_PNXT T1",
				"items": [{"item_code": sold.items[0].item_code, "qty": 1, "rate": 10}],
			}
		)
		other.flags.ignore_links = True
		# The order of another table's guest is opened by the cashier at the till
		frappe.set_user(TILL)
		try:
			other.insert()
		finally:
			frappe.set_user("Administrator")

		self._assert_refused(sold.name, [{"mode_of_payment": self.card, "amount": 30}], "table")

	def test_the_new_modes_must_be_ordinary_modes_of_the_till_adding_up_to_what_was_paid(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30})
		card = {"mode_of_payment": self.card}

		# a mode that is not the till's, a provider's mode, a wrong total, nothing changed, a negative amount, no reason
		self._assert_refused(sold.name, [{"mode_of_payment": "No such mode", "amount": 30}], "No such mode")
		with patch.object(ticket_correction, "_provider_modes", return_value={self.card}):
			self._assert_refused(sold.name, [{**card, "amount": 30}], self.card)
		self._assert_refused(sold.name, [{**card, "amount": 25}], "add up")
		self._assert_refused(sold.name, [{"mode_of_payment": self.cash, "amount": 30}], "Nothing to correct")
		self._assert_refused(
			sold.name, [{**card, "amount": 40}, {"mode_of_payment": self.cash, "amount": -10}], "amount"
		)
		self._assert_refused(sold.name, [{**card, "amount": 30}], "why", reason="   ")

	def test_a_correction_that_fails_leaves_the_ticket_as_it_was(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30})
		before = self._sessions_tickets()

		with patch("frappe.model.document.Document.submit", side_effect=frappe.ValidationError("boom")):
			with self.assertRaises(frappe.ValidationError):
				self._correct(sold.name, [{"mode_of_payment": self.card, "amount": 30}])

		self._assert_untouched(sold.name, before)

	# ------------------------------------------------------------------------------------------------ what the list offers
	def test_the_list_offers_the_correction_to_a_till_manager_only(self):
		sold = _sold(self.till, self.shift, 30, {self.cash: 30})

		as_cashier = _as(TILL, shift_tickets.get_shift_tickets, PROFILE, None)
		as_manager = _as(MANAGER, shift_tickets.get_shift_tickets, PROFILE, json.dumps([self.shift]))

		self.assertFalse(as_cashier["can_correct"])
		self.assertTrue(as_manager["can_correct"])
		self.assertTrue(as_manager["tickets"][0]["correctable"])
		self.assertEqual(as_manager["tickets"][0]["why_not"], "")
		self.assertIn(self.card, as_manager["correct_modes"])
		self.assertEqual(as_manager["tickets"][0]["name"], sold.name)

	def test_the_list_says_why_a_ticket_cannot_be_corrected(self):
		sold = _sold(self.till, self.shift, 30, {self.card: 30}, at="10:00:00")
		other = _sold(self.till, self.shift, 20, {self.cash: 20}, at="11:00:00")
		_tip(other.name, 2, self.cash, status="Distributed")

		with patch.object(ticket_correction, "_provider_modes", return_value={self.card}):
			listed = _as(MANAGER, shift_tickets.get_shift_tickets, PROFILE, json.dumps([self.shift]))

		by_name = {t["name"]: t for t in listed["tickets"]}
		self.assertFalse(by_name[sold.name]["correctable"])
		self.assertIn("payment provider", by_name[sold.name]["why_not"])
		self.assertFalse(by_name[other.name]["correctable"])
		self.assertIn("tip", by_name[other.name]["why_not"])

	def test_a_closed_session_s_tickets_are_listed_as_not_correctable(self):
		_sold(self.till, self.shift, 30, {self.cash: 30})
		_as(TILL, shifts.submit_closing_shift, json.dumps(_closing(TILL, self.shift, self.till)))

		listed = _as(MANAGER, shift_tickets.get_shift_tickets, PROFILE, json.dumps([self.shift]))

		self.assertFalse(listed["tickets"][0]["correctable"])
		self.assertIn("closed", listed["tickets"][0]["why_not"])

	def test_the_list_gives_the_same_answer_as_the_correction_for_each_refusal(self):
		"""One rule, asked of the list and of the correction: they cannot disagree."""
		sold = _sold(self.till, self.shift, 30, {self.cash: 30})
		frappe.db.set_value(
			"Sales Invoice", sold.name, "posa_gift_card_amount_used", 5, update_modified=False
		)

		listed = _as(MANAGER, shift_tickets.get_shift_tickets, PROFILE, json.dumps([self.shift]))
		ticket = listed["tickets"][0]

		self.assertFalse(ticket["correctable"])
		with self.assertRaises(frappe.ValidationError) as caught:
			self._correct(sold.name, [{"mode_of_payment": self.card, "amount": 30}])
		self.assertEqual(
			str(caught.exception).replace("<br>", " ").strip()[: len(ticket["why_not"])], ticket["why_not"]
		)
