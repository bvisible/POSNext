//// Neoffice — added file (no upstream equivalent). What the kitchen has of an order, and what it has not been asked for: in a cut the waiter shows it to the cook (24.12.2026;
//// components/restaurant/OrdersToSendDialog.vue).
import { extrasOf } from "@/utils/changedSentLines"
import { hasLeftForTheKitchen } from "@/utils/lineKitchenState"

const said = (line) => ({ name: line.item_name || line.item_code, qty: Number(line.quantity) || 0, extras: extrasOf(line) })
const less = (more, few) => Math.round((more - few) * 10000) / 10000

/**
 * The dishes the kitchen has, by the name of their line (`order_rows`, utils/sharedOrder.js).
 *
 * @param {Array<Object>} lines - The cart's lines, named
 * @returns {Record<string, { name: string, qty: number, extras: string[] }>}
 */
export function atTheKitchen(lines) {
	const sent = lines.filter((line) => !line.is_free_item && line.order_rows?.length && hasLeftForTheKitchen(line))
	return Object.fromEntries(sent.map((line) => [line.order_rows[0], said(line)]))
}

/**
 * @param {ReturnType<typeof atTheKitchen>} before - What the kitchen has
 * @param {Array<Object>} lines - The lines of the order, named. One served at the counter (`served_there`, composables/useOrdersToSend.js) is no news to the cook: whoever typed it makes it
 * @returns {Array<{ row: string, name: string, qty: number, extras: string[], held?: true, changed?: true, off?: true }>} What to tell it: a dish to make, one the waiter still holds back
 *   (`held`), one whose options or remark changed (`changed`), one that is no longer wanted (`off`)
 */
export function whatTheKitchenMisses(before, lines) {
	const told = []
	const here = new Set()
	for (const line of lines) {
		if (line.is_free_item) continue
		const row = line.order_rows[0]
		const dish = { row, ...said(line) }
		const had = before[row]
		here.add(row)
		if (!had && line.served_there) continue
		if (!had) told.push(hasLeftForTheKitchen(line) ? dish : { ...dish, held: true })
		else if (dish.qty > had.qty) told.push({ ...dish, qty: less(dish.qty, had.qty) })
		else if (dish.qty < had.qty) told.push({ ...dish, qty: less(had.qty, dish.qty), off: true })
		else if (dish.extras.join() !== had.extras.join()) told.push({ ...dish, changed: true })
	}
	const gone = Object.entries(before).filter(([row]) => !here.has(row))
	return [...told, ...gone.map(([row, dish]) => ({ row, ...dish, off: true }))]
}

/**
 * What the cook is to be told of an order that waits on the device (utils/offline/ordersToSend.js). Paying asks for every dish: nothing is held back of an order whose sale is made (`sale`).
 *
 * @param {{ kitchenHas: ReturnType<typeof atTheKitchen>, cart: { lines: Array<Object> }, sale?: string }} order
 */
export function toTellTheCook({ kitchenHas, cart, sale }) {
	const missing = whatTheKitchenMisses(kitchenHas, cart.lines)
	return sale ? missing.map(({ held: _held, ...dish }) => dish) : missing
}

/** Whether an order that waits on the device holds anything for the cook: drinks served at the counter do not (25.12.2026). One known by its name alone may. */
export const isForTheCook = (order) => !order.cart || toTellTheCook(order).length > 0
