//// Neoffice — added file (no upstream equivalent). The price of an article moved by a percentage, on its page (asked on 23.12.2026).
import { getPrecision, roundCurrency, roundToFraction } from "./currency"

// In per cent, from the price saved
export const PRICE_STEPS = [-15, -10, -5, 5, 10, 15]

/**
 * `price` moved by `percent`, rounded as the till is paid: to the smallest coin of its currency. The till reads that step when a shift is open; the management screen of the desk has none, and
 * five centimes is what a price in Swiss francs is paid in.
 */
export function priceWithStep(price, percent, currency = "") {
	const coin = getPrecision().smallest_currency_fraction || (currency === "CHF" ? 0.05 : 0)
	return roundCurrency(roundToFraction(Number(price || 0) * (1 + percent / 100), coin))
}
