//// Neoffice — added file (no upstream equivalent). A coupon, or a gift card, on a sale kept on this device is taken already, and the site does not know: asked, it gave a coupon for one use a second
//// time, and a gift card all its money (29.12.2026).
import { offlineWorker } from "./workerClient"

const asTyped = (code) => String(code || "").trim().toUpperCase()

/**
 * What the sales kept here leave of a coupon or a gift card.
 *
 * @param {Object} coupon - It, as the site told it: `used` and `maximum_use`, or `balance` for a gift card
 * @param {string} code - The code that was typed
 * @param {{ except?: string|null }} [options] - The sale being corrected (its offline id): the cart takes its place
 * @returns {Promise<Object|null>} The coupon, the card with what is left on it, null when nothing is left
 */
export async function whatIsLeftOf(coupon, code, { except = null } = {}) {
	// A queue that cannot be read holds nobody back: the site has the last word
	const kept = await offlineWorker.getOfflineInvoices().catch(() => [])
	const withIt = kept.filter(({ offline_id, data }) => offline_id !== except && data?.coupon_code && asTyped(data.coupon_code) === asTyped(code))
	if (!withIt.length) return coupon
	if (coupon.is_gift_card) {
		const spent = withIt.reduce((sum, { data }) => sum + (Number(data.posa_gift_card_amount_used) || 0), 0)
		const balance = Math.round((balanceOf(coupon) - spent) * 100) / 100
		return balance > 0 ? { ...coupon, balance } : null
	}
	const limit = Number(coupon.maximum_use) || 0
	return limit && (Number(coupon.used) || 0) + withIt.length >= limit ? null : coupon
}

/** What a gift card holds, by the first of the names the site gives it. */
export const balanceOf = (card) => Number(card.balance || card.gift_card_amount || card.discount_amount) || 0
