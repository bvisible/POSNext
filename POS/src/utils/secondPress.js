//// Neoffice — added file (no upstream equivalent). A big button that changes its role under the finger (« Check the closing », then « Confirm the closing » at the same place, with the focus) takes
//// the second press of a double click for the answer: a session was closed and nobody had read the check (seen on 26.12.2026, by a double click and by Enter pressed twice).
import { STILL_FOR_MS } from "./tapOnTheNextTicket";

/** For one button: `changed()` when it shows its new role, `isTooSoon(press)` before that role is acted on. */
export function useSecondPress() {
	let last = Number.NEGATIVE_INFINITY;
	return {
		changed() {
			last = performance.now();
		},
		/** By the moment the finger came down, which a busy tablet hears of late. A press refused starts the wait again: Enter held down never answers. */
		isTooSoon(press) {
			const at = press?.timeStamp || performance.now();
			if (at - last >= STILL_FOR_MS) return false;
			last = Math.max(last, at);
			return true;
		},
	};
}
