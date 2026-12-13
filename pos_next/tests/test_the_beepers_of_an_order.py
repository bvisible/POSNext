# //// Neoffice — added file (no upstream equivalent).
"""The beepers of an order (NeoResto, layer 1): which number was handed to the guest, and which numbers are free.

At the counter, or at a table that is served with one, the waiter hands the guest a beeper and gives the order its number. The number
lives on the order's open draft Sales Invoice, in the hidden Custom Field `restaurant_beeper`. A restaurant chooses `beeper_mode` (no
beepers by default; or a button of the order's header; or the number asked when a table is opened) and says how many it owns
(`beeper_count`, 20 by default); the till then offers the numbers that are free. The suite pins:

- the field (hidden, read-only, Int), the two settings (no beepers by default, listed in the till's settings screen, the restaurant's own);
- the three choices of `beeper_mode` (what each one says to the server, what a word nobody knows means, what the save refuses);
- the rules of a number (`beepers.clean`, `ensure_free`): 1 to 99, 0 or nothing for none, refused when the restaurant uses no beepers,
  owns fewer, or when another open order holds it; an order keeps its own number;
- the till's save (`update_invoice`): a payload that carries the number stores it, one that does not leaves it alone, a refused
  number stores nothing; a payment never frees nor rewrites it by itself (the invoice is submitted: its beeper is in no one's hand);
- `set_order_beeper` and `get_beepers`: the waiter changing the number from the header, the numbers the window offers, with the
  rights of the till's other acts;
- what is read back: `open_table` (`beeper`).

The suite builds its own restaurants, tills, menu and orders (those of `test_service_families`) and rolls everything back. The people it
acts as are the waiter (the cashier of the till) and the restaurant's administrator, never Administrator, who only prepares the scenery
(neoffice-maintenance#2125).
"""

import json
from unittest.mock import patch

import frappe

# //// Neoffice — the people a test acts as (neoffice-maintenance#2125).
from frappe.tests.roles import as_role
from frappe.utils import cint

from pos_next import hooks
from pos_next.api import invoices
from pos_next.api import restaurant as restaurant_api
from pos_next.restaurant import beepers, devices, service_families
from pos_next.restaurant import settings as restaurant_config
from pos_next.tests.test_service_families import ServiceCase
from pos_next.tests.test_till_writes_need_the_till import CASHIER_ROLE, TILL, _sale, _user
from pos_next.till_settings import registry

OUTSIDER = "beepers-outsider@yopmail.com"
# What no beeper can be: negative, too many, not a number, not a whole number, a truth value
NOT_A_BEEPER = (-1, 100, "abc", 2.5, True)


class BeepersCase(ServiceCase):
	"""Restaurant A with its table T1, its till and its menu; its beepers are off until a test switches them on."""

	def setUp(self):
		super().setUp()
		# The waiter works at the till of restaurant A, whatever shift the site's test data leaves open for the account that runs the suite
		at_the_till = self.at_the_till_of(self.fx.profile)
		at_the_till.start()
		self.addCleanup(at_the_till.stop)
		self.table_a2 = self.make_table(self.a, self.room_a, table_name="T2")

	def waiter(self):
		"""The cashier of the till: whoever opens a table and takes its order."""
		return as_role("cashier", email=TILL)

	def uses_beepers(self, count=5, restaurant=None, mode=beepers.WHEN_A_TABLE_IS_OPENED):
		"""Restaurant A (or the one named) hands out `count` beepers: the administrator chooses it, as in the till's settings."""
		with as_role("client_admin"):
			restaurant_api.save_restaurant_settings(
				{"beeper_mode": mode, "beeper_count": count}, restaurant=restaurant or self.a
			)

	def save(self, lines=None, name=None, **changes):
		"""One save of the till (update_invoice) of an order, as the waiter; the order's name."""
		lines = [self.line(self.soup)] if lines is None else lines
		with self.waiter():
			return super().save(lines, name, **changes)

	def beeper_of(self, order):
		# The column is an Int, NOT NULL: no beeper is stored as 0, which every read maps back to None
		return cint(frappe.db.get_value("Sales Invoice", order, "restaurant_beeper")) or None

	def modified_of(self, order):
		return frappe.db.get_value("Sales Invoice", order, "modified")


