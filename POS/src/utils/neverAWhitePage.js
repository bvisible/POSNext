//// Neoffice — added file (no upstream equivalent). Never a white page (24.12.2026). A page that fails while it is drawn leaves nothing on the screen, and the person in front of it no word and no way
//// out: a restaurant called for « un écran blanc » in the middle of its service. The till says it in one sentence, and opens the page again at a press: what waits on the device is kept.

/** When the screen is looked at after a failure: at once, and again for a page that empties a little later. */
const LOOKS = [400, 2500, 8000]

/** Whether the till shows nothing at all: the places of its pages are there, and nothing is in them. */
const isWhite = (root) => !root.textContent.trim() && !root.querySelector("button, input, img, svg, canvas, video")

/** Without Vue, which has just failed: the plain words of the waiting page (index.html), and a button. */
function sayIt(root, reload) {
	if (document.querySelector("[data-test=white-page]")) return
	const panel = document.createElement("div")
	panel.className = "fixed inset-0 z-[500] flex items-center justify-center bg-gray-50 px-6 text-center"
	panel.dataset.test = "white-page"
	panel.setAttribute("role", "alert")
	const box = panel.appendChild(document.createElement("div"))
	const words = box.appendChild(document.createElement("p"))
	words.className = "text-[17px] font-semibold text-gray-900"
	words.textContent = __("This page could not be shown.")
	const button = box.appendChild(document.createElement("button"))
	button.type = "button"
	button.className = "mt-4 min-h-target rounded-lg bg-gray-900 px-6 text-[15px] font-semibold text-white dark:bg-gray-100 dark:text-gray-900"
	button.textContent = __("Reload")
	button.addEventListener("click", reload)
	document.body.appendChild(panel)
	const back = new MutationObserver(() => {
		if (isWhite(root)) return
		back.disconnect()
		panel.remove()
	})
	back.observe(root, { childList: true, subtree: true, characterData: true })
}

export function lookForAWhitePage(root, reload = () => window.location.reload()) {
	for (const wait of LOOKS) setTimeout(() => isWhite(root) && sayIt(root, reload), wait)
}

export function neverAWhitePage(app, root, reload) {
	app.config.errorHandler = (error) => {
		console.error(error)
		lookForAWhitePage(root, reload)
	}
}
