//// Neoffice — added file (no upstream equivalent). Scanning in the shop (lot 3): the till takes over the cart of a
//// customer's phone by the code the phone shows (pos_next.api.shop_scan.open_shop_cart), scanned with the till's scanner or
//// typed in its search. The cart is put in the till's own as a table's order is (useOpenTable): each line at its list
//// price, the till's offers then work it out (the same engine the phone was priced by), and the till's payment submits the
//// phone's draft (useInvoice.shopCartInvoice), not a second invoice. If the amount the till comes to is not the one the
//// phone showed (an offer ended since), the seller is told.
//// Put on hold and opened again, the ticket is still that cart (phoneCartToHold, takeBack; 28.12.2026).
import { usePOSCartStore } from "@/stores/posCart"
import { usePOSDraftsStore } from "@/stores/posDrafts"
import { usePOSSettingsStore } from "@/stores/posSettings"
import { usePOSShiftStore } from "@/stores/posShift"
import { call } from "@/utils/apiWrapper"
import { formatCurrency } from "@/utils/currency"
import { useToast } from "@/composables/useToast"
import { customerOfTheOrder } from "@/composables/useOpenTable"
import { parseError } from "@/utils/errorHandler"
import { offlineState } from "@/utils/offline/offlineState"
import { hasInjectionContext, inject } from "vue"

/** The page of the till hands down how it opens a held ticket (POSSale.handleLoadDraft). */
export const OPEN_HELD_TICKET = Symbol("open a held ticket")

/** A cart's code as the phone shows it, « K7Q-24M », or typed without its dash: six of the letters and digits a code uses. */
export const CART_CODE = /^[A-HJ-NP-Z2-9]{3}-?[A-HJ-NP-Z2-9]{3}$/i

export function looksLikeCartCode(text) {
	return CART_CODE.test(String(text || "").trim())
}

// A cart the customer paid on the phone: it is checked, not paid again
const PAID = "Paid"

// How long the till's offers may take before the amount is compared with the phone's
const OFFERS_WAIT_MS = 5000

/** The lines of a phone's cart as the till's cart takes them: the paid lines at their list price (its offers are its own). */
export function linesForTheTill(cart) {
	return (cart?.items || [])
		.filter((line) => !line.is_free_item)
		.map((line) => ({
			item: {
				item_code: line.item_code,
				item_name: line.item_name,
				rate: line.price_list_rate,
				uom: line.uom,
				stock_uom: line.stock_uom,
				conversion_factor: line.conversion_factor,
				image: line.image,
				is_stock_item: line.is_stock_item,
				actual_qty: line.actual_qty,
			},
			qty: line.qty,
		}))
}

/** What the till's cart is told of the phone's cart it sells: the sale to submit, what the phone paid, and the check a paid cart waits for. */
function saleOfTheCart(cart, currency) {
	const paid = Number(cart.paid_amount || 0)
	return {
		shopCart: { code: cart.code, invoice: cart.invoice },
		// The sale submits the phone's draft (useInvoice.shopCartInvoice): never the till's local drafts (currentDraftId)
		shopCartInvoice: cart.invoice,
		guestPaidAmount: paid,
		shopCartCheck:
			cart.status === PAID
				? {
						code: cart.code,
						invoice: cart.invoice,
						lines: (cart.items || []).filter((line) => !line.is_free_item),
						paid_amount: paid,
						grand_total: Number(cart.grand_total || 0),
						currency,
					}
				: null,
	}
}

/** What a ticket put on hold keeps of the phone's cart it sells, null for any other sale. */
export function phoneCartToHold(cartStore) {
	return cartStore.shopCart
		? { ...cartStore.shopCart, paid_amount: cartStore.guestPaidAmount || 0, check: cartStore.shopCartCheck || null }
		: null
}

