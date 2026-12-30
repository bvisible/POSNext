//// Neoffice — added file (no upstream equivalent). The agenda of a salon at its till (NeoSalon, step 2, lot G4; product owner, 10.11.2026).
//// The site's lanes give the till the day (pos_next.api.appointments.get_appointments: the team with how each stands, every appointment with where it
//// stands and what the cashier may do with it). The rules of the screen are here, apart from the store, the composable and the components, to be
//// read and tested alone: where a block stands on the grid, which hours are free, which column an appointment belongs to, what is to collect.

/** The minutes since midnight of a moment the site writes (« 2026-11-10 09:30:00 », or « 09:30 »), or null. */
export function minutesOf(moment) {
	const match = /(\d{1,2}):(\d{2})/.exec(String(moment || ""))
	return match ? Number(match[1]) * 60 + Number(match[2]) : null
}

/** « HH:MM » of a number of minutes since midnight. */
export function clockOf(minutes) {
	const total = Math.max(0, Math.round(Number(minutes) || 0))
	return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`
}

/** The hour of a moment the site writes, « 2026-11-10 09:30:00 » → « 09:30 » ("" when there is none). */
export function hourOf(moment) {
	const minutes = minutesOf(moment)
	return minutes === null ? "" : clockOf(minutes)
}

/** A day (`YYYY-MM-DD`) as the cashier reads it (« 2 Oct 2026 »), in the language of the till; "" for anything else. */
export function dayText(day) {
	const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(day || "")
	if (!match) return ""
	return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
}

/** A length of time for the screen: 45 → « 45 min », 90 → « 1 h 30 », 120 → « 2 h ». */
export function lengthOf(minutes) {
	const total = Math.max(0, Math.round(Number(minutes) || 0))
	if (total < 60) return `${total} min`
	const hours = Math.floor(total / 60)
	const rest = total % 60
	return rest ? `${hours} h ${String(rest).padStart(2, "0")}` : `${hours} h`
}

/** The time a clock has really run, « 1:05 » for 3900 seconds (hours and minutes). */
export function activeTimeOf(seconds) {
	const minutes = Math.floor(Math.max(0, Number(seconds) || 0) / 60)
	return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`
}

const OFF_STATUSES = new Set(["on_leave", "holiday", "off"])

/** Whether a person does not work that day (leave, holiday, no hours): her column is a hatched one, nobody is booked there. */
export function isOff(person) {
	return OFF_STATUSES.has(person?.status)
}

/** How a person stands, for her column's header: `{ label, tone }` (tone: ok, warn or mute), or null when the site did not say. */
export function standingOf(person) {
	switch (person?.status) {
		case "present":
			return { label: __("Here"), tone: "ok" }
		case "break":
			return { label: __("Break"), tone: "warn" }
		case "not_yet":
			return {
				label: person.from ? __("From {0}", [person.from]) : __("Not in yet"),
				tone: "warn",
			}
		case "done":
			return { label: __("Done for today"), tone: "mute" }
		case "scheduled":
			return { label: __("Scheduled"), tone: "mute" }
		case "on_leave":
			return { label: __("On leave"), tone: "mute" }
		case "holiday":
			return { label: __("Holiday"), tone: "mute" }
		case "off":
			return { label: __("Not working"), tone: "mute" }
		default:
			return null
	}
}

/**
 * Where an appointment stands, for its pill: `to_handle` when the salon was closed on its day after it was booked (and nobody has begun it),
 * `in_the_till` while a cashier holds its draft (and it is not paid), else its state.
 * @returns {"to_handle"|"in_the_till"|"booked"|"started"|"finished"|"paid"|"absent"}
 */
export function standsAs(appointment) {
	if (appointment?.to_handle && appointment.state === "booked")
		return "to_handle"
	if (appointment?.in_the_till && appointment.state !== "paid")
		return "in_the_till"
	return appointment?.state || "booked"
}

/**
 * Whether an appointment waits for its payment: not paid, not absent, hers to collect, and the work is done (the clock says so) or its hour is
 * over. A salon that never starts nor finishes still sees what it has to collect.
 * @param {number|null} nowMinutes - the minutes since midnight now
 */
