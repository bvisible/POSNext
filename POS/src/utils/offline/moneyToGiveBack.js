//// Neoffice — added file (no upstream equivalent). Guests who pay a part of their bill from their phone while the till is cut off, or while its payment window is open, are asked the whole of it
//// by a waiter who cannot know (25.12.2026). The site books both payments, and counts as change given back what nobody gave: the drawer holds that much too much, and the guests have paid twice.
//// The till says it, and what is to be given back stays on the device until somebody says it is settled: the message alone is gone in a few seconds.
import { ref } from "vue"
import { formatCurrencyNumber } from "@/utils/currency"
import { toGiveBackShelf } from "./serviceStore"

/** The till and the site may round a bill apart by a coin. */
const A_COIN = 5
const cents = (amount) => Math.round((Number(amount) || 0) * 100)

/**
 * What the site booked as change and nobody gave back, as far as it was paid from a phone: a bill the site finds lower than the till is another matter.
 *
 * @param {{ payments: Array<{ amount: number }>, loyalty?: { loyalty_amount: number }, change_amount: number }} paid - What the till took, and gave back
 * @param {{ paid_amount: number, change_amount: number, online_surplus?: Object }} [booked] - What the site answers of the sale. `online_surplus`: it says itself what becomes of the money
 */
export function paidTwice({ payments = [], loyalty, change_amount: given }, booked) {
	if (!booked || booked.online_surplus) return 0
	const notGiven = cents(booked.change_amount) - cents(given)
	const fromAPhone = payments.reduce((left, { amount }) => left - cents(amount), cents(booked.paid_amount) - cents(loyalty?.loyalty_amount))
	const twice = Math.min(notGiven, fromAPhone)
	return twice > A_COIN ? twice / 100 : 0
}

/** What is still to be given back, the oldest first: `{ sale, invoice, place, amount, at }`. */
export const toGiveBack = ref([])
/** What this device could not write, nor erase: known as long as the page is open. */
const unwritten = new Map()
const settled = new Set()

export async function readWhatIsToGiveBack() {
	let kept
	try {
		kept = await toGiveBackShelf.all()
	} catch {
		kept = toGiveBack.value.filter(({ sale }) => !unwritten.has(sale))
	}
	toGiveBack.value = [...kept, ...unwritten.values()].filter(({ sale }) => !settled.has(sale)).sort((a, b) => a.at - b.at)
}

export async function keepToGiveBack(entry) {
	settled.delete(entry.sale)
	try {
		await toGiveBackShelf.put(entry)
	} catch {
		unwritten.set(entry.sale, entry)
	}
	await readWhatIsToGiveBack()
}

/** Given back in cash, on the card, or noted at the closing because the guests had left. */
export async function itIsSettled(sale) {
	settled.add(sale)
	unwritten.delete(sale)
	toGiveBack.value = toGiveBack.value.filter((entry) => entry.sale !== sale)
	try {
		await toGiveBackShelf.take(sale)
	} catch {
		// Hidden as long as the page is open
	}
}

/**
 * Keeps what the guests of a bill the site has just booked had paid twice.
 *
 * @param {{ sale: string, invoice: string, place: string, paid: Object }} bill - `place`: what the waiter calls it, its table; `paid`: see `paidTwice`
 * @param {Object} [booked] - See `paidTwice`
 * @returns {Promise<number>} The amount, 0 when there is none
 */
export async function keepWhatWasPaidTwice({ paid, ...bill }, booked) {
	const amount = paidTwice(paid, booked)
	if (amount) await keepToGiveBack({ ...bill, amount, at: Date.now() })
	return amount
}

export const whyToGiveBack = () =>
	__("They had already paid it from their phone when the bill was cashed here. If they have left, the drawer holds that much too much.")
export const saidToGiveBack = (place, amount) => __("{0}: {1} to give back to the guests, who had already paid it from their phone.", [place, formatCurrencyNumber(amount)])
