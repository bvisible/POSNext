# //// Neoffice — added file (no upstream equivalent): the has_permission hooks of the till answer « no objection » on Frappe 16.
"""A `has_permission` hook of the till only refuses; what it does not refuse it leaves to the roles.

Frappe 15 takes a None for « nothing to say » and asks the next hook. Frappe 16 takes every falsy value for a refusal, None included,
and asks the next hook on True: the hooks of the shifts and of the tips kept answering None, and an account that was not
Administrator was refused every shift and every tip (20.12.2026). Nothing is written, no model is called.
"""

import ast
import inspect
import unittest
from unittest.mock import patch

import frappe

from pos_next import shift_permissions, till_tips
from pos_next.has_permission_answer import no_objection

CASHIER = "cashier@example.com"
OTHER = "colleague@example.com"


def engine(version):
	"""The Frappe the hook believes it runs on, for the length of one `with`."""
	return patch.object(frappe, "__version__", version)


class TestAHasPermissionHookLeavesNoObjectionOnFrappe16(unittest.TestCase):
	def test_the_answer_is_true_on_frappe_16_and_none_before(self):
		with engine("16.67.1"):
			self.assertIs(no_objection(), True)
		with engine("15.124.0"):
			self.assertIsNone(no_objection())

	def test_a_shift_the_hook_does_not_narrow_is_left_to_the_roles(self):
		shift = frappe._dict(doctype="POS Opening Shift", user=OTHER)
		with patch.object(shift_permissions, "_is_narrowed", return_value=False):
			with engine("16.67.1"):
				self.assertIs(shift_permissions.may_work_on_shift(shift, "read", user=CASHIER), True)
			with engine("15.124.0"):
				self.assertIsNone(shift_permissions.may_work_on_shift(shift, "read", user=CASHIER))

	def test_the_own_shift_of_a_narrowed_cashier_is_left_to_the_roles_and_a_colleagues_is_refused_on_both(
		self,
	):
		own = frappe._dict(doctype="POS Closing Shift", user=CASHIER)
		colleague = frappe._dict(doctype="POS Closing Shift", user=OTHER)
		with patch.object(shift_permissions, "_is_narrowed", return_value=True):
			for version, answer in (("16.67.1", True), ("15.124.0", None)):
				with engine(version):
					self.assertIs(shift_permissions.may_work_on_shift(own, "read", user=CASHIER), answer)
					self.assertIs(shift_permissions.may_work_on_shift(colleague, "read", user=CASHIER), False)

	def test_a_tip_the_hook_does_not_narrow_is_left_to_the_roles_and_a_colleagues_is_refused_on_both(self):
		tip = frappe._dict(doctype="Restaurant Tip", pos_profile="Till 1", server=OTHER, employee=None)
		with (
			patch.object(till_tips, "_tip_of_the_bound_companies", return_value=True),
			patch.object(till_tips, "_tills_where_each_sees_their_own", return_value=["Till 1"]),
			patch.object(till_tips, "_own_employees", return_value=[]),
		):
			for version, answer in (("16.67.1", True), ("15.124.0", None)):
				with engine(version):
					with patch.object(till_tips, "_sees_every_tip", return_value=True):
						self.assertIs(till_tips.may_read_tip(tip, "read", user=CASHIER), answer)
					with patch.object(till_tips, "_sees_every_tip", return_value=False):
						self.assertIs(till_tips.may_read_tip(tip, "read", user=CASHIER), False)
						own = frappe._dict(tip, server=CASHIER)
						self.assertIs(till_tips.may_read_tip(own, "read", user=CASHIER), answer)

	def test_no_hook_of_the_till_ends_on_a_bare_none(self):
		for hook in (shift_permissions.may_work_on_shift, till_tips.may_read_tip):
			tree = ast.parse(inspect.getsource(hook).lstrip("\t"))
			bare = [
				node.lineno
				for node in ast.walk(tree)
				if isinstance(node, ast.Return)
				and (
					node.value is None or (isinstance(node.value, ast.Constant) and node.value.value is None)
				)
			]
			self.assertEqual(
				bare, [], f"{hook.__name__} answers None on line(s) {bare}: Frappe 16 reads it as a refusal"
			)