export function isToCollect(appointment, nowMinutes) {
	if (!appointment || appointment.busy || !appointment.can?.collect)
		return false
	if (appointment.state === "finished") return true
	if (appointment.state === "paid" || appointment.state === "absent")
		return false
	const ends = minutesOf(appointment.ends_at)
	return ends !== null && nowMinutes !== null && ends <= nowMinutes
}

/** The person an appointment belongs to on the grid: the person of its first step that has one, or null (« to assign »). */
export function personOf(appointment) {
	return (
		appointment?.steps?.find((step) => step?.sales_person)?.sales_person || null
	)
}

//// Neoffice — the words of a « busy » block (neoffice-maintenance#3185). The block of an appointment the cashier may not read said « Busy — A colleague's appointment » even where
//// the appointment has no person: it belongs to nobody, and says so now, as the column « to assign » does. Only the words: who may take it is a decision of the product owner.
/** @returns {{ title: string, note: string }} what a busy block says: its title and the line under it */
export function busyWordsOf(appointment) {
	return personOf(appointment)
		? { title: __("Busy"), note: __("A colleague's appointment") }
		: { title: __("To assign"), note: __("An appointment without a person") }
}

/**
 * The columns of the agenda: one per person of the team, in her order, and a column « to assign » at the end when an appointment has nobody.
 * @returns {Array<{ key: string, person: object|null, appointments: Array }>}
 */
export function columnsOf(people, appointments) {
	const byPerson = new Map()
	const loose = []
	for (const appointment of appointments || []) {
		const person = personOf(appointment)
		if (!person) {
			loose.push(appointment)
			continue
		}
		if (!byPerson.has(person)) byPerson.set(person, [])
		byPerson.get(person).push(appointment)
	}
	const columns = []
	for (const person of people || []) {
		const own =
			byPerson.get(person.sales_person) || byPerson.get(person.key) || []
		columns.push({ key: person.key, person, appointments: own })
		byPerson.delete(person.sales_person)
		byPerson.delete(person.key)
	}
	// An appointment of somebody the team does not list (left, an account of another company) still has a place: nobody loses a customer
	for (const [key, list] of byPerson) {
		const name =
			list[0]?.steps?.find((step) => step?.sales_person === key)
				?.sales_person_name || key
		columns.push({
			key,
			person: {
				key,
				sales_person: key,
				sales_person_name: name,
				status: "unknown",
				periods: [],
			},
			appointments: list,
		})
	}
	if (loose.length)
		columns.push({ key: "unassigned", person: null, appointments: loose })
	return columns
}

/**
 * The hours the grid shows: the earliest start and the latest end of what is worked and what is booked, rounded out to whole hours, at least 8:00 to 18:00.
 * @returns {{ start: number, end: number }} hours (0 to 24)
 */
export function dayRange(people, appointments) {
	let first = 8 * 60
	let last = 18 * 60
	const see = (from, to) => {
		if (from !== null) first = Math.min(first, from)
		if (to !== null) last = Math.max(last, to)
	}
	for (const person of people || []) {
		for (const [from, to] of person?.periods || [])
			see(minutesOf(from), minutesOf(to))
	}
	for (const appointment of appointments || [])
		see(minutesOf(appointment.starts_at), minutesOf(appointment.ends_at))
	return {
		start: Math.max(0, Math.floor(first / 60)),
		end: Math.min(24, Math.ceil(last / 60)),
	}
}

/**
 * Where a block stands on a grid of `pxPerHour` that starts at `range.start`, in pixels.
 * @returns {{ top: number, height: number }}
 */
export function blockGeometry(appointment, range, pxPerHour) {
	const from = minutesOf(appointment?.starts_at)
	const to = minutesOf(appointment?.ends_at)
	const top = from === null ? 0 : ((from - range.start * 60) / 60) * pxPerHour
	const length = from !== null && to !== null && to > from ? to - from : 30
	return {
		top: Math.round(top),
		height: Math.max(Math.round((length / 60) * pxPerHour) - 3, 30),
	}
}

/**
 * Side by side when they overlap, as the planning of Activities draws a diary (neoffice_activity planning_day.js `diary`): sorted by start, the longer
 * first, each appointment takes the first lane free at its start, and the column is cut into as many lanes as it needs. Used for every column, the one
 * « to assign » included, where bookings made online for « whoever is free » wait for a person.
 * @returns {Map<string, { lane: number, of: number }>} by appointment key
 */
