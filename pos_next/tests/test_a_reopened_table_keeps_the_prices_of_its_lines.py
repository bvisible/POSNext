# //// Neoffice — added file (no upstream equivalent).
"""A table opened again hands the till what each line costs, and out of which price (25.12.2026).

The till was told the rate of a line, net of its discount, and its list price without a word on the discount: it took the net rate for the price of the dish, so an automatic
offer was taken on it once more each time the table was opened (a coffee at 4.00 with 10 % off: 3.60, then 3.24). It was not told the group of the article either, which the
station of a unit added there, the options given to a whole group and the offers of a till without the network go by.
"""

import frappe

from pos_next.api import restaurant as restaurant_api
from pos_next.tests.test_service_families import ServiceCase


class AReopenedTableKeepsThePricesOfItsLines(ServiceCase):
	def opened(self):
		return [
			(row["rate"], row["price_list_rate"], row["discount_percentage"], row["item_group"])
			for row in restaurant_api.open_table(self.table_a, self.fx.profile)["items"]
		]

	def test_each_line_says_its_list_price_its_discount_and_its_group(self):
		self.save(
			[
				self.line(self.cola, rate=9, price_list_rate=10, discount_percentage=10),
				self.line(self.soup),
			]
		)

		drinks, starters = (
			frappe.get_cached_value("Item", item, "item_group") for item in (self.cola, self.soup)
		)
		self.assertEqual(self.opened(), [(9, 10, 10, drinks), (10, 10, 0, starters)])

	def test_the_order_saved_as_it_was_read_costs_the_same(self):
		name = self.save([self.line(self.cola, rate=9, price_list_rate=10, discount_percentage=10)])
		before = self.opened()

		self.save(
			[self.line(self.cola, rate=9, price_list_rate=10, discount_percentage=10, kds_status="Pending")],
			name=name,
		)

		self.assertEqual(self.opened(), before)
		self.assertEqual(frappe.db.get_value("Sales Invoice", name, "net_total"), 9)
