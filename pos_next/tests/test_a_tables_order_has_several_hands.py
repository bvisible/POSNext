# //// Neoffice — added file (no upstream equivalent).
"""A table's order has several hands on it (NeoResto, 24.12.2026): what a till saves is joined to what the others did of it since the till read it.

Two waiters with the same table open wiped each other's dishes, a waiter wiped what a guest had just ordered from his phone, and a pad back from a cut of the
network would have done it with an older cart. The suite pins the merge itself (`pos_next.restaurant.shared_orders.joined_lines`), then the save of the till with
real orders: a till opens a table (`open_table`), others change it, the till validates.

The suite builds its own restaurant, till, menu and orders and rolls everything back. Whoever acts is the waiter of the till (neoffice-maintenance#2125).
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase
from frappe.utils import cint, flt

from pos_next.api import invoices
from pos_next.api import restaurant as restaurant_api
from pos_next.restaurant import shared_orders
from pos_next.tests.test_the_notes_of_a_table import TENDERED, NotesCase
from pos_next.tests.test_till_writes_need_the_till import TILL, _sale

A_SEND = "7e1f0c9a-0b1d-4c7e-9f55-3f2d8a6b1c01:s1"


def row(name, item, qty=1, **more):
	return {"name": name, "item_code": item, "item_name": item, "qty": qty, **more}


def line(item, qty=1, rows=(), **more):
	return {"item_code": item, "item_name": item, "qty": qty, "order_rows": list(rows), **more}


class TestTheMerge(FrappeTestCase):
	"""`joined_lines`: nothing is read from the database and nothing is written."""

	def joined(self, lines, read, stored):
		lines, added, removed = shared_orders.joined_lines(lines, read, stored)
		return (
			[(entry["item_code"], entry["qty"], entry.get("name")) for entry in lines],
			[(dish["item_code"], dish["qty"]) for dish in added],
			[(dish["item_code"], dish["qty"]) for dish in removed],
		)

	def test_nothing_changed_elsewhere_writes_what_the_till_shows(self):
		lines = [line("soup", rows=["r1"]), line("cola", rows=["newrow00001"])]

		self.assertEqual(
			self.joined(lines, {"r1": 1}, [row("r1", "soup")]),
			([("soup", 1, "r1"), ("cola", 1, "newrow00001")], [], []),
		)

	def test_a_dish_somebody_else_added_stays_after_the_line_it_follows(self):
		lines = [line("soup", rows=["r1"]), line("cola", rows=["newrow00001"])]

		self.assertEqual(
			self.joined(lines, {"r1": 1}, [row("r1", "soup"), row("r2", "penne", 2)]),
			([("soup", 1, "r1"), ("penne", 2, "r2"), ("cola", 1, "newrow00001")], [("penne", 2)], []),
		)

	def test_the_order_somebody_else_began_comes_before_the_tills_own_lines(self):
		self.assertEqual(
			self.joined([line("cola", rows=["newrow00001"])], {}, [row("r1", "soup"), row("r2", "penne")]),
			([("soup", 1, "r1"), ("penne", 1, "r2"), ("cola", 1, "newrow00001")], [("soup", 1), ("penne", 1)], []),
		)

	def test_a_line_the_waiter_took_off_goes_and_the_others_stay(self):
		self.assertEqual(
			self.joined([line("cola", rows=["r2"])], {"r1": 1, "r2": 1}, [row("r1", "soup"), row("r2", "cola"), row("r3", "penne")]),
			([("cola", 1, "r2"), ("penne", 1, "r3")], [("penne", 1)], []),
		)

	def test_a_line_somebody_else_took_off_does_not_come_back(self):
		lines = [line("soup", rows=["r1"]), line("cola", rows=["newrow00001"])]

		self.assertEqual(
			self.joined(lines, {"r1": 1}, []),
			([("cola", 1, "newrow00001")], [], [("soup", 1)]),
		)

	def test_what_the_waiter_added_to_a_line_somebody_else_took_off_is_still_ordered(self):
		"""One soup was read, the waiter makes it three, somebody else took the first one off: the two he added remain, as a line of their own."""
		self.assertEqual(self.joined([line("soup", 3, ["r1"])], {"r1": 1}, []), ([("soup", 2, None)], [], [("soup", 1)]))

	def test_a_quantity_moves_by_what_each_of_them_changed(self):
		# Read 3; somebody else made it 2; this waiter made it 4
		self.assertEqual(
			self.joined([line("soup", 4, ["r1"])], {"r1": 3}, [row("r1", "soup", 2)]),
			([("soup", 3, "r1")], [], [("soup", 1)]),
		)
		# Read 1; somebody else made it 3; this waiter left it
		self.assertEqual(
			self.joined([line("soup", 1, ["r1"])], {"r1": 1}, [row("r1", "soup", 3)]),
			([("soup", 3, "r1")], [("soup", 2)], []),
		)

	def test_a_quantity_both_lowered_is_never_below_nothing(self):
		self.assertEqual(self.joined([line("soup", 1, ["r1"])], {"r1": 3}, [row("r1", "soup", 1)]), ([], [], [("soup", 2)]))

	def test_a_line_of_the_till_that_stands_for_two_rows_counts_both(self):
		self.assertEqual(
			self.joined([line("cola", 3, ["r1", "r2"])], {"r1": 1, "r2": 2}, [row("r1", "cola"), row("r2", "cola", 2)]),
			([("cola", 3, "r1")], [], []),
		)

	def test_the_same_new_line_sent_again_is_one_line(self):
		"""The first send was written and its answer never came: the same cart, sent again, finds its line under the name it gave it."""
		self.assertEqual(
			self.joined([line("cola", 2, ["newrow00001"])], {}, [row("newrow00001", "cola", 1)]),
			([("cola", 2, "newrow00001")], [], []),
		)

	def test_a_name_belongs_to_one_line_only(self):
		lines = [line("soup", 2, ["r1"]), line("soup", 1, ["r1"])]

		self.assertEqual(
			self.joined(lines, {"r1": 3}, [row("r1", "soup", 3)]), ([("soup", 2, "r1"), ("soup", 1, None)], [], [])
		)

	def test_a_half_portion_is_counted_without_the_dust_of_the_sums(self):
		self.assertEqual(
			self.joined([line("ham", 0.3, ["r1"])], {"r1": 0.1 + 0.2}, [row("r1", "ham", 0.3)]), ([("ham", 0.3, "r1")], [], [])
		)

	def test_a_dish_the_kitchen_has_is_as_far_as_the_kitchen_says_not_as_the_till_read_it(self):
		stored = [row("r1", "soup", kds_status="Ready"), row("r2", "penne", kds_status="Pending"), row("r3", "tart", kds_status="Waiting")]
		read = {"r1": 1, "r2": 1, "r3": 1}
		lines = [
			line("soup", rows=["r1"], kds_status="Pending"),
			# Another waiter called this course; this till still holds it back
			line("penne", rows=["r2"], kds_status="Waiting"),
			line("tart", rows=["r3"], kds_status="Pending"),
			line("cola", rows=["newrow00001"], kds_status="Pending"),
		]

		joined, _added, _removed = shared_orders.joined_lines(lines, read, stored)

		self.assertEqual([entry["kds_status"] for entry in joined], ["Ready", "Pending", "Pending", "Pending"])

	def test_a_stored_row_kept_carries_its_values_and_not_its_place(self):
		stored = row("r1", "soup", idx=4, parent="INV-1", kds_status="Preparing", rate=9.5, modified="2026-12-24")

		(kept,), _added, _removed = shared_orders.joined_lines([], {}, [stored])

		self.assertEqual(kept, row("r1", "soup", kds_status="Preparing", rate=9.5))


class TestWhatThePayloadSays(FrappeTestCase):
	def test_a_cart_that_says_nothing_is_no_reading_and_its_lines_name_nothing(self):
		data = {"items": [line("soup", rows=["r1"])]}

		self.assertIsNone(shared_orders.take_the_reading(data))
		self.assertEqual(data, {"items": [{"item_code": "soup", "item_name": "soup", "qty": 1}]})

	def test_the_reading_leaves_the_payload(self):
		data = {"read_order": {"rows": {"r1": "2"}, "customer": "Walk-in"}, "items": []}

		reading = shared_orders.take_the_reading(data)

		self.assertEqual((reading.rows, reading.values), ({"r1": 2.0}, {"customer": "Walk-in"}))
		self.assertEqual(data, {"items": []})

	def test_what_is_no_reading_is_refused(self):
		for said in ([], "r1", {"rows": ["r1"]}, {"rows": {"r 1; drop": 1}}, {"rows": {f"r{n}": 1 for n in range(501)}}):
			with self.subTest(said=str(said)[:40]), self.assertRaises(frappe.ValidationError):
				shared_orders.take_the_reading({"read_order": said, "items": []})
		a_try = {"send_id": A_SEND, "rows": {}}
		for tries in ("s1", {"send_id": A_SEND}, [A_SEND], [{"rows": {}}], [{**a_try, "send_id": "no name"}], [a_try] * (shared_orders.MAX_TRIES + 1)):
			with self.subTest(tries=str(tries)[:40]), self.assertRaises(frappe.ValidationError):
				shared_orders.take_the_reading({"read_order": {"rows": {}, "tries": tries}, "items": []})
		for names in ("r1", [1], ["a b"], [None]):
			with self.subTest(names=names), self.assertRaises(frappe.ValidationError):
				shared_orders.take_the_reading({"read_order": {}, "items": [{"item_code": "soup", "order_rows": names}]})

	def test_a_value_the_cart_only_repeats_is_told_from_one_the_waiter_changed(self):
		reading = shared_orders.Reading({"rows": {}, "restaurant_covers": 2, "customer": "Walk-in", "restaurant_beeper": None})

		self.assertTrue(reading.repeats("restaurant_covers", 2))
		self.assertTrue(reading.repeats("restaurant_beeper", 0))
		self.assertFalse(reading.repeats("restaurant_covers", 4))
		self.assertFalse(reading.repeats("customer", "Dupont"))
		self.assertFalse(reading.repeats("restaurant_table", "T1"), "a value the till did not say it read is written as ever")

	def test_the_name_of_a_send_is_checked(self):
		self.assertIsNone(shared_orders.clean_send(None))
		self.assertEqual(shared_orders.clean_send(A_SEND), A_SEND)
		for value in (5, "short:s1", A_SEND.replace(":s1", ""), A_SEND.replace(":s1", ":d1"), A_SEND + "' or 1=1"):
			with self.subTest(value=value), self.assertRaises(frappe.ValidationError):
				shared_orders.clean_send(value)


class SeveralHandsCase(NotesCase):
	"""A till opens T1, others change its order, the till validates."""

	def cart(self, note=None, table=None):
		"""What a till holds of the table it has just opened: its lines, each naming its row, and what it read."""
		opened = self.opened(note, table)
		return {
			"name": opened["name"],
			"restaurant_table": table or self.table_a,
			"items": [
				self.line(
					item["item_code"],
					item["kds_status"] or "",
					qty=item["qty"],
					rate=item["rate"],
					uom=item["uom"],
					order_rows=[item["name"]],
				)
				for item in opened["items"]
			],
			"read_order": {
				"rows": {item["name"]: item["qty"] for item in opened["items"]},
				"customer": opened.get("customer") or self.fx.customer,
				"restaurant_table": table or self.table_a,
				"restaurant_note": opened["note"],
				"restaurant_covers": opened["covers"],
				"restaurant_beeper": opened["beeper"],
			},
		}

	def new_line(self, item, name=None, **more):
		return self.line(item, order_rows=[name or frappe.generate_hash(length=12)], **more)

	def validate(self, cart, **changes):
		"""« Validate » as the till sends it: the lines of the cart and no word about the payments; the server's answer."""
		payload = _sale(self.fx, kds_status="Pending", **{**cart, **changes})
		payload.pop("payments", None)
		if not payload.get("name"):
			payload.pop("name", None)
		with as_role("cashier", email=TILL):
			return invoices.update_invoice(json.dumps(payload))

	def payment_of(self, cart, **changes):
		"""What the till posts of a table it pays: the whole cart, what it had read, and the order it settles, which is never named as the document of the cart itself."""
		order = cart.get("name")
		cart = {key: value for key, value in cart.items() if key != "name"}
		in_cash = [{"mode_of_payment": self.fx.mode, "amount": TENDERED}]
		return _sale(self.fx, **{"payments": in_cash, **cart, "pays_order": order, **changes})

	def pay_the_cart(self, cart, **changes):
		"""The payment of a table as the till makes it: its draft step, with what the till read, then the submit that names the draft."""
		payload = self.payment_of(cart, **changes)
		with as_role("cashier", email=TILL):
			draft = invoices.update_invoice(json.dumps(payload))
			paid = {"doctype": "Sales Invoice", "name": draft["name"], "restaurant_table": payload["restaurant_table"]}
			invoices.submit_invoice(invoice=json.dumps(paid), data="{}")
		return draft["name"]

	def rows_of(self, order):
		return frappe.get_all(
			"Sales Invoice Item",
			filters={"parent": order},
			fields=["name", "item_code", "qty", "rate", "kds_status", "kds_batch", "kds_sent_at", "kds_ready_qty", "kds_delivered_qty"],
			order_by="idx asc",
		)

	def dishes(self, order):
		return [(r.item_code.replace("_Test SF ", ""), flt(r.qty)) for r in self.rows_of(order)]


