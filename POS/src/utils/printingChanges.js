//// Neoffice — added file (no upstream equivalent). What the till's Printing settings changed, as `cloudprnt.till.set_till_printing` takes it (NeoResto lot 1,
//// task 13, and Daniel, 02.11.2026: a station may work on paper alone). The screen keeps its choices in a draft; its one « Save » writes only what differs
//// from what it read: the receipt printer, the automatic printing, the drawer rule, the printer of each station, the stations that work on paper alone, the size of the writing of each station's tickets, and the stations that print a ticket for each family.

/**
 * @param {{ receipt_printer?: string|null, auto_print?: number, open_drawer?: string, second_drawer_mode?: string|null, second_drawer_no?: number, stationPrinters?: Object<string, string|null>, stationPaperOnly?: Object<string, number>, stationTextSize?: Object<string, string>, stationTicketPerFamily?: Object<string, number> }|null} before - The printing as read
 * @param {{ receipt_printer?: string|null, auto_print?: number, open_drawer?: string, second_drawer_mode?: string|null, second_drawer_no?: number, stations?: Object<string, string|null>, paper_only?: Object<string, number>, text_size?: Object<string, string>, ticket_per_family?: Object<string, number> }} after - The printing as edited: only the stations the screen touched
 * @returns {Object|null} The values to save, or null when nothing differs
 */
export function printingChangesOf(before, after) {
	if (!before) return null
	const stations = Object.fromEntries(
		Object.entries(after.stations || {}).filter(
			([station, printer]) => (before.stationPrinters?.[station] || null) !== (printer || null),
		),
	)
	const paperOnly = Object.fromEntries(
		Object.entries(after.paper_only || {}).filter(
			([station, flag]) => Number(before.stationPaperOnly?.[station] || 0) !== Number(flag || 0),
		),
	)
	const textSize = Object.fromEntries(
		Object.entries(after.text_size || {}).filter(
			([station, size]) => (before.stationTextSize?.[station] || "Medium") !== (size || "Medium"),
		),
	)
	const ticketPerFamily = Object.fromEntries(
		Object.entries(after.ticket_per_family || {}).filter(
			([station, flag]) => Number(before.stationTicketPerFamily?.[station] || 0) !== Number(flag || 0),
		),
	)
	// //// Neoffice — a station prints at each send until a person turns it off: a station the screen did not read counts as printing (18.12.2026)
	const printAtSend = Object.fromEntries(
		Object.entries(after.print_at_send || {}).filter(
			([station, flag]) => Number(before.stationPrintAtSend?.[station] ?? 1) !== Number(flag ?? 1),
		),
	)
	// //// Neoffice — which of the printer's two drawers holds that cash, 1 or 2: said only of a till that has a second drawer (26.12.2026)
	const itsDrawer = (printing) => (printing.second_drawer_mode ? Number(printing.second_drawer_no || 2) : null)
	const changed =
		(before.receipt_printer || null) !== (after.receipt_printer || null) ||
		Number(before.auto_print || 0) !== Number(after.auto_print || 0) ||
		before.open_drawer !== after.open_drawer ||
		(before.second_drawer_mode || "") !== (after.second_drawer_mode || "") ||
		itsDrawer(before) !== itsDrawer(after) ||
		Object.keys(stations).length > 0 ||
		Object.keys(paperOnly).length > 0 ||
		Object.keys(textSize).length > 0 ||
		Object.keys(ticketPerFamily).length > 0 ||
		Object.keys(printAtSend).length > 0
	if (!changed) return null
	return {
		receipt_printer: after.receipt_printer || null,
		auto_print: Number(after.auto_print || 0),
		open_drawer: after.open_drawer,
		// //// Neoffice — the mode of payment whose cash is in a second drawer; "" says there is none (22.12.2026)
		second_drawer_mode: after.second_drawer_mode || "",
		...(itsDrawer(after) ? { second_drawer_no: itsDrawer(after) } : {}),
		...(Object.keys(stations).length ? { stations } : {}),
		...(Object.keys(paperOnly).length ? { paper_only: paperOnly } : {}),
		...(Object.keys(textSize).length ? { text_size: textSize } : {}),
		...(Object.keys(ticketPerFamily).length ? { ticket_per_family: ticketPerFamily } : {}),
		...(Object.keys(printAtSend).length ? { print_at_send: printAtSend } : {}),
	}
}
