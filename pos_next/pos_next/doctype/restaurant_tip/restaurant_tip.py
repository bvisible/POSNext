# //// Neoffice — added file (no upstream equivalent). Records each tip taken at the till (date,
# //// invoice, table, server, amount, method) and its later distribution, so transit account 2211
# //// can be cleared against named servers instead of being a black box. Upstream has no tip concept
# //// (a750c5e3, 2026-03-23 "add tip/pourboire management for restaurant module").
import frappe
from frappe import _
from frappe.model.document import Document

from pos_next.restaurant import scope
from pos_next.restaurant.settings import restaurant_for_profile


class RestaurantTip(Document):
	def validate(self):
		# //// Neoffice — a tip not handed out yet names nobody it was handed to (10.11.2026). Frappe fills a Link to Employee with the
		# //// employee of the user's only Employee user permission when the record is made: every tip a cashier rang up, his
		# //// colleague's share included, said it was distributed to him, and that permission then hid it from the colleague.
		if self.status != "Distributed":
			self._refuse_to_undo_a_payment()
			self.distributed_to = None
			self.distribution_date = None
		# //// Neoffice — a tip belongs to the restaurant it was taken in (NeoResto lot 1, task 2): the one of its
		# //// table, else of the till that rang up its invoice, else the default restaurant (also when that till is
		# //// not a restaurant till, as for any record that names none).
		if self.restaurant:
			return
		# A tip taken at a SHOP till (it names its till) belongs to no restaurant, whatever restaurants the site has: it would
		# otherwise be counted in the default restaurant's tips (tips at a shop till, NeoCoiffeur study, 09.11.2026).
		if self.pos_profile and not self.restaurant_table:
			return
		if self.restaurant_table:
			self.restaurant = scope.restaurant_of_record("Restaurant Table", self.restaurant_table)
			return
		profile = None
		if self.sales_invoice:
			profile = frappe.db.get_value("Sales Invoice", self.sales_invoice, "pos_profile")
		scope.attach_to_restaurant(self, restaurant_for_profile(profile))

	# //// Neoffice — a tip that a closing or a payout handed out waits again only when that one is cancelled, with its entry (22.12.2026):
	# //// its status changed by hand would have it paid a second time.
	def _refuse_to_undo_a_payment(self):
		paid_by = self.payout or self.paid_closing
		if paid_by:
			frappe.throw(
				_("This tip was handed out by {0}: cancel that one to hand it out again.").format(paid_by)
			)
