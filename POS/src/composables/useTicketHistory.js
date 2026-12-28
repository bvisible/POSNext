//// Neoffice — added file (no upstream equivalent). The tickets of the till as its history lists them, searched on the server over all of them (asked on
//// 28.12.2026: the window searched the tickets it had loaded; what was typed reached the server a field too late, and « Load More » emptied the list).
//// The server side is pos_next/api/ticket_history.py.
import { computed, onScopeDispose, ref } from "vue";
import { call } from "@/utils/apiWrapper";
import { logger } from "@/utils/logger";

const log = logger.create("TicketHistory");
export const PAGE = 30;
// The most the server gives in one answer (ticket_history.PAGE_MAX)
const MOST = 200;
const TYPING = 300;

/** A day of this device's calendar as the server writes it: « 2026-12-28 ». */
export function isoDay(date) {
	const two = (number) => String(number).padStart(2, "0");
	return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** The first and the last day of a period: "" (all), "today", "week" (seven days, today with them), "day" (the one chosen). */
export function daysOfPeriod(period, day = "", now = new Date()) {
	if (period === "today") return { from_date: isoDay(now), to_date: isoDay(now) };
	if (period === "week") {
		const first = new Date(now);
		first.setDate(first.getDate() - 6);
		return { from_date: isoDay(first), to_date: isoDay(now) };
	}
	if (period === "day" && day) return { from_date: day, to_date: day };
	return {};
}

/**
 * @param {() => string} getProfile the till
 * @param {{ toReturn?: () => boolean, onPage?: (tickets: Object[]) => void }} options `toReturn`: only the sales a customer may bring back; `onPage`: told of each page read
 */
export function useTicketHistory(getProfile, { toReturn = () => false, onPage = () => {} } = {}) {
	const tickets = ref([]);
	const found = ref(0);
	const modes = ref([]);
	const search = ref("");
	const mode = ref("");
	const period = ref("");
	const day = ref("");
	// "" | "reading" (a new answer is on its way) | "more" (the next page is) | "failed"
	const state = ref("");
	// What the tickets on screen were found by: what is typed runs ahead of it
	const foundBy = ref("");
	const hasMore = computed(() => tickets.value.length < found.value);
	let last = 0;
	let typing = null;

	async function ask(offset, limit) {
		const mine = ++last;
		const words = search.value.trim();
		state.value = offset ? "more" : "reading";
		try {
			const answer = await call("pos_next.api.ticket_history.get_tickets", {
				pos_profile: getProfile(),
				search: words || undefined,
				mode_of_payment: mode.value || undefined,
				...daysOfPeriod(period.value, day.value),
				to_return: toReturn() ? 1 : 0,
				limit,
				offset,
			});
			// Another question was asked since: its answer is the one to show
			if (mine !== last) return;
			const said = answer?.message ?? answer ?? {};
			const page = said.tickets || [];
			const known = new Set(offset ? tickets.value.map((ticket) => ticket.name) : []);
			// A sale made while one reads pushes the pages down by one: a ticket already listed is not listed twice
			tickets.value = offset ? [...tickets.value, ...page.filter((ticket) => !known.has(ticket.name))] : page;
			// A page that brings nothing ends the list, whatever was counted
			found.value = offset && !page.length ? tickets.value.length : said.found ?? tickets.value.length;
			modes.value = said.modes || modes.value;
			foundBy.value = words;
			state.value = "";
			onPage(page);
		} catch (error) {
			if (mine !== last) return;
			log.warn("The tickets could not be read:", error);
			state.value = "failed";
		}
	}

	/** Reads the list from its top; `same`: as many tickets as are on screen, after one of them changed. */
	function read({ same = false } = {}) {
		clearTimeout(typing);
		if (!getProfile()) return Promise.resolve();
		return ask(0, same ? Math.min(MOST, Math.max(PAGE, tickets.value.length)) : PAGE);
	}
	function more() {
		if (state.value === "reading" || state.value === "more" || !hasMore.value) return Promise.resolve();
		return ask(tickets.value.length, PAGE);
	}
	function forget() {
		clearTimeout(typing);
		last++;
		tickets.value = [];
		found.value = 0;
		search.value = "";
		mode.value = "";
		period.value = "";
		day.value = "";
		state.value = "";
		foundBy.value = "";
	}

	/** The words changed: the server is asked once the typing rests. */
	function type(words) {
		search.value = words;
		clearTimeout(typing);
		typing = setTimeout(read, TYPING);
	}
	function pickMode(name) {
		mode.value = name;
		return read();
	}
	/** « A date » (`day`) waits for the date. */
	function pickPeriod(name, date = "") {
		period.value = name;
		day.value = date;
		return name === "day" && !date ? Promise.resolve() : read();
	}
	onScopeDispose(() => clearTimeout(typing));

	return { tickets, found, modes, search, mode, period, day, state, foundBy, hasMore, read, more, type, pickMode, pickPeriod, forget };
}
