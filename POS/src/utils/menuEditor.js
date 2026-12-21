//// Neoffice — added file (no upstream equivalent). The rules of the menu editor of the till (13.12.2026): what a draft menu is, how the days
//// of a dish are toggled, and what must be settled before a menu may be saved. The server checks the same things (menu_edit.py); this is
//// the quick answer on the screen. A dish with no day is offered every day; the seven days are the same thing (the server stores them as none).

export const WEEK = [1, 2, 3, 4, 5, 6, 7];
export const MOST_COURSES = 8;
// The server refuses a dearer menu (menu_edit.MOST_PRICE): a typed 99999999999999999999 is a slip, said here before the save
export const MOST_PRICE = 100000;
// The server refuses a menu that asks for more guests than a table holds (menu_edit.MOST_GUESTS)
export const MOST_GUESTS = 99;

/**
 * The amount a manager typed: 0 for an empty field, the number for « 4.50 » or « 4,50 » (a thousands mark is let through), and NaN
 * for anything else. A field that reads « 1e » is a mistake to say, never an amount of zero (tester, 14.12.2026).
 */
export function amountOf(typed) {
	if (typed === null || typed === undefined) return 0;
	if (typeof typed === "number") return typed;
	const text = String(typed).replace(/['’\s]/g, "").replace(",", ".");
	if (!text) return 0;
	return /^-?(\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : Number.NaN;
}

/** A menu as the editor holds it: the server's shape, without what is only the server's. */
export function draftOf(menu) {
	return {
		name: menu?.name || null,
		menu_name: menu?.menu_name || "",
		price: menu?.price ?? "",
		description: menu?.description || "",
		// A new menu starts on: « Proposé à la caisse » is what the manager expects of a menu he creates (the tester found a saved menu
		// the till did not offer). The server still refuses a menu that is on with no course, so it waits for its first dish.
		is_active: menu ? !!menu.is_active : true,
		// Of the card (one price per guest, a page of its own at the till) or of the day (a choice in each course, the dishes of the day)
		is_card_menu: !!menu?.is_card_menu,
		// When the menu is served (days of the week, Monday = 1; hours as « 19:00 ») and the fewest guests: none of them is every day,
		// every hour, any number of guests
		days: [...(menu?.days || [])],
		served_from: menu?.served_from || "",
		served_to: menu?.served_to || "",
		min_guests: menu?.min_guests || "",
		//// Neoffice — how many of the menu the kitchen makes in a service, to start from: none is any number (21.12.2026)
		portions_per_service: menu?.portions_per_service || "",
		available_from: menu?.available_from || "",
		available_to: menu?.available_to || "",
		// Whether the card being edited holds the menu: a menu reaches the till only by a row of a card
		on_card: !!menu?.on_card,
		// What the menu says when a guest wants another dish (layer 3b)
		dish_change: menu?.dish_change || "Not allowed",
		courses: (menu?.courses || []).map((course) => ({
			course_name: course.course_name,
			// How many of its dishes a guest takes: one, unless the menu says more
			choose: course.choose || 1,
			items: course.items.map((dish) => ({
				item: dish.item,
				item_name: dish.item_name || dish.item,
				days: [...(dish.days || [])],
				// What a guest pays more than the menu when he takes the dish: shown empty when there is none
				supplement: Number(dish.supplement) > 0 ? Number(dish.supplement) : "",
			})),
		})),
	};
}

/** What the server is sent: the draft, with its courses in the order on the screen. */
export function payloadOf(draft) {
	return {
		name: draft.name || undefined,
		menu_name: draft.menu_name.trim(),
		price: Number(draft.price),
		description: draft.description.trim(),
		is_active: draft.is_active ? 1 : 0,
		is_card_menu: draft.is_card_menu ? 1 : 0,
		days: normalDays(draft.days),
		served_from: draft.served_from || "",
		served_to: draft.served_to || "",
		min_guests: Number(draft.min_guests) || 0,
		portions_per_service: Number(draft.portions_per_service) || 0,
		available_from: draft.available_from || null,
		available_to: draft.available_to || null,
		on_card: draft.on_card ? 1 : 0,
		dish_change: draft.dish_change,
		courses: draft.courses.map((course) => ({
			course_name: course.course_name.trim(),
			choose: course.choose || 1,
			items: course.items.map((dish) => ({
				item: dish.item,
				days: normalDays(dish.days),
				supplement: amountOf(dish.supplement) || 0,
			})),
		})),
	};
}

/** The days a dish names, sorted; the seven days (or none) are every day, which is written as none. */
export function normalDays(days) {
	const kept = [...new Set((days || []).filter((day) => WEEK.includes(day)))].sort(
		(a, b) => a - b
	);
	return kept.length === WEEK.length ? [] : kept;
}

export function offeredEveryDay(days) {
	return normalDays(days).length === 0;
}

export function offeredOn(days, day) {
	return offeredEveryDay(days) || normalDays(days).includes(day);
}

/** A day lit or put out on a dish; the list stays as the cashier made it until the menu is saved (seven lit days read « every day »). */
export function toggleDay(days, day) {
	const now = days || [];
	return (now.includes(day) ? now.filter((d) => d !== day) : [...now, day]).sort(
		(a, b) => a - b
	);
}

export function addCourse(draft) {
	if (draft.courses.length >= MOST_COURSES) return false;
	draft.courses.push({ course_name: "", choose: 1, items: [] });
	return true;
}

export function removeCourse(draft, index) {
	draft.courses.splice(index, 1);
}

export function moveCourse(draft, index, step) {
	const target = index + step;
	if (target < 0 || target >= draft.courses.length) return false;
	const [course] = draft.courses.splice(index, 1);
	draft.courses.splice(target, 0, course);
	return true;
}

/** A dish put in a course: once only. */
export function addDish(course, dish) {
	if (course.items.some((row) => row.item === dish.item)) return false;
	course.items.push({
		item: dish.item,
		item_name: dish.item_name || dish.item,
		days: [],
		supplement: "",
	});
	return true;
}

export function removeDish(course, index) {
	course.items.splice(index, 1);
	// A guest cannot take more dishes than the course holds
	if ((course.choose || 1) > Math.max(1, course.items.length))
		course.choose = Math.max(1, course.items.length);
}

/** The dishes a guest takes in a course: a whole number from one to the dishes the course holds (anything else becomes one). Returns what was kept. */
export function setChoose(course, value) {
	const number = Number(value);
	if (!Number.isInteger(number) || number < 1) {
		course.choose = 1;
	} else {
		course.choose = Math.min(number, Math.max(1, course.items.length));
	}
	return course.choose;
}

/** What a dish costs more than the menu, as typed: none (empty), or an amount of zero or more; the code of what is wrong, else null. */
function supplementProblemOf(dish, course) {
	const number = amountOf(dish.supplement);
	if (!Number.isFinite(number) || number < 0) return "supplement";
	if (number > MOST_PRICE) return "supplement-high";
	// Nobody chooses a dish served to everyone: what it costs more belongs in the price of the menu
	if (number > 0 && course.items.length === 1) return "supplement-alone";
	return null;
}

/** Whether what is typed for the fewest guests is none, or a whole number of guests a table can hold. */
function guestsAreFine(value) {
	if (value === "" || value === null || value === undefined) return true;
	const number = Number(value);
	return Number.isInteger(number) && number >= 0 && number <= MOST_GUESTS;
}

//// Neoffice — the most menus a service can start from (21.12.2026)
export const MOST_PER_SERVICE = 9999;

/** Whether what is typed for the menus per service is none, or a whole number. */
function perServiceIsFine(value) {
	if (value === "" || value === null || value === undefined) return true;
	const number = Number(value);
	return Number.isInteger(number) && number >= 0 && number <= MOST_PER_SERVICE;
}

/** The first thing that keeps the draft from being saved, as a code the window words; null when it may be saved. */
export function problemOf(draft) {
	if (!draft.menu_name.trim()) return "name";
	if (!(Number(draft.price) > 0)) return "price";
	if (Number(draft.price) > MOST_PRICE) return "price-high";
	if (draft.available_from && draft.available_to && draft.available_from > draft.available_to)
		return "dates";
	if (draft.served_from && draft.served_from === draft.served_to) return "hours-same";
	if (!guestsAreFine(draft.min_guests)) return "guests";
	if (!perServiceIsFine(draft.portions_per_service)) return "per-service";
	const seen = new Set();
	for (const course of draft.courses) {
		const name = course.course_name.trim().toLowerCase();
		if (!name) return "course-name";
		if (seen.has(name)) return "course-twice";
		seen.add(name);
		if (course.items.length === 0) return "course-empty";
		if ((course.choose || 1) > course.items.length) return "choose-high";
		for (const dish of course.items) {
			const wrong = supplementProblemOf(dish, course);
			if (wrong) return wrong;
		}
	}
	if (draft.is_active && draft.courses.length === 0) return "no-course";
	return null;
}

/** The name of the dish whose supplement is the draft's problem (`code` as `problemOf` answers it), else an empty text. */
export function problemDishOf(draft, code) {
	if (!String(code || "").startsWith("supplement")) return "";
	for (const course of draft.courses) {
		for (const dish of course.items) {
			if (supplementProblemOf(dish, course) === code) return dish.item_name || dish.item;
		}
	}
	return "";
}

/** Whether the draft differs from the menu as it was read (or from nothing, for a new menu). */
export function isChanged(draft, saved, onCardByDefault = false) {
	const base = draftOf(saved);
	// A menu not written yet starts on the card being edited, so that is not a change
	if (!saved) base.on_card = onCardByDefault;
	// What is typed for the fewest guests and is no number is a change, whatever the payload makes of it (it would read as no minimum)
	if (!guestsAreFine(draft.min_guests)) return true;
	if (!perServiceIsFine(draft.portions_per_service)) return true;
	// The same for a supplement that is no amount: the payload would read it as none
	if (draft.courses.some((course) => course.items.some((dish) => Number.isNaN(amountOf(dish.supplement))))) return true;
	return JSON.stringify(payloadOf(draft)) !== JSON.stringify(payloadOf(base));
}
