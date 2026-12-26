/**
 * //// Neoffice — added file (no upstream equivalent). What the Printing settings save (Daniel, 02.11.2026: a station may work on paper alone): only what
 * //// differs from what the screen read, the stations that work on paper alone among it.
 */
import { describe, expect, it } from "vitest"
import { printingChangesOf } from "../printingChanges"

const READ = {
	receipt_printer: "P1",
	auto_print: 0,
	open_drawer: "Cash payments",
	stationPrinters: { Kitchen: "P1", Bar: null },
	stationPaperOnly: { Kitchen: 0, Bar: 0 },
	stationTextSize: { Kitchen: "Medium", Bar: "Medium" },
}
const SAME = { receipt_printer: "P1", auto_print: 0, open_drawer: "Cash payments", stations: {}, paper_only: {}, text_size: {} }

describe("what the printing settings save", () => {
	it("saves nothing when nothing differs", () => {
		expect(printingChangesOf(READ, SAME)).toBeNull()
		expect(printingChangesOf(null, SAME)).toBeNull()
	})

	it("saves a station set to work on paper alone", () => {
		const changes = printingChangesOf(READ, { ...SAME, paper_only: { Kitchen: 1 } })

		expect(changes.paper_only).toEqual({ Kitchen: 1 })
		expect(changes.stations).toBeUndefined()
		expect(changes.receipt_printer).toBe("P1")
	})

	it("does not save a station left as it was", () => {
		expect(printingChangesOf(READ, { ...SAME, paper_only: { Kitchen: 0 } })).toBeNull()
		expect(printingChangesOf({ ...READ, stationPaperOnly: { Kitchen: 1 } }, { ...SAME, paper_only: { Kitchen: 1 } })).toBeNull()
	})

	it("saves a station given back its screen", () => {
		const changes = printingChangesOf({ ...READ, stationPaperOnly: { Kitchen: 1 } }, { ...SAME, paper_only: { Kitchen: 0 } })

		expect(changes.paper_only).toEqual({ Kitchen: 0 })
	})

	it("saves the printer of a station and its paper-only flag together", () => {
		const changes = printingChangesOf(READ, { ...SAME, stations: { Bar: "P1" }, paper_only: { Bar: 1 } })

		expect(changes.stations).toEqual({ Bar: "P1" })
		expect(changes.paper_only).toEqual({ Bar: 1 })
	})

	it("saves the size of the writing of a station's tickets", () => {
		const changes = printingChangesOf(READ, { ...SAME, text_size: { Kitchen: "Small" } })

		expect(changes.text_size).toEqual({ Kitchen: "Small" })
		expect(changes.stations).toBeUndefined()
	})

	it("does not save a size left as it was", () => {
		expect(printingChangesOf(READ, { ...SAME, text_size: { Kitchen: "Medium" } })).toBeNull()
	})

	it("reads a station that said no size as medium", () => {
		expect(printingChangesOf({ ...READ, stationTextSize: {} }, { ...SAME, text_size: { Kitchen: "Medium" } })).toBeNull()
		expect(printingChangesOf({ ...READ, stationTextSize: {} }, { ...SAME, text_size: { Kitchen: "Large" } }).text_size).toEqual({
			Kitchen: "Large",
		})
	})

	// //// Neoffice — one ticket for each family of a send (Daniel, 03.11.2026)
	it("saves the stations that print a ticket for each family, and only the ones that changed", () => {
		const read = { ...READ, stationTicketPerFamily: { Kitchen: 0, Bar: 1 } }

		const changes = printingChangesOf(read, { ...SAME, ticket_per_family: { Kitchen: 1, Bar: 1 } })

		expect(changes.ticket_per_family).toEqual({ Kitchen: 1 })
		expect(changes.stations).toBeUndefined()
	})

	it("does not save a choice left as it was, and reads a station that said nothing as off", () => {
		expect(printingChangesOf({ ...READ, stationTicketPerFamily: { Kitchen: 1 } }, { ...SAME, ticket_per_family: { Kitchen: 1 } })).toBeNull()
		expect(printingChangesOf(READ, { ...SAME, ticket_per_family: { Kitchen: 0 } })).toBeNull()
		expect(printingChangesOf(READ, { ...SAME, ticket_per_family: { Kitchen: 1 } }).ticket_per_family).toEqual({ Kitchen: 1 })
	})

	// //// Neoffice — a station prints at each send until a person turns it off (18.12.2026)
	it("saves a station set to print only on request", () => {
		const changes = printingChangesOf(READ, { ...SAME, print_at_send: { Kitchen: 0 } })

		expect(changes.print_at_send).toEqual({ Kitchen: 0 })
		expect(changes.stations).toBeUndefined()
	})

	it("counts a station the screen did not read as printing, so ticking it again saves nothing", () => {
		expect(printingChangesOf(READ, { ...SAME, print_at_send: { Kitchen: 1 } })).toBeNull()
		expect(printingChangesOf({ ...READ, stationPrintAtSend: { Kitchen: 0 } }, { ...SAME, print_at_send: { Kitchen: 0 } })).toBeNull()
	})

	it("saves a station given back its automatic ticket", () => {
		const changes = printingChangesOf({ ...READ, stationPrintAtSend: { Kitchen: 0 } }, { ...SAME, print_at_send: { Kitchen: 1 } })

		expect(changes.print_at_send).toEqual({ Kitchen: 1 })
	})

	// //// Neoffice — the cash of another currency in a second drawer wired to the printer (asked on 2026-12-22)
	it("saves the second drawer when it is given, and when it is taken away", () => {
		expect(printingChangesOf(READ, { ...SAME, second_drawer_mode: "Cash in euros" }).second_drawer_mode).toBe("Cash in euros")
		expect(printingChangesOf({ ...READ, second_drawer_mode: "Cash in euros" }, { ...SAME, second_drawer_mode: "" }).second_drawer_mode).toBe("")
	})

	it("saves nothing for a till that has one drawer and keeps one, however none is written", () => {
		expect(printingChangesOf({ ...READ, second_drawer_mode: null }, { ...SAME, second_drawer_mode: "" })).toBeNull()
		expect(printingChangesOf(READ, SAME)).toBeNull()
	})

	// //// Neoffice — which of the printer's two drawers holds that cash (asked on 2026-12-26)
	it("saves the swap of the two drawers, and says nothing of it for a till that has one drawer", () => {
		const read = { ...READ, second_drawer_mode: "Cash in euros", second_drawer_no: 2 }
		const same = { ...SAME, second_drawer_mode: "Cash in euros", second_drawer_no: 2 }

		expect(printingChangesOf(read, { ...same, second_drawer_no: 1 })).toMatchObject({ second_drawer_mode: "Cash in euros", second_drawer_no: 1 })
		expect(printingChangesOf({ ...read, second_drawer_no: 1 }, same).second_drawer_no).toBe(2)
		expect(printingChangesOf(read, same)).toBeNull()
		expect(printingChangesOf({ ...READ, second_drawer_no: 2 }, { ...SAME, second_drawer_no: 1 })).toBeNull()
		expect(printingChangesOf(READ, { ...SAME, auto_print: 1 })).not.toHaveProperty("second_drawer_no")
	})

	it("keeps the second drawer when something else is saved", () => {
		const read = { ...READ, second_drawer_mode: "Cash in euros" }

		expect(printingChangesOf(read, { ...SAME, second_drawer_mode: "Cash in euros", auto_print: 1 }).second_drawer_mode).toBe("Cash in euros")
	})
})
