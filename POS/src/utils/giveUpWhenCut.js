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

/** @param {RequestInit} [init] */
export const isGivenUpWhenCut = (init) => marked.has(init?.headers);