class TestTheFieldAndTheSettings(BeepersCase):
	def test_the_order_has_a_hidden_read_only_whole_number_after_the_covers(self):
		field = frappe.get_meta("Sales Invoice").get_field("restaurant_beeper")

		self.assertEqual((field.fieldtype, field.hidden, field.read_only), ("Int", 1, 1))
		self.assertEqual(field.no_copy, 1, "a copy of an order is another guest")
		fixtures = frappe.get_file_json(frappe.get_app_path("pos_next", "fixtures", "custom_field.json"))
		shipped = next(row for row in fixtures if row["name"] == "Sales Invoice-restaurant_beeper")
		self.assertEqual(
			(shipped["dt"], shipped["fieldname"], shipped["insert_after"]),
			("Sales Invoice", "restaurant_beeper", "restaurant_covers"),
		)

	def test_the_field_is_listed_among_the_custom_fields_the_app_exports(self):
		self.assertIn("Sales Invoice-restaurant_beeper", hooks._custom_field_names)

	def test_a_restaurant_that_never_chose_uses_no_beepers(self):
		meta = frappe.get_meta("Restaurant")

		self.assertEqual(meta.get_field("beeper_mode").default, beepers.NO_BEEPERS)
		self.assertEqual(frappe.db.get_value("Restaurant", self.a, "beeper_mode"), beepers.NO_BEEPERS)
		with self.waiter():
			settings = restaurant_api.get_restaurant_settings(self.a)
		self.assertEqual(settings["beeper_mode"], beepers.NO_BEEPERS)

	def test_each_restaurant_has_its_own_choice(self):
		self.uses_beepers(7)

		with self.waiter():
			one = restaurant_api.get_restaurant_settings(self.a)
			other = restaurant_api.get_restaurant_settings(self.b)

		self.assertEqual((one["beeper_mode"], one["beeper_count"]), (beepers.WHEN_A_TABLE_IS_OPENED, 7))
		self.assertEqual(other["beeper_mode"], beepers.NO_BEEPERS)

	def test_the_three_choices_are_the_options_of_the_field_in_this_order(self):
		options = frappe.get_meta("Restaurant").get_field("beeper_mode").options.split("\n")

		self.assertEqual(options, [beepers.NO_BEEPERS, beepers.ON_A_BUTTON, beepers.WHEN_A_TABLE_IS_OPENED])

	def test_each_choice_says_whether_beepers_are_used(self):
		for value, used in (
			(beepers.NO_BEEPERS, False),
			(beepers.ON_A_BUTTON, True),
			(beepers.WHEN_A_TABLE_IS_OPENED, True),
		):
			with self.subTest(mode=value):
				self.assertEqual(beepers.enabled({"beeper_mode": value}), used)
				self.assertEqual(beepers.mode({"beeper_mode": value}), value)

	def test_nothing_chosen_or_a_word_nobody_knows_is_no_beepers(self):
		for settings in (
			None,
			{},
			{"beeper_mode": None},
			{"beeper_mode": ""},
			{"beeper_mode": "Always"},
			{"beeper_mode": 1},
		):
			with self.subTest(settings=settings):
				self.assertEqual(beepers.mode(settings), beepers.NO_BEEPERS)
				self.assertFalse(beepers.enabled(settings))

	def test_a_word_that_is_not_a_choice_is_refused_by_the_save(self):
		with as_role("client_admin"), self.assertRaises(frappe.ValidationError):
			restaurant_api.save_restaurant_settings({"beeper_mode": "Always"}, restaurant=self.a)

		self.assertEqual(frappe.db.get_value("Restaurant", self.a, "beeper_mode"), beepers.NO_BEEPERS)

	def test_the_settings_save_takes_them_among_the_restaurants_own_settings(self):
		for name in ("beeper_mode", "beeper_count"):
			self.assertIn(name, restaurant_config.RESTAURANT_ONLY_SETTINGS)
			self.assertNotIn(name, restaurant_config.SETTINGS_FIELDS)

	def test_they_are_listed_in_the_restaurant_tab_group_tables_for_a_restaurant_till(self):
		for name, widget in (("beeper_mode", "select"), ("beeper_count", "int")):
			with self.subTest(setting=name):
				setting = registry.get(name)

				self.assertEqual(setting.doctype, registry.RESTAURANT)
				self.assertEqual((setting.group, setting.tab), ("tables", "restaurant"))
				self.assertEqual(setting.till, registry.RESTAURANT_TILL)
				self.assertEqual(setting.widget, widget)
				self.assertEqual(setting.applies, registry.APPLIES_RESTAURANT)
				self.assertTrue(str(setting.help))

	def test_the_count_is_read_as_twenty_unless_said_and_never_above_ninety_nine(self):
		self.assertEqual(beepers.count(None), 20)
		self.assertEqual(beepers.count({}), 20)
		self.assertEqual(beepers.count({"beeper_count": 0}), 20)
		self.assertEqual(beepers.count({"beeper_count": 12}), 12)
		self.assertEqual(beepers.count({"beeper_count": 500}), 99)


