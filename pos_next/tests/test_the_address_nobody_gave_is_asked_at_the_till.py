# //// Neoffice — added file (no upstream equivalent). The e-mail address of a customer who has none, asked at the till (29.12.2026, neoffice-maintenance#4341).
"""Whoever books by telephone gives a name and a number. The till asks for the address once they are there; the site's hook decides who is
missing one and writes it. Here the hook is played: what the till asks it, and what it does with its answers."""

from unittest import TestCase
from unittest.mock import patch

import frappe

from pos_next.api import appointments, cash_entry, email

WORDS = {
	"title": "No address yet",
	"note": "Ask for it.",
	"field": "E-mail address",
	"save": "Save",
	"noted": "Address saved",
}
SALE = ("Till A", "CUST-1")


class TheAddressNobodyGave(TestCase):
	def setUp(self):
		self.asked, self.answer = [], WORDS
		for target, name, stand_in in (
			(appointments, "_first_answer", self.site),
			(cash_entry, "require_document_till", lambda doctype, name: None),
			(email, "_of_the_invoice", lambda name: SALE),
			(email.frappe.db, "get_value", lambda *args, **kwargs: SALE),
		):
			played = patch.object(target, name, stand_in)
			played.start()
			self.addCleanup(played.stop)

	def site(self, hook, *args):
		self.asked.append((hook, *args))
		if isinstance(self.answer, Exception):
			raise self.answer
		return self.answer

	def test_the_words_come_from_the_site_and_nothing_is_asked_when_one_is_missing(self):
		self.assertEqual(email.get_missing_address("INV-1"), WORDS)
		self.assertEqual(self.asked, [("pos_next_customer_address", *SALE)])
		for answer in (None, {}, "text", {**WORDS, "save": ""}):
			with self.subTest(answer=answer):
				self.answer = answer
				self.assertIsNone(email.get_missing_address("INV-1"))

	def test_the_address_of_a_sale_goes_to_its_customer(self):
		self.answer = {"email": "lea@example.ch"}
		self.assertEqual(email.note_customer_address("lea@example.ch", "INV-1"), {"email": "lea@example.ch"})
		self.assertEqual(self.asked, [("pos_next_customer_address", *SALE, "lea@example.ch")])

	def test_a_sale_of_another_till_is_neither_read_nor_written(self):
		for act in (
			lambda: email.get_missing_address("INV-1"),
			lambda: email.note_customer_address("lea@example.ch", "INV-1"),
		):
			with patch.object(
				cash_entry, "require_document_till", side_effect=frappe.PermissionError
			) as door:
				self.assertRaises(frappe.PermissionError, act)
			door.assert_called_once_with("Sales Invoice", "INV-1")
		self.assertEqual(self.asked, [])

	def test_the_address_of_a_card_passes_the_door_of_its_till(self):
		with patch("pos_next.api.cash_entry.require_till_access", side_effect=frappe.PermissionError) as door:
			with self.assertRaises(frappe.PermissionError):
				email.note_customer_address("lea@example.ch", None, "Till B", "CUST-2")
		door.assert_called_once_with("Till B")
		self.assertEqual(self.asked, [])

	def test_the_address_an_invoice_was_sent_to_is_kept_and_several_are_not(self):
		email._keep_the_address("INV-1", "lea@example.ch")
		self.assertEqual(self.asked, [("pos_next_customer_address", *SALE, "lea@example.ch")])
		email._keep_the_address("INV-1", "lea@example.ch,office@example.ch")
		self.assertEqual(len(self.asked), 1)

	def test_an_address_that_cannot_be_kept_never_says_the_invoice_did_not_leave(self):
		self.answer = frappe.ValidationError("no")
		before = list(frappe.message_log)
		with patch.object(email.frappe, "log_error") as logged:
			email._keep_the_address("INV-1", "lea@example.ch")
		logged.assert_called_once()
		self.assertEqual(frappe.message_log, before)
