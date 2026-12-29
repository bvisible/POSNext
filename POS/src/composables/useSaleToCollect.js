//// Neoffice — added file (no upstream equivalent). A sale that exists before its payment (the appointment of a salon, the cart of a customer's phone) may be in the cart of two tills: a
//// colleague collects it, and this till took the money a second time before the site refused the sale, in words nobody could read (28.12.2026). So the site is asked just before any money
//// moves: when the payment window opens, and again before a card terminal charges.
import { useShopCart } from "@/composables/useShopCart"
import { usePOSCartStore } from "@/stores/posCart"
import { usePOSShiftStore } from "@/stores/posShift"
import { call } from "@/utils/apiWrapper"
import { offlineState } from "@/utils/offline/offlineState"

// Past it the money may be taken: the site checks the sale again when it books it
const WAIT_AT_MOST_MS = 2500
const NO_ANSWER = Symbol("no answer")

/** The sale of this payment was collected at another till: the site wrote nothing. */
export function isAlreadyCollectedError(error) {
	return error?.exc_type === "SaleAlreadyCollectedError"
}

/** What the window says when it is: whose sale it was, and what to do of the cart. `gone`: nobody collected it, it was cancelled meanwhile. */
export function alreadyCollected(cartStore, why, gone = false) {
	const title = () => {
		if (gone) return cartStore.appointment ? __("This appointment can no longer be collected") : __("This sale can no longer be collected")
		return cartStore.appointment ? __("Appointment already collected") : __("Sale already collected")
	}
	return {
		title: title(),
		message: [
			why,
			cartStore.collectedUnbookedTotal > 0 ? "" : __("Nothing was collected here."),
			__("Empty this cart. An article you added to it is sold on its own."),
		]
			.filter(Boolean)
			.join(" "),
	}
}

export function useSaleToCollect({ waitAtMost = WAIT_AT_MOST_MS } = {}) {
	const { takeBack } = useShopCart()

	/**
	 * May the money of the cart be taken?
	 * @returns {Promise<{ why: string, paidSince: boolean, gone?: boolean }>} `why`: it was collected or is no more, said by the site ("" when it may be collected); `gone`: it was cancelled,
	 *   nobody collected it; `paidSince`: the customer has paid on her phone since the cart was taken over, and the cart knows it now
	 */
	async function check() {
		const cartStore = usePOSCartStore()
		const go = { why: "", paidSince: false }
		const name = cartStore.shopCartInvoice
		// A payment nobody answered is sent again as it was: the site knows it by its key, and answers for it
		if (!name || !(cartStore.appointment || cartStore.shopCart) || offlineState.isOffline || cartStore.begunCheckout()) return go
		let timer
		const now = await Promise.race([
			call("pos_next.api.invoices.sale_to_collect", { name, pos_profile: usePOSShiftStore().profileName }).catch(() => NO_ANSWER),
			new Promise((resolve) => {
				timer = setTimeout(resolve, waitAtMost, NO_ANSWER)
			}),
		]).finally(() => clearTimeout(timer))
		if (now === NO_ANSWER || !now) return go
		if (now.state !== "open") return { why: now.why || __("This sale no longer exists."), paidSince: false, gone: now.state !== "collected" }
		if (!cartStore.shopCart || !(Number(now.paid_amount) > (cartStore.guestPaidAmount || 0) + 0.004)) return go
		const sale = await takeBack({ ...cartStore.shopCart, paid_amount: cartStore.guestPaidAmount, check: cartStore.shopCartCheck })
		if (sale) cartStore.$patch(sale)
		return { why: "", paidSince: true }
	}

	return { check }
}
