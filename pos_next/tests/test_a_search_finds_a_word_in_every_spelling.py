# //// Neoffice — added file (no upstream equivalent).
"""A search finds a word in every spelling it is stored under (asked on 18.12.2026: « Rœsti » was not found by « roesti »).

`spellings()` is plain Python: no site, no database. `like()` below reads a stored text the way the database's collation does (case and accents ignored, a ligature
and « ß » kept as letters of their own), so the tests say what a `LIKE` would find. The last test asks the database itself, because the collation is what makes the
accents work and only the database can say so.
"""

import unicodedata
import unittest

import frappe

from pos_next.spellings import spellings


def collate(text):
	"""A text as `utf8mb4_unicode_ci` compares it in a LIKE: lower case, the accents of a letter ignored; « œ », « æ » and « ß » stay as they are."""
	decomposed = unicodedata.normalize("NFD", text.lower())
	return "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")


def like(stored, typed):
	"""Whether a search for `typed` finds `stored`, one `LIKE %form%` per spelling."""
	return any(collate(form) in collate(stored) for form in spellings(typed))


# What is typed, and the item it must find
FOUND = (
	("roesti", "Rœsti"),
	("Roesti", "Rœsti"),
	("ROESTI", "Rösti"),
	("rœsti", "Roesti"),
	("Rœsti", "Rösti"),
	("rösti", "Roesti"),
	("rösti", "Rœsti"),
	("rosti", "Rösti"),
	("roeschti", "Röschti"),
	("Röschti", "Roeschti"),
	("boeuf", "Bœuf bourguignon"),
	("bœuf", "Boeuf bourguignon"),
	("coeur", "Cœur de filet"),
	("oeuf", "Œuf dur"),
	("Mueller", "Müller Thurgau"),
	("Müller", "Mueller Thurgau"),
	("kaese", "Käse"),
	("Käse", "Kaese"),
	("Strasse", "Straße"),
	("Straße", "Strasse"),
	("caesar", "Cæsar"),
	("creme", "Crème brûlée"),
	("Crème", "creme brulee"),
	("cafe", "Café"),
	("ecole", "École"),
)


class TestASearchFindsAWordInEverySpelling(unittest.TestCase):
	def test_a_word_is_found_under_each_of_its_spellings(self):
		for typed, stored in FOUND:
			with self.subTest(typed=typed, stored=stored):
				self.assertTrue(like(stored, typed))

	def test_what_was_found_before_is_still_found(self):
		# The word as typed comes first, so a search that matched with a plain LIKE still does
		for word in ("roesti", "Rœsti", "café", "Coca-Cola", "pomme"):
			self.assertEqual(spellings(word)[0], word)
		self.assertTrue(like("Coca-Cola Zero", "coca"))

	def test_a_word_is_not_found_in_a_text_that_does_not_hold_it(self):
		self.assertFalse(like("Pomme", "roesti"))
		self.assertFalse(like("Rösti", "pizza"))

	def test_a_word_typed_without_its_ligature_is_not_taken_for_one(self):
		# « rosti » finds « Rösti » (the collation) but not « Rœsti »: that is a letter dropped, not a spelling
		self.assertTrue(like("Rösti", "rosti"))
		self.assertFalse(like("Rœsti", "rosti"))

	def test_a_word_with_no_double_letter_has_no_other_spelling_than_its_plain_one(self):
		self.assertEqual(spellings("pomme"), ["pomme"])
		self.assertEqual(spellings("Crème"), ["Crème", "creme"])

	def test_a_blank_search_has_no_spelling(self):
		self.assertEqual(spellings(""), [])
		self.assertEqual(spellings("   "), [])
		self.assertEqual(spellings(None), [])

	def test_a_word_costs_a_handful_of_searches_at_most(self):
		self.assertLessEqual(len(spellings("oeuvre")), 5)
		self.assertLessEqual(len(spellings("aeroport")), 5)
		self.assertLessEqual(len(spellings("Strasse")), 4)

	def test_the_database_reads_accents_but_not_ligatures_which_is_why_each_spelling_is_asked(self):
		if not getattr(frappe.local, "site", None):
			self.skipTest("needs a site")
		row = frappe.db.sql(
			"""SELECT
				'Rœsti' LIKE '%roesti%' AS ligature_for_two_letters,
				'Rœsti' LIKE '%rœsti%' AS ligature_for_itself,
				'Rösti' LIKE '%rosti%' AS umlaut_ignored,
				'Café' LIKE '%CAFE%' AS accent_and_case_ignored""",
			as_dict=True,
		)[0]
		self.assertEqual(row.ligature_for_two_letters, 0)
		self.assertEqual(row.ligature_for_itself, 1)
		self.assertEqual(row.umlaut_ignored, 1)
		self.assertEqual(row.accent_and_case_ignored, 1)
