# //// Neoffice — added file (no upstream equivalent).
"""The opening window asks an amount for the cash Modes of Payment only (asked on 21.12.2026).

get_opening_dialog_data says on each payment method of a till whether its Mode of Payment is of type Cash
(`is_cash`): a card, TWINT or a terminal has no float and is named in the window without a value, and two
cash modes (one in francs, one in euros) are two amounts to fill. The flag is set by `_flag_cash_modes`,
tested here on Modes of Payment of the test's own.
"""

import frappe
from frappe.tests.utils import FrappeTestCase

from pos_next.api.shifts import _flag_cash_modes

CASH = "_PNXT opening cash"
SECOND_CASH = "_PNXT opening second cash"
CARD = "_PNXT opening card"
OTHER = "_PNXT opening other"
UNKNOWN = "_PNXT opening not a mode"


class TestTheOpeningDialogFlagsTheCashModes(FrappeTestCase):
	def setUp(self):
		for name, kind in ((CASH, "Cash"), (SECOND_CASH, "Cash"), (CARD, "Bank"), (OTHER, "General")):
			if frappe.db.exists("Mode of Payment", name):
				frappe.delete_doc("Mode of Payment", name, ignore_permissions=True, force=True)
			frappe.get_doc({"doctype": "Mode of Payment", "mode_of_payment": name, "type": kind}).insert(
				ignore_permissions=True
			)
		self.addCleanup(self._remove_modes)

	def _remove_modes(self):
		for name in (CASH, SECOND_CASH, CARD, OTHER):
			frappe.delete_doc("Mode of Payment", name, ignore_permissions=True, force=True)

	def _rows(self, *modes):
		return [frappe._dict({"mode_of_payment": mode}) for mode in modes]

	def test_only_the_modes_of_type_cash_are_flagged(self):
		rows = self._rows(CARD, CASH, OTHER)
		_flag_cash_modes(rows)
		self.assertEqual([row["is_cash"] for row in rows], [0, 1, 0])

	def test_two_cash_modes_are_both_flagged(self):
		rows = self._rows(CASH, CARD, SECOND_CASH)
		_flag_cash_modes(rows)
		self.assertEqual([row["is_cash"] for row in rows], [1, 0, 1])

	def test_a_mode_that_does_not_exist_is_not_cash(self):
		rows = self._rows(UNKNOWN, CASH)
		_flag_cash_modes(rows)
		self.assertEqual([row["is_cash"] for row in rows], [0, 1])

	def test_a_till_with_no_payment_method_has_nothing_to_flag(self):
		rows = []
		_flag_cash_modes(rows)
		self.assertEqual(rows, [])

	def test_the_same_mode_twice_is_flagged_twice(self):
		# two tills of the dialog data may offer the same mode: each row carries the flag
		rows = self._rows(CASH, CASH)
		_flag_cash_modes(rows)
		self.assertEqual([row["is_cash"] for row in rows], [1, 1])
