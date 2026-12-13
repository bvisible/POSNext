//// Neoffice — added file (no upstream equivalent). The beepers of an order (NeoResto, beepers layer 1): which number was handed to the guest, and which numbers the window offers. The rule is PURE (numbers in,
//// choices out): the cart, the dialog and the headers all go through it, so that none of them can read a beeper differently.

/** The most beepers a restaurant can own: the server refuses anything else. */
export const BEEPER_MAX = 99;
/** How many beepers a restaurant that never chose owns. */
export const BEEPER_DEFAULT_COUNT = 20;

// What a restaurant chose for its beepers (the words the server stores, `Restaurant.beeper_mode`): none, only from the header's button, or asked by itself at each opening
export const BEEPER_MODE_NONE = "No beepers";
export const BEEPER_MODE_BUTTON = "On a button";
export const BEEPER_MODE_ON_OPEN = "When a table is opened";

/** The states of a beeper in the window: in nobody's hand, the one of this order, with another order. */
export const BEEPER_FREE = "free";
export const BEEPER_MINE = "mine";
export const BEEPER_TAKEN = "taken";

/**
 * The beeper number as the server takes it: a whole number from 1 to 99, else nothing at all.
 *
 * @param {unknown} value - A number, a numeric string, or whatever a field holds
 * @returns {number|null} null for no number (unset, empty, 0, a fraction, out of bounds, not a number)
 */
export function normalizeBeeper(value) {
	if (value === null || value === undefined || value === "") return null;
	if (typeof value !== "number" && typeof value !== "string") return null;
	const number = typeof value === "number" ? value : Number(value.trim());
	if (!Number.isInteger(number)) return null;
	return number >= 1 && number <= BEEPER_MAX ? number : null;
}

/**
 * How many beepers a restaurant owns, as its settings say it: the setting when it is a number from 1 to 99, else the default of 20.
 *
 * @param {unknown} value - The `beeper_count` setting
 * @returns {number}
 */
export function beeperCountOf(value) {
	const number = Number(value);
	if (!Number.isInteger(number) || number < 1) return BEEPER_DEFAULT_COUNT;
	return Math.min(number, BEEPER_MAX);
}

/**
 * What an order payload carries for the beeper: the key alone when a number is set, nothing when it is not (never an invalid value).
 *
 * @param {unknown} beeper
 * @returns {{ restaurant_beeper: number }|{}}
 */
export function beeperPayload(beeper) {
	const number = normalizeBeeper(beeper);
	return number === null ? {} : { restaurant_beeper: number };
}

/**
 * The numbers the window offers, in order, each with its state.
 *
 * @param {{ count: number, taken?: Record<string, string>|null, current?: number|null }} options
 *   - `count`: how many beepers the restaurant owns
 *   - `taken`: the server's `{ number: order }` of the beepers in a guest's hand
 *   - `current`: the number this order holds already, null when none (it is the order's own, so it stays offered)
 * @returns {Array<{ number: number, state: string }>}
 */
export function beeperChoices({ count, taken = null, current = null } = {}) {
	const own = normalizeBeeper(current);
	const held = taken || {};
	const total = beeperCountOf(count);
	const choices = [];
	for (let number = 1; number <= total; number++) {
		let state = BEEPER_FREE;
		if (number === own) state = BEEPER_MINE;
		else if (Object.prototype.hasOwnProperty.call(held, String(number))) state = BEEPER_TAKEN;
		choices.push({ number, state });
	}
	return choices;
}

/**
 * The choice a value means: a button or an opening only when it says so exactly, none for anything else (a server that does not know the setting, a word nobody knows).
 *
 * @param {*} value - What the server said of `beeper_mode`
 * @returns {string} One of the three BEEPER_MODE_* words
 */
export function beeperModeOf(value) {
	return value === BEEPER_MODE_BUTTON || value === BEEPER_MODE_ON_OPEN
		? value
		: BEEPER_MODE_NONE;
}
