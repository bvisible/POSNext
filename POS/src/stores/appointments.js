//// Neoffice — added file (no upstream equivalent). The agenda of a salon, kept for the till (NeoSalon, step 2, lot G4; product owner, 10.11.2026): the agenda in
//// the middle column (components/sale/SalonAgenda.vue), the sheet of an appointment and the badge of the rail read the same copy, read again every minute while the
//// till is open and by the button. The last agenda read is kept in the browser: a till that has lost its network still shows it (« encaisser tout connement »).
import { defineStore } from "pinia"
import { computed, ref } from "vue"
import { useAppointment } from "@/composables/useAppointment"
import { usePOSShiftStore } from "@/stores/posShift"
import {
	appointmentsOf,
	columnsOf,
	dayMoved,
	dayRange,
	isAWholeDate,
	todayOf,
	toCollectCount as countToCollect,
} from "@/utils/appointments"
import { offlineState } from "@/utils/offline/offlineState"

// The agenda moves while the cashier works
export const REFRESH_EVERY_MS = 60 * 1000
// The band of the week is read again at most every five minutes on the same week (NeoSalon B', 16.11.2026)
export const WEEK_EVERY_MS = 5 * 60 * 1000
const CACHE_KEY = "pos_next_salon_agenda"

const minutesNow = () => {
	const now = new Date()
	return now.getHours() * 60 + now.getMinutes()
}

function readCache(profile) {
	try {
		const kept = JSON.parse(
			globalThis.localStorage?.getItem(CACHE_KEY) || "null",
		)
		return kept?.profile === profile ? kept : null
	} catch {
		return null
	}
}

function writeCache(profile, answer) {
	try {
		globalThis.localStorage?.setItem(
			CACHE_KEY,
			JSON.stringify({ profile, savedAt: Date.now(), answer }),
		)
	} catch {
		// A full or blocked storage: the agenda is then simply not kept
	}
}

