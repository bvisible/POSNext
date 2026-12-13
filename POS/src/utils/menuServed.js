//// Neoffice — added file (no upstream equivalent). When a menu is served (gastro menus, layer 2, 13.12.2026): the days of the week and the hours
//// that belong to the menu itself, and the fewest guests it is taken by. Outside its days and hours a menu is not shown at the till; with fewer
//// guests than its minimum the till warns and never blocks. The rules are pure: a menu and a moment in, an answer out.

/** The days a menu is served, from a list or from what the document stores (« 5,6,7 »): ISO weekdays, Monday 1 to Sunday 7. [] is every day. */
function daysOf(value) {
	const list = Array.isArray(value) ? value : String(value ?? "").split(",");
	const days = [
		...new Set(
			list
				.map((day) => Number(String(day).trim()))
				.filter((day) => Number.isInteger(day) && day >= 1 && day <= 7)
		),
	];
	return days.length === 7 ? [] : days.sort((a, b) => a - b);
}

/** « 11:30:00 » or « 11:30 » as minutes since midnight, null for nothing. */
function minutesOf(value) {
	const match = /^(\d{1,2}):(\d{2})/.exec(String(value ?? "").trim());
	if (!match) return null;
	const minutes = Number(match[1]) * 60 + Number(match[2]);
	return minutes >= 0 && minutes <= 24 * 60 ? minutes : null;
}

const isoWeekday = (date) => ((date.getDay() + 6) % 7) + 1;

/**
 * Whether a menu is served at a moment: on one of its days and within its hours, borders included. A menu with neither is served at every moment.
 * A window that ends after midnight (from 20:00 to 02:00) holds the after-midnight part for the day the service began.
 *
 * @param {Object|null} menu - { days, served_from, served_to }
 * @param {Date} [now]
 * @returns {boolean}
 */
export function isServedAt(menu, now = new Date()) {
	if (!menu) return true;
	const days = daysOf(menu.days);
	const from = minutesOf(menu.served_from);
	const to = minutesOf(menu.served_to);
	const minute = now.getHours() * 60 + now.getMinutes();
	let weekday = isoWeekday(now);
	let inside = true;
	if (from !== null && to !== null && from > to) {
		// Past midnight: the evening part is today's, the early part is yesterday's service
		if (minute >= from) inside = true;
		else if (minute <= to) {
			inside = true;
			weekday = weekday === 1 ? 7 : weekday - 1;
		} else inside = false;
	} else {
		if (from !== null && minute < from) inside = false;
		if (to !== null && minute > to) inside = false;
	}
	return inside && (!days.length || days.includes(weekday));
}

/** The fewest guests a menu is taken by: a whole number of two or more, else none. */
function fewestOf(menu) {
	const minimum = Math.floor(Number(menu?.min_guests));
	return Number.isFinite(minimum) && minimum >= 2 ? minimum : 0;
}

/** What to warn about when fewer guests than the menu's minimum take it: { min, guests }, or null when nothing is to be said. */
export function fewGuestsFor(menu, guests) {
	const min = fewestOf(menu);
	const count = Math.floor(Number(guests)) || 0;
	return min && count < min ? { min, guests: count } : null;
}

const hourOf = (value) => {
	const minutes = minutesOf(value);
	return minutes === null
		? ""
		: `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(
				2,
				"0"
		  )}`;
};

/**
 * The words a tile or a card says about when a menu is served: its days (« Fri, Sat, Sun », in the order of the week) and its hours (« 19:00–22:00 »).
 * Every day, and no hours, say nothing.
 *
 * @param {Object} menu
 * @param {string[]} dayNames - The seven short names, Monday first, already translated by the caller
 */
export function servedWords(menu, dayNames) {
	const days = daysOf(menu?.days);
	const from = hourOf(menu?.served_from);
	const to = hourOf(menu?.served_to);
	return {
		days: days.map((day) => dayNames[day - 1]).join(", "),
		hours: from || to ? `${from}–${to}` : "",
	};
}
