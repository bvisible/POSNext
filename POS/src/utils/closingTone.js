//// Neoffice — added file (no upstream equivalent). The colour of the closing (20.12.2026), said once for the main button and the net
//// variance of the closing drawer's card: grey until everything is counted, then green when the count balances and red when it does not.
//// A till that counts blind never shows the variance, so its button stays ink once counted: its colour must not tell what the figures hide.

// A float residue is not a variance: under half a cent it is a balance
const BALANCE = 0.005;

/**
 * @param {{ready: boolean, difference: number, blind?: boolean}} state
 * @returns {"idle"|"ink"|"balanced"|"gap"}
 */
export function closingTone({ ready, difference, blind = false }) {
	if (!ready) return "idle";
	if (blind) return "ink";
	return Math.abs(difference) < BALANCE ? "balanced" : "gap";
}

/** @returns {"balanced"|"over"|"short"} */
export function varianceTone(difference) {
	if (Math.abs(difference) < BALANCE) return "balanced";
	return difference > 0 ? "over" : "short";
}

/**
 * The sentence under the main button, which says why it is grey, green, red or black, so that nobody has to guess (20.12.2026).
 * A till that counts blind (tone "ink") is told why there is no colour, and never the variance.
 * @param {{tone: "idle"|"ink"|"balanced"|"gap", missing?: number, difference?: number, format: (n: number) => string}} state
 * @returns {{text: string, tone: "muted"|"ok"|"bad"}}
 */
export function closingHint({ tone, missing = 0, difference = 0, format }) {
	if (tone === "balanced") return { text: __("✓ Everything is counted and right"), tone: "ok" };
	if (tone === "gap") {
		return {
			text: __("Net variance {0}: count again, or close with the variance", [format(difference)]),
			tone: "bad",
		};
	}
	if (tone === "ink") {
		return {
			text: __("The expected amounts are hidden: the variance shows after the closing"),
			tone: "muted",
		};
	}
	return {
		text: missing === 1 ? __("1 amount left to enter") : __("{0} amounts left to enter", [missing]),
		tone: "muted",
	};
}