export const useAppointmentsStore = defineStore("appointments", () => {
	// The day asked for, `YYYY-MM-DD` ("" = today)
	const day = ref("")
	// The band of the week (NeoSalon B', 16.11.2026): each day's free time, read again when the day shown changes of week, else every few
	// minutes (a week is seven readings of the team)
	const week = ref([])
	let weekOf = ""
	let weekAt = 0
	const visibility = ref("all")
	const capabilities = ref({})
	// How the salon stands on the day shown: `{ state: "open"|"closed"|"special", reason, label, periods }`, or null when the site does not say
	const salon = ref(null)
	const mine = ref([])
	const people = ref([])
	const appointments = ref([])
	const loading = ref(false)
	const loaded = ref(false)
	const failed = ref(false)
	const available = ref(false)
	// The agenda shown is the one kept in the browser (the till has no network), and since when
	const fromCache = ref(false)
	const cachedAt = ref(null)
	//// Neoffice — the day the agenda held belongs to (its answer's `date`): offline, an agenda of another day is never left under the date shown (maintenance#2929, the audit of 18.11).
	const heldDate = ref("")
	// The appointment whose sheet is open (its key: its booking)
	const selectedKey = ref(null)
	// Only the cashier's own column (the « Me only » switch)
	const onlyMine = ref(false)
	const now = ref(minutesNow())
	let timer = null

	const date = computed(() => day.value || todayOf())
	const isToday = computed(() => date.value === todayOf())
	const selected = computed(
		() =>
			appointments.value.find((row) => row.key === selectedKey.value) || null,
	)
	const shownPeople = computed(() => {
		if (!onlyMine.value || !mine.value.length) return people.value
		return people.value.filter((person) =>
			mine.value.includes(person.sales_person),
		)
	})
	const shownAppointments = computed(() => {
		if (!onlyMine.value || !mine.value.length) return appointments.value
		return appointments.value.filter((row) =>
			mine.value.some((person) => appointmentsOf([row], person).length),
		)
	})
	const columns = computed(() =>
		columnsOf(shownPeople.value, shownAppointments.value),
	)
	const range = computed(() =>
		dayRange(shownPeople.value, shownAppointments.value),
	)
	const closed = computed(() => salon.value?.state === "closed")
	// The site's booking has answered, and has nothing for this till (it answers « not available »): the till offers no agenda, and never an empty « unavailable » one
	const unanswered = computed(() => loaded.value && !available.value)
	// The appointments booked before the salon was closed that day, which nobody has begun: the cashier moves or cancels them
	const toHandleCount = computed(
		() => appointments.value.filter((row) => row.to_handle).length,
	)
	// …of them, those whose person is away (leave, holiday) on a day the salon is open
	const awayCount = computed(
		() => appointments.value.filter((row) => row.to_handle === "away").length,
	)
	// What waits for its payment: only today's count (the other days' are not the cashier's concern now)
	const toCollectCount = computed(() =>
		isToday.value ? countToCollect(appointments.value, now.value) : 0,
	)

	function take(answer, { cached = false, savedAt = null } = {}) {
		available.value = Boolean(answer?.available)
		visibility.value = answer?.visibility === "own" ? "own" : "all"
		capabilities.value = answer?.capabilities || {}
		salon.value = answer?.salon || null
		mine.value = answer?.mine || []
		people.value = answer?.people || []
		appointments.value = answer?.appointments || []
		heldDate.value = String(answer?.date || "")
		fromCache.value = cached
		cachedAt.value = savedAt
		loaded.value = true
		failed.value = false
		if (
			selectedKey.value &&
			!appointments.value.some((row) => row.key === selectedKey.value)
		)
			selectedKey.value = null
	}

	//// Neoffice — the last read asked for (neoffice-maintenance#3164): a day typed by hand, or two clicks on the band, ask for another day while the first read is still on its way. The old
	//// guard (`if loading: return`) dropped the second read, then the first answer took the place of the day shown: the header said the 29th, the grid drew another day. A read is dropped
	//// only when it asks for the day already being read; and an answer is taken only if no later read was asked for.
	let readSeq = 0
	let readOf = ""

	/** Read the agenda of the day shown (the network's, or the one kept when there is none). */
	async function refresh() {
		if (loading.value && readOf === date.value) return
		const shift = usePOSShiftStore()
		now.value = minutesNow()
		if (offlineState.isOffline) {
			//// Neoffice — the band of the week is the site's reading, not kept: offline it says nothing rather than « 8 h libres » for every day (the audit of 18.11)
			week.value = []
			weekOf = ""
			const kept = readCache(shift.profileName)
			if (kept && kept.answer?.date === date.value)
				take(kept.answer, { cached: true, savedAt: kept.savedAt })
			else if (loaded.value && heldDate.value && heldDate.value !== date.value) {
				//// Neoffice — no agenda kept for the day shown, and the one held is another day's: it stays under ITS date, never under this one. The agenda says « no network and no agenda
				//// kept » (SalonAgenda) with nothing of another day behind it. The audit saw another day's appointments under today's date on a sheet, offline.
				appointments.value = []
				people.value = []
				mine.value = []
				salon.value = null
				selectedKey.value = null
				fromCache.value = false
				cachedAt.value = null
				heldDate.value = ""
			} else failed.value = !loaded.value
			return
		}
		const thisRead = ++readSeq
		const asked = date.value
		readOf = asked
		loading.value = true
		const answer = await useAppointment().loadDay(asked)
		// //// Neoffice — a later read took over: this answer is of a day no longer asked for, and the later read tells what the grid shows (neoffice-maintenance#3164)
		if (thisRead !== readSeq) return
		loading.value = false
		if (!answer) {
			failed.value = true
			return
		}
		take(answer)
		if (answer.available && isToday.value) writeCache(shift.profileName, answer)
		if (answer.available) refreshWeek()
	}

	/** Read the band of the week of the day shown, when its week changed or the last reading is older than five minutes. */
	async function refreshWeek(force = false) {
		const mondayOf = (day) => dayMoved(day, -((new Date(`${day}T12:00:00`).getDay() + 6) % 7))
		const monday = mondayOf(date.value)
		if (!force && monday === weekOf && Date.now() - weekAt < WEEK_EVERY_MS) return
		const lane = useAppointment()
		if (!lane.loadWeek) return
		weekOf = monday
		weekAt = Date.now()
		const answer = await lane.loadWeek(date.value)
		// //// Neoffice — the day moved to another week while the band was being read: that band is not the week shown, and it is read again with the day (neoffice-maintenance#3164)
		if (mondayOf(date.value) !== monday) {
			weekOf = ""
			return
		}
		week.value = answer?.available ? answer.days || [] : []
	}

	function select(key) {
		selectedKey.value = key
	}

	function setDay(next) {
		// //// Neoffice — nothing is read for what is not a whole date (neoffice-maintenance#3164)
		if (!isAWholeDate(next)) return Promise.resolve()
		day.value = next === todayOf() ? "" : next
		selectedKey.value = null
		return refresh()
	}

	const goToday = () => setDay(todayOf())
	const moveDay = (days) => setDay(dayMoved(date.value, days))

	/** Read the agenda now and every minute from now on (a second call changes nothing). */
	function start() {
		if (timer) return
		refresh()
		timer = setInterval(refresh, REFRESH_EVERY_MS)
	}

	function stop() {
		clearInterval(timer)
		timer = null
	}

	/** Sign-out or a change of till: nothing of the day before stays. */
	function reset() {
		stop()
		// //// Neoffice — a read still on its way when the till changes belongs to the till before (neoffice-maintenance#3164)
		readSeq++
		readOf = ""
		day.value = ""
		week.value = []
		weekOf = ""
		weekAt = 0
		available.value = false
		visibility.value = "all"
		capabilities.value = {}
		salon.value = null
		mine.value = []
		people.value = []
		appointments.value = []
		heldDate.value = ""
		loading.value = false
		loaded.value = false
		failed.value = false
		fromCache.value = false
		cachedAt.value = null
		selectedKey.value = null
		onlyMine.value = false
	}

	return {
		day,
		week,
		refreshWeek,
		date,
		isToday,
		visibility,
		capabilities,
		salon,
		closed,
		unanswered,
		toHandleCount,
		awayCount,
		mine,
		people,
		appointments,
		loading,
		loaded,
		failed,
		available,
		//// Neoffice — the day the appointments held belong to: the zone « To place again » reads its entries of that day in them (stores/setAside.js, 23.12.2026)
		heldDate,
		fromCache,
		cachedAt,
		selectedKey,
		selected,
		onlyMine,
		now,
		columns,
		range,
		toCollectCount,
		refresh,
		select,
		setDay,
		goToday,
		moveDay,
		start,
		stop,
		reset,
	}
})
