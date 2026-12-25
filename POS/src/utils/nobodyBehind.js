//// Neoffice — added file (no upstream equivalent). An answer that nobody gave (25.12.2026). A site closed for an update answers 503 to all it is asked, and the proxy in front of a site that
//// starts again answers 502. The till took both for a refusal: an order validated at that moment was not kept on the device, and the waiter was told to press again.

/** What a proxy answers when it finds no site behind it. */
export const NOBODY_BEHIND = new Set([502, 503, 504])
/** The exception of Frappe's maintenance mode: raised before the question is looked at, so nothing of it was done. */
const CLOSED = "SessionStopped"

/** Whether an answer of this status, with this exception, is nobody's. Read-only mode and a queue that is full answer 503 too: the site is there, and says no. */
export const isNobodys = (status, exception) => NOBODY_BEHIND.has(status) && (!exception || exception === CLOSED)

/**
 * @param {Response} answer
 * @returns {Promise<{ closed: boolean }|null>} null for an answer of the site, were it an error; `closed`: the site says that it looked at nothing
 */
export async function nobodyBehind(answer) {
	if (!NOBODY_BEHIND.has(answer.status)) return null
	const said = await answer
		.clone()
		.json()
		.catch(() => null)
	return isNobodys(answer.status, said?.exc_type) ? { closed: said?.exc_type === CLOSED } : null
}
