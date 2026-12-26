# //// Neoffice — added file (no upstream equivalent).
"""A table's bill is taken in cash while the network is cut (NeoResto, 24.12.2026): the sale the device sends afterwards settles the table's own order.

The sale of a cut is a whole cart (`submit_invoice` with no draft of its own, and the `offline_id` of the device's queue). It named no order: the site booked it beside the open order of the
table, which stayed to be paid a second time, and the kitchen was asked at any hour for dishes eaten long before. The sale now says which order it pays (`pays_order`) and what the
till had read of it (`read_order`, `charged`: the money is in the drawer).

The suite builds its own restaurant, till, menu and orders and rolls everything back. Whoever acts is the waiter of the till (neoffice-maintenance#2125).
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role
from frappe.utils import cint

from pos_next.api import invoices, shifts
from pos_next.api import restaurant as restaurant_api
from pos_next.restaurant import shared_orders
from pos_next.tests.test_a_tables_order_has_several_hands import SeveralHandsCase
from pos_next.tests.test_the_notes_of_a_table import TENDERED
from pos_next.tests.test_till_writes_need_the_till import CASHIER_ROLE, TILL, _sale, _user

COLLEAGUE = "essais+osiris-till-colleague@neoemail.ch"


class SoldInACut(SeveralHandsCase):
	def sale_of(self, cart, order=None, **changes):
		"""The sale as the device keeps it: the whole cart, what the till had read of the order it pays, and the key of the queue."""
		cart = {key: value for key, value in cart.items() if key != "name"}
		if "read_order" in cart:
			# It names itself among its tries: its draft may be written and its submission fail
			rows = {name: line["qty"] for line in cart["items"] for name in line["order_rows"]}
			itself = {"send_id": f"{frappe.generate_hash(length=24)}:s1", "rows": rows}
			cart["read_order"] = {**cart["read_order"], "charged": 1, "tries": [*cart["read_order"].get("tries", []), itself]}
		of_the_queue = {
			"payments": [{"mode_of_payment": self.fx.mode, "amount": TENDERED}],
			"offline_id": f"pos_offline_{frappe.generate_hash(length=24)}",
		}
		sale = _sale(self.fx, **{**of_the_queue, **cart, **changes})
		sale.pop("name", None)
		return {**sale, "pays_order": order} if order else sale

	def sync(self, sale, by=TILL):
		"""What the queue of the device posts once the network is back (POS/src/utils/offline/sync.js)."""
		with as_role("cashier", email=by):
			return invoices.submit_invoice(data=json.dumps({"invoice": sale, "data": {"sales_team": []}}))

	def a_new_party(self, *items):
		"""What a till holds of a table it opened without the network and never had an order for: its lines, each with a name of its own."""
		cart = self.cart()
		self.assertIsNone(cart["name"])
		cart["items"] = [self.new_line(item, kds_status="Pending") for item in items]
		return cart

	def status_of(self, order):
		return frappe.db.get_value("Sales Invoice", order, "docstatus")

	def sales_of_the_till(self):
		return frappe.get_all("Sales Invoice", filters={"pos_profile": self.fx.profile}, pluck="name", order_by="creation asc")


class TestTheOrderOfTheTableIsSettled(SoldInACut):
	def test_the_sale_is_the_order_itself_paid(self):
		order = self.save([self.line(self.soup, "Delivered")])

		sold = self.sync(self.sale_of(self.cart(), order))

		self.assertEqual(sold["name"], order)
		self.assertEqual(self.status_of(order), 1)
		self.assertEqual(self.dishes(order), [("Soup", 1)])
		self.assertEqual(self.open_drafts(), [])
		self.assertEqual(self.sales_of_the_till(), [order])
		self.assertEqual(self.status_of_table(), "Cleaning")

	def test_a_sale_sent_twice_is_booked_once(self):
		order = self.save([self.line(self.soup, "Delivered")])
		sale = self.sale_of(self.cart(), order)
		self.sync(sale)

		again = self.sync(sale)

		self.assertEqual(again["name"], order)
		self.assertEqual(self.sales_of_the_till(), [order])

	def test_an_order_moved_meanwhile_is_paid_where_it_is_and_the_new_party_keeps_its_own(self):
		order = self.save([self.line(self.soup, "Delivered")])
		sale = self.sale_of(self.cart(), order)
		with as_role("cashier", email=TILL):
			restaurant_api.move_order_to_table(order, self.table_a2)
		frappe.db.set_value("Restaurant Table", self.table_a, "status", "Empty")
		new_party = self.save([self.line(self.penne, "Pending")])

		self.sync(sale)

		self.assertEqual((self.status_of(order), self.dishes(order)), (1, [("Soup", 1)]))
		self.assertEqual(frappe.db.get_value("Sales Invoice", order, "restaurant_table"), self.table_a2)
		self.assertEqual((self.status_of(new_party), self.dishes(new_party)), (0, [("Penne", 1)]))
		self.assertEqual(self.status_of_table(self.table_a2), "Cleaning")
		self.assertEqual(self.status_of_table(self.table_a), "Occupied")

	def test_an_order_paid_elsewhere_meanwhile_is_not_paid_twice(self):
		order = self.save([self.line(self.soup, "Delivered")])
		sale = self.sale_of(self.cart(), order)
		self.pay(order, status="Delivered")

		with self.assertRaises(shared_orders.OrderNoLongerOpenError):
			self.sync(sale)

		self.assertEqual(self.sales_of_the_till(), [order])

	def test_nor_is_the_order_of_the_party_seated_since(self):
		order = self.save([self.line(self.soup, "Delivered")])
		sale = self.sale_of(self.cart(), order)
		self.pay(order, status="Delivered")
		new_party = self.save([self.line(self.penne)])

		with self.assertRaises(shared_orders.OrderNoLongerOpenError):
			self.sync(sale)

		self.assertEqual((self.status_of(new_party), self.dishes(new_party)), (0, [("Penne", 1)]))

	def test_an_order_cancelled_meanwhile_is_not_made_again(self):
		order = self.validate(self.a_new_party(self.soup))["name"]
		sale = self.sale_of(self.cart(), order)
		with as_role("cashier", email=TILL):
			restaurant_api.cancel_table_order(order)

		with self.assertRaises(shared_orders.OrderNoLongerOpenError):
			self.sync(sale)

		self.assertEqual(self.open_drafts(), [])

	def test_what_guests_had_paid_from_a_phone_meanwhile_is_in_the_change_the_site_answers(self):
		"""The waiter took the whole bill in cash. The till tells him what was paid twice out of these figures (POS/src/utils/offline/moneyToGiveBack.js, 25.12.2026)."""
		frappe.db.set_value("Restaurant", self.a, {"enable_tips": 1, "tip_item": self.cola})
		order = self.save([self.line(self.soup, "Delivered"), self.line(self.penne, "Delivered")])
		sale = self.sale_of(self.cart(), order)
		# 8 of the 20 are paid from a phone, with a tip of 2: the tip was given once
		account = frappe.db.get_value(
			"Mode of Payment Account", {"parent": self.fx.mode, "company": self.fx.company}, "default_account"
		)
		online = {
			"doctype": "Mode of Payment",
			"mode_of_payment": "_Test Paid From A Phone",
			"type": "Bank",
			"accounts": [{"company": self.fx.company, "default_account": account}],
		}
		online = frappe.get_doc(online).insert(ignore_permissions=True).name
		doc = frappe.get_doc("Sales Invoice", order)
		doc.append("items", {"item_code": self.cola, "qty": 1, "rate": 2})
		doc.append("payments", {"mode_of_payment": online, "amount": 10})
		doc.flags.ignore_permissions = True
		doc.save()

		sold = self.sync(sale)
		with as_role("cashier", email=TILL):
			found = invoices.check_offline_invoice_synced(sale["offline_id"])["invoice"]

		for answer in (sold, found):
			self.assertEqual((answer["grand_total"], answer["paid_amount"], answer["change_amount"]), (22, 30, 8))

	def test_what_another_waiter_added_meanwhile_stays_to_be_paid_on_the_table(self):
		self.save([self.line(self.soup)])
		mine, theirs = self.cart(), self.cart()
		theirs["items"].append(self.new_line(self.penne))
		order = self.validate(theirs)["name"]

		sold = self.sync(self.sale_of(mine, order))

		self.assertEqual((self.status_of(order), self.dishes(order)), (1, [("Soup", 1)]))
		[left] = self.open_drafts()
		self.assertEqual(self.dishes(left), [("Penne", 1)])
		self.assertEqual(self.status_of_table(), "Occupied")
		self.assertEqual([dish["item_code"] for dish in sold["changed_elsewhere"]["added"]], [self.penne], "the waiter is told")
		self.assertEqual(sold["changed_elsewhere"]["note"], 2)

	def test_a_bill_none_of_whose_dishes_is_left_is_booked_beside_the_new_ones(self):
		"""Its guests have paid: a colleague took their soup off and ordered a penne on the same order meanwhile. Refused, the sale would stay on the device for good."""
		order = self.save([self.line(self.soup)])
		mine, theirs = self.cart(), self.cart()
		theirs["items"] = [self.new_line(self.penne)]
		self.validate(theirs)

		sold = self.sync(self.sale_of(mine, order))

		self.assertEqual((self.status_of(sold["name"]), self.dishes(sold["name"])), (1, [("Soup", 1)]))
		self.assertEqual((self.open_drafts(), self.dishes(order)), ([order], [("Penne", 1)]))
		told = sold["changed_elsewhere"]
		self.assertEqual([[dish["item_code"] for dish in told[way]] for way in ("added", "removed")], [[self.penne], [self.soup]])
		self.assertEqual(told["note"], 1)

	def test_the_dishes_an_earlier_try_had_changed_are_on_the_bill_as_it_was_paid(self):
		order = self.save([self.line(self.soup, qty=3)])
		cart = self.cart()
		cart["items"][0]["qty"] = 2
		tried = {"send_id": "4b6a2f0e-31d6-4a35-8f6b-2f0a7be1c003:s1", "rows": {cart["items"][0]["order_rows"][0]: 2}}
		self.validate(cart, send_id=tried["send_id"])
		cart["read_order"]["tries"] = [tried]

		sold = self.sync(self.sale_of(cart, order))

		self.assertEqual((self.status_of(order), self.dishes(order), self.open_drafts()), (1, [("Soup", 2)], []))
		self.assertNotIn("changed_elsewhere", sold)

	def test_a_sale_sent_again_after_only_its_draft_was_written_is_the_same_bill(self):
		"""The draft of a table is committed before the sale is submitted: refused there (a deadlock, a stock), the sale finds its own dishes on the order, and none of them is a colleague's."""
		order = self.save([self.line(self.soup)])
		cart = self.cart()
		cart["items"][0]["qty"] = 2
		cart["items"].append(self.new_line(self.cola))
		sale = self.sale_of(cart, order)
		self.assertEqual(self.refused_after_its_draft(sale), set())
		self.assertEqual(self.dishes(order), [("Soup", 2), ("Cola", 1)])

		sold = self.sync(sale)

		self.assertEqual((sold["name"], self.status_of(order)), (order, 1))
		self.assertEqual((self.dishes(order), self.open_drafts()), ([("Soup", 2), ("Cola", 1)], []))
		self.assertNotIn("changed_elsewhere", sold)

	def refused_after_its_draft(self, sale):
		"""The first try of a sale: its draft is committed, and its submission fails."""
		before = set(self.open_drafts())
		with patch("pos_next.api.invoices._auto_set_return_batches", side_effect=frappe.QueryDeadlockError), patch("frappe.log_error"):
			with self.assertRaises(frappe.QueryDeadlockError):
				self.sync(sale)
		return set(self.open_drafts()) - before

	def test_nor_does_it_leave_a_second_bill_beside_the_guests_seated_since(self):
		sale = self.sale_of(self.a_new_party(self.soup), kds_status="Pending")
		theirs = self.save([self.line(self.penne, "Pending")])
		(draft,) = self.refused_after_its_draft(sale)

		sold = self.sync(sale)

		self.assertEqual((sold["name"], self.status_of(draft)), (draft, 1))
		self.assertEqual((self.open_drafts(), self.dishes(theirs)), ([theirs], [("Penne", 1)]))

	def test_nor_beside_the_order_its_dishes_were_taken_off(self):
		order = self.save([self.line(self.soup)])
		mine, theirs = self.cart(), self.cart()
		theirs["items"] = [self.new_line(self.penne)]
		self.validate(theirs)
		sale = self.sale_of(mine, order)
		(draft,) = self.refused_after_its_draft(sale)

		sold = self.sync(sale)

		self.assertEqual((sold["name"], self.status_of(draft)), (draft, 1))
		self.assertEqual((self.open_drafts(), self.dishes(order)), ([order], [("Penne", 1)]))

	def test_one_whose_draft_was_removed_since_is_booked_all_the_same(self):
		"""Its money is in the drawer: the office only saw a draft nobody had submitted."""
		sale = self.sale_of(self.a_new_party(self.soup), kds_status="Pending")
		(draft,) = self.refused_after_its_draft(sale)
		frappe.delete_doc("Sales Invoice", draft, force=1, ignore_permissions=True)

		sold = self.sync(sale)

		self.assertEqual((self.status_of(sold["name"]), self.dishes(sold["name"])), (1, [("Soup", 1)]))
		self.assertEqual(self.open_drafts(), [])

	def test_the_covers_the_waiter_corrected_are_on_the_paid_order(self):
		order = self.save([self.line(self.soup)], restaurant_covers=2)

		self.sync(self.sale_of(self.cart(), order, restaurant_covers=3))

		self.assertEqual(self.covers_of(order), 3)


