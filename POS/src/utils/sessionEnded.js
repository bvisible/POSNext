//// Neoffice — added file (no upstream equivalent). The session of the person who uses the till ended meanwhile (asked on 24.12.2026): his account was signed in at one more device than it may be, or
//// his password was changed. The site then answers him as a visitor, and every press failed with « Not permitted » without a word of what to do.
////
//// The cookies decide, not the error (utils/tabletSession.js, leaveWhenSignedOut); they are looked at when the site refuses, and until he has signed in again (components/common/SignInAgain.vue).
//// What waits on the device goes on waiting meanwhile: the site has not refused it (utils/offline/sync.js, composables/useOrdersToSend.js).
import { ref } from "vue"
import { isSignedOut } from "./tabletSession"

/** Whether the site's last refusal left the browser signed out. Says nothing of a page that nobody had signed in to. */
export const sessionEnded = ref(false)

/**
 * Looks at the answers a page receives.
 *
 * @param {{ target?: Window }} [options] - for the tests
 * @returns {() => void} puts the page's own `fetch` back
 */
export function heedTheEndOfTheSession({ target = window } = {}) {
	const own = target.fetch
	const ask = own.bind(target)
	target.fetch = async (...request) => {
		const answer = await ask(...request)
		if (sessionEnded.value || answer.status === 401 || answer.status === 403) sessionEnded.value = isSignedOut()
		return answer
	}
	return () => {
		target.fetch = own
	}
}