class TestTwoWaitersOnOneTable(SeveralHandsCase):
	def test_what_the_other_waiter_added_stays_and_the_till_is_told(self):
		order = self.save([self.line(self.soup)])
		mine, theirs = self.cart(), self.cart()
		theirs["items"].append(self.new_line(self.penne))
		self.validate(theirs)

		mine["items"].append(self.new_line(self.cola))
		answer = self.validate(mine)

		self.assertEqual(self.dishes(order), [("Soup", 1), ("Penne", 1), ("Cola", 1)])
		self.assertEqual(
			answer["changed_elsewhere"],
			{"added": [{"item_code": self.penne, "item_name": self.penne, "qty": 1.0}], "removed": []},
		)

	def test_an_order_nobody_else_touched_says_nothing_and_keeps_the_names_of_its_lines(self):
		order = self.save([self.line(self.soup)])
		before = [r.name for r in self.rows_of(order)]
		cart = self.cart()
		cart["items"].append(self.new_line(self.cola, "tillsown0001"))

		answer = self.validate(cart)

		self.assertNotIn("changed_elsewhere", answer)
		self.assertEqual([r.name for r in self.rows_of(order)], [*before, "tillsown0001"])

	def test_the_dish_the_other_sent_keeps_its_send_and_mine_is_a_send_of_its_own(self):
		order = self.save([self.line(self.soup, "Pending")])
		mine, theirs = self.cart(), self.cart()
		theirs["items"].append(self.new_line(self.cola, kds_status="Pending"))
		self.validate(theirs)
		their_cola = self.rows_of(order)[1]
		frappe.db.set_value(
			"Sales Invoice Item", their_cola.name, {"kds_status": "Preparing", "kds_ready_qty": 1}, update_modified=False
		)

		# The same dish, ordered by both: one is being prepared, the other has just been ordered
		mine["items"].append(self.new_line(self.cola, kds_status="Pending"))
		self.validate(mine)

		soup, first, second = self.rows_of(order)
		self.assertEqual((first.name, first.kds_status, flt(first.kds_ready_qty)), (their_cola.name, "Preparing", 1.0))
		self.assertEqual((first.kds_batch, first.kds_sent_at), (their_cola.kds_batch, their_cola.kds_sent_at))
		self.assertEqual((second.kds_status, flt(second.kds_ready_qty)), ("Pending", 0.0))
		self.assertGreater(cint(second.kds_batch), cint(first.kds_batch), "the kitchen draws it as a send of its own")
		self.assertEqual(soup.kds_status, "Pending")

	def test_the_kitchen_is_told_what_this_save_added_and_no_dish_is_cancelled(self):
		self.save([self.line(self.soup, "Pending")])
		mine, theirs = self.cart(), self.cart()
		theirs["items"].append(self.new_line(self.penne, kds_status="Pending"))
		self.validate(theirs)
		told = []

		def listen(invoice, batch):
			told.append(frappe.flags.kitchen_additions)

		mine["items"].append(self.new_line(self.cola, kds_status="Pending"))
		with patch("pos_next.api.kitchen_events.kitchen_send", listen):
			self.validate(mine)

		self.assertEqual(len(told), 1)
		self.assertIn(self.cola, json.dumps(told[0], default=str))
		self.assertNotIn(self.penne, json.dumps(told[0], default=str))

	def test_what_the_kitchen_did_since_the_till_read_the_order_is_not_undone(self):
		order = self.save([self.line(self.soup, "Pending"), self.line(self.penne, "Waiting"), self.line(self.tart, "Waiting")])
		cart = self.cart()
		with as_role("cashier", email=TILL):
			restaurant_api.update_item_kds_status(order, self.soup, "Ready")
			restaurant_api.update_item_kds_status(order, self.penne, "Preparing")

		cart["items"].append(self.new_line(self.cola, kds_status="Pending"))
		self.validate(cart)

		self.assertEqual([r.kds_status for r in self.rows_of(order)], ["Ready", "Preparing", "Waiting", "Pending"])

	def test_a_dish_i_take_off_goes_though_the_other_added_one(self):
		order = self.save([self.line(self.soup), self.line(self.salad)])
		mine, theirs = self.cart(), self.cart()
		theirs["items"].append(self.new_line(self.penne))
		self.validate(theirs)

		mine["items"].pop(0)
		self.validate(mine)

		self.assertEqual(self.dishes(order), [("Salad", 1), ("Penne", 1)])

	def test_the_last_dish_taken_off_cancels_the_order_and_frees_the_table(self):
		seated = self.cart()
		seated["items"].append(self.new_line(self.soup))
		order = self.validate(seated)["name"]
		mine = self.cart()

		mine["items"] = []
		answer = self.validate(mine)

		self.assertEqual(answer, {"cancelled": True})
		self.assertFalse(frappe.db.exists("Sales Invoice", order))
		self.assertEqual(self.status_of_table(self.table_a), "Empty")

	def test_the_last_dish_i_read_taken_off_leaves_the_one_the_other_added(self):
		order = self.save([self.line(self.soup)])
		mine, theirs = self.cart(), self.cart()
		theirs["items"].append(self.new_line(self.penne))
		self.validate(theirs)

		mine["items"] = []
		answer = self.validate(mine)

		self.assertEqual(answer["name"], order)
		self.assertEqual(self.dishes(order), [("Penne", 1)])

	def test_an_order_that_holds_money_is_not_cancelled_by_its_last_dish(self):
		order = self.save([self.line(self.soup)])  # the drafts of this stage hold a payment, as when a guest paid from his phone
		mine = self.cart()

		mine["items"] = []
		with self.assertRaises(frappe.ValidationError):
			self.validate(mine)

		self.assertEqual(self.dishes(order), [("Soup", 1)])

	def test_the_options_and_the_remark_of_the_others_line_stay(self):
		order = self.save([self.line(self.soup)])
		mine, theirs = self.cart(), self.cart()
		options = json.dumps([{"group": "Side", "option": "Rice", "price": 0}])
		theirs["items"].append(
			self.new_line(self.penne, posa_item_modifiers=options, posa_special_instructions="No onions")
		)
		self.validate(theirs)

		self.validate(mine)

		(_soup, penne) = frappe.get_all(
			"Sales Invoice Item",
			filters={"parent": order},
			fields=["posa_item_modifiers", "posa_special_instructions"],
			order_by="idx asc",
		)
		self.assertEqual((json.loads(penne.posa_item_modifiers), penne.posa_special_instructions), (json.loads(options), "No onions"))

	def test_a_dish_the_other_took_off_does_not_come_back(self):
		order = self.save([self.line(self.soup), self.line(self.salad)])
		mine, theirs = self.cart(), self.cart()
		theirs["items"].pop(0)
		self.validate(theirs)

		mine["items"].append(self.new_line(self.cola))
		answer = self.validate(mine)

		self.assertEqual(self.dishes(order), [("Salad", 1), ("Cola", 1)])
		self.assertEqual([dish["item_code"] for dish in answer["changed_elsewhere"]["removed"]], [self.soup])

	def test_a_line_the_other_lowered_stays_lowered(self):
		order = self.save([self.line(self.soup, qty=3)])
		mine, theirs = self.cart(), self.cart()
		theirs["items"][0]["qty"] = 2
		self.validate(theirs)

		mine["items"].append(self.new_line(self.cola))
		self.validate(mine)

		self.assertEqual(self.dishes(order), [("Soup", 2), ("Cola", 1)])

	def test_two_waiters_who_seat_the_same_empty_table_take_one_order(self):
		mine, theirs = self.cart(), self.cart()
		theirs["items"].append(self.new_line(self.soup))
		order = self.validate(theirs)["name"]

		mine["items"].append(self.new_line(self.cola))
		answer = self.validate(mine)

		self.assertEqual(answer["name"], order)
		self.assertEqual(self.dishes(order), [("Soup", 1), ("Cola", 1)])
		self.assertEqual(self.open_drafts(), [order])

	def test_the_covers_and_the_customer_the_other_set_stay(self):
		order = self.save([self.line(self.soup)])
		regular = self.a_customer("_Test Several Hands Regular")
		mine, theirs = self.cart(), self.cart()
		self.validate(theirs, customer=regular, restaurant_covers=4)

		mine["items"].append(self.new_line(self.cola))
		self.validate(mine)

		self.assertEqual(self.covers_of(order), 4)
		self.assertEqual(frappe.db.get_value("Sales Invoice", order, "customer"), regular)

	def test_what_i_change_myself_is_written(self):
		order = self.save([self.line(self.soup)], restaurant_covers=2)
		regular = self.a_customer("_Test Several Hands Regular")

		self.validate(self.cart(), customer=regular, restaurant_covers=5)

		self.assertEqual(self.covers_of(order), 5)
		self.assertEqual(frappe.db.get_value("Sales Invoice", order, "customer"), regular)

	def a_customer(self, name):
		if not frappe.db.exists("Customer", name):
			copy = frappe.copy_doc(frappe.get_doc("Customer", self.fx.customer))
			copy.update({"customer_name": name, "name": name, "email_id": None, "mobile_no": None})
			copy.flags.ignore_permissions = True
			copy.insert(set_name=name)
		return name

	def test_a_price_agreed_on_the_others_line_is_kept(self):
		order = self.save([self.line(self.soup)])
		mine, theirs = self.cart(), self.cart()
		theirs["items"].append(
			self.new_line(self.penne, rate=8, price_list_rate=10, discount_percentage=20, discount_amount=2)
		)
		self.validate(theirs)
		theirs_total = flt(frappe.db.get_value("Sales Invoice", order, "total"))

		self.validate(mine)

		self.assertEqual([(r.item_code, flt(r.rate)) for r in self.rows_of(order)], [(self.soup, 10.0), (self.penne, 8.0)])
		self.assertEqual(flt(frappe.db.get_value("Sales Invoice", order, "total")), theirs_total)

	def test_an_offered_dish_of_the_other_stays_offered(self):
		order = self.save([self.line(self.soup)])
		mine, theirs = self.cart(), self.cart()
		theirs["items"].append(
			self.new_line(self.tart, rate=0, price_list_rate=10, discount_percentage=100, posa_is_offered=1)
		)
		self.validate(theirs)

		mine["items"].append(self.new_line(self.cola))
		self.validate(mine)

		self.assertEqual(
			[(r.item_code, flt(r.rate)) for r in self.rows_of(order)], [(self.soup, 10.0), (self.tart, 0.0), (self.cola, 10.0)]
		)

	def test_a_cart_that_says_nothing_of_what_it_read_replaces_the_order_as_before(self):
		"""A till that was not reloaded since: it does what it always did."""
		order = self.save([self.line(self.soup)])

		self.save([self.line(self.cola)], order)

		self.assertEqual(self.dishes(order), [("Cola", 1)])


