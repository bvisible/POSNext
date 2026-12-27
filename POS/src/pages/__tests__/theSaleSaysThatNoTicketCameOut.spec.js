/**
 * //// Neoffice — added file (no upstream equivalent). The till's page hands what its printers lack to the header, to the message, to the sale and to the drawer's window (asked on 27.12.2026).
 * //// What each says has its own tests (utils/printerTrouble, composables/usePrinterNotices, components/pos); this one holds the wires, and the French of every word.
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const root = path.resolve(__dirname, "../..")
const read = (relative) => readFileSync(path.join(root, relative), "utf8")
const page = read("pages/POSSale.vue")
const catalogue = readFileSync(path.resolve(root, "../../pos_next/locale/fr.po"), "utf8")

describe("the till's page", () => {
	it("hands what the printers lack to the header and to the drawer's window", () => {
		expect(page).toContain(':printer-troubles="cloudPrntStore.troubles"')
		expect(page).toContain(':trouble="cloudPrntStore.receiptTrouble"')
	})

	it("says it instead of « receipt on … » when no receipt came out, and in the window of a sale", () => {
		expect(page).toContain("usePrinterNotices(cloudPrntStore)")
		const booked = page.indexOf("saleBooked(paymentData)")
		expect(booked).toBeGreaterThan(-1)
		expect(booked).toBeLessThan(page.indexOf('__("Invoice {0} created, receipt on {1}"'))
		expect(page.slice(booked)).toMatch(/^[^;]*;\s*if \(cloudPrntStore\.printsOnSubmit && nothingCameOut\) \{\s*showWarning\([^;]*nothingCameOut\}`, TIME_TO_ACT_MS\);/)
		expect(page).toMatch(/data-test="success-printer"[\s\S]{0,200}\{\{ saidAfterTheSale \}\}/)
	})
})

describe("the words", () => {
	const sources = ["utils/printerTrouble.js", "components/settings/CloudPrntTillSettings.vue"].map(read).join("\n")
	const said = [...sources.matchAll(/__\(\s*"((?:[^"\\]|\\.)+)"/g)].map(([, words]) => words)

	it("are all written in French", () => {
		expect(said.length).toBeGreaterThan(20)
		const missing = said.filter((words) => {
			const at = catalogue.indexOf(`\nmsgid "${words}"\n`)
			return at === -1 || catalogue.slice(at + 1).split("\nmsgid ")[0].match(/msgstr ""\n(?!")/)
		})
		expect(missing).toEqual([])
	})
})