export function useShopCart({ openHeldTicket = hasInjectionContext() ? inject(OPEN_HELD_TICKET, null) : null } = {}) {
	const { showSuccess, showWarning, showError } = useToast()

	/**
	 * A ticket held with a phone's cart is opened again: what the cart must hold for its payment to sell THAT cart, less what the phone paid. The site is
	 * asked again, since the customer may have paid meanwhile, or another till sold it; without the network the ticket goes on as it was held.
	 * @param {object} held - what the ticket kept (phoneCartToHold)
	 * @returns {Promise<object|null>} what to patch the cart with, or null when it can no longer be sold: the reason is said, and the ticket stays on hold
	 */
	async function takeBack(held) {
		if (offlineState.isOffline) {
			return {
				shopCart: { code: held.code, invoice: held.invoice },
				shopCartInvoice: held.invoice,
				guestPaidAmount: Number(held.paid_amount) || 0,
				shopCartCheck: held.check || null,
			}
		}
		const shiftStore = usePOSShiftStore()
		const pos_profile = shiftStore.profileName
		let why
		try {
			const cart = await call("pos_next.api.shop_scan.open_shop_cart", { code: held.code, pos_profile })
			if (cart?.invoice === held.invoice) {
				const sale = saleOfTheCart(cart, shiftStore.profileCurrency)
				// Paid while its ticket waited: it is checked now, as any cart paid on a phone
				return { ...sale, shopCartCheckOpen: Boolean(sale.shopCartCheck && !held.check) }
			}
			const now = await call("pos_next.api.invoices.sale_to_collect", { name: held.invoice, pos_profile })
			// Never paid, and dropped since: the articles are there, they are sold as any others
			if (now?.state === "gone" && !(Number(held.paid_amount) > 0)) return {}
			why = now?.why
		} catch (error) {
			why = parseError(error).message
		}
		showError(`${__("The cart {0} of this held ticket cannot be sold:", [held.code])} ${why || __("The till did not get an answer in time.")}`)
		return null
	}

	/** Once the till's offers have settled, tell the seller if the till does not come to the amount the phone showed. */
	async function compareWithThePhone(cartStore, currency, phoneAmount) {
		const until = Date.now() + OFFERS_WAIT_MS
		while (cartStore.isProcessingOffers && Date.now() < until) {
			await new Promise((resolve) => setTimeout(resolve, 100))
		}
		const tillAmount = Number(cartStore.grandTotal || 0)
		if (Math.abs(tillAmount - Number(phoneAmount || 0)) >= 0.005) {
			const phone = formatCurrency(phoneAmount, currency)
			const till = formatCurrency(tillAmount, currency)
			// The text on the line of its __(): the catalogue extraction reads no other
			showWarning(
				__("The phone said {0}, the till {1}: an offer changed.", [
					phone,
					till,
				]),
			)
		}
	}

	/**
	 * Take over the cart of `code` when it is one: true when the code was a phone's cart (taken over, or refused because the
	 * till's cart is not empty), false to let the till look it up as an article's barcode. The stores are read when a code
	 * comes, not when the search is set up: a screen that only searches needs none of them.
	 */
	async function takeOver(code) {
		const settingsStore = usePOSSettingsStore()
		if (!settingsStore.settings.enable_shop_scan || !looksLikeCartCode(code))
			return false
		const cartStore = usePOSCartStore()
		const shiftStore = usePOSShiftStore()
		// On hold at this till: that ticket is opened, with what was added to it, never a second cart of the same phone
		const held = openHeldTicket && !cartStore.invoiceItems.length ? await usePOSDraftsStore().heldTicketOfCart(code) : null
		if (held) {
			await openHeldTicket(held)
			return true
		}
		let cart
		try {
			cart = await call("pos_next.api.shop_scan.open_shop_cart", {
				code: String(code).trim(),
				pos_profile: shiftStore.profileName,
			})
		} catch {
			return false
		}
		if (!cart) return false
		if (cartStore.invoiceItems.length) {
			showWarning(__("Empty the cart before taking over the cart of a phone."))
			return true
		}

		await cartStore.clearCart()
		for (const { item, qty } of linesForTheTill(cart)) {
			cartStore.addItem(item, qty)
		}
		cartStore.$patch(saleOfTheCart(cart, shiftStore.profileCurrency))
		if (cart.customer) await cartStore.setCustomer(customerOfTheOrder(cart))
		if (cart.status === PAID) {
			// Paid on the phone (lot 4): the cart shows what was paid, and the seller checks it before it is sold
			cartStore.$patch({ shopCartCheckOpen: true })
			showSuccess(__("Cart {0} paid on the phone: check it.", [cart.code]))
			return true
		}

		showSuccess(__("Cart {0} of a phone taken over.", [cart.code]))
		if (cart.needs_validation) {
			showWarning(
				__("A seller checks an article of this cart before it is sold."),
			)
		}
		compareWithThePhone(
			cartStore,
			shiftStore.profileCurrency || undefined,
			cart.grand_total,
		)
		return true
	}

	return { takeOver, takeBack }
}
