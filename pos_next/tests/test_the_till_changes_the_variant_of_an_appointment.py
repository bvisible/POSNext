# //// Neoffice — added file (no upstream equivalent).
"""Another variant for an appointment already taken, at the till (24.12.2026): she booked « short hair » online and comes with long hair.

The reservation decides what may be changed, what each variant lasts, costs and runs into, and writes; the till shows it. The suite plays the till's side with
stand-ins for the hooks, as the real cashier:

- that a visitor, a portal account and the cashier of another till are refused before any hook is called, and that nothing is done while the tick is off;
- that what the reservation answers is read as the window reads it (texts cut, sentences in a list, no key it does not know), and that a site whose reservation
  knows no variant answers nothing;
- that the till offers the gesture only where both hooks are declared, for a step this cashier may work.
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

ME = "pos_next.tests.test_the_till_changes_the_variant_of_an_appointment"
SITE = {}
HOOKS = {"variants": appointments.VARIANTS_HOOK, "variant_change": appointments.VARIANT_CHANGE_HOOK}
OFFERED = {
	"title": "Length of the hair",
	"service": "Balayage",
	"person": "Maya",
	"starts_at": "2026-12-28 09:00:00",
	"ends_at": "2026-12-28 10:30:00",
	"secret": 1,
	"variants": [
		{
			"name": "row-short",
			"label": "Short hair",
			"current": True,
			"minutes": 90,
			"ends_at": "2026-12-28 10:30:00",
			"price": 145,
			"over": [],
			"notes": [],
			"margin": 90,
		},
		{
			"name": "row-long",
			"label": "Long hair",
			"current": False,
			"minutes": 150,
			"ends_at": "2026-12-28 11:30:00",
			"price": 245,
			"over": ["Runs 30 min into the appointment of 11:00."],
			"notes": ["Already invoiced: CHF 100 to collect apart."],
		},
	],
}


def _record(name, *args):
	SITE.setdefault("calls", []).append((name, *args))
	return SITE.get("answer")


def variants(*args):
	return _record("variants", *args)


def variant_change(*args):
	return _record("variant_change", *args)


def refuses(*args):
	frappe.throw("This appointment has been billed at the till.")


class TestTheTillChangesTheVariantOfAnAppointment(FrappeTestCase):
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

	def site_has(self, **hooks):
		"""The hooks the site declares (`variants=["variants"]`); every other one is empty, the lanes of the work site do not answer for the suite."""
		table = {getattr(appointments, name): [] for name in dir(appointments) if name.endswith("_HOOK")}
		table.update({hook: [f"{ME}.{path}" for path in hooks.get(name, [])] for name, hook in HOOKS.items()})
		table.update({hook: [] for hook in appointments.LEGACY_HOOKS.values()})
		real = frappe.get_hooks

		def get_hooks(hook=None, *args, **kwargs):
			return table[hook] if hook in table else real(hook, *args, **kwargs)

		patcher = patch("frappe.get_hooks", side_effect=get_hooks)
		patcher.start()
		self.addCleanup(patcher.stop)

	def the_whole_site(self):
		self.site_has(variants=["variants"], variant_change=["variant_change"])

	def as_the_cashier(self, method, *args, user=TILL, **kwargs):
		frappe.set_user(user)
		try:
			return method(*args, **kwargs)
		finally:
			frappe.set_user("Administrator")

	def every_gesture(self):
		till = self.fx.profile
		return [
			(appointments.get_appointment_variants, ("BKG-1", till)),
			(appointments.change_appointment_variant, ("BKG-1", till, "row-long")),
		]

	def test_who_does_not_hold_this_till_is_refused_before_the_reservation_hears_of_it(self):
		self.the_whole_site()
		SITE["answer"] = OFFERED
		for method, args in self.every_gesture():
			for user in ("Guest", PORTAL, OTHER_TILL):
				with self.subTest(gesture=method.__name__, user=user):
					with self.assertRaises(frappe.PermissionError):
						self.as_the_cashier(method, *args, user=user)
		self.assertNotIn("calls", SITE)

	def test_nothing_is_done_while_the_tick_is_off(self):
		self.the_whole_site()
		self.tick(False)
		for method, args in self.every_gesture():
			with self.subTest(gesture=method.__name__):
				with self.assertRaises(frappe.ValidationError):
					self.as_the_cashier(method, *args)
		self.assertNotIn("calls", SITE)

	def test_the_change_is_a_post(self):
		allowed = frappe.allowed_http_methods_for_whitelisted_func
		self.assertEqual(list(allowed[appointments.change_appointment_variant]), ["POST"])

	def test_the_variants_are_read_as_the_window_reads_them(self):
		self.the_whole_site()
		SITE["answer"] = {**OFFERED, "variants": [*OFFERED["variants"], {"label": "No name"}, "not a dict"]}

		answer = self.as_the_cashier(appointments.get_appointment_variants, "BKG-1", self.fx.profile)

		self.assertEqual(SITE["calls"], [("variants", self.fx.profile, "BKG-1")])
		self.assertEqual(
			(answer["title"], answer["service"], answer["person"]),
			("Length of the hair", "Balayage", "Maya"),
		)
		self.assertNotIn("secret", answer)
		self.assertEqual([row["name"] for row in answer["variants"]], ["row-short", "row-long"])
		self.assertEqual(
			answer["variants"][1],
			{
				"name": "row-long",
				"label": "Long hair",
				"current": False,
				"minutes": 150,
				"ends_at": "2026-12-28 11:30:00",
				"price": 245.0,
				"over": ["Runs 30 min into the appointment of 11:00."],
				"notes": ["Already invoiced: CHF 100 to collect apart."],
			},
		)

	def test_the_change_says_what_came_of_it(self):
		self.the_whole_site()
		SITE["answer"] = {
			"label": "Long hair",
			"from": {"starts_at": "2026-12-28 09:00:00", "ends_at": "2026-12-28 10:30:00"},
			"to": {"starts_at": "2026-12-28 09:00:00", "ends_at": "2026-12-28 11:30:00"},
			"price": 245,
			"over": ["Runs 30 min into the appointment of 11:00.", "", 4 * "x" * 200],
			"notes": "not a list",
			"invoice": "ACC-SINV-1",
			"secret": 1,
		}

		answer = self.as_the_cashier(
			appointments.change_appointment_variant, "BKG-1", self.fx.profile, "row-long"
		)

		self.assertEqual(SITE["calls"], [("variant_change", self.fx.profile, "BKG-1", "row-long")])
		self.assertEqual(set(answer), {"booking", "label", "from", "to", "price", "over", "notes", "invoice"})
		self.assertEqual((answer["label"], answer["to"]["ends_at"]), ("Long hair", "2026-12-28 11:30:00"))
		self.assertEqual([len(said) for said in answer["over"]], [42, 300])
		self.assertEqual((answer["notes"], answer["invoice"]), ([], "ACC-SINV-1"))

	def test_the_reservations_refusal_reaches_the_cashier_in_its_own_words(self):
		self.site_has(variants=["refuses"], variant_change=["refuses"])
		for method, args in self.every_gesture():
			with self.subTest(gesture=method.__name__):
				with self.assertRaises(frappe.ValidationError) as caught:
					self.as_the_cashier(method, *args)
				self.assertIn("billed at the till", str(caught.exception))

	def test_a_site_whose_reservation_knows_no_variant_lists_none_and_changes_nothing(self):
		self.site_has()
		self.assertIsNone(
			self.as_the_cashier(appointments.get_appointment_variants, "BKG-1", self.fx.profile)
		)
		with self.assertRaises(frappe.ValidationError):
			self.as_the_cashier(appointments.change_appointment_variant, "BKG-1", self.fx.profile, "row-long")

	def test_the_till_offers_it_only_where_both_hooks_are_declared(self):
		self.the_whole_site()
		self.assertTrue(appointments._capabilities()["variant"])
		for only in ("variants", "variant_change"):
			with self.subTest(only=only):
				self.site_has(**{only: [only]})
				self.assertFalse(appointments._capabilities()["variant"])

	def test_the_variant_of_a_step_is_read_and_offered_to_whoever_may_work_that_step(self):
		said = {"title": "Length of the hair", "label": "Short hair", "change": 1, "secret": 1}

		def step(**extra):
			return appointments._step(
				{
					"booking": "BKG-1",
					"starts_at": "2026-12-28 09:00:00",
					"sales_person": "Maya",
					"variant": said,
					**extra,
				}
			)

		self.assertEqual(
			step()["variant"], {"title": "Length of the hair", "label": "Short hair", "change": True}
		)
		self.assertIsNone(step(variant=None)["variant"])

		def offered(may=True, visibility="all", mine=(), capable=True, **extra):
			one = step(**extra)
			row = {
				"busy": False,
				"chain": None,
				"steps": [one],
				"clock": None,
				"can": {"clock": False},
				"may": may,
			}
			appointments._time_the_steps(
				[row], {}, {"clock": True, "variant": capable}, visibility, set(mine), "2026-12-28"
			)
			return one["variant"]["change"]

		self.assertTrue(offered())
		self.assertTrue(offered(visibility="own", mine=["Maya"]))
		self.assertFalse(offered(visibility="own", mine=["Luc"]))
		self.assertFalse(offered(may=False))
		self.assertFalse(offered(capable=False))
		self.assertFalse(offered(booking=None))
