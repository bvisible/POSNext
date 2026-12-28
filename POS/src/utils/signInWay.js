//// Neoffice — added file (no upstream equivalent). How a person signs in on this device: by the code shown at the till (components/common/CodeSignIn.vue) or by a password (asked on 28.12.2026).
import { ref } from "vue"
import { neorestoActive } from "@/utils/neoresto"

const KEPT = "pos_sign_in_way"

function kept() {
	try {
		return localStorage.getItem(KEPT) === "password" ? "password" : "code"
	} catch {
		return "code" // a browser that keeps nothing
	}
}

/** « code » or « password »: which of the two the page shows first. A press changes it for this page; what worked is kept (`keepSignInWay`). */
export const signInWay = ref(kept())

/** This way opened the till: the device shows it first from now on, so that a touch till signed in by a password every morning is not asked. */
export function keepSignInWay(way) {
	signInWay.value = way
	try {
		localStorage.setItem(KEPT, way)
	} catch {
		// Asked again the next time
	}
}

/** Whether this device may read the till's code itself: a phone or a tablet of a restaurant whose camera the page can ask for. A computer is no waiter's. */
export function canScanTheCode() {
	return neorestoActive() && Boolean(window.matchMedia?.("(pointer: coarse)")?.matches) && Boolean(navigator.mediaDevices?.getUserMedia)
}