class TestAnOrderTheSiteNeverHad(SoldInACut):
	def test_it_is_made_paid_and_told_to_the_kitchen(self):
		sale = self.sale_of(self.a_new_party(self.soup, self.cola), kds_status="Pending")

		with patch("pos_next.api.kitchen_events.kitchen_send") as told:
			order = self.sync(sale)["name"]

		self.assertEqual((self.status_of(order), self.dishes(order)), (1, [("Soup", 1), ("Cola", 1)]))
		self.assertEqual(told.call_count, 1)
		self.assertIsNotNone(self.kitchen_order(order))
		# Paid, and its dishes are still to serve
		self.assertEqual(self.status_of_table(), "Occupied")

	def test_a_try_of_it_that_had_arrived_is_the_same_order(self):
		cart = self.a_new_party(self.soup)
		tried = self.validate(cart, send_id="4b6a2f0e-31d6-4a35-8f6b-2f0a7be1c001:s1")["name"]

		sold = self.sync(self.sale_of(cart, kds_status="Pending"))

		self.assertEqual((sold["name"], self.dishes(tried)), (tried, [("Soup", 1)]))
		self.assertEqual(self.sales_of_the_till(), [tried])

	def test_the_guests_seated_there_since_keep_their_own_order(self):
		sale = self.sale_of(self.a_new_party(self.soup), kds_status="Pending")
		theirs = self.save([self.line(self.penne, "Pending")])

		sold = self.sync(sale)["name"]

		self.assertEqual((self.status_of(sold), self.dishes(sold)), (1, [("Soup", 1)]))
		self.assertEqual((self.status_of(theirs), self.dishes(theirs)), (0, [("Penne", 1)]))
		self.assertEqual(self.open_drafts(), [theirs])
		self.assertEqual(self.status_of_table(), "Occupied")

	def test_dishes_the_kitchen_is_no_longer_to_be_asked_for_are_on_the_bill_alone(self):
		"""A sale older than what the device sends by itself: eaten since, or never made. The device says its lines held back."""
		cart = self.a_new_party(self.soup)
		cart["items"][0]["kds_status"] = "Waiting"

		order = self.sync(self.sale_of(cart))["name"]

		self.assertEqual((self.status_of(order), self.dishes(order)), (1, [("Soup", 1)]))
		self.assertIsNone(self.kitchen_order(order))
		self.assertEqual(self.status_of_table(), "Cleaning")

	def test_a_try_that_had_arrived_long_ago_stays_as_the_kitchen_has_it(self):
		cart = self.a_new_party(self.soup)
		order = self.validate(cart, send_id="4b6a2f0e-31d6-4a35-8f6b-2f0a7be1c002:s1")["name"]
		with as_role("cashier", email=TILL):
			restaurant_api.update_item_kds_status(order, self.soup, "Delivered")
		cart["items"][0]["kds_status"] = "Waiting"

		self.sync(self.sale_of(cart))

		self.assertEqual([r.kds_status for r in self.rows_of(order)], ["Delivered"])


