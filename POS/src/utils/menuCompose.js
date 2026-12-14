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
		//// Neoffice — what was changed for a guest (another dish, another amount): { course: { dish of the course: change } } (layer 3b, 14.12.2026)
		changes: Array.from({ length: count }, () => ({})),
	};
}

const copyOfChanges = (changes) =>
	Object.fromEntries(
		Object.entries(changes || {}).map(([course, byDish]) => [
			course,
			Object.fromEntries(
				Object.entries(byDish).map(([code, change]) => [code, { ...change }])
			),
		])
	);

/** Put the first guest's choices on every other guest (they take the same). */
function mirror(state) {
	for (let guest = 1; guest < state.guests; guest += 1) {
		state.picks[guest] = copyOf(state.picks[0]);
		state.changes[guest] = copyOfChanges(state.changes[0]);
	}
}

/** A change stays only while the dish it changes is taken. */
function dropUnpicked(state, guest) {
	for (const [course, byDish] of Object.entries(state.changes[guest] || {})) {
		for (const code of Object.keys(byDish)) {
			if (!state.picks[guest][course]?.includes(code)) delete byDish[code];
		}
	}
}

/** Change the number of guests: a guest added starts from the first one's choices when they take the same, else from nothing but what is served to everyone. */
export function setGuests(state, menu, value) {
	const count = guestCount(value);
	while (state.picks.length < count) {
		state.picks.push(state.same ? copyOf(state.picks[0]) : freshPicks(menu));
		state.changes.push(state.same ? copyOfChanges(state.changes[0]) : {});
	}
	state.picks.length = count;
	state.changes.length = count;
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
	dropUnpicked(state, target);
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

//// Neoffice — layer 3 of the gastro menus (13.12.2026): a dish may cost more than the menu (a supplement), in cents so that nothing drifts.
/** What a dish costs more than the menu, to the cent: zero when the dish says nothing, or something that is no amount. */
export function supplementOf(dish) {
	const amount = Number(dish?.supplement);
	return Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : 0;
}

/**
 * What the till charges for a dish of a course as served today: its supplement when the guest has a choice, nothing when the
 * course holds that dish alone (a dish nobody chooses has no supplement, tester, 14.12.2026).
 */
export function chargedSupplement(course, dish) {
	return servedToAll(course) ? 0 : supplementOf(dish);
}

const centsOf = (amount) => Math.round(amount * 100);

/** The dishes a guest takes, in the order of the menu: [{ course, dish }]. */
function takenBy(menu, state, guest) {
	const picks = state.picks?.[state.same ? 0 : guest] || {};
	const taken = [];
	for (const course of menu.courses || []) {
		const picked = picks[course.course_name] || [];
		for (const dish of (course.items || []).filter((d) => picked.includes(d.item)))
			taken.push({ course, dish });
	}
	return taken;
}

//// Neoffice — another dish, or another amount, for a guest (layer 3b, 14.12.2026)
/** What was changed for a guest on a dish of a course: another dish (`to`), the amount (`supplement`), a note for the kitchen; or null. */
export function changeOf(state, guest, courseName, code) {
	return state.changes?.[state.same ? 0 : guest]?.[courseName]?.[code] || null;
}

/** Write (or take back, with nothing) the change of a dish for a guest; for everyone when they take the same. */
export function setChange(state, guest, courseName, code, change) {
	const target = state.same ? 0 : guest;
	const byCourse = (state.changes[target] ||= {});
	const byDish = (byCourse[courseName] ||= {});
	if (change) byDish[code] = change;
	else delete byDish[code];
	if (state.same) mirror(state);
	return state;
}

/** What the till charges a guest for a dish of a course: the agreed amount where one was set, else what the menu says. */
export function supplementFor(state, guest, course, dish) {
	const change = changeOf(state, guest, course.course_name, dish.item);
	return change ? supplementOf(change) : chargedSupplement(course, dish);
}

/** What the dishes a guest takes cost more than the menu. */
export function supplementsOfGuest(menu, state, guest) {
	const cents = takenBy(menu, state, guest).reduce(
		(sum, { course, dish }) => sum + centsOf(supplementFor(state, guest, course, dish)),
		0
	);
	return cents / 100;
}

/** What the guests owe for the menu: its price for each of them, and what the dishes they take cost more, to the cent. */
export function totalOf(menu, state) {
	let cents = centsOf(Number(menu.price || 0)) * state.guests;
	if (state.picks) {
		for (let guest = 0; guest < state.guests; guest += 1)
			cents += centsOf(supplementsOfGuest(menu, state, guest));
	}
	return cents / 100;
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
				const supplement = supplementFor(state, guest, course, dish);
				const change = changeOf(state, guest, course.course_name, dish.item);
				const served = change?.to || dish;
				lines.push({
					item_code: served.item,
					item_name: served.item_name,
					// The units of the item, as get_active_menus answers them: the cart line is made in the unit of the item
					stock_uom: served.stock_uom,
					item_uoms: served.item_uoms,
					// What the kitchen is told of a change
					...(change?.to ? { replaces: dish.item_name } : {}),
					...(change?.note ? { kitchen_note: change.note } : {}),
					course_name: course.course_name,
					menu_name: menu.menu_name,
					menu_price: menu.price,
					menu_group: group,
					is_menu_item: true,
					// The price of the menu rides on the first line of the guest, what a dish costs more on its own line
					price_override:
						Math.round(((first ? Number(menu.price || 0) : 0) + supplement) * 100) /
						100,
					...(supplement ? { menu_supplement: supplement } : {}),
				});
				first = false;
			}
		}
	}
	return lines;
}
