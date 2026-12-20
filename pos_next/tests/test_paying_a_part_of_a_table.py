# //// Neoffice — added file (no upstream equivalent).
"""Paying a part of a table's ticket (NeoResto lot 1, asked on 20.12.2026): the lines the waiter ticks move to a note of their own.

The suite pins `restaurant_api.move_lines_to_note` (pos_next.restaurant.note_split):

- a line already sent to the kitchen moves to a new note with everything the kitchen knows of it, and the order it leaves is not touched
  in what the kitchen reads (its modification time, no cancellation, no new ticket);
- a line of several units moves in part, and the units cooked and delivered are shared out so that their sum stays;
- what it refuses: a ticket that no longer matches, a move of everything to a new note, a paid order, a discount on the whole ticket;
- the way back: the lines of the new note go back to the note they came from, and the empty note is deleted without telling the kitchen a dish
  was cancelled;
- the kitchen's printers are told which lines moved and which stay (`pos_next_kitchen_move`), so that what they printed goes with the lines: the
  order the lines join prints nothing again, the order they leave cancels nothing; a printer that fails never undoes the move;
- who may do it, as the other writes of a table's order: the waiter of the till, a till manager, nobody else.

The people it acts as are the waiter, the till manager and the accounts that must be refused (neoffice-maintenance#2125): never Administrator.
"""

from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role
from frappe.utils import flt

from pos_next.api import restaurant as restaurant_api
from pos_next.restaurant import note_split
from pos_next.tests.test_the_notes_of_a_table import OUTSIDER, PORTAL, NotesCase
from pos_next.tests.test_till_writes_need_the_till import CASHIER_ROLE, _user


class TestTheRulesOfTheSplit(NotesCase):
	"""The pure part of `pos_next.restaurant.note_split`: nothing is read from the database."""

	def test_the_picks_are_read_from_a_json_text_or_a_list(self):
		picks = [{"pos": 2, "item_code": "A", "qty": 1}]

		self.assertEqual(note_split.clean_picks(picks), [{"pos": 2, "item_code": "A", "qty": 1.0}])
		self.assertEqual(
			note_split.clean_picks('[{"pos": 2, "item_code": "A", "qty": 1}]'), note_split.clean_picks(picks)
		)

	def test_what_is_not_a_list_of_lines_is_refused(self):
		for picks in (
			None,
			"",
			"not json",
			[],
			{},
			[1],
			[{"pos": 0, "item_code": "A", "qty": 1}],
			[{"pos": True, "item_code": "A", "qty": 1}],
		):
			with self.subTest(picks=picks), self.assertRaises(frappe.ValidationError):
				note_split.clean_picks(picks)

	def test_a_quantity_must_be_a_positive_number_and_a_position_comes_once(self):
		for pick in (
			{"pos": 1, "item_code": "A", "qty": 0},
			{"pos": 1, "item_code": "A", "qty": -1},
			{"pos": 1, "item_code": "A", "qty": "1"},
			{"pos": 1, "item_code": "", "qty": 1},
		):
			with self.subTest(pick=pick), self.assertRaises(frappe.ValidationError):
				note_split.clean_picks([pick])
		with self.assertRaises(frappe.ValidationError):
			note_split.clean_picks(
				[{"pos": 1, "item_code": "A", "qty": 1}, {"pos": 1, "item_code": "A", "qty": 1}]
			)

	def test_the_units_cooked_and_delivered_are_shared_out_with_their_sum_kept(self):
		for ready, delivered, moved in ((2, 1, 1), (3, 3, 1), (0, 0, 2), (1, 0, 2), (3, 2, 2.5)):
			with self.subTest(ready=ready, delivered=delivered, moved=moved):
				kept, taken = note_split.shared_counters(ready, delivered, moved)

				self.assertAlmostEqual(kept[0] + taken[0], ready)
				self.assertAlmostEqual(kept[1] + taken[1], delivered)
				self.assertLessEqual(taken[0], moved)
				self.assertLessEqual(taken[1], taken[0])