class TestAPaymentTheNetworkLeftInTheMiddle(SoldInACut):
	"""The till was online when the guest paid, and nobody answered. The sale its device keeps then has the key of that payment and of its draft (`begunCheckout`, POS/src/composables/useInvoice.js):
	the site may have nothing of it, its draft with the money, or the whole of it."""

	def setUp(self):
		super().setUp()
		self.key = f"pos_online_{frappe.generate_hash(length=24)}"

	def begin(self, cart):
		"""The first of the two requests of a payment: the draft, with its money."""
		money = [{"mode_of_payment": self.fx.mode, "amount": TENDERED}]
		payload = _sale(self.fx, payments=money, draft_key=f"{self.key}:d0", **cart)
		with as_role("cashier", email=TILL):
			return invoices.update_invoice(json.dumps(payload))["name"]

	def kept(self, cart, order=None):
		return self.sale_of(cart, order, offline_id=self.key, draft_key=f"{self.key}:d0")

	def money_of(self, sale):
		return frappe.get_all("Sales Invoice Payment", filters={"parent": sale}, pluck="amount", order_by="idx asc")

	def test_the_order_that_already_holds_the_money_is_paid_once(self):
		order = self.save([self.line(self.soup, "Delivered")])
		cart = self.cart()
		self.begin(cart)

		sold = self.sync(self.kept(cart, order))

		self.assertEqual((sold["name"], self.status_of(order), self.money_of(order)), (order, 1, [TENDERED]))
		self.assertEqual(self.sales_of_the_till(), [order])

	def test_a_sale_at_the_counter_finds_the_draft_it_had_begun(self):
		cart = {"items": [self.line(self.soup)]}
		draft = self.begin(cart)

		sold = self.sync(self.kept(cart))

		self.assertEqual((sold["name"], self.status_of(draft), self.money_of(draft)), (draft, 1, [TENDERED]))
		self.assertEqual(self.sales_of_the_till(), [draft])

	def test_one_that_had_gone_through_is_not_booked_again(self):
		order = self.save([self.line(self.soup, "Delivered")])
		cart = self.cart()
		paid = {"doctype": "Sales Invoice", "name": self.begin(cart), "restaurant_table": self.table_a}
		with as_role("cashier", email=TILL):
			invoices.submit_invoice(invoice=json.dumps(paid), data=json.dumps({"client_request_id": self.key}))
			self.assertTrue(invoices.check_offline_invoice_synced(self.key)["synced"], "the device asks before it sends")

		sold = self.sync(self.kept(cart, order))

		self.assertEqual((sold["name"], self.money_of(order)), (order, [TENDERED]))
		self.assertEqual(self.sales_of_the_till(), [order])

	def test_a_colleague_of_the_same_till_may_be_the_one_who_sends_it(self):
		"""The tablet was switched off in the cut, and the evening's cashier opens it. While the till is online, a cashier's draft is still nobody else's."""
		cart = {"items": [self.line(self.soup)]}
		draft = self.begin(cart)
		_user(COLLEAGUE, [CASHIER_ROLE], "System User")
		till = frappe.get_doc("POS Profile", self.fx.profile)
		till.append("applicable_for_users", {"user": COLLEAGUE})
		till.save(ignore_permissions=True)

		online = {key: value for key, value in self.kept(cart).items() if key != "offline_id"}
		with self.assertRaises(frappe.ValidationError), as_role("cashier", email=COLLEAGUE):
			invoices.update_invoice(json.dumps(online))
		sold = self.sync(self.kept(cart), by=COLLEAGUE)

		self.assertEqual((sold["name"], self.status_of(draft)), (draft, 1))
		self.assertEqual(self.sales_of_the_till(), [draft])


