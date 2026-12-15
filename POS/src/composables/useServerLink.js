//// Neoffice — added file (no upstream equivalent). Whether a service screen (the kitchen's, the runner's) still hears the server (NeoResto lot 1, Daniel, 15.12.2026: « si la tablette
//// est hors réseau, un bandeau rouge au sommet : connexion impossible au serveur »).
////
//// A screen shows what it last read. While its connection is down it keeps showing that picture, the old tickets stay and their timers keep running, and the only word of it
//// was a toast of four seconds at each failed reading: a cook looking away missed it, and took the old picture for the room. The screen now keeps ONE fact, the time of its
//// last good reading, and says it is out of touch while: its last reading failed, or the browser says it is offline, or no reading has succeeded for a long while (a request
//// that hangs neither fails nor answers). The next good reading ends it.
import { computed, onMounted, onUnmounted, ref } from "vue"
import { useTheNetwork } from "@/composables/useTheNetwork"

/** Three timed readings of a screen (15 s each): longer than that without a good one, the screen is out of touch even when no reading has failed yet. */
export const READING_IS_LATE_MS = 45000

/**
 * @param {{ lateAfterMs?: number, clock?: () => number, isHidden?: () => boolean }} [options] - `clock` and `isHidden` are for the tests
 * @returns {{ lost: import("vue").ComputedRef<boolean>, lastReadAt: import("vue").Ref<number|null>, read: () => void, fail: () => void }}
 *   `read()`: a reading answered; `fail()`: a reading did not
 */
export function useServerLink({
	lateAfterMs = READING_IS_LATE_MS,
	clock = () => Date.now(),
	isHidden = () => document.hidden,
} = {}) {
	const lastReadAt = ref(null)
	const failed = ref(false)
	const now = ref(clock())
	const offline = useTheNetwork()
	let tick = null

	onMounted(() => {
		// The age of the last reading is judged against a clock that moves: nothing else would wake the page when a request hangs
		tick = setInterval(() => {
			now.value = clock()
		}, 1000)
	})
	onUnmounted(() => clearInterval(tick))

	function read() {
		now.value = clock()
		lastReadAt.value = now.value
		failed.value = false
	}

	function fail() {
		failed.value = true
	}

	// A page that nobody looks at reads slowly (the browser sleeps its timers): its age says nothing until it is looked at again
	// The age is read BEFORE the page is asked whether it is looked at: a computed only follows what it has read, and `document.hidden` is no reactive source, so a
	// test that came first would end the evaluation before the clock was read and the band would never notice the time passing
	const late = computed(() => {
		const age = lastReadAt.value === null ? 0 : now.value - lastReadAt.value
		return lastReadAt.value !== null && age > lateAfterMs && !isHidden()
	})
	const lost = computed(() => failed.value || offline.value || late.value)

	return { lost, lastReadAt, read, fail }
}
