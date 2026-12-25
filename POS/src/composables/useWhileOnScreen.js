//// Neoffice — added file (no upstream equivalent). What a page keeps running in a shared store while it is on screen: the agenda of the salon, the state of the till's printer. The app draws
//// its page again when the translations arrive after it (the key of the router-view, App.vue). Vue then sets the new page up BEFORE it calls the `onUnmounted` of the old one: the page that left
//// stopped, and emptied, what the page on screen had just started. The agenda stayed empty under its date until « Refresh », and the printer's state was read no more (25.12.2026).
//// `onBeforeUnmount` is called before the new page is set up.
import { onBeforeUnmount, watch } from "vue"

/**
 * @param {import("vue").WatchSource} source - what decides whether, and for whom, it runs
 * @param {(value: any) => void} follow - called at once, then each time `source` changes: it starts, or stops, what runs
 * @param {() => void} stop - called when the page leaves the screen
 */
export function useWhileOnScreen(source, follow, stop) {
	watch(source, follow, { immediate: true })
	onBeforeUnmount(stop)
}
