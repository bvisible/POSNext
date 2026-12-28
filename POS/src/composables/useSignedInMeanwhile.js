//// Neoffice — added file (no upstream equivalent). The installed till shares its sign-in with the browser it came from: a code read by the tablet's own camera opens the session there, and the till,
//// looked at again, still asked who was there (seen on a simulated phone on 28.12.2026). A page that asks it gives way as soon as somebody is signed in on the device.
import { onMounted, onUnmounted } from "vue"
import { openPage, signedInUser } from "@/utils/tabletSession"

/** The till's usual door, by which a tablet finds its screen and a person the tables. */
export const usualDoor = () => `/pos/${window.location.search}`

/** @param {() => boolean} asks - whether the page still asks who is there: a sign-in made in it goes its own way */
export function useSignedInMeanwhile(asks) {
	const before = signedInUser()
	function look() {
		const now = signedInUser()
		if (!document.hidden && now && now !== before && asks()) openPage(usualDoor())
	}
	onMounted(() => {
		document.addEventListener("visibilitychange", look)
		window.addEventListener("focus", look)
	})
	onUnmounted(() => {
		document.removeEventListener("visibilitychange", look)
		window.removeEventListener("focus", look)
	})
}
