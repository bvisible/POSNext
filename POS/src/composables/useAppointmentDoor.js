//// Neoffice — added file (no upstream equivalent). The door of an appointment (NeoSalon, voie 4, 19.11.2026): `/pos?appointment=<booking>&date=<YYYY-MM-DD>` opens the till on
//// the agenda of that day with the sheet of that appointment open, so that a link from a message or from the desk of the bookings lands where the cashier works. The till is
//// never a different place from the one a cashier opens by hand: the door waits for the shift to be open and the agenda to answer, then does what she would do (open the
//// agenda, go to the day, press the appointment). A link to something that is not there says so; it never opens another appointment.
//// Neoffice — the agenda is on screen from the moment it is being read: it says itself that it loads, or that it could not be read, with its button to try again. Before, a slow or a
//// failed reading left the cashier in front of the items without a word (seen on a slow server, 23.12.2026).
//// Neoffice — the desk's agenda and the form of a booking call it (23.12.2026) with `from=desk`: once the appointment is paid the till goes back there (useBackToTheAgenda).
import { watch } from "vue"
import { useToast } from "@/composables/useToast"
import { stepsOfTheAppointment } from "@/utils/appointments"

// A booking is named as the site names it (letters, digits, dots, dashes, underscores); a day is a day
const BOOKING = /^[A-Za-z0-9][A-Za-z0-9._-]{0,139}$/
const DAY = /^\d{4}-\d{2}-\d{2}$/

/**
 * What the address asks for, or null: `{ booking, date, fromTheDesk }` (`date` is "" for today).
 * @param {string} search - the query part of the address
 */
export function readTheDoor(search) {
	const params = new URLSearchParams(search || "")
	const booking = (params.get("appointment") || "").trim()
	if (!BOOKING.test(booking)) return null
	const date = (params.get("date") || "").trim()
	return { booking, date: DAY.test(date) ? date : "", fromTheDesk: params.get("from") === "desk" }
}

/**
 * The row of the agenda a booking is in: its own, or the appointment it is a step of (the desk names the step it was pressed on, and the agenda holds a chain under its first).
 */
export function rowOfTheBooking(appointments, booking) {
	const own = (appointments || []).find((each) => each.booking === booking || each.key === booking)
	return own || (appointments || []).find((each) => stepsOfTheAppointment(each).some((step) => step?.booking === booking)) || null
}

/** The address without what the door asked, so that a reload does not open it again. */
export function addressWithoutTheDoor(search) {
	const params = new URLSearchParams(search || "")
	params.delete("appointment")
	params.delete("date")
	params.delete("from")
	const rest = params.toString()
	return rest ? `?${rest}` : ""
}

/**
 * Open the appointment the address names, once, when the agenda is there to open it on.
 *
 * @param {object} options
 * @param {object} options.store - the appointments store
 * @param {import("vue").Ref<boolean>} options.offered - the till offers the agenda (its tick is on and the site's booking answers)
 * @param {import("vue").Ref<boolean>} options.show - the middle column shows the agenda
 * @param {import("vue").Ref<boolean>} [options.refused] - the open till takes no appointment: the door can never open, and says so
 * @param {(row: object) => void} [options.fromTheDesk] - told the appointment opened, when the desk asked for it
 * @param {string} [options.search] - the query part of the address (the browser's, when not given)
 * @returns {() => void} stop watching
 */
export function useAppointmentDoor({ store, offered, show, refused = null, fromTheDesk = null, search = globalThis.location?.search }) {
	const door = readTheDoor(search)
	if (!door) return () => {}
	const { showWarning } = useToast()
	let used = false
	let shown = false

	const forget = () => {
		try {
			const clean = addressWithoutTheDoor(globalThis.location?.search)
			globalThis.history?.replaceState(globalThis.history.state, "", `${globalThis.location.pathname}${clean}${globalThis.location.hash || ""}`)
		} catch {
			// An address that cannot be rewritten is left as it is
		}
	}

	// The watcher may run once before it is handed back (`immediate`): it is stopped then, after the call
	let stop = null
	stop = watch(
		() => [store.loaded, store.available, offered.value, Boolean(refused?.value), Boolean(store.loading || store.failed)],
		async ([loaded, available, isOffered, isRefused, isRead]) => {
			if (used) return
			// Somebody with two tills opened the one that takes no appointment: said, instead of a till that opens on its items without a word
			if (isRefused) {
				used = true
				showWarning(__("This till does not take appointments: open the one that does to collect it."))
				forget()
				stop?.()
				return
			}
			// Once: a cashier who leaves it for the items meanwhile is not brought back at each reading
			if (isOffered && !loaded && isRead && !shown) {
				shown = true
				show.value = true
			}
			if (!loaded || !available || !isOffered) return
			used = true
			show.value = true
			if (door.date && door.date !== store.date) await store.setDay(door.date)
			const row = rowOfTheBooking(store.appointments, door.booking)
			if (row) {
				store.select(row.key)
				if (door.fromTheDesk) fromTheDesk?.(row)
			} else showWarning(__("The appointment {0} is not on the agenda of {1}.", [door.booking, store.date]))
			forget()
			stop?.()
		},
		{ immediate: true },
	)
	if (used) stop()
	return stop
}