export function lanesOf(appointments) {
	const items = (appointments || []).map((appointment) => {
		const start = minutesOf(appointment?.starts_at) ?? 0
		const end = minutesOf(appointment?.ends_at)
		return { key: appointment?.key, start, end: end !== null && end > start ? end : start + 30 }
	})
	items.sort((a, b) => a.start - b.start || b.end - a.end)
	const ends = []
	for (const item of items) {
		let lane = ends.findIndex((end) => end <= item.start)
		if (lane < 0) {
			lane = ends.length
			ends.push(0)
		}
		ends[lane] = item.end
		item.lane = lane
	}
	const of = Math.max(ends.length, 1)
	return new Map(items.map((item) => [item.key, { lane: item.lane, of }]))
}

/**
 * The columns of the agenda's grid: the gutter of the hours, then each column as wide as its lanes, so that an appointment beside another keeps the
 * width of a column and its name (the grid scrolls sideways when the till's screen is too narrow for them all).
 */
export function gridTemplateOf(columns, least = 168) {
	const widths = (columns || []).map((column) => {
		const lanes = lanesOf(column?.appointments)
		const of = lanes.size ? lanes.values().next().value.of : 1
		return `minmax(${least * of}px, ${of}fr)`
	})
	return ["52px", ...widths].join(" ")
}

/** Where a time of the day stands on the same grid, in pixels. */
export function offsetOf(minutes, range, pxPerHour) {
	return Math.round(((minutes - range.start * 60) / 60) * pxPerHour)
}

/**
 * The hours a person is free: what she works, less what is booked, at least `least` minutes long. Nobody is offered where she has no hours (the site
 * gave none) or does not work that day.
 * @returns {Array<{ from: number, to: number }>} minutes since midnight
 */
export function freeHoursOf(person, appointments, least = 30) {
	if (!person || isOff(person) || !(person.periods || []).length) return []
	const taken = (appointments || [])
		.map((appointment) => [
			minutesOf(appointment.starts_at),
			minutesOf(appointment.ends_at),
		])
		.filter(([from, to]) => from !== null && to !== null && to > from)
		.sort((a, b) => a[0] - b[0])
	const free = []
	for (const [startText, endText] of person.periods) {
		let cursor = minutesOf(startText)
		const end = minutesOf(endText)
		if (cursor === null || end === null || end <= cursor) continue
		for (const [from, to] of taken) {
			if (to <= cursor || from >= end) continue
			if (from - cursor >= least) free.push({ from: cursor, to: from })
			cursor = Math.max(cursor, to)
		}
		if (end - cursor >= least) free.push({ from: cursor, to: end })
	}
	return free
}

/** How many appointments the cashier may collect now, for the rail's badge. */
export function toCollectCount(appointments, nowMinutes) {
	return (appointments || []).filter((appointment) =>
		isToCollect(appointment, nowMinutes),
	).length
}

/** The appointments of one person (all of them when none is asked). */
export function appointmentsOf(appointments, person) {
	if (!person) return appointments || []
	return (appointments || []).filter(
		(appointment) => personOf(appointment) === person,
	)
}

const AVATAR_COLORS = [
	"#8A4B2A",
	"#2C4FA8",
	"#1E9E62",
	"#A85B32",
	"#6D28D9",
	"#0E7490",
]

/** The two letters of a person's avatar, « Sonia Martin » → « SM », « Sonia » → « SO »; « ? » for nobody. */
export function initialsOf(name) {
	const words = String(name || "")
		.trim()
		.split(/\s+/)
		.filter(Boolean)
	if (words.length === 0) return "?"
	return (
		words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)
	).toUpperCase()
}

/** A colour for a person's avatar, always the same one for the same name (a team keeps its colours from one screen to the other). */
export function avatarColorOf(name) {
	let hash = 0
	for (const ch of String(name || ""))
		hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
	return AVATAR_COLORS[hash % AVATAR_COLORS.length]
}

/** The first step of an appointment, or an empty one. */
export function firstStepOf(appointment) {
	return appointment?.steps?.[0] || {}
}

/**
 * The cabin an appointment is in, and whether it still has to be placed (NeoSalon, cabins level 2, 16.11.2026): the cabin the reservation attributed to
 * its first step that has one (`{ name, label, color }`), or none and `needs` when a service asks for a cabin and none was attributed (a care taken before
 * the cabins: « To place »). Both are empty for a service that asks for none: the screens of the other trades read the same.
 *
 * @param {object} appointment - a row of the agenda
 * @returns {{ cabin: object|null, needs: boolean }}
 */
