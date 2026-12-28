# //// Neoffice — added file (no upstream equivalent).
"""A deleted draft is no longer named by the cart it was made for (28.12.2026).

The till keeps the draft of each cart in a row of its sync table. Frappe gives the number of a deleted last invoice to the next one: a row left behind then names
somebody else's sale. Seen at a till of a salon: an appointment paid without the network had its sale booked, and stayed « to collect » with its draft beside it,
because that draft had the number of an older one and could not be deleted. The suite plays it as the real cashier of the till:

- a draft goes although a cart names it, by the plain deletion the reservation makes (Frappe's own link check stays on);
- the next draft takes the number, and the old cart does not get it: it makes a draft of its own;
- the row of a sale that was booked keeps naming it, so that a sale sent twice is still booked once.
"""

import json
from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

from pos_next.api import invoices, sales_invoice_hooks
from pos_next.tests.test_till_writes_need_the_till import (
	CASHIER_ROLE,
	OTHER_TILL,
	TILL,
	_sale,
	_till_fixture,
	_user,
)

OLD_CART = "pos_online_test-deleted-draft-1:d0"
NEXT_CART = "pos_online_test-deleted-draft-2:d0"


class TestADeletedDraftIsNoLongerNamedByItsCart(FrappeTestCase):
	def setUp(self):
		super().setUp()
		self.addCleanup(frappe.db.rollback)
		frappe.set_user("Administrator")
		self.addCleanup(frappe.set_user, "Administrator")
		self.addCleanup(
			setattr, frappe.flags, "ignore_account_permission", frappe.flags.ignore_account_permission
		)
		# update_invoice commits: a no-op here keeps the test inside the transaction rolled back at the end
		no_commit = patch.object(frappe.local.db, "commit")
		no_commit.start()
		self.addCleanup(no_commit.stop)
		_user(TILL, [CASHIER_ROLE], "System User")
		_user(OTHER_TILL, ["Blogger"], "System User")
		self.fx = _till_fixture()
		frappe.set_user(TILL)

	def draft_of(self, cart):
		return invoices.update_invoice(json.dumps(_sale(self.fx, draft_key=cart)))["name"]

	def named_by(self, cart):
		return frappe.db.get_value("Offline Invoice Sync", {"offline_id": cart}, "sales_invoice")

	def test_a_draft_a_cart_names_can_go(self):
		draft = self.draft_of(OLD_CART)
		self.assertEqual(self.named_by(OLD_CART), draft)

		frappe.delete_doc("Sales Invoice", draft, ignore_permissions=True)

		self.assertFalse(frappe.db.exists("Sales Invoice", draft))
		self.assertFalse(self.named_by(OLD_CART))

	def test_the_old_cart_is_not_given_the_draft_that_took_the_number(self):
		gone = self.draft_of(OLD_CART)
		frappe.delete_doc("Sales Invoice", gone, force=True, ignore_permissions=True)
		theirs = self.draft_of(NEXT_CART)
		self.assertEqual(
			theirs, gone, "the decor: Frappe gives the number of the deleted draft to the next one"
		)

		mine = self.draft_of(OLD_CART)

		self.assertNotEqual(mine, theirs)
		self.assertEqual((self.named_by(OLD_CART), self.named_by(NEXT_CART)), (mine, theirs))

	def test_the_row_of_a_booked_sale_keeps_naming_it(self):
		sale = self.draft_of(OLD_CART)

		for booked in (1, 2):
			sales_invoice_hooks.forget_a_deleted_draft(frappe._dict(name=sale, docstatus=booked))

		self.assertEqual(self.named_by(OLD_CART), sale)