class TestTheOrderMovedOrClosedMeanwhile(SeveralHandsCase):
	def test_an_order_moved_to_another_table_is_not_brought_back(self):
		order = self.save([self.line(self.soup)])
		mine = self.cart()
		with as_role("cashier", email=TILL):
			restaurant_api.move_order_to_table(order, self.table_a2)

		mine["items"].append(self.new_line(self.cola))
		self.validate(mine)

		self.assertEqual(frappe.db.get_value("Sales Invoice", order, "restaurant_table"), self.table_a2)
		self.assertEqual(self.dishes(order), [("Soup", 1), ("Cola", 1)])
		self.assertNotEqual(self.status_of_table(self.table_a), "Occupied", "nobody sits at the table they left")

	def test_an_order_paid_meanwhile_takes_nothing_and_says_so(self):
		order = self.save([self.line(self.soup, "Delivered")])
		mine = self.cart()
		self.pay(order, status="Delivered")

		mine["items"].append(self.new_line(self.cola))
		with self.assertRaises(shared_orders.OrderNoLongerOpenError):
			self.validate(mine)

		self.assertEqual(self.dishes(order), [("Soup", 1)])
		self.assertEqual(self.open_drafts(), [])

	def test_an_order_cancelled_meanwhile_is_not_made_again(self):
		seated = self.cart()
		seated["items"].append(self.new_line(self.soup))
		order = self.validate(seated)["name"]
		mine = self.cart()
		with as_role("cashier", email=TILL):
			restaurant_api.cancel_table_order(order)

		mine["items"].append(self.new_line(self.cola))
		with self.assertRaises(shared_orders.OrderNoLongerOpenError):
			self.validate(mine)

		self.assertEqual(self.open_drafts(), [])

	def test_a_payment_of_an_order_the_other_changed_is_refused_and_changes_nothing(self):
		order = self.save([self.line(self.soup)])
		mine, theirs = self.cart(), self.cart()
		theirs["items"].append(self.new_line(self.penne))
		self.validate(theirs)

		with as_role("cashier", email=TILL), self.assertRaises(shared_orders.OrderChangedError) as refused:
			invoices.update_invoice(json.dumps(self.payment_of(mine)))

		self.assertIn(self.penne, str(refused.exception))
		self.assertEqual(self.dishes(order), [("Soup", 1), ("Penne", 1)])

	def test_a_payment_of_an_order_nobody_changed_goes_on(self):
		order = self.save([self.line(self.soup)])
		payload = self.payment_of(self.cart())

		with as_role("cashier", email=TILL):
			answer = invoices.update_invoice(json.dumps(payload))

		self.assertEqual(answer["name"], order)

	def test_a_payment_of_an_order_paid_meanwhile_is_refused_and_books_nothing(self):
		"""Two waiters have the same bill in front of them and both take the money. A page opened before the update names no order: the rows it had read are on none that is open."""
		order = self.save([self.line(self.soup, "Delivered")])
		mine = self.cart()
		self.pay_the_cart(self.cart())

		for named in (order, None):
			with self.subTest(named=bool(named)), as_role("cashier", email=TILL):
				with self.assertRaises(shared_orders.OrderNoLongerOpenError) as refused:
					invoices.update_invoice(json.dumps(self.payment_of(mine, pays_order=named)))
				self.assertIn("already paid", str(refused.exception))

		self.assertEqual(self.open_drafts(), [])
		self.assertEqual(self.dishes(order), [("Soup", 1)])

	def test_a_payment_finds_its_order_at_the_table_it_was_moved_to(self):
		order = self.save([self.line(self.soup, "Delivered")])
		mine = self.cart()
		with as_role("cashier", email=TILL):
			restaurant_api.move_order_to_table(order, self.table_a2)
		before = self.status_of_table(self.table_a)

		paid = self.pay_the_cart(mine)

		self.assertEqual((paid, frappe.db.get_value("Sales Invoice", order, "docstatus")), (order, 1))
		self.assertEqual(frappe.db.get_value("Sales Invoice", order, "restaurant_table"), self.table_a2)
		self.assertEqual((self.status_of_table(self.table_a), self.status_of_table(self.table_a2)), (before, "Cleaning"))
		self.assertEqual(self.open_drafts(), [])

	def test_the_tip_a_guest_left_is_neither_doubled_nor_told(self):
		order = self.save([self.line(self.soup)])
		cart = self.cart()
		tip = [{"item_code": self.gum, "item_name": self.gum, "qty": 1, "rate": 3}]
		doc = frappe.get_doc("Sales Invoice", order)
		doc.append("items", {**tip[0], "price_list_rate": 3})
		doc.flags.ignore_permissions = True
		doc.save()

		with patch("pos_next.api.invoices._tip_settings_of", return_value={"tip_item": self.gum}):
			answer = self.validate(cart)

		self.assertEqual(self.dishes(order), [("Soup", 1), ("Gum", 1)])
		self.assertNotIn("changed_elsewhere", answer)


