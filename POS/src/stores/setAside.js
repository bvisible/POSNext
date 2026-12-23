//// Neoffice — added file (no upstream equivalent). What waits in the zone « To place again » of the agenda (23.12.2026): see utils/setAside.js for what is kept and what the desk shares.
//// Nothing here writes to the site. An appointment leaves the zone when it is moved, when the cashier takes it out, or when its own day says that somebody moved or cancelled it in the meantime.
import { defineStore } from "pinia"
import { computed, ref } from "vue"
import { useAppointment } from "@/composables/useAppointment"
import { useToast } from "@/composables/useToast"
import { usePOSShiftStore } from "@/stores/posShift"
import { hourOf } from "@/utils/appointments"
import { currentUser } from "@/utils/draftOwner"
import { readSetAside, setAsideKey, writeSetAside } from "@/utils/setAside"

export const useSetAsideStore = defineStore("setAside", () => {
	const entries = ref([])
	// The appointments of the entries, as the agenda of their day gave them: { booking: row }
	const known = ref({})
	// The booking held: the next free hour pressed is its new hour
	const armed = ref(null)
	const asked = new Set()

	const read = () => {
		entries.value = readSetAside(currentUser())
		if (armed.value && !has(armed.value)) armed.value = null
	}
	const write = (list) => {
		writeSetAside(currentUser(), list)
		read()
	}
	const has = (booking) => Boolean(booking) && entries.value.some((entry) => entry.booking === booking)
	const entryOf = (booking) => entries.value.find((entry) => entry.booking === booking) || null

	/** What the zone shows: an entry whose appointment this till knows. One set aside on the desk that this till does not show (another company's) stays out of sight, and stays in the list. */
	const cards = computed(() => entries.value.filter((entry) => known.value[entry.booking]).map((entry) => ({ ...entry, row: known.value[entry.booking] })))

	function put(row, day) {
		if (!row?.booking || row.busy) return
		known.value = { ...known.value, [row.booking]: row }
		write([...readSetAside(currentUser()).filter((entry) => entry.booking !== row.booking), { booking: row.booking, day, start: hourOf(row.starts_at), till: usePOSShiftStore().profileName || null }])
	}

	function takeOut(booking) {
		write(readSetAside(currentUser()).filter((entry) => entry.booking !== booking))
	}

	/** Hold a card, or let it go when it is the one held. */
	function arm(booking) {
		armed.value = armed.value === booking ? null : booking
	}

	/**
	 * A day was read from the site: what waits from that day is known by its appointment; what is no longer at the hour it had waits no more, and that is said.
	 * An entry this till neither put nor ever saw is left alone: it may be the desk's, of a company this till does not show.
	 */
	function settle(day, appointments) {
		read()
		const seen = { ...known.value }
		const gone = []
		for (const entry of entries.value.filter((one) => one.day === day)) {
			const row = (appointments || []).find((one) => !one.busy && one.booking === entry.booking)
			if (row && hourOf(row.starts_at) === entry.start) {
				seen[entry.booking] = row
				continue
			}
			const ours = seen[entry.booking] || (entry.till && entry.till === usePOSShiftStore().profileName)
			if (!row && !ours) continue
			gone.push(entry.booking)
			useToast().showWarning(__("{0}: moved or cancelled in the meantime, it no longer waits here.", [(seen[entry.booking] || row)?.customer_name || __("An appointment set aside")]))
			delete seen[entry.booking]
		}
		known.value = seen
		if (gone.length) write(entries.value.filter((entry) => !gone.includes(entry.booking)))
	}

	/** The days of the entries not known yet are read once each, for the names of their cards. */
	async function learn(dayShown) {
		const days = new Set(entries.value.filter((entry) => !known.value[entry.booking] && entry.day !== dayShown).map((entry) => entry.day))
		for (const day of days) {
			if (asked.has(day)) continue
			asked.add(day)
			const answer = await useAppointment().loadDay(day)
			if (answer?.available) settle(day, answer.appointments)
		}
	}

	/** Before a card is dropped, its own day is read again: whether it still stands where it was; null when the site gives no answer (it waits on, and that is said). */
	async function stillThere(booking) {
		const entry = entryOf(booking)
		if (!entry) return false
		const answer = await useAppointment().loadDay(entry.day)
		if (!answer?.available) {
			useToast().showWarning(__("Network error. Please try again."))
			return null
		}
		settle(entry.day, answer.appointments)
		return has(booking)
	}

	/** The desk, or another tab of the till, put something there or took it out. */
	function listen() {
		const onStorage = (event) => {
			if (event.key !== setAsideKey(currentUser())) return
			asked.clear()
			read()
			learn()
		}
		globalThis.addEventListener?.("storage", onStorage)
		return () => globalThis.removeEventListener?.("storage", onStorage)
	}

	return { entries, known, armed, cards, read, has, entryOf, put, takeOut, arm, settle, learn, stillThere, listen }
})
