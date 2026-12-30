# //// Neoffice — added file (no upstream equivalent).
"""A return the database undid is sent again by the till, and is booked once (31.12.2026).

« Deadlock found when trying to get lock » : the database takes back one of two requests that wait for each other. The till sent a sale again
by itself and left a return to its cashier. It now sends both, under the key of the first press: these tests undo a return at each thing it
writes, send it again, twice, and count what is in the books. They hold only while nothing of a return is committed before its end.
"""

from unittest.mock import patch

import frappe
from erpnext.accounts.doctype.sales_invoice.sales_invoice import SalesInvoice
from frappe.utils import flt

from pos_next.api import invoices
from pos_next.authorization import grants
from pos_next.authorization.gate import TOKEN_FLAG
from pos_next.pos_next.doctype.wallet_transaction import wallet_transaction
from pos_next.tests.test_return_lock import RATE, _ReturnBase

# What a return writes, in the order it writes it
STEPS = {
	"its draft": (invoices, "_save_draft"),
	"its stock": (SalesInvoice, "update_stock_ledger"),
	"its entries": (SalesInvoice, "make_gl_entries"),
	"the wallet": (wallet_transaction, "reverse_wallet_transactions_for_return"),
	"its key": (invoices, "_complete_offline_sync"),
}


def undone_after(owner, name):
	"""The database undoes the request just after `name` has written."""
	real = getattr(owner, name)

	def written_then_undone(*args, **kwargs):
		real(*args, **kwargs)
		raise frappe.QueryDeadlockError(
			1213, "Deadlock found when trying to get lock; try restarting transaction"
		)

	return patch.object(owner, name, written_then_undone)


class TestAReturnUndoneByTheDatabaseIsBookedOnce(_ReturnBase):
	def booked(self):
		"""What the books hold of the returns of this sale: their names, the pieces back in stock, the money out of the drawer."""
		names = frappe.get_all(
			"Sales Invoice",
			{"return_against": self.original.name, "docstatus": ["<", 2]},
			pluck="name",
			order_by="creation asc",
		)
		of_them = {"voucher_no": ["in", names or [""]], "is_cancelled": 0}
		pieces = sum(frappe.get_all("Stock Ledger Entry", of_them, pluck="actual_qty"))
		cash = frappe.get_all("Sales Invoice Payment", {"parent": ["in", names or [""]]}, pluck="amount")
		entries = frappe.get_all("GL Entry", of_them, ["debit", "credit"])
		return frappe._dict(
			names=names,
			pieces=flt(pieces),
			cash=flt(sum(cash), 2),
			entries=len(entries),
			presses=frappe.db.count("Offline Invoice Sync", {"sales_invoice": ["in", names or [""]]}),
		)

	def pressed_and_undone(self, step, key):
		"""The press, undone where `step` says; the request handler then takes everything back, as the database did."""
		frappe.db.savepoint("press")
		with undone_after(*STEPS[step]), self.assertRaises(frappe.QueryDeadlockError):
			self._return(1, key=key)
		frappe.db.rollback(save_point="press")

	def test_undone_anywhere_and_sent_again_it_is_booked_once(self):
		for count, step in enumerate(STEPS, 1):
			with self.subTest(undone_after=step):
				before = self.booked()
				key = f"pos_online_test-undone-{count}"

				self.pressed_and_undone(step, key)
				self.assertEqual(self.booked(), before)

				made = self._return(1, key=key)
				once = self.booked()
				again = self._return(1, key=key)

				self.assertEqual(again["name"], made["name"])
				self.assertEqual(self.booked(), once)
				self.assertEqual(once.names, [*before.names, made["name"]])
				self.assertEqual((once.pieces, once.cash, once.presses), (count, -count * RATE, count))

	def test_nothing_of_a_return_is_committed_before_its_end(self):
		"""What a commit in the middle would keep is not undone: sent again, it would be there twice."""
		with patch.object(frappe.db, "commit") as commit:
			self._return(1, key="pos_online_test-undone-commit")
		commit.assert_not_called()

	def test_the_approval_of_an_undone_return_serves_again(self):
		"""It is held by the number of the document it let through, which another request may have taken meanwhile."""
		token = grants.issue("Sales Invoice Return", "Administrator", {})
		self.addCleanup(grants.revoke, token)
		lost = frappe._dict(name="THE-NUMBER-IT-LOST", flags=frappe._dict({TOKEN_FLAG: token}))
		self.assertTrue(grants.consume(token, "Sales Invoice Return", {}, lost.name))
		self.assertFalse(grants.consume(token, "Sales Invoice Return", {}, "THE-NEXT-ONE"))

		invoices._before_it_is_sent_again(lost)

		self.assertTrue(grants.consume(token, "Sales Invoice Return", {}, "THE-NEXT-ONE"))
