# //// Neoffice — added file (no upstream equivalent).
"""From the shopping list to the order of a supplier (NeoResto purchases, lot D, 22.12.2026).

The suite pins:

- what the window shows: the lines still to order at that supplier, and no others, with the order in words;
- the order: a draft Purchase Order with the packagings, the prices the list knows and the delivery date, and the lines that say so;
- a free line goes on the site's default article as its description, or is said when the site has none;
- a supplier who bills in another currency gets no price of ours;
- an order deleted or cancelled gives its lines back; a second order never takes a line twice;
- how a supplier is ordered from is kept; and who may: a cashier makes nothing, a portal account reaches nothing.
"""

from unittest.mock import patch

import frappe
from frappe.tests.roles import as_role
from frappe.utils import add_days, getdate, nowdate

from pos_next.api import shopping as api
from pos_next.restaurant import shopping, supplier_order
from pos_next.tests.test_order_from_the_card import COFFEE, TEA, CardOrderCase, a_supply

CARRIER = "_Test CO Article divers"
EMAIL = "essais+commande-fournisseur@neoemail.ch"


class SupplierOrderCase(CardOrderCase):
	def setUp(self):
		super().setUp()
		self.coffee = a_supply(COFFEE, self.mains, self.buyer, self.supplier_a, "_Test CO Sac", 100, 24.0)
		self.tea = a_supply(TEA, self.mains, self.buyer, self.supplier_b, "_Test CO Boite", 50, 9.0)
		with as_role("client_admin"):
			self.list = shopping.new_list(company=self.buyer)
			shopping.add_article_line(self.list, self.coffee, 2)
			shopping.add_article_line(self.list, self.tea, 1)
		self.tomorrow = add_days(nowdate(), 1)
		# The site's own default article is not this suite's: none, unless a test names one
		patcher = patch.object(supplier_order, "_default_item", return_value=None)
		self.default_item = patcher.start()
		self.addCleanup(patcher.stop)

	def make(self, supplier=None, mode="Phone", email=None, delivery=None):
		with as_role("client_admin"):
			return supplier_order.make(
				self.list, supplier or self.supplier_a, delivery or self.tomorrow, mode, email
			)

	def lines(self):
		return {
			line.item or line.free_text: line for line in frappe.get_doc(shopping.DOCTYPE, self.list).lines
		}

	def lines_of(self, item):
		return [line for line in frappe.get_doc(shopping.DOCTYPE, self.list).lines if line.item == item]


