//// Neoffice — added file (no upstream equivalent). Signing out while nobody answers (25.12.2026, seen on screen). The page closed and forgot the person, but his session went on at the site and his
//// cookies in the browser: whoever opened the till next was signed in as him, with no password.
////
//// What the site never heard is kept on the device under his name: from then on nobody is signed in for the till (data/session.js, sessionUser), and the site is told before anything else once it
//// answers: at the start of a page (main.js), on the sign-in page as soon as the network is back, and before somebody signs in there.
import { call } from "@/utils/apiWrapper"
import { signedInUser } from "@/utils/tabletSession"

const OWED = "pos_sign_out_owed"

/** Who signed out here without the site hearing of it, or null. */
export function whoSignedOutHere() {
	try {
		return localStorage.getItem(OWED)
	} catch {
		return null // a browser that keeps nothing
	}
}

/** Nobody answered his sign-out. A browser the site already takes for a visitor's owes nothing. */
export function oweTheSignOut() {
	const user = signedInUser()
	try {
		if (user) localStorage.setItem(OWED, user)
	} catch {
		// Nothing to keep it in: the page still closes
	}
}

/** The site knows, or he signed in again. */
export function forgetTheSignOut() {
	if (whoSignedOutHere()) localStorage.removeItem(OWED)
}

let onItsWay = null

/** Tells the site. To be waited for before somebody signs in: the answers to the two write the same cookies. */
export function sendTheSignOut() {
	onItsWay ||= signHimOut().finally(() => {
		onItsWay = null
	})
	return onItsWay
}

async function signHimOut() {
	const owed = whoSignedOutHere()
	if (!owed) return
	// A colleague signed in meanwhile, from the desk: his session is not the one to end
	if (signedInUser() === owed) {
		await call("logout", {}, { giveUpWhenCut: true }).catch(() => {})
		// Still his: nobody answered again
		if (signedInUser() === owed) return
	}
	forgetTheSignOut()
}