class TwoCashiersOfTheTill(SoldInACut):
	def setUp(self):
		super().setUp()
		_user(COLLEAGUE, [CASHIER_ROLE], "System User")
		till = frappe.get_doc("POS Profile", self.fx.profile)
		till.append("applicable_for_users", {"user": COLLEAGUE})
		till.save(ignore_permissions=True)
		self.mine, self.theirs = self.a_session_of(TILL), self.a_session_of(COLLEAGUE)

	def a_session_of(self, cashier):
		"""What the site tells the till that opens a session."""
		with as_role("cashier", email=cashier):
			opened = shifts.create_opening_shift(self.fx.profile, self.fx.company, json.dumps([{"mode_of_payment": self.fx.mode, "opening_amount": 20}]))
		return frappe._dict(name=opened["pos_opening_shift"]["name"], proof=opened["offline_proof"])

	def made_in(self, session, proof=None, **changes):
		return self.sale_of({"items": [self.line(self.soup)]}, posa_pos_opening_shift=session.name, **({"shift_proof": proof} if proof else {}), **changes)

	def session_of(self, sold):
		return frappe.db.get_value("Sales Invoice", sold["name"], "posa_pos_opening_shift")


class TestTheSessionItWasMadeIn(TwoCashiersOfTheTill):
	"""A tablet passes from hand to hand with its sales still on it. A sale is rung up in the session of the person who rings it up (13.12.2026): this one was, and a colleague only sends it.
	The till proves it by what the site told the device when that session was open there."""

	def test_a_colleague_who_signs_in_afterwards_sends_it_into_the_session_it_was_made_in(self):
		sold = self.sync(self.made_in(self.mine, self.mine.proof), by=COLLEAGUE)

		self.assertEqual((self.status_of(sold["name"]), self.session_of(sold)), (1, self.mine.name))

	def test_without_the_proof_it_waits_for_its_cashier(self):
		sale = self.made_in(self.mine)
		with self.assertRaisesRegex(frappe.PermissionError, "made in a colleague's session"):
			self.sync(sale, by=COLLEAGUE)
		self.assertEqual(self.sales_of_the_till(), [])

		self.assertEqual(self.session_of(self.sync(sale)), self.mine.name)

	def test_the_proof_of_a_session_opens_no_other_one(self):
		for proof in (self.theirs.proof, self.mine.proof[:-1], self.mine.name, 5, ["x"]):
			with self.subTest(proof=str(proof)[:12]), self.assertRaises(frappe.PermissionError):
				self.sync(self.made_in(self.mine, proof), by=COLLEAGUE)

	def test_nor_does_it_ring_up_a_sale_made_while_the_till_is_online(self):
		online = {key: value for key, value in self.made_in(self.mine, self.mine.proof).items() if key != "offline_id"}
		for post in (invoices.update_invoice, invoices.submit_invoice):
			with self.subTest(post=post.__name__), self.assertRaises(frappe.PermissionError), as_role("cashier", email=COLLEAGUE):
				post(json.dumps(online))
		self.assertEqual(self.sales_of_the_till(), [])

	def test_a_page_loaded_again_is_told_the_same_proof(self):
		with as_role("cashier", email=TILL):
			self.assertEqual(shifts.check_opening_shift()["offline_proof"], self.mine.proof)


