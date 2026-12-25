# //// Neoffice — added file (no upstream equivalent). A searched word is found in every way it is written (asked on 18.12.2026: « Rœsti » was not found by « roesti »; and on
# //// 25.12.2026: « roe », typed on the way to it, listed ten articles that hold « ro », and « rosti » found no « Rœsti »).
"""A word is written in more than one way, and a search must find it in all of them, from its first letters on, and nothing else.

A text may hold one letter for two: « œ » is « oe », « æ » is « ae », « ß » is « ss », and German writes « ä », « ö », « ü » as « ae », « oe », « ue » when it has no dots. And
whoever searches may type one letter for those two: « rosti ». `pattern()` reads a word typed as a regular expression that says all of it, letter by letter, and that MariaDB
(`REGEXP`) and the browser read alike, so the same word finds the same articles in a list of the till, on the site and in a cut:

- two letters typed (« roesti ») are the two in the text, or the one that stands for them (« Rœsti », « Rösti »);
- one letter typed (« rosti ») is that letter whatever its accent, or the two (« Roesti ») or the ligature (« Rœsti ») that stand for it;
- two letters typed for one plain letter in the text (« roesti » for « Rosti ») only count when four letters are left: « roe » would be « ro », which half a card holds;
- « œu » is the French sound of « bœuf », never an umlaut: « bou » does not find it.

The same rule is in `POS/src/utils/spellings.js` for what the till filters in the browser: `pos_next/tests/spelling_cases.json` holds the two together.
"""

import re
import unicodedata
from functools import lru_cache

# A letter, and the same one with the accents a text may give it
_ACCENTED = {
	"a": "àáâãäåāăą",
	"c": "çćč",
	"d": "ďđ",
	"e": "èéêëēėęě",
	"g": "ğ",
	"i": "ìíîïīį",
	"l": "ł",
	"n": "ñńň",
	"o": "òóôõöøōő",
	"r": "ř",
	"s": "šśş",
	"t": "ťţ",
	"u": "ùúûüūůű",
	"y": "ýÿ",
	"z": "žźż",
}

# Two letters, and the one letter that stands for them
_ONE_FOR_TWO = {"oe": "œö", "ae": "æä", "ue": "ü", "ss": "ß"}

_TWO_LETTERS = {one: two for two, ones in _ONE_FOR_TWO.items() for one in ones}
_BARE = {accented: bare for bare, all_of_it in _ACCENTED.items() for accented in all_of_it}
_BARE.update(_TWO_LETTERS)

# What a vowel typed alone may be in the text beside itself: the ligature, or the two letters. Not before a « u », but for « a »: « äu » is German (« Kräuter »).
_LIGATURE = {"o": "œ(?!u)|", "a": "æ|", "u": ""}
_SECOND_LETTER = {"o": "(?!u)", "a": "", "u": "(?!u)"}

_SYNTAX = frozenset("^$\\.*+?()[]{}|/")
_ENOUGH_LETTERS = 4


def _plain(text):
	"""Lower case, one letter for two written as the two, every other accent taken off."""
	spelled = "".join(_BARE.get(ch, ch) for ch in unicodedata.normalize("NFC", text).lower())
	return "".join(ch for ch in unicodedata.normalize("NFD", spelled) if unicodedata.category(ch) != "Mn")


def _letter(ch):
	if ch in _ACCENTED:
		return f"[{ch}{_ACCENTED[ch]}]"
	return "\\" + ch if ch in _SYNTAX else ch


@lru_cache(maxsize=512)
def pattern(word):
	"""A word typed as a regular expression that says every way it may be written; read without regard to the case."""
	plain = _plain(word)
	with_one_letter = re.sub("[ou]e(?!u)|ae", lambda two: two.group()[0], plain)
	enough = len(with_one_letter) >= _ENOUGH_LETTERS
	read, at = [], 0
	while at < len(plain):
		two = plain[at : at + 2]
		if two in _ONE_FOR_TWO:
			ways = [_letter(two[0]) + _letter(two[1]), f"[{_ONE_FOR_TWO[two]}]"]
			if enough and (two == "ae" or (two in ("oe", "ue") and plain[at + 2 : at + 3] != "u")):
				ways.append(_letter(two[0]))
			read.append(f"(?:{'|'.join(ways)})")
			at += 2
			continue
		ch = plain[at]
		if ch in _LIGATURE:
			read.append(f"(?:{_LIGATURE[ch]}{_letter(ch)}(?:{_letter('e')}{_SECOND_LETTER[ch]})?)")
		else:
			read.append(_letter(ch))
		at += 1
	return "".join(read)


def _words(search):
	return str(search or "").split()


def condition(text, search):
	"""The SQL that keeps the rows whose `text` (a column or an expression, written by the caller, never by a request) holds every word of a search, in any order, and its
	values; `("", [])` for a blank search, which holds nothing back.

	A word goes through a `LIKE` too, which the collation reads whatever the script: it finds the accents this table has not. It would read « ö » as « o », so a word typed with
	one letter for two is left to the pattern alone."""
	parts, values = [], []
	for word in _words(search):
		if any(ch in _TWO_LETTERS for ch in word.lower()):
			parts.append(f"{text} REGEXP %s")
		else:
			parts.append(f"({text} LIKE %s OR {text} REGEXP %s)")
			values.append("%" + word.replace("\\", r"\\").replace("_", r"\_") + "%")
		values.append(pattern(word))
	return " AND ".join(parts), values


def place(text, search):
	"""The SQL that sorts what a search found, the best first, and its values: 0 `text` is what is typed; 1 it begins with the first word, and a word of it begins with each of the
	others; 2 a word of it begins with each; 3 the others (they hold it further on, or were found by their code or their group)."""
	words = [pattern(word) for word in _words(search)]
	if not words:
		return "NULL", []
	each = [r"(?:^|[^\p{L}\p{N}])" + word for word in words]
	begun = " AND ".join([f"{text} REGEXP %s"] * len(each))
	return (
		f"CASE WHEN {text} REGEXP %s THEN 0 WHEN {text} REGEXP %s AND {begun} THEN 1 WHEN {begun} THEN 2 ELSE 3 END",
		["^" + r"\s+".join(words) + "$", "^" + words[0], *each, *each],
	)
