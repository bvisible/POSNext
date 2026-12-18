# //// Neoffice — added file (no upstream equivalent). The spellings a searched word may be stored under (asked on 18.12.2026: « Rœsti » was not found by « roesti »).
"""A word is written in more than one way, and a search must find it in all of them.

MariaDB's `LIKE` on a `utf8mb4_unicode_ci` column already ignores case and accents (« cafe » finds « Café », « rosti » finds « Rösti »). What it does not do is
read one letter that stands for two: « œ » is « oe », « æ » is « ae », « ä », « ö » and « ü » are also « ae », « oe » and « ue » in German, « ß » is « ss ». So « roesti »
never found « Rœsti ». `spellings()` gives the forms of the word typed, each of which goes in its own `LIKE`: nothing is computed on the column, and the word as typed
always comes first, so nothing the old search found is lost. The same table is in `POS/src/utils/spellings.js` for what the till filters in the browser: change both together.
"""

import unicodedata

# What a ligature or an umlaut is written as with two plain letters
_AS_TWO_LETTERS = {"œ": "oe", "æ": "ae", "ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss"}

# The two plain letters, and the other ways they are stored: one letter (what the collation reads as the plain one) or a ligature
_PAIRS = (("oe", ("o", "œ")), ("ae", ("a", "æ")), ("ue", ("u",)), ("ss", ("ß",)))


def _flat(text):
	"""Lower case, ligatures and umlauts as two plain letters, every other accent taken off."""
	spelled = "".join(_AS_TWO_LETTERS.get(ch, ch) for ch in text.lower())
	decomposed = unicodedata.normalize("NFD", spelled)
	return unicodedata.normalize("NFC", "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn"))


def spellings(word):
	"""The word as typed, then the forms it may be stored in, one pair of letters changed at a time so that a word never costs more than a handful of searches.

	>>> spellings("roesti")
	['roesti', 'rosti', 'rœsti']
	>>> spellings("Rœsti")
	['Rœsti', 'roesti', 'rosti', 'rœsti']
	"""
	word = (word or "").strip()
	if not word:
		return []
	flat = _flat(word)
	forms = [word, flat]
	for pair, others in _PAIRS:
		if pair in flat:
			forms.extend(flat.replace(pair, other) for other in others)
	# Without repeats, in order
	return list(dict.fromkeys(forms))