class TestWhatBecameOfASaleIsToldToItsOwnPeople(TwoCashiersOfTheTill):
	"""The device asks what became of a sale whose answer it never had, and sends again the ones it keeps. Any cashier who gave the id of a sale was told its invoice and its amounts, of
	whatever till (26.12.2026)."""

	AT_THAT_TILL = "a till this account has no access to"

	def leaves_the_till(self, cashier):
		"""From today this cashier works at the other till only."""
		frappe.db.delete("POS Profile User", {"parent": self.fx.profile, "user": cashier})
		till = frappe.get_doc("POS Profile", self.fx.other_profile)
		till.append("applicable_for_users", {"user": cashier})
		till.save(ignore_permissions=True)
		frappe.permissions.add_user_permission("POS Profile", self.fx.other_profile, cashier, ignore_permissions=True)

	def what_became_of(self, sale, asked_by):
		with as_role("cashier", email=asked_by):
			return invoices.check_offline_invoice_synced(sale["offline_id"])

	def refused(self, ask, *args, **kwargs):
		"""What a refusal says, all of it."""
		frappe.clear_messages()
		with self.assertRaises(frappe.PermissionError) as no:
			ask(*args, **kwargs)
		return f"{no.exception} {frappe.message_log}"

	def test_a_cashier_who_left_the_till_still_learns_what_became_of_hers(self):
		sale = self.made_in(self.mine, self.mine.proof)
		sold = self.sync(sale)
		self.leaves_the_till(TILL)

		told = self.what_became_of(sale, TILL)

		self.assertTrue(told["synced"])
		self.assertEqual((told["sales_invoice"], told["invoice"]["grand_total"]), (sold["name"], sold["grand_total"]))

	def test_so_does_the_one_who_sent_it(self):
		sale = self.made_in(self.mine, self.mine.proof)
		sold = self.sync(sale, by=COLLEAGUE)
		self.leaves_the_till(COLLEAGUE)

		self.assertEqual(self.what_became_of(sale, COLLEAGUE)["sales_invoice"], sold["name"])

	def test_hers_that_never_arrived_waits_for_somebody_of_that_till(self):
		sale = self.made_in(self.mine, self.mine.proof)
		self.leaves_the_till(TILL)

		self.assertFalse(self.what_became_of(sale, TILL)["synced"])
		self.assertIn(self.AT_THAT_TILL, self.refused(self.sync, sale))
		self.assertEqual(self.sales_of_the_till(), [])

		sold = self.sync(sale, by=COLLEAGUE)
		self.assertEqual((self.sales_of_the_till(), self.session_of(sold)), ([sold["name"]], self.mine.name))
		self.assertEqual(self.what_became_of(sale, TILL)["sales_invoice"], sold["name"])

	def test_a_colleague_of_the_same_till_is_told(self):
		sale = self.made_in(self.mine, self.mine.proof)
		sold = self.sync(sale)

		self.assertEqual(self.what_became_of(sale, COLLEAGUE)["invoice"]["name"], sold["name"])

	def test_a_colleague_of_another_till_is_told_nothing(self):
		"""Told « not booked », the till would let the sale be changed or deleted: it is a refusal, which leaves it where it is."""
		sale = self.made_in(self.mine, self.mine.proof)
		sold = self.sync(sale)
		self.leaves_the_till(COLLEAGUE)
		at_the_other_till = {**sale, "pos_profile": self.fx.other_profile, "posa_pos_opening_shift": None}

		asked = self.refused(self.what_became_of, sale, COLLEAGUE)
		sent = self.refused(self.sync, sale, by=COLLEAGUE)
		sent_elsewhere = self.refused(self.sync, at_the_other_till, by=COLLEAGUE)

		for said in (asked, sent, sent_elsewhere):
			self.assertIn(self.AT_THAT_TILL, said)
			self.assertNotIn(sold["name"], said)
		self.assertEqual(self.sales_of_the_till(), [sold["name"]])

	def a_payment_taken_online(self):
		"""The two requests of a payment whose answers were lost: the cart that comes again still has the key of its draft."""
		key = f"pos_online_{frappe.generate_hash(length=24)}"
		cart = _sale(
			self.fx,
			items=[self.line(self.soup)],
			payments=[{"mode_of_payment": self.fx.mode, "amount": TENDERED}],
			posa_pos_opening_shift=self.mine.name,
			draft_key=f"{key}:d0",
		)
		with as_role("cashier", email=TILL):
			name = invoices.update_invoice(json.dumps(cart))["name"]
			paid = {"doctype": "Sales Invoice", "name": name}
			invoices.submit_invoice(invoice=json.dumps(paid), data=json.dumps({"client_request_id": key}))
		return cart, name

	def comes_again(self, cart, by):
		with as_role("cashier", email=by):
			return invoices.update_invoice(json.dumps(cart))

	def at_the_other_till(self, cart):
		return {**cart, "pos_profile": self.fx.other_profile, "posa_pos_opening_shift": None}

	def test_a_payment_that_comes_again_names_its_invoice_to_its_own_people(self):
		cart, paid = self.a_payment_taken_online()
		of_the_colleague = {**cart, "posa_pos_opening_shift": self.theirs.name}

		for case, sent, by in (("hers", cart, TILL), ("a colleague of that till", of_the_colleague, COLLEAGUE)):
			with self.subTest(case), self.assertRaisesRegex(invoices.CheckoutAlreadyCompletedError, paid):
				self.comes_again(sent, by)

		self.leaves_the_till(TILL)
		with self.assertRaisesRegex(invoices.CheckoutAlreadyCompletedError, paid):
			self.comes_again(self.at_the_other_till(cart), TILL)
		self.assertEqual(self.sales_of_the_till(), [paid])

	def test_it_names_nothing_to_a_colleague_of_another_till(self):
		cart, paid = self.a_payment_taken_online()
		self.leaves_the_till(COLLEAGUE)

		said = self.refused(self.comes_again, self.at_the_other_till(cart), COLLEAGUE)

		self.assertIn(self.AT_THAT_TILL, said)
		self.assertNotIn(paid, said)

	def test_a_sale_waiting_on_a_device_that_changed_till_is_booked_at_its_own(self):
		sale = self.made_in(self.mine, self.mine.proof)
		till = frappe.get_doc("POS Profile", self.fx.other_profile)
		till.append("applicable_for_users", {"user": TILL})
		till.save(ignore_permissions=True)
		frappe.db.set_value("POS Opening Shift", self.mine.name, "status", "Closed")
		with as_role("cashier", email=TILL):
			shifts.create_opening_shift(self.fx.other_profile, self.fx.company, json.dumps([{"mode_of_payment": self.fx.mode, "opening_amount": 20}]))

		sold = self.sync(sale)
		again = self.sync(sale)

		self.assertEqual((self.sales_of_the_till(), self.session_of(sold)), ([sold["name"]], self.mine.name))
		self.assertEqual(again["name"], sold["name"])

	def test_an_id_that_is_no_text_finds_no_sale(self):
		"""A list is a filter of the database: « like % » is any sale."""
		first = self.sync(self.made_in(self.mine, self.mine.proof))
		any_of_them = ["like", "pos_offline_%"]

		self.assertFalse(self.what_became_of({"offline_id": any_of_them}, TILL)["synced"])
		second = self.sync(self.made_in(self.mine, self.mine.proof, offline_id=any_of_them))

		self.assertNotEqual(second["name"], first["name"])


