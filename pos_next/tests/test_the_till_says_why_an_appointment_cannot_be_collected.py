# //// Neoffice — added file (no upstream equivalent).
"""A cashier who cannot collect an appointment is told why (30.12.2026).

A till whose settings named a warehouse deleted since answered « This till does not take appointments »: false, and the error was nowhere, its row of the Error Log
having gone with the refused request. Three cases are told apart, played with the role of the persona `cashier`:

- the site has nothing to say for this till: it does not take appointments, and nothing is logged;
- the reservation broke, or Frappe did not find what a sale names, and a setting of the till is gone: the cashier reads which one, by its label and its name;
- the reservation broke for another reason: she reads that an error came up, never what the code says of it.

A broken reservation is written to the error log in a way the rollback of the request does not undo. What the reservation refuses in its own words, and a right it
refuses, reach the cashier as they are and are not logged.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role, make_persona
from frappe.tests.utils import FrappeTestCase

from pos_next.api import appointments
from pos_next.tests.test_till_writes_need_the_till import OTHER_TILL, TILL, _till_fixture, _user

ME = "pos_next.tests.test_the_till_says_why_an_appointment_cannot_be_collected"
GONE = "_Test Warehouse nobody has"
WHAT_THE_CODE_SAYS = "cannot unpack non-iterable NoneType object"
NOT_WORKED_HERE = "does not take appointments"
UNEXPECTED = "unexpected error"
LOG = "insert_queue_for_Error Log"


def nothing_to_say(*args, **kwargs):
	return None


def breaks(*args, **kwargs):
	raise TypeError(WHAT_THE_CODE_SAYS)


def finds_nothing(*args, **kwargs):
	frappe.throw(f"Could not find Price List: {GONE}", frappe.LinkValidationError)


def refuses(*args, **kwargs):
	frappe.throw("This appointment is already collected.")


def refuses_the_right(*args, **kwargs):
	frappe.throw("Not permitted", frappe.PermissionError)


def a_day_of_hers(pos_profile, date=None):
	return {"visibility": "all", "people": [{"appointments": [{"booking": "BKG-1"}]}], "unassigned": []}


class TestTheTillSaysWhyAnAppointmentCannotBeCollected(FrappeTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		self.addCleanup(frappe.set_user, "Administrator")
		_user(TILL, ["POSNext Cashier"], "System User")
		_user(OTHER_TILL, ["Blogger"], "System User")
		self.fx = _till_fixture()
		self.cashier = make_persona("cashier")
		profile = frappe.get_doc("POS Profile", self.fx.profile)
		profile.append("applicable_for_users", {"user": self.cashier})
		profile.save(ignore_permissions=True)
		frappe.db.set_value("POS Settings", {"pos_profile": self.fx.profile}, "enable_appointments", 1)
		frappe.local.message_log = []

	def site_has(self, **hooks):
		"""The hooks the site declares (`draft="breaks"`), every other one of the salon being empty: the real site's own are not under test here."""
		table = {
			getattr(appointments, name): []
			for name in dir(appointments)
			if name.endswith("_HOOK") and isinstance(getattr(appointments, name), str)
		}
		table.update({hook: [] for hook in appointments.LEGACY_HOOKS.values()})
		table.update(
			{getattr(appointments, f"{name.upper()}_HOOK"): [f"{ME}.{path}"] for name, path in hooks.items()}
		)
		real = frappe.get_hooks

		def get_hooks(hook=None, *args, **kwargs):
			return table[hook] if hook in table else real(hook, *args, **kwargs)

		patcher = patch("frappe.get_hooks", side_effect=get_hooks)
		patcher.start()
		self.addCleanup(patcher.stop)

	def the_till_lost(self, field, name=GONE):
		frappe.db.set_value("POS Profile", self.fx.profile, field, name)

	def collect(self):
		"""What the cashier reads when she presses « Collect », and the calls that wrote to the error log."""
		with patch("frappe.log_error") as logged, as_role("cashier"):
			with self.assertRaises(frappe.ValidationError) as caught:
				appointments.take_appointment("BKG-1", self.fx.profile)
		return str(caught.exception), logged.call_args_list

	def test_a_till_the_site_has_nothing_to_say_for_does_not_take_appointments(self):
		self.site_has(draft="nothing_to_say")

		said, logged = self.collect()

		self.assertIn(NOT_WORKED_HERE, said)
		self.assertEqual(logged, [])

	def test_a_warehouse_that_is_gone_is_named_to_the_cashier(self):
		self.site_has(draft="breaks")
		self.the_till_lost("warehouse")

		said, logged = self.collect()

		self.assertIn(GONE, said)
		self.assertIn("Warehouse", said)
		self.assertNotIn(NOT_WORKED_HERE, said)
		self.assertNotIn(WHAT_THE_CODE_SAYS, said)
		self.assertEqual([call.args[0] for call in logged], ["The appointments hook failed"])
		self.assertIn(WHAT_THE_CODE_SAYS, logged[0].args[1])

	def test_every_setting_a_sale_is_made_with_is_looked_at(self):
		self.site_has(draft="breaks")
		for field in ("selling_price_list", "customer", "cost_center", "write_off_account"):
			with self.subTest(field=field):
				kept = frappe.db.get_value("POS Profile", self.fx.profile, field)
				self.the_till_lost(field, f"{GONE} {field}")
				said, _logged = self.collect()
				self.assertIn(f"{GONE} {field}", said)
				self.the_till_lost(field, kept)

	def test_a_setting_frappe_does_not_find_is_said_as_the_till_says_it(self):
		self.site_has(draft="finds_nothing")
		kept = frappe.db.get_value("POS Profile", self.fx.profile, "selling_price_list")
		self.the_till_lost("selling_price_list")

		said, logged = self.collect()

		self.assertIn("This till is set to use", said)
		self.assertIn(GONE, said)
		self.assertNotIn("Could not find", said + str(frappe.local.message_log))
		self.assertEqual(len(logged), 1)

		# The till has all it needs: what is gone is the appointment's, and Frappe names it
		self.the_till_lost("selling_price_list", kept)
		said, logged = self.collect()
		self.assertIn("Could not find", said)
		self.assertEqual(logged, [])

	def test_an_error_nobody_expected_is_said_without_what_the_code_says(self):
		self.site_has(draft="breaks")

		said, logged = self.collect()

		self.assertIn(UNEXPECTED, said)
		for word in (WHAT_THE_CODE_SAYS, "TypeError", "Traceback", ME, NOT_WORKED_HERE):
			self.assertNotIn(word, said)
		self.assertEqual(len(logged), 1)

	def test_what_is_written_to_the_error_log_outlives_the_refused_request(self):
		self.site_has(draft="breaks")
		before = frappe.cache.llen(LOG)
		frappe.db.savepoint("the_request")

		with as_role("cashier"), self.assertRaises(appointments.ReservationBroke):
			appointments.take_appointment("BKG-1", self.fx.profile)
		frappe.db.rollback(save_point="the_request")

		self.assertEqual(frappe.cache.llen(LOG), before + 1)
		row = json.loads(frappe.cache.lrange(LOG, -1, -1)[0])
		row = row[0] if isinstance(row, list) else row
		self.assertEqual(row["method"], "The appointments hook failed")
		self.assertIn(WHAT_THE_CODE_SAYS, row["error"])

	def test_a_right_refused_stays_a_refusal_and_a_refusal_in_words_is_passed_on(self):
		# The till has lost its warehouse too: a refusal is never dressed up as a breakdown
		self.the_till_lost("warehouse")
		self.site_has(draft="refuses_the_right")
		with patch("frappe.log_error") as logged, as_role("cashier"):
			with self.assertRaises(frappe.PermissionError) as caught:
				appointments.take_appointment("BKG-1", self.fx.profile)
		self.assertNotIn(GONE, str(caught.exception))
		logged.assert_not_called()

		self.site_has(draft="refuses")
		said, logged = self.collect()
		self.assertIn("already collected", said)
		self.assertNotIn(GONE, said)
		self.assertEqual(logged, [])

	def test_who_may_not_work_the_till_is_told_nothing_of_its_settings(self):
		self.site_has(draft="breaks")
		self.the_till_lost("warehouse")

		for user in ("Guest", OTHER_TILL):
			with self.subTest(user=user), patch("frappe.log_error"):
				frappe.set_user(user)
				try:
					with self.assertRaises(frappe.PermissionError) as caught:
						appointments.take_appointment("BKG-1", self.fx.profile)
				finally:
					frappe.set_user("Administrator")
				self.assertNotIn(GONE, str(caught.exception))

	def test_a_day_that_breaks_is_no_refused_right_and_nothing_is_collected(self):
		self.site_has(day="breaks", draft="refuses")

		said, logged = self.collect()

		self.assertIn(UNEXPECTED, said)
		self.assertNotIn("already collected", said)
		self.assertEqual(len(logged), 1)

	def test_a_day_that_breaks_does_not_say_that_somebody_else_has_the_appointment(self):
		self.site_has(day="breaks", claim="refuses")

		with (
			patch("frappe.log_error"),
			patch.object(appointments, "_my_sales_people", return_value={"Anna"}),
			as_role("cashier"),
		):
			with self.assertRaises(appointments.ReservationBroke) as caught:
				appointments.claim_appointment("BKG-1", self.fx.profile)

		self.assertIn(UNEXPECTED, str(caught.exception))

	def test_the_other_gestures_say_it_too(self):
		till, at = self.fx.profile, "2026-11-10 16:00:00"
		gestures = {
			"check_move": lambda: appointments.check_appointment_move("BKG-1", till, at),
			"move": lambda: appointments.move_appointment("BKG-1", till, at),
			"cancel": lambda: appointments.cancel_appointment("BKG-1", till),
			"time_action": lambda: appointments.clock_appointment("BKG-1", till, "pause"),
			"cabin_check": lambda: appointments.check_appointment_cabin("BKG-1", till, "Cabin"),
			"cabin_change": lambda: appointments.change_appointment_cabin("BKG-1", till, "Cabin"),
			"variant_change": lambda: appointments.change_appointment_variant("BKG-1", till, "Long"),
			"repeat": lambda: appointments.repeat_appointment("BKG-1", till, 4, count=2),
			"customer": lambda: appointments.set_appointment_customer("BKG-1", till, self.fx.customer),
			"slots": lambda: appointments.get_slots(till, "2026-11-10", [{"item_code": self.fx.item}]),
			"book": lambda: appointments.book_appointment(
				till, self.fx.customer, [{"item_code": self.fx.item}], at
			),
		}
		for hook, gesture in gestures.items():
			with self.subTest(gesture=hook):
				self.site_has(day="a_day_of_hers", **{hook: "breaks"})
				with patch("frappe.log_error") as logged, as_role("cashier"):
					with self.assertRaises(appointments.ReservationBroke) as caught:
						gesture()
				self.assertIn(UNEXPECTED, str(caught.exception))
				self.assertEqual(logged.call_count, 1)

	def test_a_sale_already_booked_is_told_nothing_of_a_day_that_breaks(self):
		self.site_has(day="breaks", sold="refuses")

		with patch("frappe.log_error") as logged, as_role("cashier"):
			appointments.after_a_sale("BKG-1", "ACC-SINV-1", self.fx.profile, True)

		self.assertEqual([call.args[0] for call in logged.call_args_list], ["The appointments hook failed"])
		self.assertEqual(frappe.local.message_log, [])