class TestTheBillWasAlreadyCharged(SeveralHandsCase):
	"""The card was charged for the bill the guest was shown, and another waiter changed the order in the meantime: a refusal would leave the money taken and no sale. The bill is
	booked as it was charged, and what was ordered since stays to be paid on the table, on a group of its own."""

	def seated(self, *items, **more):
		"""An order sent by this till, with no payment yet, and what the till holds of it when the table is opened again."""
		cart = self.cart()
		cart["items"] = [self.new_line(item, **more) for item in items]
		order = self.validate(cart)["name"]
		return order, self.cart()

	def charged(self, cart):
		return {**cart, "read_order": {**cart["read_order"], "charged": 1}}

	def group_left_on_the_table(self, paid):
		"""The open order left on the table once the bill is paid: `(rank, dishes)`."""
		left = frappe.get_all(
			"Sales Invoice",
			filters={"docstatus": 0, "restaurant_table": self.table_a, "name": ["!=", paid]},
			fields=["name", "restaurant_note", "paid_amount", "discount_amount"],
			order_by="creation asc",
		)
		return [(cint(r.restaurant_note), self.dishes(r.name), flt(r.paid_amount), flt(r.discount_amount)) for r in left]

	def test_what_the_other_added_after_the_charge_stays_to_be_paid_on_the_table(self):
		order, mine = self.seated(self.soup)
		theirs = self.cart()
		theirs["items"].append(self.new_line(self.penne, "theirpenne01"))
		self.validate(theirs)

		payload = self.payment_of(self.charged(mine))
		with as_role("cashier", email=TILL):
			answer = invoices.update_invoice(json.dumps(payload))
			invoices.submit_invoice(
				invoice=json.dumps({"doctype": "Sales Invoice", "name": order, "restaurant_table": self.table_a}),
				data=json.dumps({"draft_total": answer["grand_total"]}),
			)

		self.assertEqual(
			answer["changed_elsewhere"],
			{"added": [{"item_code": self.penne, "item_name": self.penne, "qty": 1.0}], "removed": [], "note": 2},
		)
		self.assertEqual(frappe.db.get_value("Sales Invoice", order, "docstatus"), 1)
		self.assertEqual(self.dishes(order), [("Soup", 1)])
		self.assertEqual(self.group_left_on_the_table(order), [(2, [("Penne", 1)], 0, 0)])
		self.assertEqual(self.status_of_table(self.table_a), "Occupied")

	def test_a_unit_added_to_a_line_after_the_charge_goes_to_the_group_too(self):
		order, mine = self.seated(self.soup)
		theirs = self.cart()
		theirs["items"][0]["qty"] = 3
		self.validate(theirs)

		self.pay_the_cart(self.charged(mine))

		self.assertEqual(self.dishes(order), [("Soup", 1)])
		self.assertEqual(self.group_left_on_the_table(order), [(2, [("Soup", 2)], 0, 0)])

	def test_a_dish_taken_off_after_the_charge_is_on_the_bill_that_was_charged(self):
		order, mine = self.seated(self.soup, self.cola)
		theirs = self.cart()
		theirs["items"].pop()
		self.validate(theirs)

		self.pay_the_cart(self.charged(mine))

		self.assertEqual(self.dishes(order), [("Soup", 1), ("Cola", 1)])
		self.assertEqual(self.group_left_on_the_table(order), [])

	def test_a_dish_held_back_by_the_other_goes_to_the_group_still_held(self):
		order, mine = self.seated(self.soup)
		theirs = self.cart()
		theirs["items"].append(self.new_line(self.tart, status="Waiting"))
		self.validate(theirs)

		self.pay_the_cart(self.charged(mine))

		[(_rank, dishes, _paid, _discount)] = self.group_left_on_the_table(order)
		self.assertEqual(dishes, [("Tart", 1)])
		left = frappe.db.get_value("Sales Invoice", {"docstatus": 0, "restaurant_table": self.table_a}, "name")
		self.assertEqual([r.kds_status for r in self.rows_of(left)], ["Waiting"])

	def test_what_belongs_to_the_bill_stays_on_the_bill(self):
		"""The discount of the bill and the payment of a first try stay with the bill; the group made for the others' dishes owes its own price."""
		order, mine = self.seated(self.soup)
		mine["discount_amount"] = 2
		first_try = self.payment_of(self.charged(mine))
		with as_role("cashier", email=TILL):
			invoices.update_invoice(json.dumps(first_try))
		theirs = self.cart()
		theirs["discount_amount"] = 2
		theirs["items"].append(self.new_line(self.penne))
		self.validate(theirs)

		self.pay_the_cart(self.charged(mine))

		self.assertEqual(flt(frappe.db.get_value("Sales Invoice", order, "discount_amount")), 2)
		self.assertEqual(self.group_left_on_the_table(order), [(2, [("Penne", 1)], 0, 0)])

	def test_a_charged_bill_nobody_changed_is_paid_as_any_other(self):
		order, mine = self.seated(self.soup)

		self.pay_the_cart(self.charged(mine))

		self.assertEqual(self.dishes(order), [("Soup", 1)])
		self.assertEqual(self.group_left_on_the_table(order), [])
		self.assertEqual(self.open_drafts(), [])


