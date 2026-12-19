# //// Neoffice — added file (no upstream equivalent).
"""The management screen (the till's side rail without a shift, asked on 19.12.2026) reads the profile of a restaurant till the user may run."""

from unittest import mock

import frappe
from frappe.tests.utils import FrappeTestCase

from pos_next.api import restaurant_manage


class TestTheManagementScreenReadsARestaurantTill(FrappeTestCase):
	ROWS = [
		frappe._dict(pos_profile="Till B", restaurant="Rest B"),
		frappe._dict(pos_profile="Till A", restaurant="Rest A"),
	]
	PROFILE = frappe._dict(company="Co", currency="CHF", warehouse="Store")

	def ask(self, restaurant=None, refused=()):
		def access(profile):
			if profile in refused:
				raise frappe.PermissionError

		with (
			mock.patch.object(restaurant_manage.cash_entry, "require_system_user"),
			mock.patch.object(restaurant_manage.cash_entry, "require_till_access", side_effect=access),
			mock.patch.object(restaurant_manage.frappe, "get_all", return_value=[frappe._dict(r) for r in self.ROWS]),
			mock.patch.object(restaurant_manage.frappe.db, "get_value", return_value=self.PROFILE),
		):
			return restaurant_manage.get_manage_profile(restaurant)

	def test_the_first_till_the_user_may_run_is_read(self):
		self.assertEqual(self.ask()["pos_profile"], "Till B")

	def test_the_restaurant_asked_for_comes_first(self):
		self.assertEqual(self.ask("Rest A")["pos_profile"], "Till A")

	def test_a_till_the_user_may_not_run_is_passed_over(self):
		self.assertEqual(self.ask(refused=("Till B",))["pos_profile"], "Till A")

	def test_a_user_who_may_run_no_till_gets_nothing(self):
		self.assertEqual(self.ask(refused=("Till A", "Till B")), {})

	def test_the_answer_names_the_company_the_currency_and_the_warehouse(self):
		answer = self.ask()
		self.assertEqual((answer["company"], answer["currency"], answer["warehouse"]), ("Co", "CHF", "Store"))
