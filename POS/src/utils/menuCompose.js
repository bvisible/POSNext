//// Neoffice — added file (no upstream equivalent). The composing of a menu at the till (13.12.2026, layer 1 of the gastro menus): how many guests
//// take the menu, what each takes in each course, what keeps it from being added, its total, and the cart lines it becomes. A menu is one price
//// per guest; a course with one dish is served to everyone (nothing to choose), a course with several lets each guest take the dishes the menu says
//// (`choose`, one unless said). The window (MenuSelectionDialog) draws this state; the rules are here so that they are tested without it.

// The same ceiling as the covers of a table (utils/coverCounts.js), so that a menu can be taken by every guest of a big table
export const MOST_GUESTS = 99;

/** How many dishes a guest takes in a course: what the menu says, one unless said, never more than the course holds. */
export function needOf(course) {
	const holds = Math.max(1, (course.items || []).length);
	const said = Math.floor(Number(course.choose));
	return Math.min(Number.isFinite(said) && said >= 1 ? said : 1, holds);
}

/** A course with one dish is served to everyone: nothing to ask. */
export function servedToAll(course) {
	return (course.items || []).length === 1;
}

function guestCount(value) {
	const number = Math.floor(Number(value));
	if (!Number.isFinite(number) || number < 1) return 1;
	return Math.min(number, MOST_GUESTS);
}

/** What a guest has before he chooses: the courses served to everyone filled, the others empty. */
function freshPicks(menu) {
	const picks = {};
	for (const course of menu.courses || []) {
		picks[course.course_name] = servedToAll(course) ? [course.items[0].item] : [];
	}
	return picks;
}

const copyOf = (picks) =>
	Object.fromEntries(Object.entries(picks).map(([name, list]) => [name, [...list]]));

/** A menu being composed for `guests` people (the guests of the table, one when none is known); they take the same until it is said otherwise. */
export function startCompose(menu, guests = 1) {
	const count = guestCount(guests);
	return {
		guests: count,
		same: true,
		picks: Array.from({ length: count }, () => freshPicks(menu)),
	};
}

/** Put the first guest's choices on every other guest (they take the same). */
function mirror(state) {
	for (let guest = 1; guest < state.guests; guest += 1)
		state.picks[guest] = copyOf(state.picks[0]);
}

/** Change the number of guests: a guest added starts from the first one's choices when they take the same, else from nothing but what is served to everyone. */
export function setGuests(state, menu, value) {
	const count = guestCount(value);
	while (state.picks.length < count) {
		state.picks.push(state.same ? copyOf(state.picks[0]) : freshPicks(menu));
	}
	state.picks.length = count;
	state.guests = count;
	return state;
}

/** Whether the guests take the same: turning it on puts the first guest's choices on all of them. */
export function setSame(state, menu, same) {
	state.same = !!same;
	if (state.same) mirror(state);
	return state;
}

/** A touch on a dish. One dish to take: the touch chooses it. Several: a touch takes it or gives it back, and one more than the course asks for replaces the oldest. */
export function togglePick(state, menu, guest, courseName, code) {
	const course = (menu.courses || []).find((c) => c.course_name === courseName);
	if (!course || servedToAll(course) || !course.items.some((dish) => dish.item === code))
		return state;
	const target = state.same ? 0 : guest;
	const picks = state.picks[target];
	if (!picks) return state;
	const need = needOf(course);
	const list = picks[courseName];
	if (need === 1) {
		picks[courseName] = [code];
	} else if (list.includes(code)) {
		picks[courseName] = list.filter((picked) => picked !== code);
	} else {
		picks[courseName] = [...(list.length >= need ? list.slice(1) : list), code];
	}
	if (state.same) mirror(state);
	return state;
}

/** What is still to choose: [{ guest, course }], one entry per course a guest has not filled (when they take the same, the first guest's only). */
export function missingOf(state, menu) {
	const missing = [];
	const guests = state.same ? 1 : state.guests;
	for (let guest = 0; guest < guests; guest += 1) {
		for (const course of menu.courses || []) {
			if ((state.picks[guest]?.[course.course_name] || []).length < needOf(course)) {
				missing.push({ guest, course: course.course_name });
			}
		}
	}
	return missing;
}

export function isComplete(state, menu) {
	return (menu.courses || []).length > 0 && missingOf(state, menu).length === 0;
}

/** What the guests owe for the menu: its price for each of them, to the cent. */
export function totalOf(menu, state) {
	const cents = Math.round(Number(menu.price || 0) * 100);
	return (cents * state.guests) / 100;
}

/**
 * The cart lines of the menu: one line per dish, in the order of the menu, for each guest. The first line of a guest carries the price of the menu
 * and the others go in at 0, so the ticket totals right; all the lines of a guest share a `menu_group` (made by `groupOf(guestNumber)`), which
 * lets the note show them as one line.
 *
 * @param {Object} menu - The menu as the till reads it (get_active_menus)
 * @param {Object} state - The composing state
 * @param {(guest: number) => string} groupOf - Makes the group of a guest's lines, unique on the order
 */
export function linesOf(menu, state, groupOf) {
	const lines = [];
	for (let guest = 0; guest < state.guests; guest += 1) {
		const group = groupOf(guest + 1);
		let first = true;
		for (const course of menu.courses || []) {
			const picked = state.picks[state.same ? 0 : guest]?.[course.course_name] || [];
			for (const dish of course.items.filter((d) => picked.includes(d.item))) {
				lines.push({
					item_code: dish.item,
					item_name: dish.item_name,
					// The units of the item, as get_active_menus answers them: the cart line is made in the unit of the item
					stock_uom: dish.stock_uom,
					item_uoms: dish.item_uoms,
					course_name: course.course_name,
					menu_name: menu.menu_name,
					menu_price: menu.price,
					menu_group: group,
					is_menu_item: true,
					price_override: first ? menu.price : 0,
				});
				first = false;
			}
		}
	}
	return lines;
}