class TestATakeaway(SoldInACut):
	def takeaway(self, *lines, **changes):
		return {"restaurant_table": None, "is_takeaway": 1, "takeaway_number": "T-977", "items": list(lines), **changes}

	def test_the_order_at_the_counter_is_the_one_that_is_paid(self):
		order = self.save([self.line(self.soup, "Pending")], restaurant_table=None, is_takeaway=1, takeaway_number="T-977")

		sold = self.sync(self.sale_of(self.takeaway(self.line(self.soup, "Pending"), self.line(self.cola, "Pending")), order))

		self.assertEqual(sold["name"], order)
		self.assertEqual((self.status_of(order), self.dishes(order)), (1, [("Soup", 1), ("Cola", 1)]))
		self.assertEqual(self.sales_of_the_till(), [order])

	def test_one_paid_meanwhile_is_not_paid_twice(self):
		order = self.save([self.line(self.soup, "Pending")], restaurant_table=None, is_takeaway=1, takeaway_number="T-977")
		sale = self.sale_of(self.takeaway(self.line(self.soup, "Pending")), order)
		self.sync(sale)

		with self.assertRaises(shared_orders.OrderNoLongerOpenError):
			self.sync({**sale, "offline_id": f"pos_offline_{frappe.generate_hash(length=24)}"})

		self.assertEqual(self.sales_of_the_till(), [order])

	def test_one_the_site_never_had_is_at_the_kitchen_with_its_number(self):
		seen = []

		def listen(invoice, _batch):
			seen.append(frappe.db.get_value("Sales Invoice", invoice, ["is_takeaway", "takeaway_number"]))

		with patch("pos_next.api.kitchen_events.kitchen_send", listen):
			order = self.sync(self.sale_of(self.takeaway(self.line(self.soup, "Pending"), kds_status="Pending")))["name"]

		self.assertEqual(self.status_of(order), 1)
		self.assertEqual(seen, [(1, "T-977")], "the kitchen's ticket names the order")
		self.assertTrue(cint(frappe.db.get_value("Sales Invoice", order, "posa_ticket_no")))

	def test_what_is_paid_at_once_keeps_the_time_it_left_for_the_kitchen(self):
		"""The cart is written and booked in one go: the booking wrote the column back empty, and the kitchen's timer counted from anything but the send (25.12.2026)."""
		order = self.sync(self.sale_of(self.takeaway(self.line(self.soup, "Pending"), kds_status="Pending")))["name"]

		self.assertTrue(frappe.db.get_value("Sales Invoice Item", {"parent": order}, "kds_sent_at"))