class TestTheOrderOfASupplier(SupplierOrderCase):
	def test_the_window_shows_what_is_left_to_order_there_and_says_it_in_words(self):
		with as_role("client_admin"):
			shown = supplier_order.sheet(self.list, self.supplier_a, self.tomorrow)
		self.assertEqual(
			[(line["label"], line["quantity"], line["amount"]) for line in shown["lines"]],
			[(COFFEE, "2 \u00d7 _Test CO Sac", 48)],
		)
		self.assertIn(f"- 2 \u00d7 _Test CO Sac {COFFEE}", shown["text"])
		self.assertNotIn(TEA, shown["text"])
		self.assertTrue(shown["can_order"])
		self.assertIsNone(shown["mode"], "bought on site until it is said otherwise")

	def test_the_order_is_a_draft_with_the_packaging_the_price_and_the_date(self):
		done = self.make()
		order = frappe.get_doc("Purchase Order", done["order"])
		self.assertEqual((order.docstatus, order.supplier, order.company), (0, self.supplier_a, self.buyer))
		self.assertEqual(getdate(order.schedule_date), getdate(self.tomorrow))
		self.assertEqual(len(order.items), 1)
		row = order.items[0]
		self.assertEqual(
			(row.item_code, row.qty, row.uom, row.conversion_factor), (self.coffee, 2, "_Test CO Sac", 100)
		)
		self.assertEqual((row.rate, row.amount), (24, 48))
		coffee, tea = self.lines()[self.coffee], self.lines()[self.tea]
		self.assertEqual((coffee.line_state, coffee.purchase_order), ("Ordered", order.name))
		self.assertEqual((tea.line_state, tea.purchase_order), ("To buy", None))

	def test_a_line_is_ordered_once(self):
		self.make()
		before = frappe.db.count("Purchase Order")
		with self.assertRaises(frappe.ValidationError):
			self.make()
		self.assertEqual(frappe.db.count("Purchase Order"), before)

	def test_an_article_asked_again_once_ordered_is_a_new_line_to_order(self):
		"""Seen on the first trial: two more bags were added to the ordered line, and no order would ever have held them."""
		done = self.make()
		with as_role("client_admin"):
			shopping.add_article_line(self.list, self.coffee, 5)
		lines = [
			line for line in frappe.get_doc(shopping.DOCTYPE, self.list).lines if line.item == self.coffee
		]
		self.assertEqual(
			[(line.qty, line.line_state, line.purchase_order) for line in lines],
			[(2, "Ordered", done["order"]), (5, "To order", None)],
		)
		again = self.make()
		self.assertEqual([row.qty for row in frappe.get_doc("Purchase Order", again["order"]).items], [5])

	def test_what_an_order_holds_is_not_changed_from_the_list(self):
		self.make()
		row = self.lines()[self.coffee].name
		with as_role("client_admin"):
			for change in (
				lambda: shopping.set_quantity(self.list, row, 9),
				lambda: shopping.change_supplier(self.list, row, self.supplier_b),
				# Out of the list, or put aside, it would be asked for and ordered a second time
				lambda: shopping.remove_line(self.list, row),
				lambda: shopping.set_state(self.list, row, "Not needed"),
				lambda: shopping.set_state(self.list, row, "Already in stock"),
				lambda: shopping.set_state(self.list, row, "Not found"),
			):
				with self.assertRaises(frappe.ValidationError):
					change()
			# The stores round finds some left: the line on the order stays, the round has its own
			shopping.round_answer(self.list, self.coffee, "enough")
			self.assertEqual(self.lines_of(self.coffee)[0].line_state, "Ordered")
			shopping.set_state(self.list, row, "Bought")
		line = self.lines_of(self.coffee)[0]
		self.assertEqual((line.qty, line.supplier, line.line_state), (2, self.supplier_a, "Bought"))

	def test_what_is_put_aside_or_bought_is_not_ordered(self):
		with as_role("client_admin"):
			shopping.set_state(self.list, self.lines()[self.coffee].name, "Already in stock")
			self.assertEqual(supplier_order.sheet(self.list, self.supplier_a)["lines"], [])

	def test_the_way_and_the_address_are_kept_for_the_next_list(self):
		done = self.make(mode="Email", email=EMAIL)
		kept = frappe.db.get_value("Supplier", self.supplier_a, ["order_mode", "order_email"])
		self.assertEqual(tuple(kept), ("Email", EMAIL))
		self.assertEqual(frappe.db.get_value("Purchase Order", done["order"], "contact_email"), EMAIL)
		self.assertEqual(shopping.starting_state(self.supplier_a), "To order")

	def test_nothing_is_sent_by_making_an_order(self):
		before = (
			frappe.db.count("Email Queue"),
			frappe.db.count("Communication", {"communication_type": "Communication"}),
		)
		self.make(mode="Email", email=EMAIL)
		after = (
			frappe.db.count("Email Queue"),
			frappe.db.count("Communication", {"communication_type": "Communication"}),
		)
		self.assertEqual(after, before)

	def test_what_cannot_be_an_order_is_refused_and_writes_nothing(self):
		before = frappe.db.count("Purchase Order")
		for asked in (
			{"mode": "On site"},
			{"mode": "Email", "email": ""},
			{"mode": "Email", "email": "nobody"},
			{"delivery": add_days(nowdate(), -1)},
			{"supplier": "_Test CO nobody"},
		):
			with self.subTest(asked), self.assertRaises(frappe.ValidationError):
				self.make(**asked)
		self.assertEqual(frappe.db.count("Purchase Order"), before)
		self.assertEqual(self.lines()[self.coffee].line_state, "To buy")

	def test_the_order_of_a_supplier_who_bills_in_another_currency_is_in_his_with_no_price_of_ours(self):
		ours = frappe.get_cached_value("Company", self.buyer, "default_currency")
		theirs = "EUR" if ours != "EUR" else "USD"
		frappe.db.set_value("Supplier", self.supplier_a, "default_currency", theirs)
		# The rate of the day is the site's: given here, so that nothing is asked of the network
		with patch("erpnext.controllers.accounts_controller.get_exchange_rate", return_value=0.93):
			done = self.make()
		order = frappe.get_doc("Purchase Order", done["order"])
		self.assertEqual((order.currency, order.conversion_rate), (theirs, 0.93))
		self.assertEqual([(row.qty, row.rate, row.price_list_rate) for row in order.items], [(2, 0, 0)])


