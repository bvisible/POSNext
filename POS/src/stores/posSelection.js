//// Neoffice — added file (no upstream equivalent). Paying a PART of a ticket (asked on 2026-12-20). A small icon at the top of the cart turns on a
//// mode where each line gets a circle: nothing ticked, « Pay » takes the whole ticket as it always did; ticking lines (and, for a line of several
//// units, how many) pays only those. The ticked part becomes a sale of its own, the rest is kept here while it is paid and put back on the cart
//// afterwards, so the till never holds two carts: the ordinary payment path is the one that runs. The rules are utils/selectionPayment.js.
//// The rest is also written to the device (a reload in the middle of a payment must not lose it) and parked as a held ticket on the next start.
//// A restaurant table's cut is written to the device the same way: a reload with the payment window open leaves the ticked lines on a group of their own, and the next
//// start gives them back (composables/useTableSelection `recoverTheCut`), unless the payment had been sent, which is then only told to the waiter.

import { defineStore } from "pinia"
import { computed, ref } from "vue"
import { rowKeyOf } from "@/utils/cartRow"
import { heldLineTerms } from "@/utils/linePriceTerms"
import {
	hasASelection,
	isPickable,
	selectionFigures,
	stepQuantity,
	whatIsPaidNow,
	whatStaysOnTheTicket,
} from "@/utils/selectionPayment"

const SAVED = "neo.pos.selection.rest"
const SAVED_TABLE = "neo.pos.selection.table"

function remember(payload) {
	try {
		if (payload) localStorage.setItem(SAVED, JSON.stringify(payload))
		else localStorage.removeItem(SAVED)
	} catch {
		// A device that refuses storage keeps the rest in memory only: the payment goes on
	}
}

function rememberTableCut(payload) {
	try {
		if (payload) localStorage.setItem(SAVED_TABLE, JSON.stringify(payload))
		else localStorage.removeItem(SAVED_TABLE)
	} catch {
		// A device that refuses storage cannot give the lines back after a reload: the waiter puts them back by hand
	}
}

/** What a reload left: a group made for a table's selection whose payment window was open, { invoice, note, fromNote, table, paying }, or null. */
export function tableCutLeftOnTheDevice() {
	try {
		const saved = JSON.parse(localStorage.getItem(SAVED_TABLE) || "null")
		return saved?.invoice && Number(saved.fromNote) > 0 ? saved : null
	} catch {
		return null
	}
}

/** What a reload left: the rest of a ticket whose selection was being paid, or null. */
export function restLeftOnTheDevice() {
	try {
		const saved = JSON.parse(localStorage.getItem(SAVED) || "null")
		return saved?.stays?.length ? saved : null
	} catch {
		return null
	}
}