class TestWhoMayNameAnOrder(SoldInACut):
	def test_an_order_no_till_made_is_not_paid_through_a_sale(self):
		order = self.save([self.line(self.soup)])
		cart = self.cart()
		frappe.db.set_value("Sales Invoice", order, "pos_profile", None)
		refused = []

		def right_on(doctype, ptype="read", doc=None, **_more):
			if doc == order:
				refused.append((doctype, ptype))
				raise frappe.PermissionError
			return True

		with patch("pos_next.api.invoices.frappe.has_permission", side_effect=right_on):
			with self.assertRaises(frappe.PermissionError):
				self.sync(self.sale_of(cart, order))

		self.assertEqual(refused, [("Sales Invoice", "write")])
		self.assertEqual(self.status_of(order), 0)

	def test_it_does_not_pass_behind_another_name(self):
		order = self.save([self.line(self.soup)])

		with self.assertRaises(frappe.PermissionError):
			self.sync({**self.sale_of(self.cart(), order), "name": "no such invoice"})

		self.assertEqual(self.status_of(order), 0)

	def test_a_name_that_is_no_text_is_refused(self):
		self.save([self.line(self.soup)])

		for name in (["like", "%"], {"a": 1}, 7):
			with self.subTest(name=name), self.assertRaises(frappe.PermissionError):
				self.sync({**self.sale_of(self.cart()), "pays_order": name})
