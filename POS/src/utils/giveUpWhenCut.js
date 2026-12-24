//// Neoffice — added file (no upstream equivalent). A writing that can be sent again without being done twice is given up in a cut, as a reading is (utils/serverSilence.js, 24.12.2026). Its sender
//// says so on the headers: they are all that frappe-ui's resources hand over to `fetch`.
const marked = new WeakSet();

/**
 * @template {object} H
 * @param {H} headers - Those of one request
 * @returns {H} The same
 */
export function givenUpWhenCut(headers) {
	marked.add(headers);
	return headers;
}

/**
 * The writings that say where a dish stands: a cook's press, a runner's (composables/useKeptPresses.js sends them again). Units marked ready are added to those that were: not that one.
 *
 * @param {string} method
 * @param {{ qty?: number }} [args]
 */
export const saysWhereADishStands = (method, args) => /\.(update_kds_status|update_item_kds_status|mark_items_delivered)$/.test(method) && args?.qty === undefined;

/** @param {RequestInit} [init] */
export const isGivenUpWhenCut = (init) => marked.has(init?.headers);
