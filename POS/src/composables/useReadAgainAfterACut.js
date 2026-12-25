//// Neoffice — added file (no upstream equivalent). A till that opened, or went on, during a cut lives on the answers its device had kept (utils/keptAnswers.js, asked on 24.12.2026). Once the
//// server is back it reads all of them again: whether its session is still open, its settings, its cards, its articles, its taxes. The cart is left as it is.
import { onUnmounted } from "vue"
import { ensureCSRFToken } from "@/utils/csrf"
import { readAgainOnReturn } from "@/utils/keptAnswers"

/**
 * @param {Object} till - the stores of the page (`bootstrap`, `settings`, `shift`, `offline`, `cart`) and `leaveAClosedSession`, which gives true when the session on screen was closed elsewhere
 */
export function useReadAgainAfterACut({ bootstrap, settings, shift, offline, cart, leaveAClosedSession }) {
	async function readAgain() {
		if (!shift.profileName) return
		// A page that opened in a cut has no token yet: asked for here, else each of these readings is refused once
		await ensureCSRFToken({ silent: true })
		if (await leaveAClosedSession()) return
		//// Neoffice — the person may sign out during any of them: the till is asked for again before the next one (25.12.2026)
		await bootstrap.readAgain()
		if (!shift.profileName) return
		await settings.loadSettings(shift.profileName)
		if (!shift.profileName) return
		await offline.preloadDataForOffline(shift.currentProfile, shift.currentShift?.name)
		if (!shift.profileName) return
		await cart.loadTaxRules(shift.profileName, settings.settings)
	}
	onUnmounted(readAgainOnReturn(readAgain))
}