export const usePOSSelectionStore = defineStore("posSelection", () => {
	// Whether the cart draws its circles
	const active = ref(false)
	// The quantity ticked on each line, by the key of the cart row
	const picked = ref({})
	// The rest of the ticket while the selection is paid: { stays: [{row, quantity}], customer }
	const stash = ref(null)
	// True from the moment the payment is sent until it is booked or refused
	const settling = ref(false)
	// What the last payment of a selection said: shown once in the cart, { paid, rest, invoice }
	const notice = ref(null)

	const hasStash = computed(() => !!stash.value)
	// A restaurant's table cut for a payment: { invoice, note, fromNote, table } — the lines ticked went to the group `note` of the table (the server holds
	// them), the rest stays on the group `fromNote`. Kept only while that group is being paid; closing the payment window sends the lines back.
	const tableSplit = ref(null)
	// A part of a ticket waits for its payment: the rest aside (a shop ticket) or the group made for it (a table)
	const hasAPart = computed(() => !!stash.value || !!tableSplit.value)

	function pickedOf(row) {
		const ticked = picked.value[rowKeyOf(row)] || 0
		// A line that was lowered after it was ticked cannot give more than it holds
		const quantity = Number.parseFloat(row?.quantity ?? row?.qty) || 0
		return ticked > quantity ? quantity : ticked
	}
	function isPicked(row) {
		return pickedOf(row) > 0
	}

	function enter() {
		active.value = true
		notice.value = null
	}
	function untickAll() {
		picked.value = {}
	}
	function exit() {
		active.value = false
		picked.value = {}
	}

	/** Ticking a line takes all of it; ticking it again lets it go. */
	function toggle(row) {
		if (!isPickable(row)) return
		const key = rowKeyOf(row)
		const next = { ...picked.value }
		if (next[key]) delete next[key]
		else next[key] = Number.parseFloat(row.quantity ?? row.qty) || 1
		picked.value = next
	}

	/** The stepper of a line with several units: one unit more or less; under one the line is unticked. */
	function step(row, direction) {
		if (!isPickable(row)) return
		const key = rowKeyOf(row)
		const next = { ...picked.value }
		const quantity = stepQuantity(row, next[key] || 0, direction)
		if (quantity > 0) next[key] = quantity
		else delete next[key]
		picked.value = next
	}

	function figures(rows) {
		return selectionFigures(rows, pickedOf)
	}
	function hasSelection(rows) {
		return hasASelection(rows, pickedOf)
	}

	/**
	 * Cut the ticket: keep the rest aside and leave the cart with what is ticked, ready for the ordinary payment.
	 * @param {Object} cart - The cart store
	 * @returns {boolean} False when nothing is ticked (the whole ticket is paid as always)
	 */
	function begin(cart) {
		const rows = [...cart.invoiceItems]
		if (!hasASelection(rows, pickedOf)) return false
		const stays = whatStaysOnTheTicket(rows, pickedOf)
		// A coupon made for some articles comes back with the rest of the ticket: the care paid apart used up the coupon of the haircut, which came back without it (maintenance#4038)
		const paidNow = whatIsPaidNow(rows, pickedOf)
		const coupon = cart.couponToPutBack?.(rows, paidNow.filter(({ quantity }) => quantity > 0).map(({ row }) => row)) || null
		stash.value = { stays, customer: cart.customer || null, coupon }
		// The customer is written whole (a name alone gave the rest back to the default customer after a reload), with what was being paid
		remember({
			stays,
			customer: cart.customer ? JSON.parse(JSON.stringify(cart.customer)) : null,
			part: selectionFigures(rows, pickedOf).picked,
			coupon,
			at: Date.now(),
		})
		for (const { row, quantity } of paidNow) {
			if (quantity <= 0) cart.removeItem(row)
			else if (quantity < (Number.parseFloat(row.quantity) || 0)) cart.updateItemQuantity(row.item_code, quantity, row.uom || null, row)
		}
		picked.value = {}
		active.value = false
		notice.value = null
		// The offers are worked out again on the lines that are left to pay
		cart.rebuildIncrementalCache?.()
		cart.forceRefreshOffers?.()
		return true
	}

	/**
	 * Put the rest of the ticket back on the cart, after the selection was paid (the cart is empty) or given up (the cart holds the
	 * ticked lines, and the same lines come together again).
	 * @param {Object} cart - The cart store
	 * @param {{invoice?: string, paid?: number}} [paid] - What the payment booked, to say it once
	 */
	async function putBack(cart, paid = null) {
		const saved = stash.value
		stash.value = null
		settling.value = false
		remember(null)
		if (!saved) return
		let restAmount = 0
		for (const { row, quantity } of saved.stays) {
			// The discount the cashier typed stays on what is left to pay. An amount off a line whose other units are being paid is not: they have the whole of it already
			const typed = row.discount_source === "manual_discount" && (row.discount_mode !== "amount" || quantity >= (Number.parseFloat(row.quantity) || 0))
			cart.addItem({ ...row, ...(typed ? heldLineTerms(row) : {}), keeps_its_person: true }, quantity)
			restAmount += (Number(row.amount) || 0) * (quantity / (Number.parseFloat(row.quantity) || quantity || 1))
		}
		// A paid sale leaves the till on its default customer: the rest belongs to the customer of the ticket
		if (paid && saved.customer) await cart.setCustomer(saved.customer)
		if (saved.coupon) cart.restoreLineCoupon?.(saved.coupon)
		cart.rebuildIncrementalCache?.()
		cart.forceRefreshOffers?.()
		if (paid) notice.value = { paid: paid.paid ?? 0, rest: Math.round(restAmount * 100) / 100, invoice: paid.invoice || "" }
	}

	function dismissNotice() {
		notice.value = null
	}

	/**
	 * The payment of the selection is handed over. A second hand-over while the first is on its way (a double click on « Collect »)
	 * must change nothing: only the call that starts the sale may give it up again.
	 * @returns {boolean} True when this call started the sale, false when there is no selection or a sale is already on its way
	 */
	function startSale() {
		if (!hasAPart.value || settling.value) return false
		settling.value = true
		// The payment of a table's group is on its way: a reload from here on must not move its lines, they may be booked
		rememberTheTableCut(true)
		return true
	}
	/** A table's cut is written to the device, with whether its payment was sent (nothing is written when no table is cut) */
	function rememberTheTableCut(paying) {
		const split = tableSplit.value
		if (!split) return
		rememberTableCut({ invoice: split.invoice, note: split.note, fromNote: split.fromNote, table: split.table?.name || null, paying })
	}
	/** The ticked lines of a table went to a group of their own, whose payment window opens: written to the device until it is paid or given back */
	function startTableSplit(split) {
		tableSplit.value = split
		rememberTheTableCut(false)
	}
	/** The device no longer holds a table's cut (given back after a reload, or refused by the server: nothing to give back) */
	function forgetTheTableCut() {
		rememberTableCut(null)
	}
	/** The group made for a table's selection is paid (or given back): nothing waits any more */
	function finishTableSplit() {
		tableSplit.value = null
		settling.value = false
		rememberTableCut(null)
	}
	/** A sale started by startSale() that did not start after all (no slot, no customer): closing the window is a cancel again */
	function giveUpSale() {
		settling.value = false
		rememberTheTableCut(false)
	}

	/**
	 * A reload came in the middle of a payment of a selection: the rest of that ticket was written on the device. It goes back on
	 * the cart when the cart is empty (the ticked part was being paid, or is lost with the reload as any unsaved cart is).
	 * @param {Object} cart - The cart store
	 * @returns {Promise<boolean>} Whether a rest was put back
	 */
	async function recover(cart) {
		const saved = restLeftOnTheDevice()
		if (!saved || stash.value) return false
		if (cart.invoiceItems.length > 0) {
			// The cart is not empty (it was restored): the rest would double it, leave it to the cashier
			remember(null)
			return false
		}
		stash.value = { stays: saved.stays, customer: saved.customer || null, coupon: saved.coupon || null }
		await putBack(cart, { paid: 0 })
		notice.value = null
		return true
	}

	return {
		active,
		picked,
		stash,
		hasStash,
		tableSplit,
		hasAPart,
		startTableSplit,
		forgetTheTableCut,
		finishTableSplit,
		settling,
		notice,
		pickedOf,
		isPicked,
		enter,
		exit,
		untickAll,
		toggle,
		step,
		figures,
		hasSelection,
		begin,
		putBack,
		dismissNotice,
		startSale,
		giveUpSale,
		recover,
	}
})
