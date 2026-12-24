//// Neoffice — added file (no upstream equivalent). The last tickets a service screen read (the kitchen's, the runner's), kept on its device (24.12.2026). A tablet switched off and on while the
//// network was cut opened on nothing: the dishes being cooked were gone from it, and its band could only say that nothing had been read.
////
//// They are kept after each reading that answered, by person and by what the screen shows, and given back to a screen that has read nothing since it was opened, with the time they were read at,
//// which the band says. Those of another service are of no use to a cook: they are not given back. The stations and the rooms of the screen come back by utils/keptAnswers.js.
import { answersShelf } from "@/utils/offline/serviceStore"
import { signedInUser } from "@/utils/tabletSession"

export const OF_ANOTHER_SERVICE_MS = 6 * 60 * 60 * 1000

/** @param {string} page - Which screen asks ("kitchen", "runner"): one tablet may open both, and they do not show the same */
export function useLastTickets(page) {
	const keyOf = (screen) => [signedInUser(), "last tickets", page, ...screen].join("\n")
	return {
		/** `screen`: what tells this screen from the others of the person; `read`: what it shows. */
		async keep(screen, read) {
			try {
				await answersShelf.write(keyOf(screen), { words: JSON.stringify(read), at: Date.now() })
			} catch {
				// A device that has no room keeps none
			}
		},
		async last(screen) {
			try {
				const kept = await answersShelf.read(keyOf(screen))
				return kept && Date.now() - kept.at < OF_ANOTHER_SERVICE_MS ? { ...JSON.parse(kept.words), at: kept.at } : null
			} catch {
				return null
			}
		},
	}
}
