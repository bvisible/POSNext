# //// Neoffice — added file (no upstream equivalent): the tax of each line of a return, wherever the engine keeps it.
import json
import unittest
from typing import ClassVar

import frappe

from pos_next.api.invoices import _build_item_tax_map

row = frappe._dict


class TestTheTaxOfEachLineIsReadOnErpnext15And16(unittest.TestCase):
	"""ERPNext 15 writes what each tax row charged on each item as JSON on the row; ERPNext 16 as rows of the document, in
	memory until it is saved. Read the 15 way on 16, a return says no tax per unit: the refund offered is short of it."""

	ITEMS = (
		row(name="i1", item_code="STEAK"),
		row(name="i2", item_code="BREAD"),
		row(name="i3", item_code="STEAK"),
	)
	CHARGED = ((0, 8.1, -3.75), (1, 2.6, -0.25), (2, 8.1, -1.0))
	EXPECTED: ClassVar[dict] = {"STEAK": 4.75, "BREAD": 0.25}

	def test_erpnext_15_keeps_it_on_the_tax_row(self):
		detail = {"STEAK": [8.1, -4.75], "BREAD": [2.6, -0.25]}
		for written in (json.dumps(detail), detail):
			doc = row(taxes=[row(name="t1", item_wise_tax_detail=written)])
			self.assertEqual(_build_item_tax_map(doc), self.EXPECTED)

	def test_erpnext_16_keeps_it_in_memory_while_the_return_is_prepared(self):
		tax = row(name="t1")
		doc = row(taxes=[tax], conversion_rate=1)
		doc["_item_wise_tax_details"] = [
			row(item=self.ITEMS[i], tax=tax, rate=rate, amount=amount) for i, rate, amount in self.CHARGED
		]
		self.assertEqual(_build_item_tax_map(doc), self.EXPECTED)

	def test_erpnext_16_keeps_it_in_a_table_of_a_saved_document_in_the_company_currency(self):
		doc = row(taxes=[row(name="t1")], conversion_rate=0.5)
		doc["items"] = list(self.ITEMS)
		doc["item_wise_tax_details"] = [
			row(item_row=self.ITEMS[i].name, tax_row="t1", rate=rate, amount=amount / 2)
			for i, rate, amount in self.CHARGED
		]
		self.assertEqual(_build_item_tax_map(doc), self.EXPECTED)

	def test_a_document_without_tax_has_none(self):
		self.assertEqual(_build_item_tax_map(row(taxes=[])), {})
