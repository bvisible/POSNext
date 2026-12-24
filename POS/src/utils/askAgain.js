// //// Neoffice — added file (no upstream equivalent). When a till that asked the server for the price of a cart asks again, after no answer or a refusal (24.12.2026). Upstream's cart gave up at the
// //// first failure and kept the price it had until somebody changed it: a server that restarts, a question lost on the way, and the sale was taken at the full price.
import { isNoAnswer } from "./noAnswer";

const FIRST_WAITS_MS = [500, 1000, 2000, 4000, 8000];
/** A till waits for a server that is away at this pace, however long it takes: the sale has no other way to its price. */
const THEN_EVERY_MS = 10000;
/** A server that answers « no » says it of this cart: it is asked for about half a minute (it may only be starting), then left alone until the cart changes. */
const REFUSALS_IN_A_ROW = 8;

/**
 * @param {Error} error - how the last question ended
 * @param {number} failures - how many ended badly in a row, this one counted
 * @returns {number | null} the wait before the next question, in milliseconds; null for none
 */
export function waitBeforeAskingAgain(error, failures) {
	if (!isNoAnswer(error) && failures >= REFUSALS_IN_A_ROW) return null;
	return FIRST_WAITS_MS[failures - 1] ?? THEN_EVERY_MS;
}