class TestTheFreeLines(SupplierOrderCase):
	def setUp(self):
		super().setUp()
		with as_role("client_admin"):
			shopping.add_free_line(self.list, "Gift <b>wrap</b>", 3, "rolls", self.supplier_a)
			shopping.add_free_line(self.list, "Candles", 12, None, self.supplier_a)

	def test_they_go_together_on_the_sites_default_article_as_its_description(self):
		frappe.get_doc(
			{
				"doctype": "Item",
				"item_code": CARRIER,
				"item_name": CARRIER,
				"item_group": self.mains,
				"stock_uom": "Nos",
				"is_stock_item": 0,
			}
		).insert(ignore_permissions=True)
		self.default_item.return_value = CARRIER
		done = self.make()
		self.assertEqual((done["lines"], done["left"]), (3, []))
		rows = {row.item_code: row for row in frappe.get_doc("Purchase Order", done["order"]).items}
		self.assertEqual(set(rows), {self.coffee, CARRIER})
		self.assertIn("3 rolls Gift", rows[CARRIER].description)
		self.assertIn("12 Candles", rows[CARRIER].description)
		self.assertNotIn("<b>", rows[CARRIER].description)
		self.assertEqual(self.lines()["Candles"].purchase_order, done["order"])

	def test_the_same_words_asked_again_take_the_quantity(self):
		with as_role("client_admin"):
			shopping.add_free_line(self.list, "candles", 6, None, self.supplier_a)
			shopping.add_free_line(self.list, "Candles", 1, "box", self.supplier_a)
		lines = [
			(line.free_text, line.qty, line.unit_text)
			for line in frappe.get_doc(shopping.DOCTYPE, self.list).lines
			if not line.item
		]
		self.assertEqual(
			lines, [("Gift <b>wrap</b>", 3, "rolls"), ("Candles", 18, None), ("Candles", 1, "box")]
		)

	def test_they_are_said_and_stay_on_the_list_where_the_site_has_no_such_article(self):
		done = self.make()
		self.assertEqual(done["left"], ["Gift <b>wrap</b>", "Candles"])
		self.assertEqual(self.lines()["Candles"].line_state, "To buy")
		with self.assertRaises(frappe.ValidationError):
			self.make()


class TestAnOrderThatIsNoLongerPlaced(SupplierOrderCase):
	def test_a_draft_deleted_gives_its_lines_back(self):
		done = self.make()
		with as_role("client_admin"):
			frappe.delete_doc("Purchase Order", done["order"])
		self.assertFalse(frappe.db.exists("Purchase Order", done["order"]))
		line = self.lines()[self.coffee]
		# The supplier is ordered from by phone now: the line waits to be ordered again
		self.assertEqual((line.line_state, line.purchase_order), ("To order", None))

	def test_an_order_cancelled_gives_them_back_and_a_line_already_bought_stays_so(self):
		done = self.make()
		with as_role("client_admin"):
			frappe.get_doc("Purchase Order", done["order"]).submit()
			shopping.set_state(self.list, self.lines()[self.coffee].name, "Bought")
			frappe.get_doc("Purchase Order", done["order"]).cancel()
		line = self.lines()[self.coffee]
		self.assertEqual((line.line_state, line.purchase_order), ("Bought", None))


class TestWhoMayOrder(SupplierOrderCase):
	def test_an_order_placed_outside_of_the_erp_is_noted_and_makes_no_document(self):
		before = frappe.db.count("Purchase Order")
		with as_role("client_admin"):
			self.assertEqual(supplier_order.mark_ordered(self.list, self.supplier_a), 1)
		self.assertEqual(self.lines()[self.coffee].line_state, "Ordered")
		self.assertEqual(self.lines()[self.tea].line_state, "To buy")
		self.assertEqual(frappe.db.count("Purchase Order"), before)

	def test_what_was_ordered_by_hand_is_put_back_to_order_before_it_changes(self):
		"""The supplier was called for two bags: three on the list would be one that nobody asked him for."""
		with as_role("client_admin"):
			supplier_order.mark_ordered(self.list, self.supplier_a)
			row = self.lines()[self.coffee].name
			with self.assertRaises(frappe.ValidationError):
				shopping.set_quantity(self.list, row, 3)
			shopping.set_state(self.list, row, "To order")
			shopping.set_quantity(self.list, row, 3)
		self.assertEqual(
			(self.lines()[self.coffee].qty, self.lines()[self.coffee].line_state), (3, "To order")
		)

	def test_a_cashier_a_portal_account_and_a_visitor_order_nothing(self):
		calls = (
			lambda: api.get_supplier_order(self.list, self.supplier_a),
			lambda: api.make_supplier_order(self.list, self.supplier_a, self.tomorrow, "Phone"),
			lambda: api.mark_supplier_ordered(self.list, self.supplier_a),
		)
		for role in ("cashier", "portal_customer", "Guest"):
			for ask in calls:
				with self.subTest(role), as_role(role), self.assertRaises(frappe.PermissionError):
					ask()
		self.assertEqual(self.lines()[self.coffee].line_state, "To buy")

	def test_nothing_is_ordered_where_neoresto_is_off(self):
		with patch.dict(frappe.conf, {"neoresto_active": 0}), self.assertRaises(frappe.ValidationError):
			self.make()
