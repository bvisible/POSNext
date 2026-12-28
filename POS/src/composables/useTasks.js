//// Neoffice — added file (no upstream equivalent). The tasks between colleagues at the till (neoffice_theme/tasks, 22.12.2026). The drawer is the
//// theme's own, the one of the desk and of every application: the page carries its door (POS/index.html), written by the server for an account that
//// has tasks, and for nobody else. The till has its own menus, so it only needs a way in: this says whether there is one, how many tasks wait (all of
//// them, the number of the desk's own menu since 28.12.2026), and opens the drawer. While the drawer is open the till counts it as one of its windows: no sale shortcut answers a key pressed in it.
import { useDialog } from "@/composables/useDialogState"
import { ref } from "vue"

const COUNTS = "/api/method/neoffice_theme.tasks.api.counts"
// A till stays on one page the whole day: nothing else would tell it that a colleague has just given something
const COUNT_EVERY = 5 * 60 * 1000

const offered = ref(false)
const waited = ref(0)
const { isOpen } = useDialog("tasks")
let started = false

/** How many tasks wait (`now`, what calls today, from a theme that does not count them all yet); what was known stays when the server does not answer (offline, a restart). */
async function count() {
	if (document.visibilityState !== "visible" || navigator.onLine === false)
		return
	try {
		const answer = await fetch(COUNTS, {
			credentials: "same-origin",
			headers: { Accept: "application/json" },
		})
		if (answer.ok) {
			const { waiting, now } = (await answer.json()).message ?? {}
			waited.value = Number(waiting ?? now) || 0
		}
	} catch {
		// the next count asks again
	}
}

function start() {
	if (
		started ||
		!document.querySelector('script[data-over][src*="/tasks/door.js"]')
	)
		return
	started = true
	offered.value = true
	count()
	setInterval(count, COUNT_EVERY)
	document.addEventListener("visibilitychange", count)
	window.addEventListener("online", count)
	window.addEventListener("neo:tasks-changed", count)
	window.addEventListener("neo:tasks-size", (event) => {
		isOpen.value = !["closed", "rail"].includes(event.detail?.size)
	})
}

export function useTasks() {
	start()
	return { offered, waited, openTasks: () => window.neoTasks?.open({}) }
}
