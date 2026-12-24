//// Neoffice — added file (no upstream equivalent). The reference of a dish follows its name (asked on 23.12.2026, pos_next/restaurant/item_references.py). The till keeps its articles in the browser
//// and only ever adds to them: a renamed one would stay there under a reference the server no longer knows.
import { logger } from "@/utils/logger"
import { offlineWorker } from "@/utils/offline/workerClient"

const log = logger.create("RenamedItems")
const SEEN = "pos_items_renamed_at"

/**
 * Empty the browser's copy of the articles when references moved since this till last did; the articles are then read from the server as on a new till. Never stops the till: what fails is tried
 * again at the next opening.
 *
 * @param {string|undefined} movedAt - When a reference last moved, as the till's settings say it (`items_renamed_at`); empty where none ever did
 */
export async function forgetRenamedItems(movedAt) {
	try {
		if (!movedAt || localStorage.getItem(SEEN) === movedAt) return
		await offlineWorker.clearItemsCache()
		localStorage.setItem(SEEN, movedAt)
	} catch (error) {
		log.warn("The articles kept by the till could not be emptied", error)
	}
}