class TestTheBillChangesBetweenTheTwoStepsOfAPayment(SeveralHandsCase):
	"""The till saves the bill with its payment, then submits it by its name: a dish added in between, or before a second try, would be booked as unpaid."""

	def test_a_draft_whose_total_moved_is_not_submitted(self):
		order = self.save([self.line(self.soup)])
		mine, theirs = self.cart(), self.cart()
		payload = self.payment_of(mine)
		with as_role("cashier", email=TILL):
			total = invoices.update_invoice(json.dumps(payload))["grand_total"]
		theirs["items"].append(self.new_line(self.penne))
		self.validate(theirs)

		with as_role("cashier", email=TILL), self.assertRaises(shared_orders.OrderChangedError):
			invoices.submit_invoice(
				invoice=json.dumps({"doctype": "Sales Invoice", "name": order}), data=json.dumps({"draft_total": total})
			)

		self.assertEqual(frappe.db.get_value("Sales Invoice", order, "docstatus"), 0)

	def test_a_total_that_is_no_number_is_refused(self):
		order = self.save([self.line(self.soup)])

		for total in ("much", [], {"a": 1}):
			with self.subTest(total=total), as_role("cashier", email=TILL), self.assertRaises(frappe.ValidationError):
				invoices.submit_invoice(
					invoice=json.dumps({"doctype": "Sales Invoice", "name": order}), data=json.dumps({"draft_total": total})
				)


