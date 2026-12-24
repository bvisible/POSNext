# //// Neoffice — added file (no upstream equivalent). The carte a restaurant serves: an ordered list
# //// of category headers, dishes and menus that replaces the product grid at the till. validate()
# //// blanks price/item/menu on Category rows because a header is a separator, not a sellable line —
# //// a stale price there prints a price on the section title (f2392119, 2026-03-22 "restaurant card
# //// system (carte de restaurant)"; 9f1968d7, 2026-03-22).
import frappe
from frappe import _
from frappe.model.document import Document

from pos_next.restaurant import scope, service_families


class RestaurantCard(Document):
	def validate(self):
		# //// Neoffice — a card belongs to a restaurant (NeoResto lot 1, task 2); one that names none, a card
		# //// made before the restaurants, belongs to the default restaurant.
		scope.attach_to_restaurant(self)
		for item in self.items:
			# Clear irrelevant fields for category rows
			if item.item_type == "Category":
				item.price = 0
				item.item = None
				item.menu = None
			# //// Neoffice — a dish has one name, its article's: a copy kept here stayed the old one once the article was renamed (asked on 23.12.2026)
			elif item.item_type == "Item":
				item.label = None
		# //// Neoffice — the colour of a heading is written `#RRGGBB` or not at all, and only a heading has one: the screens put it in a style (asked on 20.12.2026)
		for item in self.items:
			colour = item.get("color")
			if not colour:
				item.color = None
			elif item.item_type != "Category" or service_families.valid_color(colour) != colour:
				frappe.throw(_("A colour is written as #RRGGBB"), frappe.ValidationError)
