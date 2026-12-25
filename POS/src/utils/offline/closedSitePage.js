//// Neoffice — added file (no upstream equivalent). A till opened again while its site is closed for an update, or starts again (25.12.2026).
////
//// The site answers the page too then (503), or the proxy in front of it (502): the service worker took that for the till's page, and a till that sells without the network was a notice on a
//// screen. The page the device keeps is opened instead. Theirs is shown where the device keeps none: it says what happens, and goes away by itself.
////
//// Read by vite.config.js: nothing is imported here, and each function stands alone (Workbox writes its text in the service worker).
export const closedSitePage = {
	fetchDidSucceed: async ({ response, state }) => {
		if (![502, 503, 504].includes(response.status)) return response
		state.theirs = response
		throw new TypeError("Nobody behind")
	},
	handlerDidError: async ({ state }) => state.theirs,
}
