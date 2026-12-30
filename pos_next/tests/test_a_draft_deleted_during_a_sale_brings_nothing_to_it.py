# //// Neoffice — added file (no upstream equivalent).
"""A draft deleted at one till while another one sells: the sale holds its own lines and its own money.

Deleting the last invoice of a series gives its number back. A sale whose request began before the deletion, and took the number after
it, still saw the deleted draft under its own name. Read back, the draft became part of the sale: 80 booked at 130, and 50 asked of the
customer (maintenance#4363). Frappe now leaves such a number alone (`naming.deleted_but_still_seen`), and one number stays unused.

One connection cannot show it: the other till is a thread, with its own connection. What both must see is committed, and taken away when
the class ends; the sales under test are never committed.
"""

import json
from threading import Thread

import frappe
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt

from pos_next.api import invoices
from pos_next.tests.invoice_fixtures import create_pos_profile

OWN, OTHER = "_PNXT number given back, sold", "_PNXT number given back, deleted"
PRICES = {OWN: 80.0, OTHER: 50.0}
PATIENCE = 60


class _OtherTill(Thread):
	"""The other till deletes its draft, in a request of its own."""

	def __init__(self, draft, till):
		super().__init__(daemon=True)
		self.site, self.draft, self.till, self.error = frappe.local.site, draft, till, None

	def run(self):
		frappe.init(site=self.site)
		try:
			frappe.connect()
			frappe.flags.in_test = True
			with as_role("cashier"):
				invoices.delete_loose_draft(self.draft, self.till)
			frappe.db.commit()
		except Exception:
			self.error = frappe.get_traceback()
			frappe.db.rollback()
		finally:
			frappe.destroy()


