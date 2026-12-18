//// Neoffice — added file (no upstream equivalent). The spellings a searched word may be stored under (asked on 18.12.2026: « Rœsti » was not found by « roesti »).
// What the till filters in the browser reads a word the way the server's search does (`pos_next/spellings.py`, which holds the reasons): « roesti » finds « Rœsti » and « Rösti »,
// « kaese » finds « Käse », « strasse » finds « Straße », and the accents and the case are ignored. Change this table and the server's together.

// What a ligature or an umlaut is written as with two plain letters
const AS_TWO_LETTERS = { œ: "oe", æ: "ae", ä: "ae", ö: "oe", ü: "ue", ß: "ss" };

// The two plain letters, and the other ways they are stored: one letter (what the accent-blind compare reads as the plain one) or a ligature
const PAIRS = [
	["oe", ["o", "œ"]],
	["ae", ["a", "æ"]],
	["ue", ["u"]],
	["ss", ["ß"]],
];

/** Lower case, the accents of a letter taken off; « œ », « æ » and « ß » stay as the letters they are. */
export function collate(text) {
	return String(text ?? "")
		.toLowerCase()
		.normalize("NFD")
		.replace(/\p{M}/gu, "");
}

/** Lower case, ligatures and umlauts as two plain letters, every other accent taken off. */
function flat(text) {
	return collate(
		String(text ?? "")
			.toLowerCase()
			.replace(/[œæäöüß]/g, (letter) => AS_TWO_LETTERS[letter])
	);
}

/**
 * The word as typed, then the forms it may be stored in, one pair of letters changed at a time.
 * @param {string} word
 * @returns {string[]}
 */
export function spellingsOf(word) {
	const typed = String(word ?? "").trim();
	if (!typed) return [];
	const plain = flat(typed);
	const forms = [typed, plain];
	for (const [pair, others] of PAIRS) {
		if (plain.includes(pair))
			for (const other of others) forms.push(plain.split(pair).join(other));
	}
	return [...new Set(forms)];
}

/** Whether a text holds the word, in any of its spellings, whatever its case and accents. */
export function holdsWord(text, word) {
	const haystack = collate(text);
	return spellingsOf(word).some((form) => haystack.includes(collate(form)));
}

/** Whether a text holds every word of a search, in any order. */
export function holdsEveryWord(text, search) {
	const words = String(search ?? "")
		.split(/\s+/)
		.filter(Boolean);
	return words.every((word) => holdsWord(text, word));
}
