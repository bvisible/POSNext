//// Neoffice — added file (no upstream equivalent). A guest's page that could not open because nobody answered opens by itself once the site is back (25.12.2026): « Try again » pressed as
//// the site came back was answered by the last look at it, a few seconds old, and asked nothing.
import { onUnmounted } from "vue"
import { offlineState } from "@/utils/offline/offlineState"

/**
 * @param {() => unknown} waits - whether the page still waits for the site
 * @param {() => unknown} open
 */
export function useOpensWhenTheSiteIsBack(waits, open) {
	onUnmounted(offlineState.subscribe(({ isOffline }) => isOffline || !waits() || open()))
}
