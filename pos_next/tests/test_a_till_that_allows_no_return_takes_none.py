# //// Neoffice — added file (no upstream equivalent).
"""« Returns are allowed » does what it says (bvisible/neoffice-maintenance#3063, decision of 01.12.2026).

POS Settings.allow_return was read by no code of the till: a till whose box was unticked took returns all the same. Now the
till hides its return buttons where it is unticked, and the server refuses a return there: the draft of a return
(update_invoice), its payment (submit_invoice) and the return the dialog prepares (prepare_return_invoice). Ticked, nothing
changes. Every till took returns until now: a till with no settings of its own takes them (constants.DEFAULT_POS_SETTINGS), a
new till's box is ticked (the doctype's default), and the tills that existed are ticked once (the_tills_keep_their_returns).
The till's settings screen lists the switch, and the delay of a return counts while it is on.

The till's own server path, in the cashier's session; the scenery (the till, its VAT, its items) is the takeaway tax suite's.
Rolled back.
"""

import json

import frappe
from frappe.tests.roles import as_role
from frappe.tests.utils import FrappeTestCase
from frappe.utils import flt

from pos_next.api import invoices
from pos_next.tests.test_takeaway_tax_category import TakeawayTill
from pos_next.tests.test_till_writes_need_the_till import TILL

# What a stored document carries of its own, and a new one is not handed
STORED = (
	"name",
	"creation",
	"modified",
	"modified_by",
	"owner",
	"docstatus",
	"idx",
	"parent",
	"parentfield",
	"parenttype",
)


def plain(value):
	"""A stored document as a new one: without what the database wrote (its name, its dates, its rows' parents)."""
	if isinstance(value, dict):
		return {key: plain(item) for key, item in value.items() if key not in STORED}
	if isinstance(value, list):
		return [plain(item) for item in value]
	return value


def _due(doc):
	return flt(doc.rounded_total) or flt(doc.grand_total)


