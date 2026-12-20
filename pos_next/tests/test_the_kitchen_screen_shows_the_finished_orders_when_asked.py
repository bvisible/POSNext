# //// Neoffice — added file (no upstream equivalent).
"""« Show completed » on the kitchen screen brings back the orders that went through the kitchen and left (20.12.2026).

The server dropped every order whose dishes were all delivered, so the button had nothing to show. An order that left the kitchen
within the hours of a service, paid or not, now comes back when the screen asks for it (`include_delivered`), and only then.
"""

import frappe
from frappe.utils import add_to_date, now_datetime

from pos_next.api import restaurant
from pos_next.tests.test_restaurant_devices import Tablets


class TestTheKitchenScreenShowsTheFinishedOrdersWhenAsked(Tablets):
	def dishes(self, status):
		for row in frappe.get_all("Sales Invoice Item", filters={"parent": self.order}, pluck="name"):
			frappe.db.set_value("Sales Invoice Item", row, "kds_status", status)

	def names(self, **kwargs):
		return {o["name"] for o in restaurant.get_kds_orders(restaurant=self.bistro, **kwargs)}

	def pay(self, hours_ago=0):
		values = {"docstatus": 1}
		if hours_ago:
			values["modified"] = add_to_date(now_datetime(), hours=-hours_ago)
		frappe.db.set_value("Sales Invoice", self.order, values, update_modified=False)

	def test_a_delivered_order_is_asked_for_and_not_sent_otherwise(self):
		self.dishes("Delivered")
		self.assertNotIn(self.order, self.names())
		self.assertIn(self.order, self.names(include_delivered=1))

	def test_a_delivered_paid_order_comes_back_when_asked(self):
		self.dishes("Delivered")
		self.pay()
		self.assertNotIn(self.order, self.names())
		self.assertIn(self.order, self.names(include_delivered=1))

	def test_an_order_delivered_before_the_service_does_not_come_back(self):
		self.dishes("Delivered")
		self.pay(hours_ago=30)
		self.assertNotIn(self.order, self.names(include_delivered=1))

	def test_an_order_still_cooking_is_there_either_way(self):
		self.assertIn(self.order, self.names())
		self.assertIn(self.order, self.names(include_delivered=1))