class TestTheRulesOfANumber(BeepersCase):
	def test_a_number_is_a_whole_number_from_one_to_ninety_nine(self):
		for sent, expected in ((1, 1), (99, 99), ("12", 12), (" 7 ", 7), (4.0, 4)):
			with self.subTest(sent=sent):
				self.assertEqual(beepers.clean(sent), expected)

	def test_zero_nothing_and_an_empty_text_mean_none(self):
		for none in (0, "0", None, "", "  "):
			with self.subTest(sent=none):
				self.assertIsNone(beepers.clean(none))

	def test_anything_else_is_refused(self):
		for sent in (*NOT_A_BEEPER, [3], {"a": 1}, "1e1", "\uff11\uff12"):
			with self.subTest(sent=sent), self.assertRaises(frappe.ValidationError):
				beepers.clean(sent)

	def test_a_restaurant_that_uses_none_refuses_every_number(self):
		with self.assertRaises(frappe.ValidationError):
			beepers.ensure_free(self.a, 3)

	def test_no_number_needs_no_check(self):
		beepers.ensure_free(self.a, None)

	def test_a_number_above_what_the_restaurant_owns_is_refused(self):
		self.uses_beepers(5)

		beepers.ensure_free(self.a, 5)
		with self.assertRaises(frappe.ValidationError):
			beepers.ensure_free(self.a, 6)

	def test_a_number_in_a_guests_hand_is_refused_to_another_order_but_not_to_its_own(self):
		self.uses_beepers(5)
		order = self.save(restaurant_beeper=3)

		beepers.ensure_free(self.a, 3, order)
		with self.assertRaises(frappe.ValidationError):
			beepers.ensure_free(self.a, 3)
		with self.assertRaises(frappe.ValidationError):
			beepers.ensure_free(self.a, 3, "some other order")

	def test_the_beepers_of_another_restaurant_are_not_this_ones(self):
		self.uses_beepers(5)
		self.uses_beepers(5, self.b)
		self.make_till(self.fx.other_profile, self.b)
		order = self.save(restaurant_beeper=3)

		self.assertEqual(beepers.taken(self.a), {3: order})
		self.assertEqual(beepers.taken(self.b), {})
		beepers.ensure_free(self.b, 3)


