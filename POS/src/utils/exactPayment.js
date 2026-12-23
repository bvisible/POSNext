/**
 * //// Neoffice — added file (no upstream equivalent). The method the payment dialog's big « exact » button (and Enter
 * //// with nothing typed) pays the rest with. Upstream develop's button always paid it in cash: with « Carte de crédit »
 * //// picked it still read « Espèces exactes » and booked the sale in cash (osiris, 2026-11-04, a restaurant till whose
 * //// card was not mapped to its terminal). It now follows the method the cashier picked, cash when they picked none.
 */

/**
 * The method the « exact » button pays the rest with, or null when the button has nothing to do.
 * @param {object} p
 * @param {object[]} p.methods the payment methods the dialog offers
 * @param {object|null} p.picked the method the cashier picked last (the dialog's default until they pick one)
 * @param {(method: object) => boolean} p.isCash
 * @param {(method: object) => boolean} p.canPayExact whether a picked method may take the whole rest at once
 *   (a wallet or an account may not: they fall back on cash, as upstream)
 * @param {boolean} p.entered an amount was already entered
 * @param {number} p.remaining what is left to pay
 * @param {boolean} p.writingOff a write-off settles the rest
 * @param {(method: object) => boolean} [p.isCounted] a method whose money is counted (the notes of another currency): picked, there is no « exact » amount
 * @param {boolean} [p.mustPick] the till asks the method at each sale: with none picked, nothing is paid, not even in cash
 */
export function exactPaymentMethod({ methods, picked, isCash, canPayExact, entered, remaining, writingOff, isCounted = () => false, mustPick = false }) {
	if (entered || !(remaining > 0) || writingOff) return null
	if (mustPick && !picked) return null
	if (picked && isCounted(picked)) return null
	const offered = picked && methods.find((m) => m.mode_of_payment === picked.mode_of_payment)
	if (offered && (isCash(offered) || canPayExact(offered))) return offered
	return methods.find((m) => isCash(m) && !isCounted(m)) || null
}

/**
 * The method the payment dialog opens on: the till's default one, else the first. A till that asks the method at each sale
 * opens on none and does not call this (setting `ask_payment_method`, asked on 2026-12-22).
 * @param {object[]} methods
 */
export function methodToOpenOn(methods) {
	return methods.find((m) => m.default) || methods[0] || null
}

/** Said by the till's settings once its payment methods are saved: the payment window and its offline copy take them again (asked on 2026-12-22). */
export const PAYMENT_METHODS_CHANGED = "settings:payment-methods-changed"
