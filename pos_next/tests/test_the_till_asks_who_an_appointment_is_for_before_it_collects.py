# //// Neoffice — added file (no upstream equivalent).
"""Somebody books by phone, a name and a number, and has no customer file; the day they come, the till asks who they are before it collects (29.12.2026).

The reservation notes the person, makes the customer or takes the one the house has, and writes; the till asks and shows. The suite plays the till's side with
stand-ins for the hooks, as the real cashier:

- that a visitor, a portal account and the cashier of another till are refused before any hook is called, and that nothing is done while the tick is off;
- that an appointment is booked for a person where no customer is named, and that the reservation is given only what the window asks;
- that the customer, or those who have the number already, are read as the window reads them, and that a site that answers nothing is said;
- that the till offers it only where the hook is declared AND the site says it notes people.
"""

from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

from pos_next.api import appointments
from pos_next.tests.test_the_till_offers_every_sales_person_and_marks_the_cashiers_own import (
	_forget_the_people_of_the_suite,
)
from pos_next.tests.test_till_writes_need_the_till import (
	CASHIER_ROLE,
	OTHER_TILL,
	PORTAL,
	TILL,
	_till_fixture,
	_user,
)

ME = "pos_next.tests.test_the_till_asks_who_an_appointment_is_for_before_it_collects"
SITE = {}
HOOKS = {
	"customer_of": appointments.CUSTOMER_HOOK,
	"book": appointments.BOOK_HOOK,
	"runs": appointments.TILL_CAPABILITIES_HOOK,
}
PERSON = {
	"first_name": "Daniela",
	"last_name": "Rey",
	"mobile_no": "+41790416207",
	"email_id": "",
}
MADE = {
	"customer": "CUST-9",
	"customer_name": "Daniela Rey",
	"mobile_no": "+41790416207",
	"email_id": "",
	"secret": 1,
}


def customer_of(*args, **kwargs):
	SITE.setdefault("calls", []).append(("customer_of", args, kwargs))
	return SITE.get("answer")


def book(*args, person=None):
	"""`person` is named: what was added to the contract since is given to a function that takes it only (`_first_answer`)."""
	SITE.setdefault("calls", []).append(("book", args, {"person": person} if person else {}))
	return {"booking": "BKG-7", "starts_at": "2026-11-10 15:30:00"}


def runs(*args):
	return SITE.get("runs")


