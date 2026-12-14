# //// Neoffice — added file (no upstream equivalent).
"""A table opened again gives its lines back in the order they were sold (found by the independent tester on 13.12.2026).

The lines of a sale are children of the invoice: their names are hashes, and a read with no `order_by` hands them back in the order of
those names, which is no order at all. The dishes of a guest's menu then came back with the dessert before the starter, on the table
screen and on the paper printed from it. Two reads of a table's order had no `order_by`: `open_table` (a stored draft) and
`get_table_order`. Both now sort on `idx`, as the other reads of the lines already do (maintenance#2075).

Eight lines make the old order a coin that lands the same way once in forty thousand: the suite does not pass by luck.
The suite builds everything it needs (the menu of `test_service_families`, a restaurant, a table, a till) and rolls back.
"""

from pos_next.api import restaurant as restaurant_api
from pos_next.tests.test_service_families import ServiceCase

ORDER = [f"line {number}" for number in range(1, 9)]


class AReopenedTableKeepsTheOrderOfItsLines(ServiceCase):
	def sold_in_order(self):
		return self.save(
			[self.line(self.cola, posa_special_instructions=text) for text in ORDER],
		)

	def test_a_table_opened_again_gives_its_lines_in_the_order_they_were_sold(self):
		self.sold_in_order()
		opened = restaurant_api.open_table(self.table_a, self.fx.profile)
		self.assertEqual([row["posa_special_instructions"] for row in opened["items"]], ORDER)

	def test_the_order_screen_of_a_table_gives_its_lines_in_the_order_they_were_sold(self):
		self.sold_in_order()
		order = restaurant_api.get_table_order(self.table_a)
		self.assertEqual([row["posa_special_instructions"] for row in order["items"]], ORDER)