class TestADraftDeletedDuringASaleBringsNothingToIt(FrappeTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		frappe.set_user("Administrator")
		known = set(frappe.get_all("POS Profile", pluck="name"))
		cls.till = create_pos_profile()
		cls.made_the_till = cls.till.name not in known
		group = frappe.db.get_value("Item Group", {"is_group": 0}, "name")
		for code in PRICES:
			frappe.get_doc(
				{
					"doctype": "Item",
					"item_code": code,
					"item_name": code,
					"item_group": group,
					"stock_uom": "Nos",
					"is_stock_item": 0,
					"is_sales_item": 1,
				}
			).insert(ignore_permissions=True)
		cls.settings = frappe.db.get_value("POS Settings", {"pos_profile": cls.till.name})
		cls.before = frappe.db.get_value(
			"POS Settings", cls.settings, ["allow_partial_payment", "allow_return"], as_dict=True
		)
		cls.addClassCleanup(cls._leave_nothing)
		with as_role("cashier"):
			pass  # the account of the role is made here, and committed with the rest
		frappe.db.commit()

	@classmethod
	def _leave_nothing(cls):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		left = frappe.get_all(
			"Sales Invoice Item", {"item_code": ("in", list(PRICES))}, ["parent", "docstatus"], distinct=True
		)
		for row in left:
			if row.docstatus:  # the sale a return gives back: its papers go with it
				for doctype, field in (
					("GL Entry", "voucher_no"),
					("Payment Ledger Entry", "voucher_no"),
					("Sales Invoice Item", "parent"),
					("Sales Invoice Payment", "parent"),
					("Sales Invoice", "name"),
				):
					frappe.db.delete(doctype, {field: row.parent})
			else:
				frappe.delete_doc("Sales Invoice", row.parent, force=1, ignore_permissions=True)
		if cls.made_the_till:
			frappe.delete_doc("POS Settings", cls.settings, force=1, ignore_permissions=True)
			frappe.delete_doc("POS Profile", cls.till.name, force=1, ignore_permissions=True)
		else:
			frappe.db.set_value("POS Settings", cls.settings, dict(cls.before))
		for code in PRICES:
			frappe.delete_doc("Item", code, force=1, ignore_permissions=True)
		frappe.db.commit()

	def tearDown(self):
		frappe.db.rollback()

	def _cart(self, item, qty=1, **more):
		price = PRICES[item]
		return {
			"doctype": "Sales Invoice",
			"pos_profile": self.till.name,
			"customer": self.till.customer,
			"is_pos": 1,
			"update_stock": 1,
			"items": [
				{
					"item_code": item,
					"item_name": item,
					"qty": qty,
					"rate": price,
					"price_list_rate": price,
					"uom": "Nos",
					"conversion_factor": 1,
				}
			],
			"payments": [{"mode_of_payment": "Cash", "amount": qty * price}],
			**more,
		}

	def _the_other_till_deletes_its_draft(self, paid):
		"""Its draft is the last invoice of the series. This request has begun when the draft goes."""
		with as_role("cashier"):
			draft = invoices.update_invoice(
				json.dumps(self._cart(OTHER, **({} if paid else {"payments": []})))
			)["name"]
		# As a till leaves it: in a session. The name alone is read by the deletion
		frappe.db.set_value("Sales Invoice", draft, "posa_pos_opening_shift", "_PNXT number given back")
		frappe.db.commit()
		frappe.db.get_value("Sales Invoice", draft)
		other = _OtherTill(draft, self.till.name)
		other.start()
		other.join(PATIENCE)
		self.assertIsNone(other.error)
		self.assertTrue(frappe.db.get_value("Sales Invoice", draft), "this request must still see the draft")
		return draft

	def _settle(self, **settings):
		frappe.db.set_value("POS Settings", self.settings, settings)
		frappe.db.commit()

	def _whole(self, cart):
		"""The cart and its payment in one request, as a sale made offline and a return are sent."""
		with as_role("cashier"):
			return invoices.submit_invoice(data=json.dumps({"invoice": cart, "data": {}}))["name"]

	def _is_only_its_own(self, name, deleted, amount=80.0):
		sale = frappe.db.get_value(
			"Sales Invoice",
			name,
			["docstatus", "grand_total", "paid_amount", "outstanding_amount"],
			as_dict=True,
		)
		self.assertEqual(
			(sale.docstatus, flt(sale.grand_total), flt(sale.paid_amount), flt(sale.outstanding_amount)),
			(1, amount, amount, 0.0),
		)
		lines = frappe.get_all("Sales Invoice Item", {"parent": name}, ["item_code", "amount"])
		self.assertEqual([(row.item_code, flt(row.amount)) for row in lines], [(OWN, amount)])
		income = frappe.get_all("GL Entry", {"voucher_no": name, "is_cancelled": 0}, ["debit", "credit"])
		self.assertEqual(sum(flt(row.debit) for row in income), sum(flt(row.credit) for row in income))
		self.assertEqual(sum(flt(row.debit) for row in income), 2 * abs(amount))
		self.assertEqual(int(name[-5:]), int(deleted[-5:]) + 1, "the number given back is left alone")

	def test_a_sale_made_offline_beside_a_draft_nobody_paid(self):
		self._settle(allow_partial_payment=0)
		deleted = self._the_other_till_deletes_its_draft(paid=False)
		self._is_only_its_own(
			self._whole(self._cart(OWN, offline_id="pos_offline_number-given-back-1")), deleted
		)

	def test_a_sale_made_offline_beside_a_paid_draft(self):
		self._settle(allow_partial_payment=0)
		deleted = self._the_other_till_deletes_its_draft(paid=True)
		self._is_only_its_own(
			self._whole(self._cart(OWN, offline_id="pos_offline_number-given-back-2")), deleted
		)

	def test_a_till_that_takes_no_part_still_sells(self):
		"""It refused the sale: the total held 50 more than what was paid."""
		self._settle(allow_partial_payment=0)
		deleted = self._the_other_till_deletes_its_draft(paid=False)
		self._is_only_its_own(self._whole(self._cart(OWN)), deleted)

	def test_a_till_that_takes_a_part_books_the_price_only(self):
		self._settle(allow_partial_payment=1)
		deleted = self._the_other_till_deletes_its_draft(paid=False)
		self._is_only_its_own(self._whole(self._cart(OWN)), deleted)

	def test_a_return(self):
		self._settle(allow_partial_payment=0, allow_return=1)
		sold = self._whole(self._cart(OWN))
		line = frappe.db.get_value("Sales Invoice Item", {"parent": sold})
		deleted = self._the_other_till_deletes_its_draft(paid=False)
		back = self._cart(OWN, qty=-1, is_return=1, return_against=sold)
		back["items"][0]["sales_invoice_item"] = line
		self._is_only_its_own(self._whole(back), deleted, amount=-80.0)
