//// Neoffice — added file (no upstream equivalent). What a cook or a runner presses while nobody answers stays pressed (24.12.2026). The screen moved the ticket at once, then put it back when its
//// request died: after a cut every ticket pressed meanwhile was « to start » again, and the room had never been told that a dish was ready.
////
//// Such a press is kept on the tablet, as the lines it was about and the state they go to. It is put on whatever the screen reads, so that the ticket stays where the cook left it, a tablet
//// switched off and on included, and it leaves by itself with the first reading that answers. Only for the lines the server still has behind: one that went further meanwhile, that waits for its
//// course or that left the order is never touched. A line in part (« 4 of 6 ») and a move back are not kept: sent twice, or late, they would say something else.
////
//// Neoffice — a dish goes through the steps of its station, then on to the next one (25.12.2026, utils/stationSteps): a press says the step it leads to and the station each dish was at. One that has gone on from
//// there since is not its business, and a dish pressed at two stations in the same cut leaves from the first, then from the second.
import { answersShelf } from "@/utils/offline/serviceStore"
import { linesToMove, moveParams } from "@/utils/kitchenUndo"
import { isNoAnswer } from "@/utils/noAnswer"
import { bring, isBehind, stationOf, stationsFor } from "@/utils/stationSteps"
import { signedInUser } from "@/utils/tabletSession"
import { OF_ANOTHER_SERVICE_MS } from "./useLastTickets"

/**
 * Whether a press still has something to say of a line: not once the line has left the station it was pressed at; what waits for its course is not the cook's to move. Nor has a delivery, of a line
 * with more units at the pass than the runner carried: the server would deliver them all, and those cooked meanwhile would leave his screen with the others.
 */
const speaksOf = ({ line, stations }, press) =>
	(!press.from || (press.from[line.name] || "") === (line.preparation_station || "")) && isBehind(line, press, stationOf(line, stations)) && !(line.qty > press.carried?.[line.name])

/** Every line of what a screen holds, with the stations as the flow of its order has them, and whether it was read for one station. */
const linesOf = (readings) =>
	readings.flatMap(({ orders, station }) =>
		[orders].flat().flatMap((order) => {
			const stations = stationsFor(order, [])
			return (order.items || []).filter((line) => line.name).map((line) => ({ line, stations, atOneStation: Boolean(station) }))
		}),
	)

/** The requests a press still needs, for the lines the server has behind it. The lines are left as those requests will leave them: the next press may be about the station they go on to. */
function requestsOf(press, rows, lines) {
	const late = rows.map((row) => lines.get(row)).filter((one) => one && speaksOf(one, press))
	if (!late.length) return []
	const dishes = late.map(({ line }) => line)
	const requests = press.carried
		? [["pos_next.api.restaurant.mark_items_delivered", { invoice_name: press.order, item_names: JSON.stringify(dishes.map((line) => line.name)) }]]
		: linesToMove(dishes, { ways: press.from }).map((target) => ["pos_next.api.restaurant.update_item_kds_status", moveParams(press.order, target, press.status, press.step)])
	for (const { line, stations } of late) bring(line, press, stations, false)
	return requests
}

function outbox(key) {
	let kept = []
	let reading = null
	let leaving = false
	// The press whose requests are being answered
	let onItsWay = null

	function write() {
		answersShelf.write(key, { words: JSON.stringify(kept), at: Date.now() }).catch(() => {
			// A device that has no room keeps them for as long as the page stays open
		})
	}
	async function readAgain() {
		try {
			const last = await answersShelf.read(key)
			if (last) kept = [...JSON.parse(last.words).filter((press) => Date.now() - press.at < OF_ANOTHER_SERVICE_MS), ...kept]
		} catch {
			// A device whose store does not open kept none
		}
	}
	function drop(press) {
		const before = kept.length
		kept = kept.filter((one) => one !== press)
		if (kept.length === before) return false
		write()
		return true
	}

	return {
		/** What this tablet kept before it was switched off, once: a screen waits for it before it shows what it reads. */
		restored: () => (reading ||= readAgain()),

		/**
		 * @param {{ order: string, rows: string[], status: string, step?: string, from?: Record<string, string>, carried?: Record<string, number> }} press - `step`: of the station, when it has a name; `from`: the
		 *   station each line was at, from a server that says the way of each order; `carried`: by a runner, the units he took of each line, not always the whole line
		 * @returns {() => boolean} Takes it back; false when it has already left, or is leaving: the server is then the one to ask
		 */
		keep(press) {
			const mine = { ...press, at: Date.now() }
			kept = [...kept, mine]
			write()
			return () => mine !== onItsWay && drop(mine)
		},

		/**
		 * The orders of the screen, put as the cook left them.
		 *
		 * @param {{ orders: { items?: object[], ways?: object }[], station?: string }[]} readings - What the screen holds; `station`: the one it was read for, none for all of them
		 */
		show(readings) {
			const lines = linesOf(readings)
			for (const press of kept) for (const one of lines) if (press.rows.includes(one.line.name) && speaksOf(one, press)) bring(one.line, press, one.stations, one.atOneStation)
		},

		/**
		 * What was just read, put as the cook left it, then what the server does not know yet, sent to it. The readings are changed before the promise is given back.
		 *
		 * @param {(method: string, params: object) => Promise<unknown>} call
		 * @param {{ orders: { items?: object[], ways?: object }[], station?: string }[]} readings - See `show`
		 * @returns {Promise<boolean>} Whether something left: the screen then reads again
		 */
		async settle(call, readings) {
			// As the server has them, before they are shown otherwise. The screen of every station has the last word: on the one of a station, a dish that has left it is done.
			const asRead = new Map(
				linesOf(readings)
					.sort((one, other) => other.atOneStation - one.atOneStation)
					.map(({ line, stations }) => [line.name, { line: { ...line }, stations }]),
			)
			// Of the presses on a dish at one station, the last one says it all
			const there = (press, row) => [row, press.from?.[row]].join("\n")
			const lastPress = new Map(kept.flatMap((press) => press.rows.map((row) => [there(press, row), press])))
			const toDo = kept.map((press) => ({ press, requests: requestsOf(press, press.rows.filter((row) => lastPress.get(there(press, row)) === press), asRead) }))
			this.show(readings)

			if (leaving || !toDo.length) return false
			leaving = true
			let left = false
			try {
				for (const { press, requests } of toDo) {
					// Taken back while those before it were leaving
					if (!kept.includes(press)) continue
					onItsWay = press
					for (const [method, params] of requests) {
						try {
							await call(method, params)
							left = true
						} catch (error) {
							// The network went again: the rest waits for the next reading. What the server refuses is not asked twice: that reading says what is.
							if (isNoAnswer(error)) return left
						}
					}
					drop(press)
				}
			} finally {
				leaving = false
				onItsWay = null
			}
			return left
		},
	}
}

const outboxes = new Map()

/** @param {string} page - Which screen asks ("kitchen", "runner"): each reads its own dishes, and would not find those the other one pressed */
export function useKeptPresses(page) {
	const key = [signedInUser(), "kept presses", page].join("\n")
	if (!outboxes.has(key)) outboxes.set(key, outbox(key))
	return outboxes.get(key)
}
