# //// Neoffice — added file (no upstream equivalent).
"""What a customer has already done and bought, shown at the till while her appointment is booked (23.12.2026).

The site words the facts and decides who reads what: the till plays its side with a stand-in for the hooks, as the real cashier:

- a visitor, a portal account and the cashier of another till are refused before the site hears of the customer, and nothing is asked while the
  till takes no appointment;
- what the site answers is cut to the fixed shape: no key outside the contract goes through, a list is a list, an amount left empty stays empty;
- a site with no hook, a hook that says nothing or one that breaks gives no card and no sentence, and never an error of the till;
- a service keeps the family the site sells it under.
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

ME = "pos_next.tests.test_the_till_shows_what_a_customer_has_done_when_booking"
SITE = {}


def the_brief(*args):
	SITE.setdefault("calls", []).append(("brief", *args))
	return SITE.get("brief")


def the_sentence(*args):
	SITE.setdefault("calls", []).append(("sentence", *args))
	return SITE.get("sentence")


def the_services(*args):
	return [
		{
			"item_code": "CUT",
			"label": "Cut",
			"price": 75,
			"category": "Cuts",
			"category_rank": 4,
			"cost": 12,
		}
	]


def nothing_to_say(*args):
	return None


def breaks(*args):
	raise RuntimeError("the lane is broken")


WHOLE = {
	"customer": "CUST-1",
	"name": "Mme Roch",
	"initials": "MR",
	"kind": "14 visits since May 2025",
	"short": "14 visits, every 6 weeks",
	"last": {
		"title": "Last time",
		"ago": "5 weeks ago",
		"when": "14 Nov. with Maya",
		"amount": "",
		"services": ["Colour", "Cut"],
		"products": ["Shampoo 250 ml"],
		"invoice": "INV-1",
	},
	"since": {"title": "Bought since", "items": [{"name": "Mask", "when": "2 Dec.", "price": 30}, "x"]},
	"figures": [
		{"key": "rhythm", "label": "Comes back", "value": "every 6 weeks", "tone": None},
		{"key": "due", "label": "To pay", "value": "CHF 40.00", "tone": "warning"},
		{"key": "x", "label": "X", "value": "x", "tone": 'red" onload="'},
		"not a row",
	],
	"before": [
		{"when": "3 October", "who": "Maya", "services": "Blow-dry", "products": "", "note": "private"}
	],
	"before_shown": 2,
	"all_label": "See the 14 visits",
	"again": {
		"items": ["COLOUR", "CUT"],
		"label": "Colour, Cut",
		"variants": {"CUT": "CUT-LONG", "COLOUR": None, 3: {"a": 1}},
		"gone": ["Very long"],
	},
	"particulars": {"more_minutes": 15, "discount_percentage": 10, "why": "private"},
	"allergy": {"title": "Allergy test to do again", "note": "The last: 14 June.", "for": ["COLOUR"]},
	"open": {"doctype": "Customer", "name": "CUST-1"},
	"nora": True,
	"health_notes": "asthma",
}


class TestTheTillShowsWhatACustomerHasDoneWhenBooking(FrappeTestCase):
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

	def tick(self, on):
		frappe.db.set_value("POS Settings", {"pos_profile": self.fx.profile}, "enable_appointments", int(on))

	def site_has(self, brief=(), sentence=(), services=()):
		table = {getattr(appointments, name): [] for name in dir(appointments) if name.endswith("_HOOK")}
		table[appointments.BRIEF_HOOK] = [f"{ME}.{path}" for path in brief]
		table[appointments.SENTENCE_HOOK] = [f"{ME}.{path}" for path in sentence]
		table[appointments.SERVICES_HOOK] = [f"{ME}.{path}" for path in services]
		table.update({hook: [] for hook in appointments.LEGACY_HOOKS.values()})
		real = frappe.get_hooks

		def get_hooks(hook=None, *args, **kwargs):
			return table[hook] if hook in table else real(hook, *args, **kwargs)

		patcher = patch("frappe.get_hooks", side_effect=get_hooks)
		patcher.start()
		self.addCleanup(patcher.stop)

	def ask(self, method, *args, user=TILL):
		frappe.set_user(user)
		try:
			return method(self.fx.profile, *args)
		finally:
			frappe.set_user("Administrator")

	def test_nobody_but_a_cashier_of_this_till_makes_the_site_hear_of_the_customer(self):
		self.site_has(brief=["the_brief"], sentence=["the_sentence"])
		SITE.update(brief=WHOLE, sentence="She comes every six weeks.")

		for user in ("Guest", PORTAL, OTHER_TILL):
			for method in (appointments.get_customer_brief, appointments.get_customer_sentence):
				with self.subTest(user=user, method=method.__name__):
					with self.assertRaises(frappe.PermissionError):
						self.ask(method, "CUST-1", user=user)
		self.tick(False)
		for method in (appointments.get_customer_brief, appointments.get_customer_sentence):
			with self.assertRaises(frappe.ValidationError):
				self.ask(method, "CUST-1")

		self.assertNotIn("calls", SITE)

	def test_the_card_comes_in_its_fixed_shape_and_nothing_else_goes_through(self):
		self.site_has(brief=["the_brief"])
		SITE["brief"] = WHOLE

		card = self.ask(appointments.get_customer_brief, "CUST-1")

		self.assertEqual(SITE["calls"], [("brief", self.fx.profile, "CUST-1")])
		self.assertEqual(card["last"]["products"], ["Shampoo 250 ml"])
		self.assertEqual(card["last"]["amount"], "", "what the cashier may not read stays empty")
		self.assertNotIn("invoice", card["last"])
		self.assertEqual(card["since"]["items"], [{"name": "Mask", "when": "2 Dec."}])
		self.assertEqual([row["tone"] for row in card["figures"]], ["", "warning", ""])
		self.assertEqual(
			card["before"], [{"when": "3 October", "who": "Maya", "services": "Blow-dry", "products": ""}]
		)
		self.assertEqual(
			card["again"],
			{
				"items": ["COLOUR", "CUT"],
				"label": "Colour, Cut",
				"variants": {"CUT": "CUT-LONG"},
				"gone": ["Very long"],
			},
		)
		self.assertEqual(card["particulars"], {"more_minutes": 15, "discount_percentage": 10})
		self.assertEqual(card["allergy"]["for"], ["COLOUR"])
		self.assertIs(card["sentence"], True)
		blob = repr(card)
		for outside in ("asthma", "INV-1", "private", "Customer'"):
			self.assertNotIn(outside, blob)

	def test_a_test_asked_whatever_is_booked_says_none_and_a_new_customer_has_no_last_visit(self):
		self.site_has(brief=["the_brief"])
		SITE["brief"] = {
			"name": "Mme Roch",
			"kind": "First visit",
			"last": None,
			"again": {"items": []},
			"allergy": {"title": "Allergy test to do", "for": None},
		}

		card = self.ask(appointments.get_customer_brief, "CUST-1")

		self.assertIsNone(card["last"])
		self.assertIsNone(card["again"])
		self.assertIsNone(card["allergy"]["for"])
		self.assertEqual((card["figures"], card["before"], card["sentence"]), ([], [], False))

	def test_what_holds_for_her_at_every_appointment_is_a_length_and_a_discount_that_make_sense(self):
		self.site_has(brief=["the_brief"])
		for says, reads in (
			(None, (0, 0)),
			("15", (0, 0)),
			({"more_minutes": -5, "discount_percentage": 250}, (0, 100)),
			({"more_minutes": "x", "discount_percentage": -1}, (0, 0)),
			({"more_minutes": 20, "discount_percentage": 12.5}, (20, 12.5)),
		):
			with self.subTest(says=says):
				SITE["brief"] = {**WHOLE, "particulars": says}
				self.assertEqual(
					tuple(self.ask(appointments.get_customer_brief, "CUST-1")["particulars"].values()), reads
				)

	def test_a_site_that_says_nothing_or_breaks_gives_no_card_and_no_sentence(self):
		for lane in ([], ["nothing_to_say"], ["breaks"]):
			with self.subTest(lane=lane):
				self.site_has(brief=lane, sentence=lane)
				with patch("frappe.log_error"):
					self.assertIsNone(self.ask(appointments.get_customer_brief, "CUST-1"))
					self.assertEqual(self.ask(appointments.get_customer_sentence, "CUST-1"), "")

	def test_anything_but_a_card_or_a_sentence_is_neither(self):
		self.site_has(brief=["the_brief"], sentence=["the_sentence"])
		for answer in ("a text", ["a"], 12, {"kind": "no name"}):
			with self.subTest(answer=answer):
				SITE["brief"] = answer
				self.assertIsNone(self.ask(appointments.get_customer_brief, "CUST-1"))
		for answer in ({"a": 1}, ["a"], 12):
			SITE["sentence"] = answer
			self.assertEqual(self.ask(appointments.get_customer_sentence, "CUST-1"), "")
		SITE["sentence"] = "word " * 200
		self.assertLessEqual(len(self.ask(appointments.get_customer_sentence, "CUST-1")), 400)

	def test_a_service_keeps_the_family_the_site_sells_it_under(self):
		self.site_has(services=["the_services"])

		service = self.ask(appointments.get_services)[0]

		self.assertEqual((service["category"], service["category_rank"]), ("Cuts", 4))
		self.assertNotIn("cost", service)