class TestATillThatAllowsNoReturnTakesNone(TakeawayTill, FrappeTestCase):
	def allow_returns(self, value):
		frappe.db.set_value("POS Settings", {"pos_profile": self.till}, "allow_return", value)

	def sold(self):
		sale = self.sale([self.food])
		with as_role(TILL):
			draft = invoices.update_invoice(json.dumps(sale))
			total = _due(frappe.get_doc("Sales Invoice", draft["name"]))
			paid = {
				**sale,
				"name": draft["name"],
				"payments": [{"mode_of_payment": self.fx.mode, "amount": total}],
			}
			invoices.submit_invoice(invoice=json.dumps(paid), data="{}")
		return frappe.get_doc("Sales Invoice", draft["name"])

	def the_return_of(self, sold):
		row = sold.items[0]
		return {
			"doctype": "Sales Invoice",
			"pos_profile": self.till,
			"customer": sold.customer,
			"company": sold.company,
			"is_return": 1,
			"return_against": sold.name,
			"update_outstanding_for_self": 0,
			"is_pos": 1,
			"update_stock": 1,
			"items": [
				{
					"item_code": row.item_code,
					"item_name": row.item_name,
					"qty": -1,
					"rate": row.rate,
					"warehouse": row.warehouse,
					"uom": row.uom,
					"conversion_factor": 1,
					"sales_invoice_item": row.name,
				}
			],
			"payments": [{"mode_of_payment": self.fx.mode, "amount": -_due(sold)}],
		}

	def returns_of(self, sold):
		return frappe.get_all(
			"Sales Invoice", filters={"return_against": sold.name, "is_return": 1}, pluck="name"
		)

	# --- unticked: no return

	def test_a_till_that_allows_no_return_refuses_the_draft_of_one(self):
		self.allow_returns(1)
		sold = self.sold()
		self.allow_returns(0)
		with as_role(TILL):
			self.assertRaises(
				frappe.ValidationError, invoices.update_invoice, json.dumps(self.the_return_of(sold))
			)
		self.assertEqual(self.returns_of(sold), [])

	def test_a_till_that_allows_no_return_refuses_to_take_one(self):
		self.allow_returns(1)
		sold = self.sold()
		self.allow_returns(0)
		with as_role(TILL):
			self.assertRaises(
				frappe.ValidationError,
				invoices.submit_invoice,
				invoice=json.dumps(self.the_return_of(sold)),
				data="{}",
			)
		self.assertEqual(self.returns_of(sold), [])

	def test_a_till_that_allows_no_return_prepares_none(self):
		self.allow_returns(1)
		sold = self.sold()
		self.allow_returns(0)
		with as_role(TILL):
			self.assertRaises(frappe.ValidationError, invoices.prepare_return_invoice, sold.name)

	# --- the desk's API is held to the same switch (the tester's pass of 01.12.2026): the refusal is the invoice's own

	def the_refusal(self):
		"""The words of the refusal, as the till's own say them (the same language as the call that raised it)."""
		return frappe._("Returns are not allowed at this till: tick « Returns are allowed » in its settings.")

	def a_return_as_a_plain_document(self, sold):
		"""A return the till's own path drafts (valid as the till makes it: its payments, its taxes), taken as a document the desk's API
		can be handed, and the draft taken away again, scenery: nothing of it stays."""
		with as_role(TILL):
			draft = invoices.update_invoice(json.dumps(self.the_return_of(sold)))
		document = plain(frappe.get_doc("Sales Invoice", draft["name"]).as_dict())
		frappe.delete_doc("Sales Invoice", draft["name"], force=True, ignore_permissions=True)
		return document

	def test_a_return_forced_through_the_desk_api_is_refused(self):
		self.allow_returns(1)
		sold = self.sold()
		document = self.a_return_as_a_plain_document(sold)
		self.assertEqual(self.returns_of(sold), [])
		self.allow_returns(0)
		with as_role(TILL):
			with self.assertRaises(frappe.ValidationError) as refused:
				frappe.client.insert(document)
		self.assertIn(self.the_refusal(), str(refused.exception))
		self.assertEqual(self.returns_of(sold), [])

	def test_a_return_drafted_then_submitted_through_the_desk_api_is_refused_once_unticked(self):
		self.allow_returns(1)
		sold = self.sold()
		with as_role(TILL):
			draft = invoices.update_invoice(json.dumps(self.the_return_of(sold)))
		self.allow_returns(0)
		with as_role(TILL):
			stored = frappe.get_doc("Sales Invoice", draft["name"]).as_dict()
			with self.assertRaises(frappe.ValidationError) as refused:
				frappe.client.submit(stored)
		self.assertIn(self.the_refusal(), str(refused.exception))
		self.assertEqual(frappe.db.get_value("Sales Invoice", draft["name"], "docstatus"), 0)

	def test_a_return_made_outside_a_till_is_as_before(self):
		self.allow_returns(1)
		sold = self.sold()
		self.allow_returns(0)
		returned = self.the_return_of(sold)
		# The return carries the sale's currency and rate: left to the exchange table, a CI site that has none rates it
		# apart from the sale, and ERPNext refuses a return whose rate is not its sale's.
		returned.update(
			{
				"pos_profile": None,
				"is_pos": 0,
				"payments": [],
				"currency": sold.currency,
				"conversion_rate": sold.conversion_rate,
				"plc_conversion_rate": sold.plc_conversion_rate,
			}
		)
		with as_role("accountant"):
			draft = frappe.client.insert(returned)
		self.assertEqual(frappe.db.get_value("Sales Invoice", draft["name"], "is_return"), 1)

	# --- ticked: as before

	def test_a_till_that_allows_returns_takes_one(self):
		self.allow_returns(1)
		sold = self.sold()
		with as_role(TILL):
			prepared = invoices.prepare_return_invoice(sold.name)
			done = invoices.submit_invoice(invoice=json.dumps(self.the_return_of(sold)), data="{}")
		self.assertTrue(prepared["items"])
		self.assertEqual(self.returns_of(sold), [done["name"]])
		self.assertEqual(
			flt(frappe.db.get_value("Sales Invoice", done["name"], "grand_total")), -flt(sold.grand_total)
		)

	# --- every till that took returns keeps them

	def test_a_till_with_no_settings_and_a_new_till_take_returns(self):
		from pos_next.api.constants import DEFAULT_POS_SETTINGS

		self.assertEqual(DEFAULT_POS_SETTINGS["allow_return"], 1)
		path = frappe.get_app_path("pos_next", "pos_next", "doctype", "pos_settings", "pos_settings.json")
		field = next(f for f in frappe.get_file_json(path)["fields"] if f["fieldname"] == "allow_return")
		self.assertEqual(field["default"], "1")
		self.assertTrue(invoices.returns_allowed("_Test a till with no settings 3063"))

	def test_the_tills_that_existed_keep_their_returns(self):
		from pos_next.patches import the_tills_keep_their_returns

		self.allow_returns(0)
		the_tills_keep_their_returns.execute()
		self.assertEqual(frappe.db.get_value("POS Settings", {"pos_profile": self.till}, "allow_return"), 1)

	def test_the_settings_screen_of_the_till_lists_the_switch_and_the_delay_follows_it(self):
		from pos_next.till_settings import registry

		setting = next(s for s in registry.SETTINGS if s.key == "allow_return")
		self.assertEqual((setting.group, setting.doctype), ("returns", "POS Settings"))
		self.assertNotIn("allow_return", registry.NOT_LISTED["POS Settings"])
		delay = next(s for s in registry.SETTINGS if s.key == "return_validity_days")
		self.assertEqual([(w.key, w.off) for w in delay.depends_on], [("allow_return", False)])
