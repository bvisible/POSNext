//// Neoffice — added file (no upstream equivalent). What a cook or a runner presses while nobody answers stays pressed (24.12.2026). The screen moved the ticket at once, then put it back when its
//// request died: after a cut every ticket pressed meanwhile was « to start » again, and the room had never been told that a dish was ready.
////
//// Such a press is kept on the tablet, as the lines it was about and the state they go to. It is put on whatever the screen reads, so that the ticket stays where the cook left it, a tablet
//// switched off and on included, and it leaves by itself with the first reading that answers. Only for the lines the server still has behind: one that went further meanwhile, that waits for its
//// course or that left the order is never touched. A line in part (« 4 of 6 ») and a move back are not kept: sent twice, or late, they would say something else.
import { answersShelf } from "@/utils/offline/serviceStore"
import { linesToMove, moveParams } from "@/utils/kitchenUndo"
import { isNoAnswer } from "@/utils/noAnswer"
import { signedInUser } from "@/utils/tabletSession"
import { OF_ANOTHER_SERVICE_MS } from "./useLastTickets"

const RANK = { Pending: 0, Preparing: 1, Ready: 2, Delivered: 3 }
/**
 * Whether a press still has something to say of a line: what waits for its course has no rank, and is not the cook's to move. Nor has a delivery, of a line with more units at the pass than the
 * runner carried: the server would deliver them all, and those cooked meanwhile would leave his screen with the others.
 */
const isBehind = (line, press) => RANK[line.kds_status] < RANK[press.status] && !(line.qty > press.carried?.[line.name])

/** Every line of the orders a screen holds, in as many lists as it has. */
const linesOf = (lists) => lists.flat().flatMap((order) => order.items || []).filter((line) => line.name)

/** The requests a press still needs, for the lines the server has behind it. */
function requestsOf(press, lines) {
	const late = press.rows.map((row) => lines.get(row)).filter((line) => line && isBehind(line, press))
	if (!late.length) return []
	if (press.carried)
		return [["pos_next.api.restaurant.mark_items_delivered", { invoice_name: press.order, item_names: JSON.stringify(late.map((line) => line.name)) }]]
	return linesToMove(late).map((target) => ["pos_next.api.restaurant.update_item_kds_status", moveParams(press.order, target, press.status)])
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
		 * @param {{ order: string, rows: string[], status: string, carried?: Record<string, number> }} press - `carried`: by a runner, the units he took of each line, not always the whole line
		 * @returns {() => boolean} Takes it back; false when it has already left, or is leaving: the server is then the one to ask
		 */
		keep(press) {
			const mine = { ...press, at: Date.now() }
			kept = [...kept, mine]
			write()
			return () => mine !== onItsWay && drop(mine)
		},

		/** The orders of the screen, put as the cook left them. */
		show(lists) {
			for (const press of kept)
				for (const line of linesOf(lists)) if (press.rows.includes(line.name) && isBehind(line, press)) line.kds_status = press.status
		},

		/**
		 * What was just read, put as the cook left it, then what the server does not know yet, sent to it. The lists are changed before the promise is given back.
		 *
		 * @param {(method: string, params: object) => Promise<unknown>} call
		 * @param {{ items?: { name?: string, item_code?: string, kds_status?: string }[] }[][]} lists - The orders read, as many lists as the screen holds
		 * @returns {Promise<boolean>} Whether something left: the screen then reads again
		 */
		async settle(call, lists) {
			// As the server has them, before they are shown otherwise
			const asRead = new Map(linesOf(lists).map((line) => [line.name, { ...line }]))
			const lastPress = new Map(kept.flatMap((press) => press.rows.map((row) => [row, press])))
			const toDo = kept.map((press) => ({ press, requests: requestsOf({ ...press, rows: press.rows.filter((row) => lastPress.get(row) === press) }, asRead) }))
			this.show(lists)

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
