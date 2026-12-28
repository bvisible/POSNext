//// Neoffice — added file (no upstream equivalent). Whether something is under way on the till: an order, a payment, tickets on the kitchen's screen. Each screen says it for itself, so that what can
//// wait does wait (the offer to install the till, composables/useInstallOffer.js, 28.12.2026).
import { computed, onScopeDispose, reactive, watchEffect } from "vue"

const screens = reactive(new Map())

/** Whether a screen of the till says that something is under way on it. */
export const atWork = computed(() => [...screens.values()].some(Boolean))

/**
 * A screen says, for as long as it is shown, whether something is under way on it.
 *
 * @param {() => unknown} isBusy
 */
export function useWork(isBusy) {
	const screen = Symbol("screen")
	watchEffect(() => screens.set(screen, Boolean(isBusy())), { flush: "sync" })
	onScopeDispose(() => screens.delete(screen))
}

// Half of the till's windows say no role: they are known by what they cover, the whole screen (Tailwind's `fixed inset-0`)
const WINDOWS = '[role="dialog"], .modal.show, .fixed.inset-0'

/**
 * Whether a window is open over the page.
 *
 * @param {{ but?: string }} [options] - `but`: the selector of the one that does not count
 */
export function aWindowIsOpen({ but } = {}) {
	return [...document.querySelectorAll(WINDOWS)].some((window) => !(but && window.closest(but)) && window.checkVisibility?.() !== false)
}