class TestTheSameSendTwice(SeveralHandsCase):
	def test_a_send_whose_answer_was_lost_is_written_once(self):
		cart = self.cart()
		cart["items"].append(self.new_line(self.soup))
		order = self.validate(cart, send_id=A_SEND)["name"]
		sent = len(self.rows_of(order))

		again = self.validate(cart, send_id=A_SEND)

		self.assertEqual((again["already_written"], again["name"]), (True, order))
		self.assertEqual(len(self.rows_of(order)), sent)

	def test_a_dish_taken_off_since_does_not_come_back_with_the_second_try(self):
		cart = self.cart()
		cart["items"] += [self.new_line(self.soup), self.new_line(self.cola)]
		order = self.validate(cart, send_id=A_SEND)["name"]
		theirs = self.cart()
		theirs["items"].pop(0)
		self.validate(theirs)

		self.validate(cart, send_id=A_SEND)

		self.assertEqual(self.dishes(order), [("Cola", 1)])

	def test_a_refused_send_may_be_sent_again_under_its_name(self):
		order = self.save([self.line(self.soup)])
		cart = self.cart()
		cart["items"].append(self.new_line(self.cola))
		frappe.db.savepoint("before_the_refusal")
		with patch("pos_next.api.invoices._save_draft", side_effect=frappe.ValidationError("sold out")):
			with self.assertRaises(frappe.ValidationError):
				self.validate(cart, send_id=A_SEND)
		# What the end of a refused request does
		frappe.db.rollback(save_point="before_the_refusal")

		self.validate(cart, send_id=A_SEND)

		self.assertEqual(self.dishes(order), [("Soup", 1), ("Cola", 1)])

	def test_the_same_new_lines_without_a_send_name_are_written_once_too(self):
		"""A till that could not keep its send: the lines name themselves."""
		cart = self.cart()
		cart["items"].append(self.new_line(self.soup))
		order = self.validate(cart)["name"]

		self.validate(cart)

		self.assertEqual(self.dishes(order), [("Soup", 1)])

	def test_a_first_send_tried_again_after_the_bill_was_paid_makes_no_second_order(self):
		cart = self.cart()
		cart["items"].append(self.new_line(self.soup, kds_status="Delivered"))
		self.validate(cart)
		self.pay_the_cart(self.cart())

		with self.assertRaises(shared_orders.OrderNoLongerOpenError):
			self.validate(cart)

		self.assertEqual(self.open_drafts(), [])

	def test_a_line_that_names_a_row_of_another_table_leaves_that_table_alone(self):
		other = self.save([self.line(self.penne)], restaurant_table=self.table_a2)
		(their_row,) = self.rows_of(other)
		cart = self.cart()
		cart["items"] += [self.new_line(self.soup), self.new_line(self.cola, their_row.name)]

		order = self.validate(cart)["name"]

		self.assertEqual(self.dishes(other), [("Penne", 1)])
		self.assertEqual(self.dishes(order), [("Soup", 1)])

	def test_the_traces_of_a_fortnight_ago_go_and_the_others_stay(self):
		old, fresh, checkout = A_SEND, A_SEND.replace(":s1", ":s2"), A_SEND.replace(":s1", ":d1")
		for key in (old, fresh, checkout):
			self.assertFalse(shared_orders.already_written(key))
		long_ago = frappe.utils.add_days(frappe.utils.now_datetime(), -(shared_orders.SENDS_KEPT_DAYS + 1))
		for key in (old, checkout):
			frappe.db.set_value("Offline Invoice Sync", {"offline_id": key}, "creation", long_ago, update_modified=False)

		shared_orders.purge_old_sends()

		left = frappe.get_all("Offline Invoice Sync", filters={"offline_id": ["in", [old, fresh, checkout]]}, pluck="offline_id")
		self.assertCountEqual(left, [fresh, checkout])


