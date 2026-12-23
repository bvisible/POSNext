//// Neoffice — added file (no upstream equivalent), after Commera's dashboard (`src/data/priceText.js`, AGPL-3.0, like this app).
// A price in its field reads as it does everywhere else, to the centime (17.50), and stays exactly as typed while somebody writes (asked on 23.12.2026: the article page showed « 17.5 » and « 1.8 »).
import { computed, reactive, ref } from "vue"

function decimalsOf(currency) {
	try {
		return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits
	} catch {
		return 2
	}
}

// A price finer than the currency's own cent (a screw at 0.125) is shown whole: rounded, it would be a lie
export function priceText(value, currency) {
	if (value === null || value === undefined || value === "" || Number.isNaN(Number(value))) return ""
	const text = Number(value).toFixed(decimalsOf(currency))
	return Number(text) === Number(value) ? text : String(value)
}

// What a field shows of the price `read` gives, and hands to `write` as a number. `start` and `stop` say when somebody is in the field.
export function usePriceText(read, write, currency) {
	const typed = ref(null)
	return reactive({
		text: computed(() => typed.value ?? priceText(read(), currency())),
		type(value) {
			typed.value = String(value ?? "")
			const number = Number.parseFloat(typed.value.replace(",", "."))
			write(Number.isNaN(number) ? "" : number)
		},
		start: () => (typed.value = priceText(read(), currency())),
		stop: () => (typed.value = null),
	})
}