class SplitCase(NotesCase):
	def setUp(self):
		super().setUp()
		# A soup and a penne, both at the kitchen, then a round of three colas of which two are cooked and one is delivered
		self.order = self.save(
			[
				self.line(self.soup, "Pending"),
				self.line(self.penne, "Preparing"),
				self.line(self.cola, "Pending", qty=3),
			]
		)
		cola = frappe.get_all(
			"Sales Invoice Item", filters={"parent": self.order, "item_code": self.cola}, pluck="name"
		)[0]
		frappe.db.set_value(
			"Sales Invoice Item", cola, {"kds_ready_qty": 2, "kds_delivered_qty": 1}, update_modified=False
		)
		# A table's open order holds no money (the fixture's save adds a payment line, a waiter's draft has none)
		frappe.db.delete("Sales Invoice Payment", {"parent": self.order})
		frappe.db.set_value(
			"Sales Invoice", self.order, {"paid_amount": 0, "base_paid_amount": 0}, update_modified=False
		)
		self.total_before = flt(frappe.db.get_value("Sales Invoice", self.order, "net_total"))

	def move(self, picks, to_note=None, invoice=None):
		with self.waiter():
			return restaurant_api.move_lines_to_note(invoice or self.order, picks, to_note)

	def pass_cards(self):
		with self.waiter():
			return restaurant_api.get_runner_orders(restaurant=self.a)

	def rows_of(self, order):
		return frappe.get_all(
			"Sales Invoice Item",
			filters={"parent": order},
			fields=["item_code", "qty", "kds_status", "kds_batch", "kds_ready_qty", "kds_delivered_qty"],
			order_by="idx asc",
		)

	def pick(self, pos, item, qty=1):
		return {"pos": pos, "item_code": item, "qty": qty}


