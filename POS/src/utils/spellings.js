//// Neoffice — added file (no upstream equivalent). A searched word is found in every way it is written (asked on 18.12.2026: « Rœsti » was not found by « roesti »; and on
//// 25.12.2026: « roe », typed on the way to it, listed ten articles that hold « ro », and « rosti » found no « Rœsti »).
// What the till filters in the browser reads a word the way the site's searches do: the rule and its reasons are in `pos_next/spellings.py`, and one table of examples,
// `pos_next/tests/spelling_cases.json`, holds the two together. In short: two letters typed are the two in the text or the one that stands for them (« roesti » finds « Rœsti »
// and « Rösti »); one letter typed is that letter, or the two or the ligature that stand for it (« rosti » finds « Rœsti » and « Roesti »); nothing else (« roe » is not « ro »).

// A letter, and the same one with the accents a text may give it
const ACCENTED = {
	a: "àáâãäåāăą",
	c: "çćč",
	d: "ďđ",
	e: "èéêëēėęě",
	g: "ğ",
	i: "ìíîïīį",
	l: "ł",
	n: "ñńň",
	o: "òóôõöøōő",
	r: "ř",
	s: "šśş",
	t: "ťţ",
	u: "ùúûüūůű",
	y: "ýÿ",
	z: "žźż",
};

// Two letters, and the one letter that stands for them
const ONE_FOR_TWO = { oe: "œö", ae: "æä", ue: "ü", ss: "ß" };

const BARE = {};
for (const [bare, accented] of Object.entries(ACCENTED)) for (const letter of accented) BARE[letter] = bare;
const TWO_LETTERS = {};
for (const [two, letters] of Object.entries(ONE_FOR_TWO)) for (const letter of letters) TWO_LETTERS[letter] = two;
Object.assign(BARE, TWO_LETTERS);

// What a vowel typed alone may be in the text beside itself: the ligature, or the two letters. Not before a « u », but for « a »: « äu » is German (« Kräuter »).
const LIGATURE = { o: "œ(?!u)|", a: "æ|", u: "" };
const SECOND_LETTER = { o: "(?!u)", a: "", u: "(?!u)" };

const SYNTAX = new Set("^$\\.*+?()[]{}|/");
const ENOUGH_LETTERS = 4;

/** Lower case, every accent taken off: what the site's database compares (its collation). */
const collate = (text) =>
	text
		.toLowerCase()
		.normalize("NFD")
		.replace(/\p{M}/gu, "");

/** The same, one letter for two written as the two. */
const plainOf = (text) =>
	collate([...text.normalize("NFC").toLowerCase()].map((letter) => BARE[letter] || letter).join(""));

const letterOf = (letter) =>
	ACCENTED[letter] ? `[${letter}${ACCENTED[letter]}]` : SYNTAX.has(letter) ? `\\${letter}` : letter;

/** A word typed as a regular expression that says every way it may be written; read without regard to the case. */
export function patternOf(word) {
	const plain = plainOf(word);
	const enough = plain.replace(/([ou])e(?!u)|(a)e/g, "$1$2").length >= ENOUGH_LETTERS;
	let read = "";
	for (let at = 0; at < plain.length; at++) {
		const two = plain.slice(at, at + 2);
		const letter = plain[at];
		if (ONE_FOR_TWO[two]) {
			const ways = [letterOf(two[0]) + letterOf(two[1]), `[${ONE_FOR_TWO[two]}]`];
			if (enough && (two === "ae" || (two !== "ss" && plain[at + 2] !== "u"))) ways.push(letterOf(letter));
			read += `(?:${ways.join("|")})`;
			at++;
		} else if (letter in LIGATURE) {
			read += `(?:${LIGATURE[letter]}${letterOf(letter)}(?:${letterOf("e")}${SECOND_LETTER[letter]})?)`;
		} else {
			read += letterOf(letter);
		}
	}
	return read;
}

const wordsOf = (search) =>
	String(search ?? "")
		.split(/\s+/)
		.filter(Boolean);

const heldBy = (texts) => texts.filter(Boolean).join(" ").normalize("NFC");

const reading = (pattern) => new RegExp(pattern, "iu");

/**
 * What a search looks for, read once and asked of every row of a list.
 * @param {string} search
 * @returns {{ finds: (...texts: Array<string|null|undefined>) => boolean, place: (text: string) => number }} `finds`: whether the texts hold every word between them, in any
 *   order (a blank search holds nothing back); `place`: 0 the text is what is typed, 1 it begins with the first word and a word of it begins with each of the others, 2 a word of
 *   it begins with each, 3 the others (they hold it further on, or were found by another text)
 */
export function lookingFor(search) {
	const typed = wordsOf(search);
	const patterns = typed.map(patternOf);
	// The word as typed is compared as the database does too, which knows accents the table has not; it reads « ö » as « o », so one letter typed for two is left to the pattern
	const words = typed.map((word, index) => {
		const pattern = reading(patterns[index]);
		const plain = [...word.toLowerCase()].some((letter) => TWO_LETTERS[letter]) ? null : collate(word);
		return (text) => pattern.test(text) || (plain !== null && collate(text).includes(plain));
	});
	const finds = (...texts) => {
		const held = heldBy(texts);
		return words.every((isIn) => isIn(held));
	};
	const theSame = reading(`^${patterns.join("\\s+")}$`);
	const first = reading(`^${patterns[0] ?? ""}`);
	const beginnings = patterns.map((pattern) => reading(`(?:^|[^\\p{L}\\p{N}])${pattern}`));
	const place = (text) => {
		const held = heldBy([text]);
		if (theSame.test(held)) return 0;
		if (!beginnings.every((beginning) => beginning.test(held))) return 3;
		return first.test(held) ? 1 : 2;
	};
	return { finds, place };
}

/** Whether a text holds every word of a search, in any order. */
export function holdsEveryWord(text, search) {
	return lookingFor(search).finds(text);
}

/**
 * The rows a search found, the best first: by the place it has in the name of a row, or half a step behind in its code; by name in each. A blank search gives them back as they
 * are.
 */
export function bestFirst(rows, search, nameOf = (row) => row, codeOf = nameOf) {
	if (!wordsOf(search).length) return [...rows];
	const { place } = lookingFor(search);
	const placed = rows.map((row) => {
		const name = String(nameOf(row) ?? "");
		return { row, name: plainOf(name), place: Math.min(place(name), place(codeOf(row)) + 0.5) };
	});
	placed.sort((a, b) => a.place - b.place || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
	return placed.map(({ row }) => row);
}