export function cabinOf(appointment) {
	const steps = appointment?.steps || []
	const placed = steps.find((step) => step?.cabin)
	return { cabin: placed?.cabin || null, needs: !placed && steps.some((step) => step?.needs_cabin) }
}

/** What stops a cabin from being chosen, in a few words (`why` is the reservation's: `taken`, `closed` or `not_allowed`). */
export function whyNotCabin(why) {
	if (why === "taken") return __("taken")
	if (why === "closed") return __("closed")
	if (why === "not_allowed") return __("not for this person")
	return ""
}

/**
 * The steps of the WHOLE appointment: a card of a step after the first (a colour's rinse and cut, in the column of its person) keeps its own step in
 * `steps`, to be placed and titled, and carries the whole as `chain`; any other card says them all in `steps` (NeoSalon, voie 4, 19.11.2026).
 */
export function stepsOfTheAppointment(appointment) {
	return appointment?.chain || appointment?.steps || []
}

//// Neoffice — the windows that move or cancel promised a text to somebody no text reaches (30.12.2026): they say what the reservation says will leave
/** The ways there are to tell the customer of a change, `["sms", "email"]`; both where the reservation does not say, as the windows always promised. */
export function waysToTell(appointment) {
	const by = appointment?.told_by || { sms: true, email: true }
	return ["sms", "email"].filter((way) => by[way])
}

/** What the server is asked for the ways left ticked: 1 for both, one alone by its name, 0 for none. */
export function notifyFor(ways) {
	return ways.length > 1 ? 1 : ways[0] || 0
}

/** Whether a text was asked for and did not leave (the gateway is away, the texts of the month are used): the customer is still to be told. */
export function textDidNotLeave(notify, done) {
	return (notify === 1 || notify === "sms") && done?.notified?.sms === false
}

/** What an appointment is about: the labels of its steps, « Coupe + brushing ». */
export function titleOf(appointment) {
	return (appointment?.steps || [])
		.map((step) => step?.label)
		.filter(Boolean)
		.join(" + ")
}

/** The length of an appointment in minutes (0 when it has no hours). */
export function minutesLongOf(appointment) {
	const from = minutesOf(appointment?.starts_at)
	const to = minutesOf(appointment?.ends_at)
	return from !== null && to !== null && to > from ? to - from : 0
}

//// Neoffice — a person may take her own time for a service (23.12.2026): the site says with whom the appointment would last something else than now (`minutes_with`)
/** How long an appointment would last with a person, in minutes: hers when the site gives one, else what it lasts now (30 when it has no hours). */
export function minutesWith(appointment, salesPerson) {
	const own = (appointment?.minutes_with || []).find((entry) => entry?.sales_person === salesPerson)
	return Number(own?.minutes) || minutesLongOf(appointment) || 30
}

/** What a customer owes after what she paid, to the cent: what the till asks of her (negative: what it gives back). */
export function remainingOf(total, paid) {
	return Math.round(((Number(total) || 0) - (Number(paid) || 0)) * 100) / 100
}

/** Today as the till's device reads it, `YYYY-MM-DD` (the agenda's « Today », the days of the strip that are already past). */
export function todayOf() {
	const now = new Date()
	return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
}

/**
 * Whether a text is a whole date the agenda can read: `YYYY-MM-DD`, a day that exists, in the years a till works in. A date field offers « 0002-11-19 » and
 * « 0202-11-19 » on the way to « 2026-11-19 » while the year is typed: those are no dates yet, and nothing is read for them (neoffice-maintenance#3164).
 */
export function isAWholeDate(value) {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false
	const [year, month, date] = value.split("-").map(Number)
	if (year < 2000 || year > 2100) return false
	const when = new Date(Date.UTC(year, month - 1, date))
	return when.getUTCFullYear() === year && when.getUTCMonth() === month - 1 && when.getUTCDate() === date
}

/** A day as the site writes it, `YYYY-MM-DD`, moved by `days` (the agenda's arrows). */
export function dayMoved(day, days) {
	const [year, month, date] = String(day || "")
		.split("-")
		.map(Number)
	const moved = new Date(Date.UTC(year, (month || 1) - 1, (date || 1) + days))
	return moved.toISOString().slice(0, 10)
}

