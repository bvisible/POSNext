//// Neoffice — added file (no upstream equivalent). A request that ended without an answer of the server, told from one the server refused (24.12.2026): the first may be done with what the
//// device keeps, or tried again; the second has to be told to the waiter.
const LOST = /failed to fetch|load failed|networkerror|network request failed/i

/** Whether nobody answered: the network was cut, or a proxy found nobody behind it. */
export function isNoAnswer(error) {
	if (!error || error.exc_type) return false
	return LOST.test(error.message || "") || [502, 503, 504].includes(error.status)
}

/** What the server said, in plain text: frappe-ui puts it in `messages` and leaves the name of the method in `message`. */
export const reasonOf = (error) => String(error.messages?.[0] || error.message || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").replace(/ ([.,])/g, "$1").trim()
