//// Neoffice — added file (no upstream equivalent). A request that ended without an answer of the server, told from one the server refused (24.12.2026): the first may be done with what the
//// device keeps, or tried again; the second has to be told to the waiter.
import { classifyCheckoutError, isSyncInProgress } from "@/utils/checkoutErrors"
import { isClosedSessionError } from "@/utils/closedSession"
import { isNobodys } from "@/utils/nobodyBehind"

const LOST = /failed to fetch|load failed|networkerror|network request failed/i

/** Whether nobody answered: the network was cut, a proxy found nobody behind it, or the site is closed for an update. */
export function isNoAnswer(error) {
	if (!error) return false
	return isNobodys(error.status, error.exc_type) || (!error.exc_type && LOST.test(error.message || ""))
}

/** Said of the person or of the page, not of what was sent: a login that expired is signed in again, a colleague hands the till back, and it leaves then. */
const OF_THE_PERSON = new Set(["AuthenticationError", "CSRFTokenError", "PermissionError", "SessionExpired"])
const TRIED_AGAIN = new Set(["deadlock", "snapshot_conflict", "lock_wait_timeout", "server_unavailable"])

/** Whether the server said no to this very order, or sale. Everything else is tried again: an error that names no exception may come after it was written, and one still being written is not refused. */
export function isRefusal(error) {
	if (!error.exc_type || isNoAnswer(error) || isSyncInProgress(error) || isClosedSessionError(error) || OF_THE_PERSON.has(error.exc_type)) return false
	return !TRIED_AGAIN.has(classifyCheckoutError({ exc_type: error.exc_type, message: error.message, httpStatus: error.status }).kind)
}

/** What the server said, in plain text: frappe-ui puts it in `messages` and leaves the name of the method in `message`. */
export const reasonOf = (error) => String(error.messages?.[0] || error.message || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").replace(/ ([.,])/g, "$1").trim()

/** Why nobody was signed in: the site did not answer, or its own words. Frappe says them in English whatever the person speaks, and the till has them in his language. */
export const whyNotSignedIn = (error) => (isNoAnswer(error) ? __("No connection. Please try again.") : __(reasonOf(error)))