class TestATryNobodyAnswered(SeveralHandsCase):
	"""The waiter went on with the same cart after a send whose answer never came. The next one names it, with the order as that send had made it (`read_order.tries`): the site alone knows whether
	it was written. Measured against what the till had first read, the changes of that send were made a second time."""

	def setUp(self):
		super().setUp()
		self.order = self.save([self.line(self.soup, qty=3)], restaurant_covers=2)
		self.first = self.cart()

	def cart_with(self, soups, *others, tries=(), **changes):
		"""The cart as it stands at one « Validate »: the soups it had read, now `soups`, and the lines added since."""
		soup = {**self.first["items"][0], "qty": soups}
		reading = {**self.first["read_order"], "tries": [self.as_a_try(one) for one in tries]}
		return {**self.first, "items": [soup, *others], "read_order": reading, **changes}

	def as_a_try(self, cart):
		"""What the next send says of this one."""
		rows = {name: line["qty"] for line in cart["items"] for name in line["order_rows"]}
		said = {key: value for key, value in cart["read_order"].items() if key != "tries"}
		return {**said, "restaurant_covers": cart.get("restaurant_covers", 2), "rows": rows, "send_id": cart["send_id"]}

	def named(self, number):
		return A_SEND.replace(":s1", f":s{number}")

	def test_what_it_had_changed_is_not_changed_twice(self):
		tried = self.cart_with(2, send_id=self.named(1))
		self.validate(tried)

		self.validate(self.cart_with(2, self.new_line(self.cola), tries=[tried], send_id=self.named(2)))

		self.assertEqual(self.dishes(self.order), [("Soup", 2), ("Cola", 1)])

	def test_one_that_never_arrived_never_will(self):
		tried = self.cart_with(2, send_id=self.named(1))
		self.validate(self.cart_with(1, self.new_line(self.cola), tries=[tried], send_id=self.named(2)))
		self.assertEqual(self.dishes(self.order), [("Soup", 1), ("Cola", 1)])

		late = self.validate(tried)

		self.assertTrue(late["already_written"])
		self.assertEqual(self.dishes(self.order), [("Soup", 1), ("Cola", 1)])

	def test_the_last_one_that_was_written_is_what_the_cart_goes_on_from(self):
		cola = self.new_line(self.cola)
		written = self.cart_with(2, cola, send_id=self.named(1))
		lost = self.cart_with(5, cola, tries=[written], send_id=self.named(2))
		again = self.cart_with(4, cola, tries=[written, lost], send_id=self.named(3))
		self.validate(written)

		self.validate(again)
		self.assertEqual(self.dishes(self.order), [("Soup", 4), ("Cola", 1)])

		self.validate(self.cart_with(1, tries=[written, lost, again], send_id=self.named(4)))
		self.assertEqual(self.dishes(self.order), [("Soup", 1)])

	def test_a_dish_it_had_added_goes_when_the_waiter_took_it_off_since(self):
		for arrived in (True, False):
			with self.subTest(arrived=arrived):
				tried = self.cart_with(3, self.new_line(self.cola), send_id=self.named(5 + arrived))
				if arrived:
					self.validate(tried)

				self.validate(self.cart_with(3, tries=[tried], send_id=self.named(7 + arrived)))

				self.assertEqual(self.dishes(self.order), [("Soup", 3)])

	def test_what_a_colleague_did_since_is_joined_and_told(self):
		tried = self.cart_with(2, send_id=self.named(1), restaurant_covers=4)
		self.validate(tried)
		theirs = self.cart()
		theirs["items"][0]["qty"] = 3
		theirs["items"].append(self.new_line(self.penne))
		self.validate(theirs, restaurant_covers=5)

		answer = self.validate(self.cart_with(2, self.new_line(self.cola), tries=[tried], send_id=self.named(2), restaurant_covers=4))

		self.assertEqual(self.dishes(self.order), [("Soup", 3), ("Penne", 1), ("Cola", 1)])
		self.assertEqual([(dish["item_code"], dish["qty"]) for dish in answer["changed_elsewhere"]["added"]], [(self.soup, 1), (self.penne, 1)])
		self.assertEqual(self.covers_of(self.order), 5, "the waiter only repeats the number his first send had set")

	def test_one_refused_leaves_the_earlier_ones_as_they_were(self):
		tried = self.cart_with(2, send_id=self.named(1))
		again = self.cart_with(1, tries=[tried], send_id=self.named(2))
		frappe.db.savepoint("before_the_refusal")
		with patch("pos_next.api.invoices.standardize_pricing_rules", side_effect=frappe.ValidationError("sold out")):
			with self.assertRaises(frappe.ValidationError):
				self.validate(again)
		# What the end of a refused request does
		frappe.db.rollback(save_point="before_the_refusal")

		self.assertNotIn("already_written", self.validate(tried))
		self.assertEqual(self.dishes(self.order), [("Soup", 2)])


class TestAGuestAndAWaiter(SeveralHandsCase):
	def test_what_a_guest_ordered_from_the_phone_stays_when_the_waiter_validates(self):
		"""The guest's lines are appended to the stored order while the waiter has the table open."""
		order = self.save([self.line(self.soup)])
		mine = self.cart()
		doc = frappe.get_doc("Sales Invoice", order)
		doc.append(
			"items",
			{"item_code": self.tart, "item_name": self.tart, "qty": 1, "rate": 10, "price_list_rate": 10, "kds_status": "Waiting", "kds_batch": 7},
		)
		doc.flags.ignore_permissions = True
		doc.save()

		mine["items"].append(self.new_line(self.cola))
		self.validate(mine)

		self.assertEqual(self.dishes(order), [("Soup", 1), ("Tart", 1), ("Cola", 1)])
		guests = self.rows_of(order)[1]
		self.assertEqual((guests.kds_status, cint(guests.kds_batch)), ("Waiting", 7), "the waiter still has to accept it")
