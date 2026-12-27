//// Neoffice — added file (no upstream equivalent). What the Star printers of a till lack, in the words of somebody at a till (asked on 27.12.2026): no more paper, the cover open, switched off, the
//// cable of the cash drawer pulled out. The printer says it all at each of its polls (cloudprnt app), and the till showed it as a red dot of 8 px on an icon, whose words came under a mouse. Upstream
//// prints through QZ Tray or the browser, which say nothing of the paper.

/** What stops every ticket of a printer, the first thing to do first. */
const STOPS = ["off", "cover", "paper"]
/** Then its drawer, then the paper that will run out. */
const BY_URGENCY = [...STOPS, "drawer", "low"]
/** The receipts wait this long for their printer, then they are not printed by surprise (cloudprnt RECEIPT_VALID_MINUTES). A kitchen ticket waits for as long as it takes. */
const RECEIPTS_WAIT_MINUTES = 15
/** How long the message of a trouble stays: it is read, then the hand goes to the roll or to the key. */
export const TIME_TO_ACT_MS = 10000

/** Whether nothing comes out of the printer, and its drawer cannot be opened from here. */
export const nothingPrints = (trouble) => STOPS.includes(trouble)

/**
 * What `printer` lacks: "off" (it polls no more), "cover", "paper", "drawer" (its cable was pulled out), "low" (little paper left), or null.
 * @param {object|null} printer a printer as the cloudprnt app gives it to the till
 * @param {{ opensDrawer?: boolean }} till whether the till opens the drawer of this printer. A drawer is missed only where one was plugged in once: many tills have none.
 */
export function troubleOf(printer, { opensDrawer = false } = {}) {
	if (!printer) return null
	if (!printer.online) return "off"
	if (printer.cover_open) return "cover"
	if (printer.paper_empty) return "paper"
	if (opensDrawer && printer.drawer_seen && !printer.drawer_connected) return "drawer"
	return printer.paper_low ? "low" : null
}

/**
 * What the printers this till counts on lack, the most pressing first: its own, and those of the stations of its restaurant whose tickets come out by themselves. There, no paper means that the
 * kitchen receives nothing, and nobody at the till knew it.
 * @param {object|null} config what cloudprnt.till.get_till_printing answers
 * @returns {{ printer: string, label: string, trouble: string, place: string, receipts: boolean, drawer: boolean, mayBeGone?: true }[]} `place`: the stations it prints for, when it is
 *   not the till's own. `mayBeGone`: a drawer whose cable is out was perhaps taken away for good, and the person at the till is one who can say so
 */
export function troublesOf(config) {
	const found = []
	for (const printer of config?.printers || []) {
		const receipts = printer.name === config.receipt_printer
		const stations = (config.stations || []).filter(({ printer: name, paper_only, print_at_send }) => name === printer.name && (paper_only || print_at_send !== 0))
		if (!receipts && !stations.length) continue
		const drawer = receipts && config.open_drawer !== "Never"
		const trouble = troubleOf(printer, { opensDrawer: drawer })
		if (!trouble) continue
		const mayBeGone = trouble === "drawer" && config.can_configure && { mayBeGone: true }
		found.push({ printer: printer.name, label: printer.label, trouble, place: receipts ? "" : stations.map((station) => station.station_name).join(", "), receipts, drawer, ...mayBeGone })
	}
	return found.sort((a, b) => BY_URGENCY.indexOf(a.trouble) - BY_URGENCY.indexOf(b.trouble))
}

/** On a sign of the header: a word or two. After the name of a station, beside the picture of a printer, « Offline » says it: a phone has no room for more. */
export function inAWord({ trouble, place }) {
	return {
		off: place ? __("Offline") : __("Printer offline"),
		cover: __("Printer cover open"),
		paper: __("No more paper"),
		drawer: __("Drawer unplugged"),
		low: __("Little paper left"),
	}[trouble]
}

/** At a tap on that sign: what is wrong, and what to do. */
export function explained({ trouble, label, receipts, drawer }) {
	if (trouble === "drawer") {
		return {
			title: __("The cash drawer is no longer plugged into the printer {0}", [label]),
			todo: __("Look at its cable, behind the printer. Until then, open it with its key."),
		}
	}
	if (trouble === "low") return { title: __("Little paper left in the printer {0}", [label]), todo: __("Keep a new roll at hand.") }
	const [title, first] = {
		off: [__("The printer {0} does not answer", [label]), __("See that it is switched on, and that its network cable is plugged in.")],
		cover: [__("The cover of the printer {0} is open", [label]), __("Shut it.")],
		paper: [__("No more paper in the printer {0}", [label]), __("Put a new roll in.")],
	}[trouble]
	const then = receipts ? __("The receipts of the last {0} minutes come out by themselves.", [RECEIPTS_WAIT_MINUTES]) : __("What waits comes out by itself.")
	return { title, todo: [first, then, drawer && __("Until then the cash drawer stays shut: open it with its key.")].filter(Boolean).join(" ") }
}

/** Under a ticket that was asked for and waits in the queue: what it waits for, and for how long. */
export function waitingFor(trouble, minutes) {
	return {
		off: __("Printer offline: the ticket will come out when it is back ({0} min)", [minutes]),
		cover: __("Printer cover open: the ticket will come out once it is shut ({0} min)", [minutes]),
		paper: __("No more paper: the ticket will come out once the roll is changed ({0} min)", [minutes]),
	}[trouble]
}

/** The same for the receipt of a sale that opens the drawer, which does it as its last act: without paper a Star printer takes no order at all, and the drawer opens with the new roll (seen on 27.12.2026). */
function waitingForBoth(trouble, minutes) {
	return {
		off: __("Printer offline: once it is back, the ticket comes out and the drawer opens ({0} min). Until then, open it with its key.", [minutes]),
		cover: __("Printer cover open: once it is shut, the ticket comes out and the drawer opens ({0} min). Until then, open it with its key.", [minutes]),
		paper: __("No more paper: once the roll is changed, the ticket comes out and the drawer opens ({0} min). Until then, open it with its key.", [minutes]),
	}[trouble]
}

/** Why the drawer will not open from here: it is the printer that opens it. "" when it will. */
export function whyShut(trouble) {
	if (trouble === "drawer") return __("The drawer is unplugged: open it with its key.")
	return nothingPrints(trouble) ? `${inAWord({ trouble })}. ${__("The drawer stays shut: open it with its key.")}` : ""
}

/**
 * After a sale: that its receipt did not come out, when the site prints it by itself (`printed`), and that the drawer stayed shut, when this sale opens it (`opened`). "" when all went well.
 * The till said « receipt on Till » whatever the state of the printer, and the cashier looked for a ticket and an open drawer.
 */
export function afterASale({ trouble, opened, printed }) {
	if (!printed || !nothingPrints(trouble)) return opened ? whyShut(trouble) : ""
	return (opened ? waitingForBoth : waitingFor)(trouble, RECEIPTS_WAIT_MINUTES)
}

/**
 * Whether the site opens the drawer at this sale, as cloudprnt decides it (api.py `_drawers_of`): always, never, or when cash went in or came out.
 * @param {string} rule the till's own (« Always », « Never », « Cash payments »)
 * @param {{ payments?: { type?: string, amount?: number }[], change_amount?: number }} paid what the payment window hands over
 */
export function opensTheDrawer(rule, paid) {
	if (rule !== "Cash payments") return rule === "Always"
	return Number(paid?.change_amount) > 0 || (paid?.payments || []).some(({ type, amount }) => String(type).toLowerCase() === "cash" && Number(amount))
}
