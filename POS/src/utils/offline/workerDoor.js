//// Neoffice — added file (no upstream equivalent). Where the page asks for the script of the offline worker (24.12.2026).
////
//// A browser hands a worker's script to the service worker only when the script's ADDRESS is in the reach of the service worker, whoever asks for it. The till's service worker holds /pos and the built file
//// is under /assets/pos_next/pos/: the device kept the file and never gave it back. The browser's own copy lasts an hour; after that, a till opened again without a network had no offline worker. Its opening
//// waited for it without an end, and no sale could have been kept. The page asks for an address in the reach of the service worker instead, which answers with the file the device holds.
////
//// Read by vite.config.js as well: nothing is imported here, and each function of the route stands alone (Workbox writes its text in the service worker).

/** The address the service worker answers for. It names the built file, whose name changes with every build. */
export const WORKER_DOOR = "/pos-offline-worker.js"

/**
 * Where to ask for the worker's script, at this attempt to start it.
 *
 * The first attempt goes through the service worker, when one holds the page; the next one asks for the file itself (a service worker of an earlier build does not know the door), and so on in turn.
 *
 * @param {string} file - The address of the built file
 * @param {{ attempt?: number, held?: Object|null }} [options] - `attempt`: 1 for the first; `held`: the service worker that holds the page
 * @returns {{ url: string, fromTheDevice: boolean }}
 */
export function workerAddress(file, { attempt = 1, held = globalThis.navigator?.serviceWorker?.controller } = {}) {
	const fromTheDevice = Boolean(held) && attempt % 2 === 1
	return { url: fromTheDevice ? `${WORKER_DOOR}?file=${encodeURIComponent(file)}` : file, fromTheDevice }
}

/** The service worker's side: the file the device holds (under whatever revision it was kept), else the network's; a file that is not one of the till's is nothing. */
export const workerDoorRoute = {
	urlPattern: ({ url, sameOrigin }) => Boolean(sameOrigin) && url.pathname === "/pos-offline-worker.js",
	handler: async ({ url }) => {
		const file = new URL(url.searchParams.get("file") || "/", url.origin)
		if (file.origin !== url.origin || !file.pathname.startsWith("/assets/pos_next/pos/")) return new Response("", { status: 404 })
		return (await caches.match(file.pathname, { ignoreSearch: true })) || fetch(file.pathname)
	},
}
