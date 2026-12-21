# //// Neoffice — added file (no upstream equivalent).
"""ERPNext 16 reads two settings on a doctype named « POS Settings », and that name is POSNext's: one row per till, not ERPNext's single.

`frappe.db.get_single_value("POS Settings", "invoice_type")` refuses a field the doctype does not have. On the first climb of a
copy to Frappe 16 with our own branches, the migration stopped there (`erpnext.patches.v16_0.set_invoice_type_in_pos_settings`,
21.12.2026), and ERPNext's own closing entry and POS Invoice read the same field. POSNext carries the two fields, hidden: nobody
fills them on a till, the value ERPNext asks for is its own line of `tabSingles`. POSNext's sales are Sales Invoices either way.
"""

import re
from pathlib import Path

import frappe
from frappe.tests.utils import FrappeTestCase

READ_BY_ERPNEXT_16 = ("invoice_type", "post_change_gl_entries")


class TestErpnext16FindsWhatItReadsOnTheTillSettings(FrappeTestCase):
	def test_the_two_settings_are_read_without_an_error(self):
		for fieldname in READ_BY_ERPNEXT_16:
			with self.subTest(fieldname=fieldname):
				# cache=False: a value kept by an earlier read would hide the refusal
				frappe.db.get_single_value("POS Settings", fieldname, cache=False)

	def test_nobody_sees_them_on_a_till(self):
		meta = frappe.get_meta("POS Settings")
		for fieldname in READ_BY_ERPNEXT_16:
			with self.subTest(fieldname=fieldname):
				field = meta.get_field(fieldname)
				self.assertTrue(field, "ERPNext 16 reads this field on the doctype of this name")
				self.assertEqual((field.hidden, field.read_only, field.no_copy), (1, 1, 1))

	def test_every_setting_the_installed_erpnext_reads_there_exists(self):
		# the next version of ERPNext may read one more: this names it before a migration stops on it
		meta = frappe.get_meta("POS Settings")
		reads = re.compile(r"""get_single_value\(\s*["']POS Settings["'],\s*["'](\w+)["']""")
		missing = set()
		for source in Path(frappe.get_app_path("erpnext")).rglob("*.py"):
			if source.name.startswith("test_"):
				continue
			for fieldname in reads.findall(source.read_text(encoding="utf-8")):
				if not meta.has_field(fieldname):
					missing.add(f"{fieldname} ({source.name})")
		self.assertEqual(sorted(missing), [])