/**
 * The till's screen while its agenda is open (NeoSalon B', 16.11.2026, Jérémy: « masquer le panneau de droite, ça bouffe toute une partie de
 * la partie rendez-vous »). On a desktop, no appointment chosen, the agenda takes the whole width: no divider, no panel beside it. An
 * appointment chosen, its sheet takes the cart's place on the right (`panel`: « c'est nickel », it does not open over the agenda) and the
 * agenda keeps the rest; « Encaisser » closes the agenda and the cart comes back. On a phone one tab shows at a time and the sheet covers
 * the agenda (`cover`). The agenda closed, the sale is as it always was.
 * @returns {{leftWidth: string, leftGrows: boolean, divider: boolean, cart: boolean, sheet: "panel"|"cover"|null}}
 */
export function tillLayout({ isDesktop, agenda, selected, leftPanelWidth, mobileTab }) {
	if (!isDesktop)
		return {
			leftWidth: "100%",
			leftGrows: true,
			divider: false,
			cart: mobileTab === "cart",
			//// Neoffice — the sheet covers the agenda only once an appointment is chosen, as on a desktop: mounted with none it read the customer of nothing (neoffice-maintenance#3203)
			sheet: agenda && selected ? "cover" : null,
		}
	if (agenda)
		return selected
			? { leftWidth: "auto", leftGrows: true, divider: false, cart: false, sheet: "panel" }
			: { leftWidth: "100%", leftGrows: true, divider: false, cart: false, sheet: null }
	return { leftWidth: `${leftPanelWidth}px`, leftGrows: false, divider: true, cart: true, sheet: null }
}

/** A person's colour: the one the reservation gives her (`color`, the same as on the planning of the desk, NeoSalon B' 16.11.2026), else her name's. */
export function colorOfPerson(person) {
	return person?.color || avatarColorOf(person?.sales_person_name || person?.sales_person)
}

/** The colour of the person of a step: hers in the team of the day where she is in it, else her name's. */
export function colorOfStep(step, people) {
	const person = (people || []).find((one) => one.sales_person && one.sales_person === step?.sales_person)
	return person?.color || avatarColorOf(step?.sales_person_name || step?.sales_person)
}

/**
 * The hour an appointment dragged in the agenda is dropped at (NeoSalon B', 16.11.2026): the quarter under the pointer, `offsetY` pixels below
 * the top of the day, inside the day (its first quarter at most `step` minutes before its end).
 */
export function dropTime(offsetY, range, pxPerHour, step = 15) {
	const minutes = range.start * 60 + (Number(offsetY) / pxPerHour) * 60
	const snapped = Math.round(minutes / step) * step
	const clamped = Math.min(Math.max(snapped, range.start * 60), range.end * 60 - step)
	return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(clamped % 60).padStart(2, "0")}`
}

/**
 * The strip of days of the window that moves an appointment (NeoSalon, voie 4, 19.11.2026): `count` days from `start`, each with what the business says of it (`open`, `closed`,
 * `special`) and whether the person asked for is away that day. A day the calendar does not hold is an open day (the lane of the planning will still say if it does not fit).
 *
 * @param {string} start - `YYYY-MM-DD`
 * @param {{days?: object[], absences?: object[]}|null} calendar - the till's `get_calendar`
 * @param {string|null} person - the person the appointment would be with
 * @param {number} count - how many days
 * @param {string} today - `YYYY-MM-DD`: the days before it are `past` (an appointment is never moved to a day that is gone); none when empty
 * @returns {{ day: string, state: string, past: boolean, reason: string|null, label: string|null, periods: string[][], away: object|null }[]}
 */
export function stripOfDays(start, calendar, person, count = 14, today = "") {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(start || "")) return []
	const held = new Map((calendar?.days || []).map((row) => [row.day, row]))
	const absences = (calendar?.absences || []).filter((row) => person && row.sales_person === person)
	const days = []
	for (let at = 0; at < count; at += 1) {
		const day = dayMoved(start, at)
		const row = held.get(day)
		days.push({
			day,
			state: row?.state || "open",
			past: Boolean(today) && day < today,
			reason: row?.reason || null,
			label: row?.label || null,
			periods: row?.periods || [],
			away: absences.find((absence) => absence.from <= day && day <= absence.to) || null,
		})
	}
	return days
}