class TestMovingLinesToANewNote(SplitCase):
	def test_a_line_sent_to_the_kitchen_moves_with_its_state(self):
		before = self.rows_of(self.order)[1]

		answer = self.move([self.pick(2, self.penne)])

		self.assertEqual((answer["note"], answer["from_note"], answer["deleted"]), (2, 1, False))
		moved = self.rows_of(answer["invoice"])
		self.assertEqual([row.item_code for row in moved], [self.penne])
		self.assertEqual(
			(moved[0].kds_status, moved[0].kds_batch, moved[0].qty), (before.kds_status, before.kds_batch, 1)
		)
		self.assertEqual([row.item_code for row in self.rows_of(self.order)], [self.soup, self.cola])

	def test_the_new_note_is_a_note_of_the_same_table_and_the_table_stays_occupied(self):
		answer = self.move([self.pick(1, self.soup)])

		self.assertEqual(self.rank_of(answer["invoice"]), 2)
		self.assertEqual(self.rank_of(self.order), 1)
		self.assertEqual(sorted(self.open_drafts()), sorted([self.order, answer["invoice"]]))
		self.assertEqual(self.status_of_table(), "Occupied")
		self.assertEqual(
			frappe.db.get_value("Sales Invoice", answer["invoice"], "restaurant_table"), self.table_a
		)

	def test_both_notes_total_their_own_lines(self):
		answer = self.move([self.pick(1, self.soup), self.pick(2, self.penne)])

		moved_total = flt(frappe.db.get_value("Sales Invoice", answer["invoice"], "net_total"))
		stays_total = flt(frappe.db.get_value("Sales Invoice", self.order, "net_total"))
		# Two lines of 10 move, one of three units of 10 stays: whatever the site's taxes, the sum is what it was and the shares are 2 to 3
		self.assertAlmostEqual(moved_total + stays_total, self.total_before, places=1)
		self.assertAlmostEqual(moved_total * 3, stays_total * 2, places=1)

	def test_a_line_of_several_units_moves_in_part(self):
		answer = self.move([self.pick(3, self.cola, 1)])

		stays = self.rows_of(self.order)[2]
		moved = self.rows_of(answer["invoice"])[0]
		self.assertEqual((flt(stays.qty), flt(moved.qty)), (2, 1))
		# Two were cooked and one delivered: the unit that moves takes a cooked and delivered one first
		self.assertEqual((flt(moved.kds_ready_qty), flt(moved.kds_delivered_qty)), (1, 1))
		self.assertEqual((flt(stays.kds_ready_qty), flt(stays.kds_delivered_qty)), (1, 0))
		moved_total = flt(frappe.db.get_value("Sales Invoice", answer["invoice"], "net_total"))
		stays_total = flt(frappe.db.get_value("Sales Invoice", self.order, "net_total"))
		self.assertAlmostEqual(moved_total + stays_total, self.total_before, places=1)
		self.assertAlmostEqual(moved_total * 4, stays_total * 1, places=1)

	def test_nothing_is_sent_again_and_nothing_is_cancelled_at_the_kitchen(self):
		with (
			patch("pos_next.api.kitchen_events.kitchen_void") as void,
			patch("pos_next.api.kitchen_events.kitchen_send") as send,
		):
			self.move([self.pick(2, self.penne)])

		void.assert_not_called()
		send.assert_not_called()

	def told_to_the_printers(self, picks, to_note=None, invoice=None, fail=False):
		"""Move `picks` with a printer listening to the move: what it was told, and the move's answer."""
		told = []

		def listener(source, target, lines, left):
			told.append((source, target, lines, left))
			if fail:
				raise RuntimeError("the printer cannot say")

		with (
			patch("pos_next.api.kitchen_events._listeners", return_value=[listener]),
			patch("pos_next.api.kitchen_events.frappe.log_error") as logged,
		):
			answer = self.move(picks, to_note, invoice)
		return answer, told, logged

	def test_the_printers_are_told_which_lines_moved_and_which_stay(self):
		answer, told, _logged = self.told_to_the_printers(
			[self.pick(2, self.penne), self.pick(3, self.cola, 1)]
		)

		self.assertEqual(len(told), 1)
		source, target, lines, left = told[0]
		self.assertEqual((source, target), (self.order, answer["invoice"]))
		self.assertEqual([(line.item_code, line.qty) for line in lines], [(self.penne, 1), (self.cola, 1)])
		self.assertEqual(
			{line.kds_status for line in lines},
			{"Preparing", "Pending"},
			"the kitchen's state goes with the line",
		)
		self.assertEqual([(line.item_code, line.qty) for line in left], [(self.soup, 1), (self.cola, 2)])

	def test_a_printer_that_fails_does_not_undo_the_move(self):
		answer, told, logged = self.told_to_the_printers([self.pick(2, self.penne)], fail=True)

		self.assertEqual(len(told), 1)
		logged.assert_called_once()
		self.assertEqual([row.item_code for row in self.rows_of(answer["invoice"])], [self.penne])
		self.assertEqual(
			sorted(row.item_code for row in self.rows_of(self.order)), sorted([self.soup, self.cola])
		)

	def test_the_kitchen_and_the_pass_show_a_moved_dish_on_its_new_group_only_and_once(self):
		answer = self.move([self.pick(2, self.penne)])

		kitchen_new = self.kitchen_order(answer["invoice"])
		kitchen_old = self.kitchen_order(self.order)

		self.assertEqual([row["item_code"] for row in kitchen_new["items"]], [self.penne])
		self.assertEqual(kitchen_new["items"][0]["kds_status"], "Preparing")
		self.assertNotIn(self.penne, [row["item_code"] for row in kitchen_old["items"]])
		self.assertEqual((kitchen_new["note"], kitchen_new["notes_count"]), (2, 2))
		self.assertEqual(kitchen_new["table_label"], "T1.1")
		# The pass reads the same stored lines: the dish is on one card, never on two
		cards = [
			card for card in self.pass_cards() if self.penne in [row["item_code"] for row in card["items"]]
		]
		self.assertLessEqual(len(cards), 1)

	def test_the_order_the_lines_leave_keeps_the_time_its_ticket_counts_from(self):
		before = self.modified_of(self.order)

		self.move([self.pick(1, self.soup)])

		self.assertEqual(self.modified_of(self.order), before)

	def test_the_next_free_rank_is_taken(self):
		self.save([self.line(self.salad)], restaurant_note=2)

		answer = self.move([self.pick(1, self.soup)])

		self.assertEqual(answer["note"], 3)

	def test_the_note_that_was_paid_is_the_new_one_and_the_table_stays_occupied(self):
		answer = self.move([self.pick(1, self.soup)])

		self.pay(answer["invoice"], note=2)

		self.assertEqual(frappe.db.get_value("Sales Invoice", answer["invoice"], "docstatus"), 1)
		self.assertEqual(frappe.db.get_value("Sales Invoice", self.order, "docstatus"), 0)
		self.assertEqual(self.status_of_table(), "Occupied")


