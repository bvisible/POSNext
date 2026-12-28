//// Neoffice — added file (no upstream equivalent). WHEN the till offers to be installed (asked on 28.12.2026: « bien visible », « au bon moment », « jamais pendant une commande ou un encaissement »).
////
//// - in the first moments of a page, while nobody has touched it yet; missed, after twenty seconds without a touch;
//// - never while something is under way (utils/atWork.js: a table, a cart, tickets in the kitchen) nor over a window, and it gives way by itself to work that arrives: that is no « later »;
//// - on the screens of the staff only, in a window of their own: not on the restaurant's management, not on the pages the customers open, not in a screen the till opened itself;
//// - twice for one page at most, so that a screen nobody touches is not asked all day; « Later » holds seven days.
////
//// Nothing runs while nothing is owed, and nothing repeats: one timer, set again by a touch.
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue"
import { useRoute } from "vue-router"
import { usePWAInstall } from "@/composables/usePWAInstall"
import { aWindowIsOpen, atWork } from "@/utils/atWork"
import { ASKS, GESTURES } from "@/utils/installWay"

/** The routes the till is offered on. */
const SCREENS = new Set(["Login", "POSSale", "KDS", "Runner"])
const FIRST_LOOK_MS = 800
const STILL_MS = 20_000
const TIMES = 2
const TOUCHES = ["pointerdown", "keydown", "wheel"]
/** The offer's own window (components/common/InstallOffer.vue). */
export const OFFER = '[data-test="install-offer"]'

const askedByHand = ref(false)

/** « Install the app » of the user's menu, where the browser has no window of its own to open. */
export function openInstallOffer() {
	askedByHand.value = true
}

export function useInstallOffer() {
	const route = useRoute()
	const { way, asAnApp, snooze, isSnoozed } = usePWAInstall()

	const shownByItself = ref(false)
	const shown = computed(() => askedByHand.value || shownByItself.value)
	const times = ref(0)
	// A tab the till opened, or a frame in it: the till itself is what is offered
	const ofItsOwn = !window.opener && window.self === window.top
	const owed = computed(() => ofItsOwn && times.value < TIMES && SCREENS.has(route.name) && (way.value === ASKS || way.value === GESTURES))

	let touched = false
	let timer = null
	let observer = null

	function look() {
		if (isSnoozed() || atWork.value || aWindowIsOpen({ but: OFFER })) return
		times.value += 1
		shownByItself.value = true
	}

	function arm() {
		clearTimeout(timer)
		timer = owed.value && !shown.value ? setTimeout(look, touched ? STILL_MS : FIRST_LOOK_MS) : null
	}

	/** Work has arrived: the offer comes back later by itself. */
	function giveWay() {
		shownByItself.value = false
	}

	function close() {
		askedByHand.value = shownByItself.value = false
	}

	/** Seven days, and then as for the first time. */
	function later() {
		snooze()
		times.value = 0
		close()
	}

	function onTouch(event) {
		touched = true
		if (!shown.value) return arm()
		if (event.type !== "keydown") return
		if (event.key === "Escape") return later()
		// Somebody types, or a barcode scanner does: what is typed goes to the page (the keyboard of an Android tablet names no key)
		if ((event.key?.length === 1 || ["Enter", "Unidentified"].includes(event.key)) && !event.target?.closest?.(OFFER)) giveWay()
	}

	watch(owed, arm, { immediate: true })
	watch(atWork, (busy) => (busy ? giveWay() : arm()), { flush: "sync" })
	watch(asAnApp, (now) => now && close())
	watch(() => route.name, giveWay)
	// Looked at only while the offer is on the screen: a window the till opens takes the place
	watch(shownByItself, (now) => {
		observer?.disconnect()
		observer = null
		if (!now) return arm()
		observer = new MutationObserver(() => aWindowIsOpen({ but: OFFER }) && giveWay())
		observer.observe(document.body, { childList: true, subtree: true })
	})

	onMounted(() => {
		for (const touch of TOUCHES) window.addEventListener(touch, onTouch, { capture: true, passive: true })
	})
	onBeforeUnmount(() => {
		for (const touch of TOUCHES) window.removeEventListener(touch, onTouch, { capture: true })
		clearTimeout(timer)
		observer?.disconnect()
	})

	return { shown, way, close, later }
}
