# //// Neoffice — added file (no upstream equivalent). A named service flow of a restaurant (22.12.2026).
"""How the orders of a restaurant walk from the till to the table: a default flow, and as many others as the restaurant needs. The rules
(which flow an order takes, who prepares, what holds together) are `pos_next.restaurant.flows`."""

import frappe
from frappe import _
from frappe.model.document import Document

from pos_next.restaurant import flows


class ServiceFlow(Document):
	def validate(self):
		flows.check(self)

	def on_update(self):
		flows.tell_the_kitchen_screens(self.restaurant)

	def on_trash(self):
		if self.flags.with_its_restaurant:
			return
		if self.is_default and frappe.db.exists("Restaurant", self.restaurant):
			frappe.throw(_("The default flow is not deleted: it takes the orders no other flow takes."))

	def after_delete(self):
		if not self.flags.with_its_restaurant:
			flows.tell_the_kitchen_screens(self.restaurant)
