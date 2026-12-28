//// Neoffice — added file (no upstream equivalent). A code shown at the till, as a device reads it: the camera of a tablet or of a phone opens its address (pages/PairDevice.vue), or the installed app
//// scans it itself (components/common/CodeScanner.vue, asked on 28.12.2026). The code carries a token, spent once: a tablet of the kitchen gets its screen, a waiter is signed in as himself
//// (pos_next.api.restaurant_devices). No store and no request beside the one: the page a visitor opens uses this too.
import { forgetTheSignOut, sendTheSignOut } from "@/utils/signOutOwed"
import { asWritten } from "@/utils/siteMessage"
import { PAIR_PAGE, forgetScreen, openPage, rememberScreen } from "@/utils/tabletSession"

const REDEEM = "/api/method/pos_next.api.restaurant_devices.redeem_pairing_code"
const CSRF_PLACEHOLDER = "{{ csrf_token }}"
// The shape of a token (pos_next.restaurant.devices): 256 random bits, safe in an address
const TOKEN = /^[\w-]{32,128}$/
// Where the site may send the browser: a page of the till, never another address
const PAGE_OF_THE_TILL = /^\/pos(?:[/?]|$)/

/**
 * The token of a till's code, or null for anything else a camera reads. Its address may give the site another name than the one this device uses:
 * only the token is taken, and it is handed to the site of this page.
 */
export function tokenIn(text) {
	try {
		const { protocol, pathname, hash } = new URL(String(text ?? "").trim())
		const token = hash.slice(1)
		return /^https?:$/.test(protocol) && pathname.replace(/\/$/, "") === PAIR_PAGE && TOKEN.test(token) ? token : null
	} catch {
		return null
	}
}

/** The message the site gave with its refusal, in its language. */
function siteMessage(body) {
	try {
		return JSON.parse(body._server_messages)
			.map((entry) => asWritten(JSON.parse(entry).message))
			.filter(Boolean)
			.join(" ")
	} catch {
		return ""
	}
}

/**
 * Hands a token over, once.
 *
 * @returns {Promise<{ state: "opened", redirect: string, screen?: string, station_name?: string, user?: string, full_name?: string } | { state: "refused"|"busy"|"failed", message: string }>}
 *   opened: the browser is signed in now, and `redirect` is its page; refused: the token opens nothing; busy: too many attempts; failed: the site did not answer, or refused for a reason of its own
 */
export async function handOver(token) {
	// Whoever signed out here in a cut: his session ends before another one opens (both write the same cookies)
	await sendTheSignOut()
	const headers = { Accept: "application/json", "Content-Type": "application/json" }
	if (typeof window.csrf_token === "string" && window.csrf_token && window.csrf_token !== CSRF_PLACEHOLDER) {
		headers["X-Frappe-CSRF-Token"] = window.csrf_token
	}
	try {
		const response = await fetch(REDEEM, {
			method: "POST",
			credentials: "same-origin",
			headers,
			body: JSON.stringify({ token }),
		})
		const body = await response.json().catch(() => ({}))
		const opened = body?.message
		if (response.ok && PAGE_OF_THE_TILL.test(opened?.redirect || "")) {
			// Kept, so that the app installed on this tablet finds its screen again when it starts at the till's address with no network
			// (task 48); a device signed in by a person is no tablet of the kitchen any more
			if (opened.user) forgetScreen()
			else rememberScreen(opened.redirect)
			return { state: "opened", ...opened }
		}
		if (response.status === 429) return { state: "busy", message: "" }
		return { state: body?.exc_type === "PairingCodeError" ? "refused" : "failed", message: siteMessage(body) }
	} catch {
		return { state: "failed", message: "" }
	}
}

/** A person opened this device: it forgets who used the till before, as the sign-in page does. A device that cannot is opened all the same. */
export async function forgetWhoWasHere() {
	forgetTheSignOut()
	try {
		const { cleanupUserSession } = await import("@/utils/sessionCleanup")
		await cleanupUserSession()
	} catch (error) {
		console.error("The till could not be cleaned for the next person:", error)
	}
}

/** Opens the page a code gave, loaded anew: the app starts again with the session the browser now holds. */
export async function openWhatItOpens({ redirect, user }) {
	if (user) await forgetWhoWasHere()
	openPage(redirect)
}