class TestTheTillsSaveKeepsTheNumber(BeepersCase):
	def setUp(self):
		super().setUp()
		self.uses_beepers(5)

	def test_an_order_saved_with_the_number_keeps_it(self):
		order = self.save(restaurant_beeper=3)

		self.assertEqual(self.beeper_of(order), 3)

	def test_a_counter_order_with_no_table_keeps_it_too(self):
		order = self.save(restaurant_table=None, restaurant_beeper=2)

		self.assertEqual(self.beeper_of(order), 2)

	def test_an_order_saved_without_the_key_has_none(self):
		order = self.save()

		self.assertIsNone(self.beeper_of(order))

	def test_a_later_save_without_the_key_leaves_the_number_alone(self):
		order = self.save(restaurant_beeper=3)

		again = self.save([self.line(self.soup, "Pending"), self.line(self.penne)], name=order)

		self.assertEqual(again, order)
		self.assertEqual(self.beeper_of(order), 3, "never overwritten with nothing")

	def test_a_later_save_with_the_same_number_is_no_conflict(self):
		order = self.save(restaurant_beeper=3)

		self.save(name=order, restaurant_beeper=3)

		self.assertEqual(self.beeper_of(order), 3)

	def test_a_later_save_with_a_new_number_changes_it_and_frees_the_old_one(self):
		order = self.save(restaurant_beeper=3)

		self.save(name=order, restaurant_beeper=4)

		self.assertEqual(self.beeper_of(order), 4)
		self.assertEqual(beepers.free(self.a), [1, 2, 3, 5])

	def test_zero_nothing_and_an_empty_text_take_the_beeper_back(self):
		order = self.save(restaurant_beeper=3)
		for none in (0, "0", None, ""):
			with self.subTest(sent=none):
				self.save(name=order, restaurant_beeper=3)
				self.assertEqual(self.beeper_of(order), 3)

				self.save(name=order, restaurant_beeper=none)

				self.assertIsNone(self.beeper_of(order))

	def test_a_number_may_be_sent_as_text(self):
		order = self.save(restaurant_beeper="4")

		self.assertEqual(self.beeper_of(order), 4)

	def test_a_number_nobody_can_hold_is_refused_and_the_stored_one_stays(self):
		order = self.save(restaurant_beeper=3)

		for sent in NOT_A_BEEPER:
			with self.subTest(sent=sent):
				with self.assertRaises(frappe.ValidationError):
					self.save(name=order, restaurant_beeper=sent)
				self.assertEqual(self.beeper_of(order), 3)

	def test_a_number_nobody_can_hold_creates_no_order(self):
		before = frappe.db.count("Sales Invoice", {"restaurant_table": self.table_a2})

		for sent in NOT_A_BEEPER:
			with self.subTest(sent=sent), self.assertRaises(frappe.ValidationError):
				self.save(restaurant_table=self.table_a2, restaurant_beeper=sent)

		self.assertEqual(frappe.db.count("Sales Invoice", {"restaurant_table": self.table_a2}), before)

	def test_a_beeper_that_is_with_another_order_is_refused_and_nothing_is_stored(self):
		first = self.save(restaurant_beeper=3)

		with self.assertRaises(frappe.ValidationError):
			self.save(restaurant_table=self.table_a2, restaurant_beeper=3)

		self.assertEqual(self.beeper_of(first), 3)
		self.assertEqual(beepers.taken(self.a), {3: first})

	def test_a_number_above_what_the_restaurant_owns_is_refused(self):
		with self.assertRaises(frappe.ValidationError):
			self.save(restaurant_beeper=6)

	def test_a_restaurant_that_uses_no_beepers_refuses_a_number(self):
		with as_role("client_admin"):
			restaurant_api.save_restaurant_settings({"beeper_mode": beepers.NO_BEEPERS}, restaurant=self.a)

		with self.assertRaises(frappe.ValidationError):
			self.save(restaurant_beeper=3)

	def test_the_callers_own_payload_is_not_touched(self):
		payload = _sale(
			self.fx, items=[self.line(self.soup)], restaurant_table=self.table_a, restaurant_beeper=4
		)

		with self.waiter():
			name = invoices.update_invoice(payload)["name"]

		self.assertEqual(self.beeper_of(name), 4)
		self.assertEqual(payload["restaurant_beeper"], 4)


class TestThePaymentFreesTheBeeper(BeepersCase):
	def setUp(self):
		super().setUp()
		self.uses_beepers(5)

	def pay(self, order, **changes):
		"""The payment of the order as the till sends it (submit_invoice)."""
		payload = _sale(
			self.fx,
			name=order,
			restaurant_table=self.table_a,
			items=[self.line(self.soup, "Pending")],
			payments=[{"mode_of_payment": self.fx.mode, "amount": 10}],
			**changes,
		)
		with as_role("cashier", email=TILL):
			return invoices.submit_invoice(invoice=json.dumps(payload), data="{}")

	def test_a_paid_order_keeps_its_number_and_the_beeper_is_free_again(self):
		order = self.save(restaurant_beeper=3)
		self.assertEqual(beepers.taken(self.a), {3: order})

		self.pay(order, restaurant_beeper=3)

		self.assertEqual(frappe.db.get_value("Sales Invoice", order, "docstatus"), 1)
		self.assertEqual(beepers.taken(self.a), {}, "the guest brought it back with the payment")
		self.assertEqual(beepers.free(self.a), [1, 2, 3, 4, 5])

	def test_the_next_order_may_take_the_number_of_a_paid_one(self):
		order = self.save(restaurant_beeper=3)
		self.pay(order, restaurant_beeper=3)

		again = self.save(restaurant_table=self.table_a2, restaurant_beeper=3)

		self.assertEqual(self.beeper_of(again), 3)