class TestTheTillAsksWhoAnAppointmentIsFor(FrappeTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		SITE.clear()
		self.addCleanup(SITE.clear)
		self.addCleanup(frappe.set_user, "Administrator")
		_user(TILL, [CASHIER_ROLE, "Sales User"], "System User")
		_user(OTHER_TILL, ["Blogger"], "System User")
		_user(PORTAL, ["Customer"], "Website User")
		self.fx = _till_fixture()
		_forget_the_people_of_the_suite()
		self.addCleanup(_forget_the_people_of_the_suite)
		self.tick(True)
		self.site_has("customer_of", "book", "runs")

	def tick(self, on):
		frappe.db.set_value("POS Settings", {"pos_profile": self.fx.profile}, "enable_appointments", int(on))

	def site_has(self, *names):
		"""The hooks the site declares; every other one of the appointments is empty."""
		table = {getattr(appointments, name): [] for name in dir(appointments) if name.endswith("_HOOK")}
		table.update({hook: [f"{ME}.{name}"] if name in names else [] for name, hook in HOOKS.items()})
		table.update({hook: [] for hook in appointments.LEGACY_HOOKS.values()})
		real = frappe.get_hooks

		def get_hooks(hook=None, *args, **kwargs):
			return table[hook] if hook in table else real(hook, *args, **kwargs)

		patcher = patch("frappe.get_hooks", side_effect=get_hooks)
		patcher.start()
		self.addCleanup(patcher.stop)

	def as_the_cashier(self, method, *args, user=TILL, **kwargs):
		frappe.set_user(user)
		try:
			return method(*args, **kwargs)
		finally:
			frappe.set_user("Administrator")

	def say(self, user=TILL, **said):
		return self.as_the_cashier(
			appointments.set_appointment_customer, "BKG-1", self.fx.profile, user=user, **said
		)

	def test_who_does_not_hold_this_till_is_refused_before_the_reservation_hears_of_it(self):
		SITE["answer"] = MADE
		for user in ("Guest", PORTAL, OTHER_TILL):
			with self.subTest(user=user), self.assertRaises(frappe.PermissionError):
				self.say(user=user, person=PERSON)
		self.tick(False)
		with self.assertRaises(frappe.ValidationError):
			self.say(person=PERSON)
		self.assertNotIn("calls", SITE)

	def test_the_customer_is_made_with_what_the_window_asks_and_nothing_else(self):
		SITE["answer"] = MADE
		said = self.say(person=frappe.as_json({**PERSON, "confirmed": 1, "customer_group": "VIP"}))

		self.assertEqual(
			said,
			{key: value for key, value in MADE.items() if key != "secret"} | {"email_id": None, "told": None},
		)
		typed = {**PERSON, "confirmed": 1, "no_email": 0, "email_kept": 0}
		self.assertEqual(SITE["calls"], [("customer_of", ("BKG-1", self.fx.profile, None, typed), {})])

	def test_the_question_of_a_missing_address_is_the_sites_and_its_answer_goes_back(self):
		asked = {"title": "No address", "lines": [{"text": "Ask for it.", "strong": 1}, "?"], "back": "Enter it"}
		SITE["answer"] = {"address": {**asked, "none": "They have none", "secret": 1}}
		self.assertEqual(
			self.say(person=PERSON),
			{
				"address": {
					"title": "No address",
					"lines": [{"text": "Ask for it.", "strong": True}],
					"suggestion": "",
					"back": "Enter it",
					"none": "They have none",
					"use": "",
					"keep": "",
				}
			},
		)
		# what is explained is read to its end, however long the site's sentence is (they were cut at 140 characters)
		long = "Without one, quotations and invoices cannot be sent to this customer. " * 5 + "The end."
		SITE["answer"] = {"address": {**asked, "lines": [{"text": long}]}}
		self.assertEqual(self.say(person=PERSON)["address"]["lines"], [{"text": long, "strong": False}])
		SITE["answer"] = {**MADE, "told": long}
		self.assertEqual(self.say(person={**PERSON, "no_email": 1})["told"], long)
		self.assertEqual(SITE["calls"][-1][1][3]["no_email"], 1)

	def test_a_customer_of_the_house_is_given_alone(self):
		SITE["answer"] = MADE
		self.say(customer=self.fx.customer, person=PERSON)
		self.assertEqual(SITE["calls"][0][1], ("BKG-1", self.fx.profile, self.fx.customer, None))

	def test_whoever_has_the_number_already_is_said(self):
		known = {"name": "CUST-1", "customer_name": "Paul Rey", "mobile_no": "+41790416207"}
		SITE["answer"] = {"duplicates": [{**known, "why": "mobile", "disabled": 0}, "not a row"]}
		self.assertEqual(self.say(person=PERSON), {"duplicates": [known]})

	def test_nobody_said_and_a_site_that_answers_nothing_are_refused(self):
		for said in ({}, {"person": "{}"}, {"person": {"first_name": " "}}, {"person": ["Daniela"]}):
			with self.subTest(said), self.assertRaises(frappe.ValidationError):
				self.say(**said)
		self.assertNotIn("calls", SITE)
		with self.assertRaises(frappe.ValidationError):
			self.say(person=PERSON)

	def test_an_appointment_is_booked_for_somebody_who_is_no_customer(self):
		person = frappe.as_json({"name": "Daniela Rey", "phone": "079 041 62 07", "lead": "CRM-LEAD-1"})
		row = self.as_the_cashier(
			appointments.book_appointment,
			self.fx.profile,
			None,
			[{"item_code": self.fx.item}],
			"2026-11-10 15:30",
			notify=0,
			person=person,
		)
		self.assertEqual(row["booking"], "BKG-7")
		_name, args, kwargs = SITE["calls"][0]
		self.assertIsNone(args[1])
		self.assertEqual(kwargs, {"person": {"name": "Daniela Rey", "phone": "079 041 62 07"}})

	def test_a_customer_named_is_booked_as_ever_and_nobody_at_all_is_refused(self):
		chain = [{"item_code": self.fx.item}]
		self.as_the_cashier(
			appointments.book_appointment,
			self.fx.profile,
			self.fx.customer,
			chain,
			"2026-11-10 15:30",
			person={"name": "Daniela Rey"},
		)
		self.assertEqual((SITE["calls"][0][1][1], SITE["calls"][0][2]), (self.fx.customer, {}))
		for person in (None, "", {}, {"name": "", "phone": ""}):
			with self.subTest(person), self.assertRaises(frappe.ValidationError):
				self.as_the_cashier(
					appointments.book_appointment,
					self.fx.profile,
					None,
					chain,
					"2026-11-10 15:30",
					person=person,
				)
		self.assertEqual(len(SITE["calls"]), 1)

	def test_the_person_of_a_row_is_read_as_the_window_reads_them(self):
		said = {"name": "Daniela Rey", "phone": "+41790416207", "email": None, "lead": "CRM-LEAD-1"}
		self.assertEqual(
			appointments._noted(said), {"name": "Daniela Rey", "phone": "+41790416207", "email": ""}
		)
		for nobody in (None, "Daniela", ["Daniela"]):
			self.assertIsNone(appointments._noted(nobody))

	def test_what_tells_the_customer_of_a_change_is_read_as_yes_or_no(self):
		said = {"email": "a@neoemail.ch", "sms": True, "phone": "+41790416207"}
		self.assertEqual(appointments._told_by(said), {"email": False, "sms": True})
		self.assertEqual(appointments._told_by({"email": 1}), {"email": True, "sms": False})
		for unsaid in (None, "sms", ["sms"]):
			self.assertIsNone(appointments._told_by(unsaid), "an older reservation says nothing")

	def test_the_till_offers_it_where_the_hook_is_declared_and_the_site_notes_people(self):
		for declared, answer, expected in (
			(("customer_of", "runs"), {"noted": True}, True),
			(("customer_of", "runs"), {"noted": False}, False),
			(("customer_of", "runs"), None, False),
			(("runs",), {"noted": True}, False),
		):
			with self.subTest(declared=declared, answer=answer):
				self.site_has(*declared)
				SITE["runs"] = answer
				self.assertIs(appointments._capabilities()["noted"], expected)
