# //// Neoffice — added file (no upstream equivalent).
"""A new till prices the VAT the way its sales tax template does (neoffice-maintenance#3794).

A till's « Tax Inclusive » (POS Settings) decides, at every sale, whether the tax rows are held in the price or added on top
(sales_invoice_hooks.apply_tax_inclusive): it overrides the template's own `included_in_print_rate`. The row was born with the
default, 0, whatever the template said. A shop's second till, opened for the first time, so added the VAT a second time to
prices that already held it: an item on the shelf at 14.90 was charged 16.10. The row is now born with what its template
says. The suite rolls everything back.
"""

import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt

from pos_next.api.sales_invoice_hooks import apply_tax_inclusive
from pos_next.pos_next.doctype.pos_settings.pos_settings import get_pos_settings
from pos_next.tests.test_takeaway_tax_category import _fresh, _vat_account, _vat_group
from pos_next.tests.test_till_writes_need_the_till import CASHIER_ROLE, OTHER_TILL, TILL, _till_fixture, _user

NEW_TILL = "_Test A New Till Prices The VAT"
SAVEPOINT = "new_till_vat_test"
PRICE = 14.90


def tax_inclusive(profile):
	return frappe.db.get_value("POS Settings", {"pos_profile": profile}, "tax_inclusive")


def _template(company, title, rows):
	abbr = frappe.get_cached_value("Company", company, "abbr")
	_fresh("Sales Taxes and Charges Template", f"{title} - {abbr}")
	return (
		frappe.get_doc(
			{"doctype": "Sales Taxes and Charges Template", "title": title, "company": company, "taxes": rows}
		)
		.insert(ignore_permissions=True)
		.name
	)


class TestANewTillPricesTheVatTheWayItsTemplateDoes(FrappeTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		cls.addClassCleanup(frappe.set_user, "Administrator")
		_user(TILL, [CASHIER_ROLE], "System User")
		_user(OTHER_TILL, ["Blogger"], "System User")
		cls.fx = _till_fixture()
		company = cls.fx.company
		cls.vat = _vat_account(company, _vat_group(company), "_Test VAT 8.1 at a new till")

		def row(included, charge_type="On Net Total", rate=8.1):
			return {
				"charge_type": charge_type,
				"account_head": cls.vat,
				"description": "VAT",
				"rate": rate,
				"tax_amount": 1 if charge_type == "Actual" else 0,
				"included_in_print_rate": included,
			}

		cls.held = _template(company, "_Test VAT held in the price", [row(1)])
		cls.added = _template(company, "_Test VAT added to the price", [row(0)])
		cls.held_and_a_fee = _template(
			company, "_Test VAT held and a fixed fee", [row(1), row(0, charge_type="Actual", rate=0)]
		)

	def setUp(self):
		frappe.set_user("Administrator")
		frappe.db.savepoint(SAVEPOINT)
		self.addCleanup(frappe.db.rollback, save_point=SAVEPOINT)
		self.addCleanup(frappe.set_user, "Administrator")

	def a_new_till(self, template):
		new = frappe.copy_doc(frappe.get_doc("POS Profile", self.fx.profile))
		new.name = NEW_TILL
		new.taxes_and_charges = template
		return new.insert(ignore_permissions=True).name

	def a_sale_at(self, till):
		"""What the till's sale comes to once the server has priced it (the hook a saved sale runs)."""
		sale = frappe.new_doc("Sales Invoice")
		sale.update(
			{
				"is_pos": 1,
				"pos_profile": till,
				"company": self.fx.company,
				"currency": self.fx.currency,
				"customer": self.fx.customer,
				"selling_price_list": self.fx.price_list,
				"taxes_and_charges": frappe.db.get_value("POS Profile", till, "taxes_and_charges"),
			}
		)
		sale.append("items", {"item_code": self.fx.item, "qty": 1, "rate": PRICE, "price_list_rate": PRICE})
		sale.set_taxes()
		apply_tax_inclusive(sale)
		sale.calculate_taxes_and_totals()
		return sale

	def test_a_till_whose_template_holds_the_vat_is_born_tax_inclusive(self):
		self.assertEqual(tax_inclusive(self.a_new_till(self.held)), 1)

	def test_a_till_whose_template_adds_the_vat_is_born_tax_exclusive(self):
		self.assertEqual(tax_inclusive(self.a_new_till(self.added)), 0)

	def test_a_fixed_fee_of_the_template_does_not_count(self):
		# An « Actual » row is never held in the price (apply_tax_inclusive leaves it out): the VAT row decides
		self.assertEqual(tax_inclusive(self.a_new_till(self.held_and_a_fee)), 1)

	def test_a_till_with_no_template_reads_the_company_default(self):
		default = frappe.get_doc("Sales Taxes and Charges Template", self.held)
		default.is_default = 1
		default.save(ignore_permissions=True)

		self.assertEqual(tax_inclusive(self.a_new_till(None)), 1)

	def test_a_till_opened_for_the_first_time_reads_its_template(self):
		# The case of the shop: a profile made long before, whose settings row is made by the till's first opening
		till = self.a_new_till(self.held)
		frappe.delete_doc(
			"POS Settings",
			frappe.db.get_value("POS Settings", {"pos_profile": till}),
			force=True,
			ignore_permissions=True,
		)
		frappe.set_user(TILL)

		self.assertEqual(get_pos_settings(till).get("tax_inclusive"), 1)
		frappe.set_user("Administrator")
		self.assertEqual(tax_inclusive(till), 1)

	def test_a_sale_at_the_new_till_costs_the_shelf_price(self):
		sale = self.a_sale_at(self.a_new_till(self.held))

		self.assertEqual(flt(sale.grand_total, 2), PRICE)
		self.assertEqual(flt(sale.total_taxes_and_charges, 2), flt(PRICE - PRICE / 1.081, 2))

	def test_a_till_set_by_hand_keeps_what_was_chosen(self):
		till = self.a_new_till(self.held)
		frappe.db.set_value("POS Settings", {"pos_profile": till}, "tax_inclusive", 0)

		self.assertEqual(get_pos_settings(till).get("tax_inclusive"), 0)