class TestWhatIsRefused(SplitCase):
	def refused(self, picks, to_note=None):
		before = {name: self.rows_of(name) for name in self.open_drafts()}
		with self.assertRaises(frappe.ValidationError):
			self.move(picks, to_note)
		self.assertEqual({name: self.rows_of(name) for name in self.open_drafts()}, before)

	def test_a_ticket_that_no_longer_matches_is_refused_and_left_as_it_was(self):
		for picks in (
			[self.pick(1, self.penne)],
			[self.pick(9, self.soup)],
			[self.pick(3, self.cola, 4)],
		):
			with self.subTest(picks=picks):
				self.refused(picks)

	def test_everything_cannot_be_moved_to_a_new_note(self):
		self.refused([self.pick(1, self.soup), self.pick(2, self.penne), self.pick(3, self.cola, 3)])

	def test_a_dish_held_back_by_the_waiter_is_not_paid_before_it_goes(self):
		frappe.db.set_value(
			"Sales Invoice Item",
			{"parent": self.order, "item_code": self.penne},
			"kds_status",
			"Waiting",
			update_modified=False,
		)

		self.refused([self.pick(2, self.penne)])

	def test_an_order_that_holds_a_payment_is_refused(self):
		frappe.db.set_value("Sales Invoice", self.order, "paid_amount", 5, update_modified=False)

		self.refused([self.pick(1, self.soup)])

	def test_a_discount_on_the_whole_ticket_is_refused(self):
		frappe.db.set_value("Sales Invoice", self.order, "discount_amount", 2, update_modified=False)

		self.refused([self.pick(1, self.soup)])

	def test_another_note_that_does_not_exist_is_refused(self):
		self.refused([self.pick(1, self.soup)], to_note=4)

	def test_the_note_the_lines_are_on_is_no_other_note(self):
		self.refused([self.pick(1, self.soup)], to_note=1)

	def test_a_submitted_invoice_is_refused(self):
		paid = self.save([self.line(self.soup, "Delivered")], restaurant_note=2)
		self.pay(paid, note=2, status="Delivered")

		with self.assertRaises(frappe.ValidationError):
			self.move([self.pick(1, self.soup)], invoice=paid)


