# //// Neoffice — added file (no upstream equivalent). The address of the desk's agenda a till that takes appointments goes back to (23.12.2026).
"""The till asks the site where its agenda is (hook `pos_next_agenda_url`), and names no app that keeps one.

The first answer that is not None counts; a hook that fails is logged and never keeps the till from opening; a site without one sends None, and
the till is then left for the shop's page as before. The bootstrap says it before a till is open too.
"""

from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase

from pos_next.api import bootstrap
from pos_next.integrations import registry

AGENDA = "/app/some-agenda"


def none_of_mine():
	return None


def the_agenda():
	return AGENDA


def another_agenda():
	return "/app/another-agenda"


def broken():
	raise ValueError("the app that keeps the agenda is ill")


def hooks(*functions):
	"""The site declares these functions of this module, in order."""
	paths = [f"{__name__}.{function.__name__}" for function in functions]
	real = frappe.get_hooks

	def declared(name=None, *args, **kwargs):
		return paths if name == "pos_next_agenda_url" else real(name, *args, **kwargs)

	return patch.object(frappe, "get_hooks", side_effect=declared)


class TestTheTillGoesBackToTheAgenda(FrappeTestCase):
	def test_the_first_answer_counts(self):
		with hooks(none_of_mine, the_agenda, another_agenda):
			self.assertEqual(registry.agenda_url(), AGENDA)

	def test_a_site_without_an_agenda_says_none(self):
		for declared in ((), (none_of_mine,)):
			with self.subTest(hooks=len(declared)), hooks(*declared):
				self.assertIsNone(registry.agenda_url())

	def test_a_hook_that_fails_is_logged_and_the_next_one_is_asked(self):
		with hooks(broken, the_agenda), patch.object(frappe, "log_error") as logged:
			self.assertEqual(registry.agenda_url(), AGENDA)
		logged.assert_called_once()
		self.assertIn("broken", logged.call_args.args[0])

	def test_the_bootstrap_says_it_before_a_till_is_open(self):
		with (
			as_role("cashier"),
			hooks(the_agenda),
			patch.object(bootstrap, "_get_open_shift", return_value=None),
		):
			answer = bootstrap.get_initial_data()
		self.assertIsNone(answer["shift"])
		self.assertEqual(answer["agenda_url"], AGENDA)
