//// Neoffice — added file (no upstream equivalent). Once an appointment is paid the till goes back to the agenda (23.12.2026): it stayed on the items with an empty cart, and the
//// cashier of a salon looked for the way back after each customer. An appointment opened from the desk goes back to the desk's agenda, any other to the till's own, on its day.
//// It waits until the cashier is done with the sale (the receipt window, the codes of a gift card, the e-mail): a page is never taken away under a window.
//// It stays where it is when something is left in the cart (a part of the ticket was paid), and never leaves the page without the network: it could not come back.
import { onBeforeUnmount, onMounted, ref, watch } from "vue"
import { agendaOnTheDay } from "@/utils/wayBack"

/**
 * @param {object} options
 * @param {import("vue").Ref<boolean>} options.busy - a window of the sale is still open
 * @param {import("vue").Ref<string>} options.agendaUrl - the desk's agenda, "" where the site has none
 * @param {() => boolean} options.cartIsEmpty
 * @param {() => boolean} options.offline
 * @param {(day: string) => void} options.showTheTillsAgenda - the till's own agenda, on a day ("" for the one it shows)
 * @param {(url: string) => void} [options.leave] - leave the page (the browser's own, when not given)
 */
export function useBackToTheAgenda({
	busy,
	agendaUrl,
	cartIsEmpty,
	offline,
	showTheTillsAgenda,
	leave = (url) => globalThis.location.assign(url),
}) {
	// The sale just paid was an appointment's: its windows lead back to the agenda
	const waiting = ref(null)
	// The desk's agenda takes a few seconds to open: the till says where it is going
	const leaving = ref(false)
	let askedByTheDesk = null

	/** The desk opened the till on this appointment. */
	function openedFromTheDesk(row) {
		askedByTheDesk = row?.booking || row?.key || null
	}

	/** A sale is paid: `appointment` is what the cart was collecting before it was emptied (`{ booking, starts_at }`), or null. */
	function paid(appointment) {
		if (!appointment?.booking) return
		waiting.value = {
			day: String(appointment.starts_at || "").slice(0, 10),
			toTheDesk: Boolean(askedByTheDesk) && askedByTheDesk === appointment.booking,
		}
		goBack()
	}

	function goBack() {
		if (!waiting.value || busy.value) return
		const { day, toTheDesk } = waiting.value
		waiting.value = null
		if (!cartIsEmpty()) return
		if (toTheDesk) askedByTheDesk = null
		if (toTheDesk && agendaUrl.value && !offline()) {
			leaving.value = true
			leave(agendaOnTheDay(agendaUrl.value, day))
			return
		}
		showTheTillsAgenda(day)
	}
	watch(busy, goBack)

	// The Back button of the browser can bring this very page back as it was left: it must not stay on « Back to the agenda… »
	const backAgain = (event) => {
		if (event.persisted) leaving.value = false
	}
	onMounted(() => globalThis.addEventListener("pageshow", backAgain))
	onBeforeUnmount(() => globalThis.removeEventListener("pageshow", backAgain))

	return { waiting, leaving, openedFromTheDesk, paid }
}
