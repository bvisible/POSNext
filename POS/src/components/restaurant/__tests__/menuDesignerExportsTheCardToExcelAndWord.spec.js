/**
 * //// Neoffice — added file (no upstream equivalent). The designer offers the card as an Excel or a Word file, for a
 * //// restaurant that lays its card out itself (asked 18.12.2026): two buttons, and the dialog calls the export method.
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const here = path.dirname(new URL(import.meta.url).pathname)
const read = (file) => readFileSync(path.join(here, "..", file), "utf8")

describe("the card as an Excel or a Word file", () => {
	it("the settings panel has both buttons and says so to the dialog", () => {
		const source = read("MenuSettings.vue")
		expect(source).toContain('data-test="export-xlsx"')
		expect(source).toContain('data-test="export-docx"')
		expect(source).toContain('"export-file"')
	})

	it("the dialog sends the sheets and hidden groups with the export, like the PDF", () => {
		const source = read("MenuDesignerDialog.vue")
		expect(source).toContain('@export-file="onExportFile"')
		const body = source.slice(source.indexOf("async function onExportFile"))
		expect(body).toContain("pos_next.api.menu_pdf.export_menu_file")
		expect(body).toContain("sheets: sheetsSpec.value")
		expect(body).toContain("hidden_groups: hiddenGroups.value")
	})
})