class TestChangingTheBeeperOfAnOrder(BeepersCase):
	def setUp(self):
		super().setUp()
		self.uses_beepers(5)
		self.order = self.save(restaurant_beeper=3)

	def set_beeper(self, beeper, order=...):
		"""The waiter changes the number of the order (the setUp's unless another is named, whatever it is: None and "" included)."""
		with self.waiter():
			return restaurant_api.set_order_beeper(self.order if order is ... else order, beeper)

	def test_it_writes_the_number_and_says_it(self):
		answer = self.set_beeper(4)

		self.assertEqual(answer, {"beeper": 4})
		self.assertEqual(self.beeper_of(self.order), 4)

	def test_it_takes_a_number_written_as_text_as_the_web_sends_it(self):
		self.assertEqual(self.set_beeper("2"), {"beeper": 2})
		self.assertEqual(self.beeper_of(self.order), 2)

	def test_the_same_number_again_is_no_change_and_no_error(self):
		self.assertEqual(self.set_beeper(3), {"beeper": 3})

	def test_zero_nothing_and_an_empty_text_take_the_beeper_back(self):
		for none in (0, "0", None, ""):
			with self.subTest(sent=none):
				self.set_beeper(4)

				self.assertEqual(self.set_beeper(none), {"beeper": None})
				self.assertIsNone(self.beeper_of(self.order))

	def test_it_works_for_a_counter_order_that_sits_at_no_table(self):
		counter = self.save(restaurant_table=None)

		self.assertEqual(self.set_beeper(2, counter), {"beeper": 2})
		self.assertEqual(self.beeper_of(counter), 2)

	def test_the_order_is_not_touched_otherwise(self):
		"""Handing a beeper is no change of the order the kitchen should read as new: its modification time stays."""
		before = self.modified_of(self.order)

		self.set_beeper(5)

		self.assertEqual(self.modified_of(self.order), before)

	def test_a_beeper_that_is_with_another_order_is_refused_and_the_stored_one_stays(self):
		other = self.save(restaurant_table=self.table_a2, restaurant_beeper=4)

		with self.assertRaises(frappe.ValidationError):
			self.set_beeper(4)

		self.assertEqual(self.beeper_of(self.order), 3)
		self.assertEqual(self.beeper_of(other), 4)

	def test_a_number_nobody_can_hold_is_refused_and_the_stored_one_stays(self):
		for sent in (*NOT_A_BEEPER, 6):
			with self.subTest(sent=sent), self.assertRaises(frappe.ValidationError):
				self.set_beeper(sent)
			self.assertEqual(self.beeper_of(self.order), 3)

	def test_a_restaurant_that_uses_no_beepers_refuses_a_number(self):
		with as_role("client_admin"):
			restaurant_api.save_restaurant_settings({"beeper_mode": beepers.NO_BEEPERS}, restaurant=self.a)

		with self.assertRaises(frappe.ValidationError):
			self.set_beeper(4)

		self.assertEqual(self.beeper_of(self.order), 3)

	def test_a_submitted_order_has_no_beeper_to_change(self):
		frappe.db.set_value("Sales Invoice", self.order, "docstatus", 1, update_modified=False)

		with self.assertRaises(frappe.ValidationError):
			self.set_beeper(4)

		self.assertEqual(self.beeper_of(self.order), 3)

	def test_a_name_nobody_knows_is_not_found(self):
		for name in ("_Test Beepers no such invoice", "", None):
			with (
				self.subTest(name=name),
				self.assertRaises((frappe.DoesNotExistError, frappe.ValidationError)),
			):
				self.set_beeper(4, name)

	def test_a_value_that_is_no_name_is_refused_and_touches_nothing(self):
		with self.assertRaises((frappe.DoesNotExistError, frappe.ValidationError, frappe.PermissionError)):
			self.set_beeper(4, {"name": self.order})

		self.assertEqual(self.beeper_of(self.order), 3)

	def test_it_tells_the_screens_after_it_commits(self):
		with (
			patch.object(frappe, "publish_realtime") as publish,
			patch.object(frappe.db, "commit") as commit,
		):
			self.set_beeper(4)

		self.assertEqual(commit.call_count, 1)
		self.assertEqual({call.args[0] for call in publish.call_args_list}, {"kds_update", "table_update"})

	def test_a_refusal_tells_no_screen_and_commits_nothing(self):
		with (
			patch.object(frappe, "publish_realtime") as publish,
			patch.object(frappe.db, "commit") as commit,
			self.assertRaises(frappe.ValidationError),
		):
			self.set_beeper(100)

		publish.assert_not_called()
		commit.assert_not_called()

	def test_it_waits_for_the_lock_a_save_of_the_till_takes_on_the_lines(self):
		with patch.object(service_families, "stored_lines", wraps=service_families.stored_lines) as read:
			self.set_beeper(4)

		read.assert_called_once()
		self.assertEqual(read.call_args.args[0], self.order)
		self.assertTrue(read.call_args.kwargs.get("lock"))

	def test_it_is_a_post_only_endpoint_the_web_serves_and_no_tablet_calls(self):
		self.assertIn(restaurant_api.set_order_beeper, frappe.whitelisted)
		self.assertEqual(
			list(frappe.allowed_http_methods_for_whitelisted_func[restaurant_api.set_order_beeper]), ["POST"]
		)
		self.assertNotIn("pos_next.api.restaurant.set_order_beeper", devices.TABLET_METHODS)


