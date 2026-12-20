# //// Neoffice — added file (no upstream equivalent).
"""A table is freed even when the code a guest held for it points to something that is gone (Daniel, 20.12.2026).

Marking a table available expires the guest codes of the table. A code names the till (POS Profile) and the person who made it
(User); when a till or an account is deleted afterwards, saving the code used to fail on its links, the table stayed in Cleaning and
the waiter read « LinkValidationError ». A table must free itself whatever its old codes point to.
"""

import frappe
from frappe.tests.utils import FrappeTestCase

from pos_next.api import restaurant
from pos_next.pos_next.doctype.guest_order_token.guest_order_token import GuestOrderToken
from pos_next.tests.test_two_restaurants_on_one_site import TwoRestaurants


class TestATableIsFreedWhateverItsGuestCodePointsTo(TwoRestaurants, FrappeTestCase):
	def make_orphan_code(self):
		code = frappe.get_doc(
			{"doctype": "Guest Order Token", "mode": "restaurant", "table": self.table_a, "token": "x"}
		)
		code.flags.ignore_links = True
		code.insert(ignore_permissions=True)
		# the till and the person that made it are gone afterwards
		frappe.db.set_value("Guest Order Token", code.name, {"pos_profile": "A till that was deleted", "created_by_user": "gone@example.test"})
		return code.name

	def test_a_code_that_points_to_a_deleted_till_and_account_expires(self):
		code = self.make_orphan_code()

		GuestOrderToken.expire_tokens_for_table(self.table_a)

		self.assertEqual(frappe.db.get_value("Guest Order Token", code, "status"), "Expired")

	def test_the_table_goes_back_to_empty_whatever_its_old_codes_point_to(self):
		code = self.make_orphan_code()
		frappe.db.set_value("Restaurant Table", self.table_a, "status", "Cleaning")

		restaurant._put_table_back(self.table_a)

		self.assertEqual(frappe.db.get_value("Restaurant Table", self.table_a, "status"), "Empty")
		self.assertEqual(frappe.db.get_value("Guest Order Token", code, "status"), "Expired")
