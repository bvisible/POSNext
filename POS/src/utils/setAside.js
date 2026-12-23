//// Neoffice — added file (no upstream equivalent). « To place again »: the zone over the agenda of a salon where an appointment waits while one looks for its new place (23.12.2026). It is put there, the
//// day or the week changes, it is dropped where it goes. Until then nothing is written: it keeps its hour in the reservation and the customer is told nothing.
//// The planning of the desk has the same zone and reads the same list (neoffice_activity, public/js/set_aside.js): the key and the shape below are shared, both change together.
//// Only the number of the booking, its day and its hour are kept, never a name: the browser of a counter is everybody's.

/** The list of an account: `[{ booking, day: "YYYY-MM-DD", start: "HH:MM", till? }]`; `till` is the profile that put it there (the desk writes none). */
export const setAsideKey = (user) => `neo-agenda-set-aside:${user}`

const MOST = 20

/** What an account set aside, in the order it did. */
export function readSetAside(user) {
	if (!user) return []
	try {
		const kept = JSON.parse(globalThis.localStorage?.getItem(setAsideKey(user)) || "[]")
		return (Array.isArray(kept) ? kept : []).filter((entry) => entry?.booking && entry.day && entry.start)
	} catch {
		return []
	}
}

export function writeSetAside(user, list) {
	if (!user) return
	try {
		globalThis.localStorage?.setItem(setAsideKey(user), JSON.stringify(list.slice(-MOST)))
	} catch {
		// A full or blocked storage: the zone is then simply not kept
	}
}
