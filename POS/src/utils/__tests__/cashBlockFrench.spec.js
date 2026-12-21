/**
 * //// Neoffice — added file (no upstream equivalent). The till's cash block speaks French, with the words in their context: « Part » is
 * //// « Une partie » (the bare word is « Morceau » in another app, which won the line on osiris on 2026-12-21), « Received » is « Reçu », and
 * //// the split card says « par personne », « Moins », « Plus », « Arrêter de fractionner ». A later commit rewrote the end of fr.po from an
 * //// older copy and these five entries went missing without a conflict; this spec turns that into a red test.
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = path.resolve(__dirname, "../../../../pos_next")

/** The catalogue as the till is handed it: msgid -> French, and "msgid:context" -> French for a word in a context. */
function readCatalogue(file) {
	const unquote = (text) => text.replace(/\\(["\\nt])/g, (_, c) => (c === "n" ? "\n" : c === "t" ? "\t" : c))
	const messages = {}
	let entry = {}
	let field = null
	const flush = () => {
		if (entry.msgid && entry.msgstr) messages[entry.msgctxt ? `${entry.msgid}:${entry.msgctxt}` : entry.msgid] = entry.msgstr
		entry = {}
		field = null
	}
	for (const line of readFileSync(file, "utf8").split("\n")) {
		if (line.startsWith("#~")) continue
		const start = line.match(/^(msgctxt|msgid|msgstr) "(.*)"$/)
		if (start) {
			const [, name, text] = start
			if (name === "msgctxt" || (name === "msgid" && "msgstr" in entry)) flush()
			entry[name] = unquote(text)
			field = name
			continue
		}
		const more = line.match(/^"(.*)"$/)
		if (more && field) entry[field] += unquote(more[1])
		else if (!line.trim()) flush()
	}
	flush()
	return messages
}

describe("the French catalogue of the cash block", () => {
	const french = readCatalogue(path.join(ROOT, "locale", "fr.po"))

	it("says « Une partie » for the chip « Part » of « To collect », in its context", () => {
		expect(french["Part:Cash"]).toBe("Une partie")
	})

	it("says « Reçu » for the row « Received »", () => {
		expect(french["Received:Cash"]).toBe("Reçu")
	})

	it("says the running split in French", () => {
		expect(french["per person:Split the bill"]).toBe("par personne")
		expect(french["Less:Split the bill"]).toBe("Moins")
		expect(french["More:Split the bill"]).toBe("Plus")
		expect(french["Stop splitting:Split the bill"]).toBe("Arrêter de fractionner")
	})

	it("says the keypad, its way back to the tray and its delete key in French", () => {
		expect(french["Keypad:Cash"]).toBe("Pavé numérique")
		expect(french["Notes and coins:Cash"]).toBe("Billets et pièces")
		expect(french["Delete the last digit:Cash"]).toBe("Effacez le dernier chiffre")
	})
})
