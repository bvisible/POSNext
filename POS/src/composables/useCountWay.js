//// Neoffice — added file (no upstream equivalent). The way the cash is counted at the closing: a total, or the notes and coins (asked on
//// 2026-12-23). One choice for every drawer of the window; the device opens on the one used last. A till may impose one (`cash_count_way`
//// of its settings, told by the server with the figures of the closing).
import { computed, ref } from "vue";
import { holdsCash } from "@/utils/cashDrawers";
import { holdsCoins, piecesOf } from "@/utils/cashPieces";

const KEPT_AS = "pos_next_closing_count";
const WAYS = ["total", "pieces"];

function kept() {
	try {
		const way = localStorage.getItem(KEPT_AS);
		return WAYS.includes(way) ? way : "total";
	} catch {
		// A browser that refuses its storage counts as a total
		return "total";
	}
}

const chosen = ref(kept());

/**
 * @param {() => object|null} figures what the server gave of the closing: `cash_count_way`, `cash_mode_of_payment`, `company_currency`,
 *   `change_in_currency` (the drawers in another currency the till gives change from)
 * @param {() => object[]} payments the lines this window counts
 */
export function useCountWay(figures, payments) {
	const imposed = computed(() => figures()?.cash_count_way || "");
	const way = computed(() => imposed.value || chosen.value);

	function piecesIn(payment) {
		const home = figures()?.company_currency || "";
		const isCash = payment.mode_of_payment === figures()?.cash_mode_of_payment;
		if (!holdsCash(payment, isCash)) return null;
		return piecesOf(
			payment.currency,
			home,
			holdsCoins(payment, figures()?.change_in_currency)
		);
	}
	// Offered where a drawer has pieces the till knows; a till whose money it does not know is counted as a total
	const hasPieces = computed(() => payments().some((payment) => piecesIn(payment)));
	const kindsOf = (payment) => (way.value === "pieces" ? piecesIn(payment) : null);

	function choose(asked) {
		chosen.value = asked;
		try {
			localStorage.setItem(KEPT_AS, asked);
		} catch {
			// Kept until the page is left only
		}
	}
	return { way, imposed, hasPieces, kindsOf, choose };
}
