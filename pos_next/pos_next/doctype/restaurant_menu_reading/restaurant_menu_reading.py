# //// Neoffice — added file (no upstream equivalent). The readings of a restaurant's public menu, one row per restaurant and per day (asked on
# //// 26.12.2026): the counting is in pos_next.restaurant.menu_readings, a document only holds the numbers.
from hashlib import sha256

from frappe.model.document import Document


def name_of(restaurant, day):
	"""One row for a restaurant and a day, told by its name: two phones that open the menu at the same moment write the same row."""
	return f"{day}-{sha256(restaurant.encode()).hexdigest()[:10]}"


class RestaurantMenuReading(Document):
	def autoname(self):
		self.name = name_of(self.restaurant, self.reading_date)
