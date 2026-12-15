//// Neoffice — added file (no upstream equivalent). The kitchen screen's receipt (NeoResto lot 1, Daniel, 15.12.2026: « il faut que la caisse sache que la cuisine a reçu »).
////
//// A send answered « saved » on the till, and nothing told the waiter whether any screen of the kitchen had shown it. The screen now says which lines it displayed
//// (pos_next.api.kitchen_events.acknowledge_kitchen_screen): the server stamps each line once, and the till tells a table whose sent lines no screen has shown.
////
//// The screen hands every reading of its orders to `acknowledge`. It names the lines that left for the kitchen and that it has not named yet in this page: a line is
//// named once, and again after a reload (the server stamps a line once, whoever names it). A call that fails is not counted as made: the same lines are named at the
//// next reading, which comes within seconds, and a screen that cannot reach the server tells nothing, as it should.

/** The names of the lines of these orders that left for the kitchen and are not in `known` yet. */
export function linesToAcknowledge(orders, known) {
	const lines = []
	for (const order of orders || []) {
		for (const line of order?.items || []) {
			// `kds_sent_at`: the line left for the kitchen (a line held back has none); `name`: the line's own name, as the reading gives it
			if (line?.name && line.kds_sent_at && !known.has(line.name))
				lines.push(line.name)
		}
	}
	return lines
}

/**
 * @param {{ call: Function, station: () => string|undefined }} deps - `call`: the app's API call; `station`: the station the screen shows, "" or none for all
 * @returns {{ acknowledge: (orders: object[]) => Promise<void> }}
 */
export function createKitchenReceipt({ call, station }) {
	const known = new Set()
	let inFlight = false

	async function acknowledge(orders) {
		const lines = linesToAcknowledge(orders, known)
		if (!lines.length || inFlight) return
		inFlight = true
		try {
			await call("pos_next.api.kitchen_events.acknowledge_kitchen_screen", {
				rows: JSON.stringify(lines),
				station: station() || undefined,
			})
			for (const line of lines) known.add(line)
		} catch {
			// not counted as made: the next reading names them again
		} finally {
			inFlight = false
		}
	}

	return { acknowledge }
}