class TestWhoMayChangeTheBeeper(BeepersCase):
	def setUp(self):
		super().setUp()
		self.uses_beepers(5)
		self.order = self.save(restaurant_beeper=3)

	def refused_to(self, user):
		with as_role(user), self.assertRaises(frappe.PermissionError):
			restaurant_api.set_order_beeper(self.order, 4)
		self.assertEqual(self.beeper_of(self.order), 3)

	def test_the_waiter_of_the_till_may(self):
		with self.waiter():
			answer = restaurant_api.set_order_beeper(self.order, 4)

		self.assertEqual(answer, {"beeper": 4})

	def test_a_till_manager_may_at_any_till(self):
		with as_role("till_manager"):
			answer = restaurant_api.set_order_beeper(self.order, 5)

		self.assertEqual(answer, {"beeper": 5})

	def test_a_desk_account_that_works_at_no_till_is_refused(self):
		_user(OUTSIDER, ["Blogger"], "System User")

		self.refused_to(OUTSIDER)

	def test_a_visitor_and_an_account_that_is_no_desk_account_are_refused(self):
		self.refused_to("Guest")
		_user("beepers-portal@yopmail.com", [CASHIER_ROLE], "Website User")
		with patch("pos_next.api.cash_entry.is_desk_account", return_value=False):
			self.refused_to("beepers-portal@yopmail.com")

	def test_a_till_of_another_restaurant_cannot_hand_the_beepers_of_this_one(self):
		self.make_till(self.fx.other_profile, self.b)

		with (
			self.at_the_till_of(self.fx.other_profile),
			self.waiter(),
			self.assertRaises(frappe.PermissionError),
		):
			restaurant_api.set_order_beeper(self.order, 4)

		self.assertEqual(self.beeper_of(self.order), 3)


class TestWhatTheTillReads(BeepersCase):
	def get(self, user=None):
		with self.waiter():
			return restaurant_api.get_beepers(self.fx.profile)

	def test_a_restaurant_that_uses_none_says_so_and_offers_no_number(self):
		self.assertEqual(self.get(), {"enabled": False, "count": 0, "taken": {}, "free": []})

	def test_a_restaurant_that_uses_them_offers_the_free_numbers_and_says_who_holds_the_others(self):
		self.uses_beepers(4)
		order = self.save(restaurant_beeper=2)

		answer = self.get()

		self.assertEqual(answer["enabled"], True)
		self.assertEqual(answer["count"], 4)
		self.assertEqual(answer["taken"], {"2": order})
		self.assertEqual(answer["free"], [1, 3, 4])

	def test_a_paid_order_no_longer_holds_its_number(self):
		self.uses_beepers(4)
		order = self.save(restaurant_beeper=2)
		frappe.db.set_value("Sales Invoice", order, "docstatus", 1, update_modified=False)

		self.assertEqual(self.get()["free"], [1, 2, 3, 4])

	def test_a_visitor_is_refused(self):
		with as_role("Guest"), self.assertRaises(frappe.PermissionError):
			restaurant_api.get_beepers(self.fx.profile)

	def test_a_table_reopened_gives_back_its_beeper(self):
		self.uses_beepers(5)
		order = self.save(restaurant_beeper=3)

		with self.waiter():
			opened = restaurant_api.open_table(self.table_a, self.fx.profile)

		self.assertEqual((opened["name"], opened["is_new"], opened["beeper"]), (order, False, 3))

	def test_a_table_reopened_with_none_given_reads_none_not_zero(self):
		self.save()

		with self.waiter():
			opened = restaurant_api.open_table(self.table_a, self.fx.profile)

		self.assertIn("beeper", opened)
		self.assertIsNone(opened["beeper"])

	def test_a_table_with_no_order_yet_says_none_in_the_same_shape(self):
		with self.waiter():
			opened = restaurant_api.open_table(self.table_a2, self.fx.profile)

		self.assertTrue(opened["is_new"])
		self.assertIn("beeper", opened)
		self.assertIsNone(opened["beeper"])