class TestTheWayBack(SplitCase):
	def test_the_lines_of_the_new_note_go_back_and_the_empty_note_is_deleted_quietly(self):
		answer = self.move([self.pick(1, self.soup), self.pick(2, self.penne)])
		before = self.rows_of(answer["invoice"])

		with patch("pos_next.api.kitchen_events.kitchen_void") as void:
			back = self.move(
				[self.pick(1, self.soup), self.pick(2, self.penne)], to_note=1, invoice=answer["invoice"]
			)

		void.assert_not_called()
		self.assertEqual(
			(back["invoice"], back["note"], back["from_note"], back["deleted"]), (self.order, 1, 2, True)
		)
		self.assertFalse(frappe.db.exists("Sales Invoice", answer["invoice"]))
		self.assertEqual(self.open_drafts(), [self.order])
		self.assertEqual(
			sorted(row.item_code for row in self.rows_of(self.order)),
			sorted([self.soup, self.penne, self.cola]),
		)
		for row in before:
			kept = next(r for r in self.rows_of(self.order) if r.item_code == row.item_code)
			self.assertEqual((kept.kds_status, kept.kds_batch), (row.kds_status, row.kds_batch))
		self.assertEqual(self.status_of_table(), "Occupied")

	def test_the_printers_are_told_the_lines_go_back_and_that_nothing_stays_on_the_note_they_leave(self):
		answer = self.move([self.pick(1, self.soup), self.pick(2, self.penne)])
		told = []

		with patch("pos_next.api.kitchen_events._listeners", return_value=[lambda *args: told.append(args)]):
			self.move("all", to_note=1, invoice=answer["invoice"])

		self.assertEqual(len(told), 1)
		source, target, lines, left = told[0]
		self.assertEqual((source, target), (answer["invoice"], self.order))
		self.assertEqual(sorted(line.item_code for line in lines), sorted([self.soup, self.penne]))
		self.assertEqual(left, [], "the note is gone: no line stays on it")

	def test_the_word_all_brings_back_every_line_of_the_note(self):
		answer = self.move([self.pick(1, self.soup), self.pick(3, self.cola, 2)])

		back = self.move("all", to_note=1, invoice=answer["invoice"])

		self.assertTrue(back["deleted"])
		self.assertEqual(self.open_drafts(), [self.order])
		self.assertEqual(sum(flt(row.qty) for row in self.rows_of(self.order)), 1 + 1 + 3)

	def test_the_word_all_needs_a_note_to_go_to(self):
		with self.assertRaises(frappe.ValidationError):
			self.move("all")

	def test_a_line_cut_in_two_comes_back_as_its_own_row_with_the_units_it_took(self):
		answer = self.move([self.pick(3, self.cola, 1)])

		self.move([self.pick(1, self.cola, 1)], to_note=1, invoice=answer["invoice"])

		cola = [row for row in self.rows_of(self.order) if row.item_code == self.cola]
		self.assertEqual(sum(flt(row.qty) for row in cola), 3)
		self.assertEqual(sum(flt(row.kds_ready_qty) for row in cola), 2)
		self.assertEqual(sum(flt(row.kds_delivered_qty) for row in cola), 1)


class TestWhoMayMoveLines(SplitCase):
	def refused_to(self, user):
		with as_role(user), self.assertRaises(frappe.PermissionError):
			restaurant_api.move_lines_to_note(self.order, [self.pick(1, self.soup)])
		self.assertEqual(self.open_drafts(), [self.order])

	def test_the_waiter_of_the_till_may(self):
		answer = self.move([self.pick(1, self.soup)])

		self.assertEqual(answer["note"], 2)

	def test_a_till_manager_may(self):
		with as_role("till_manager"):
			answer = restaurant_api.move_lines_to_note(self.order, [self.pick(1, self.soup)])

		self.assertEqual(answer["note"], 2)

	def test_a_desk_account_that_works_at_no_till_is_refused(self):
		_user(OUTSIDER, ["Blogger"], "System User")

		self.refused_to(OUTSIDER)

	def test_a_portal_account_and_a_visitor_are_refused(self):
		_user(PORTAL, [CASHIER_ROLE], "Website User")
		for user in (PORTAL, "Guest"):
			with self.subTest(user=user):
				self.refused_to(user)

	def test_a_till_of_another_restaurant_cannot_move_the_lines_of_this_one(self):
		self.make_till(self.fx.other_profile, self.b)

		with (
			self.at_the_till_of(self.fx.other_profile),
			self.waiter(),
			self.assertRaises(frappe.PermissionError),
		):
			restaurant_api.move_lines_to_note(self.order, [self.pick(1, self.soup)])

		self.assertEqual(self.open_drafts(), [self.order])
