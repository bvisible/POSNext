# //// Neoffice — added file (no upstream equivalent).
"""A search finds a word in every spelling it is stored under (asked on 18.12.2026: « Rœsti » was not found by « roesti »), while it is being typed and typed
the short way too (asked on 25.12.2026: « roe » listed the aromas and the croûtes and never the rösti, « rosti » found no « Rœsti »).

One table of examples, `spelling_cases.json`, holds the two readers of the rule together: the database, for the searches of the site (`pos_next/spellings.py`, here), and the
browser, for the lists of the till (`POS/src/utils/spellings.js`, its spec). The database is asked as the searches ask it, with a text of the collation of a column.
"""

import json
import os
import unittest

import frappe

from pos_next.spellings import condition, pattern, place

with open(os.path.join(os.path.dirname(__file__), "spelling_cases.json"), encoding="utf-8") as cases:
	CASES = json.load(cases)

COLUMN = "(stored.text COLLATE utf8mb4_unicode_ci)"


def found(typed, *stored):
	"""The texts a search keeps, in the order it lists them."""
	held, values = condition(COLUMN, typed)
	best, places = place(COLUMN, typed)
	texts = " UNION ALL ".join(["SELECT CONVERT(%s USING utf8mb4) AS text"] * len(stored))
	return frappe.db.sql(
		f"SELECT stored.text FROM ({texts}) stored WHERE {held or '1 = 1'} ORDER BY {best}, {COLUMN}",
		[*stored, *values, *places],
		pluck=True,
	)


class TestASearchFindsAWordInEverySpelling(unittest.TestCase):
	def test_a_word_is_found_under_each_of_its_spellings(self):
		for typed, stored in CASES["found"]:
			with self.subTest(typed=typed, stored=stored):
				self.assertEqual(found(typed, stored), [stored])

	def test_a_word_is_not_found_in_a_text_that_does_not_hold_it(self):
		for typed, stored in CASES["left_out"]:
			with self.subTest(typed=typed, stored=stored):
				self.assertEqual(found(typed, stored), [])

	def test_what_begins_with_the_word_comes_first(self):
		for case in CASES["best_first"]:
			with self.subTest(typed=case["typed"]):
				self.assertEqual(found(case["typed"], *case["among"]), case["found"])

	def test_a_letter_the_table_does_not_know_is_still_read_by_the_collation(self):
		self.assertEqual(found("pho", "Phở bò"), ["Phở bò"])
		self.assertEqual(found("борщ", "Борщ"), ["Борщ"])

	def test_what_the_database_would_read_as_a_joker_is_a_character(self):
		self.assertEqual(found("a_b", "a_b", "acb"), ["a_b"])
		self.assertEqual(found("a\\b", "a\\b", "ab"), ["a\\b"])
		self.assertEqual(found("a.b", "a.b", "acb"), ["a.b"])

	def test_a_blank_search_holds_nothing_back(self):
		for blank in ("", "   ", None):
			self.assertEqual(condition("item_name", blank), ("", []))
			self.assertEqual(found(blank, "Pomme", "Rœsti"), ["Pomme", "Rœsti"])

	def test_a_word_is_read_letter_by_letter(self):
		# « roe » is never « ro », which half a card holds; « œu » is a sound of its own
		self.assertNotIn("|[o", pattern("roe"))
		self.assertEqual(pattern("roe"), pattern("rœ"))
		self.assertIn("(?!u)", pattern("bo"))