class TestWhatTheKitchenScreensRead(BeepersCase):
	"""The kitchen, the pass and the takeaway screen name the beeper on each order's card: the number the kitchen calls when it leaves."""

	def kitchen(self):
		with self.waiter():
			return {row["name"]: row for row in restaurant_api.get_kds_orders(restaurant=self.a)}

	def at_the_pass(self, order):
		frappe.db.set_value(
			"Sales Invoice Item",
			{"parent": order},
			{"preparation_station": self.station_a, "kds_status": "Ready"},
			update_modified=False,
		)
		with self.waiter():
			return {row["name"]: row for row in restaurant_api.get_runner_orders(restaurant=self.a)}

	def takeaway(self):
		with self.waiter():
			return {row["name"]: row for row in restaurant_api.get_takeaway_orders(restaurant=self.a)}

	def test_the_kitchen_card_of_a_table_carries_its_beeper(self):
		self.uses_beepers(6)
		order = self.save(restaurant_table=self.table_a, restaurant_beeper=4)

		self.assertEqual(self.kitchen()[order]["beeper"], 4)

	def test_an_order_without_a_beeper_says_none_in_the_same_shape(self):
		order = self.save(restaurant_table=self.table_a)

		card = self.kitchen()[order]

		self.assertIn("beeper", card)
		self.assertIsNone(card["beeper"])

	def test_each_card_carries_the_beeper_of_its_own_order(self):
		self.uses_beepers(6)
		one = self.save(restaurant_table=self.table_a, restaurant_beeper=2)
		two = self.save(restaurant_table=self.table_a2, restaurant_beeper=5)
		three = self.save(restaurant_table=self.make_table(self.a, self.room_a, table_name="T3"))

		cards = self.kitchen()

		self.assertEqual((cards[one]["beeper"], cards[two]["beeper"], cards[three]["beeper"]), (2, 5, None))

	def test_a_list_of_cards_reads_the_beepers_once_not_once_per_card(self):
		self.uses_beepers(6)
		for table, number in ((self.table_a, 1), (self.table_a2, 2)):
			self.save(restaurant_table=table, restaurant_beeper=number)

		with patch.object(beepers, "read", wraps=beepers.read) as read, self.waiter():
			cards = restaurant_api.get_kds_orders(restaurant=self.a)

		self.assertEqual(len(cards), 2)
		read.assert_called_once()

	def test_the_pass_card_carries_it_too(self):
		self.uses_beepers(6)
		order = self.save(restaurant_table=self.table_a, restaurant_beeper=3)

		self.assertEqual(self.at_the_pass(order)[order]["beeper"], 3)

	def test_the_takeaway_screen_carries_it_too(self):
		self.uses_beepers(6)
		order = self.save(is_takeaway=1, takeaway_number="T-001", restaurant_beeper=6)

		self.assertEqual(self.takeaway()[order]["beeper"], 6)

	def test_a_beeper_given_back_is_no_beeper_on_the_card(self):
		self.uses_beepers(6)
		order = self.save(restaurant_table=self.table_a, restaurant_beeper=4)
		with self.waiter():
			restaurant_api.set_order_beeper(order, 0)

		self.assertIsNone(self.kitchen()[order]["beeper"])

	def test_an_order_paid_but_still_at_the_kitchen_keeps_its_beeper_on_the_card(self):
		# The number is the guest's until the dishes leave: paying frees it for the next guest, it does not take it off the kitchen's card
		self.uses_beepers(6)
		order = self.save(restaurant_table=self.table_a, restaurant_beeper=4)
		frappe.db.set_value("Sales Invoice", order, "docstatus", 1, update_modified=False)

		self.assertEqual(beepers.read([order]), {order: 4})
