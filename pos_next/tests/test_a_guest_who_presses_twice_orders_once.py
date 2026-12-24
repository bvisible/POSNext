# //// Neoffice — added file (no upstream equivalent).
"""A guest whose order had no answer presses again, and his dishes are cooked once (asked on 24.12.2026, the day after a cut in a full room).

The phone sends the order of the table's QR code, the site writes it, and the answer is lost on the way: the Wi-Fi of a full room, a cut, a phone that goes from one
network to another. The page still shows the cart and says there was an error, so the guest presses « Send Order » again. The site added his dishes a second time,
and answered success: twice the dishes in the kitchen, twice on the bill.

The page now names each line of its cart, by the name its row takes in the order, as the till does. A line that an order has is not written again.
"""

import json

import frappe
from frappe.tests.roles import as_role

from pos_next.api import guest_ordering
from pos_next.restaurant import portions
from pos_next.tests.test_service_families import ServiceCase

SOUP_LINE = "guestsoup001"
COLA_LINE = "guestcola001"


class TestAGuestPressesTwice(ServiceCase):
	def setUp(self):
		super().setUp()
		frappe.db.set_value("Restaurant", self.a, {"enable_qr_ordering": 1, "qr_order_validation": "Direct to Kitchen"})
		self.on_the_guest_menu(self.a, self.cola, self.soup)
		self.token = frappe.get_doc(
			{
				"doctype": "Guest Order Token",
				"mode": "restaurant",
				"table": self.table_a,
				"pos_profile": self.fx.profile,
			}
		).insert(ignore_permissions=True)

	def press(self, *lines):
		"""« Send Order » on the phone, with these lines in the cart: `(name of the line, item)`."""
		items = [{"item_code": item, "qty": 1, "rate": 5, **({"row": row} if row else {})} for row, item in lines]
		with as_role("Guest"):
			return guest_ordering.submit_guest_order(self.token.token, json.dumps(items))

	def ordered(self):
		"""Every dish of every bill of the table, paid or not."""
		bills = frappe.get_all("Sales Invoice", filters={"restaurant_table": self.table_a}, pluck="name")
		return sorted(
			frappe.get_all("Sales Invoice Item", filters={"parent": ["in", bills]}, pluck="item_code", order_by="idx asc")
		)

	def test_the_same_order_pressed_twice_is_ordered_once(self):
		first = self.press((SOUP_LINE, self.soup))
		second = self.press((SOUP_LINE, self.soup))

		self.assertEqual(self.ordered(), [self.soup])
		self.assertEqual(second, first)

	def test_the_second_press_of_a_table_that_had_an_order_too(self):
		self.press(("guestfirst01", self.cola))
		self.press((SOUP_LINE, self.soup))
		self.press((SOUP_LINE, self.soup))

		self.assertEqual(self.ordered(), sorted([self.cola, self.soup]))

	def test_a_dish_added_before_the_second_press_is_ordered(self):
		self.press((SOUP_LINE, self.soup))
		self.press((SOUP_LINE, self.soup), (COLA_LINE, self.cola))

		self.assertEqual(self.ordered(), sorted([self.cola, self.soup]))

	def test_the_last_portion_he_took_himself_is_not_sold_out_for_him(self):
		portions.set_made(self.soup, counted=True, made=1)
		self.press((SOUP_LINE, self.soup))

		self.press((SOUP_LINE, self.soup))

		self.assertEqual(self.ordered(), [self.soup])

	def test_a_bill_paid_between_the_two_presses_is_not_followed_by_another(self):
		order = self.press((SOUP_LINE, self.soup))["invoice"]
		# As the till's payment leaves it; the payment itself is not the matter here
		frappe.db.set_value("Sales Invoice", order, "docstatus", 1)

		self.assertEqual(self.press((SOUP_LINE, self.soup))["invoice"], order)
		self.assertEqual(self.ordered(), [self.soup])

	def test_a_new_round_once_the_bill_is_paid_opens_a_new_order(self):
		paid = self.press((SOUP_LINE, self.soup))["invoice"]
		frappe.db.set_value("Sales Invoice", paid, "docstatus", 1)

		self.assertNotEqual(self.press((COLA_LINE, self.cola))["invoice"], paid)
		self.assertEqual(self.ordered(), sorted([self.cola, self.soup]))

	def test_the_same_dish_ordered_again_later_is_a_new_one(self):
		self.press((SOUP_LINE, self.soup))
		self.press(("guestsoup002", self.soup))

		self.assertEqual(self.ordered(), [self.soup, self.soup])

	def test_a_page_opened_before_the_update_orders_as_it_did(self):
		self.press((None, self.soup))
		self.press((None, self.soup))

		self.assertEqual(self.ordered(), [self.soup, self.soup])

	def test_a_name_no_page_gives_is_refused(self):
		for lines in ([("Guest Soup 1", self.soup)], [(SOUP_LINE, self.soup), (SOUP_LINE, self.cola)]):
			with self.subTest(lines=lines), self.assertRaises(frappe.ValidationError):
				self.press(*lines)
		self.assertEqual(self.ordered(), [])
