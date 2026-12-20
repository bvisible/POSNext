/**
 * //// Neoffice — added file (no upstream equivalent). The list of the tickets of a session, searched and filtered in the till (14.12.2026):
 * what a person types (a time, an amount, a number, a customer, a table, a cashier, a payment mode) and what they pick (a mode, a cashier).
 */
import { describe, expect, it } from "vitest";
import {
	dateRange,
	daysOf,
	filterTickets,
	formatTicketDate,
	hasMode,
	matchesSearch,
	sortTickets,
	summarize,
} from "../shiftTickets";

const ticket = (name, overrides = {}) => ({
	name,
	user: "ana@example.test",
	cashier: "Ana Keller",
	date: "2026-12-13",
	time: "12:05",
	customer: "Walk-in",
	table: "",
	total: 30,
	tips: 0,
	is_return: 0,
	return_against: "",
	payments: [{ mode_of_payment: "Cash", amount: 30, online: false }],
	...overrides,
});

const tickets = [
	ticket("INV-0001", {
		time: "11:40",
		total: 45.5,
		payments: [{ mode_of_payment: "Card", amount: 45.5 }],
	}),
	ticket("INV-0002", { time: "12:05", customer: "Marta Rossi", table: "T4" }),
	ticket("INV-0003", {
		time: "14:32",
		user: "bob@example.test",
		cashier: "Bob Meier",
		total: 145.5,
		tips: 5,
		payments: [
			{ mode_of_payment: "Cash", amount: 100 },
			{ mode_of_payment: "Card", amount: 45.5 },
		],
	}),
];

const names = (list) => list.map((t) => t.name);

describe("searching the tickets of a session", () => {
	it("finds a ticket by the start of its time", () => {
		expect(names(filterTickets(tickets, { term: "14:3" }))).toEqual(["INV-0003"]);
		expect(names(filterTickets(tickets, { term: "12:0" }))).toEqual(["INV-0002"]);
	});

	it("finds a ticket by an amount, in a total, a tip or a payment, with a comma as well as a point", () => {
		expect(names(filterTickets(tickets, { term: "45.5" }))).toEqual(["INV-0001", "INV-0003"]);
		expect(names(filterTickets(tickets, { term: "45,5" }))).toEqual(["INV-0001", "INV-0003"]);
		expect(names(filterTickets(tickets, { term: "145" }))).toEqual(["INV-0003"]);
		// the tip of 5.00 is an amount of the ticket too
		expect(names(filterTickets(tickets, { term: "5.00" }))).toEqual(["INV-0003"]);
	});

	it("finds a ticket by its number, its customer, its table, its cashier or a payment mode", () => {
		expect(names(filterTickets(tickets, { term: "0002" }))).toEqual(["INV-0002"]);
		expect(names(filterTickets(tickets, { term: "marta" }))).toEqual(["INV-0002"]);
		expect(names(filterTickets(tickets, { term: "t4" }))).toEqual(["INV-0002"]);
		expect(names(filterTickets(tickets, { term: "meier" }))).toEqual(["INV-0003"]);
		expect(names(filterTickets(tickets, { term: "card" }))).toEqual(["INV-0001", "INV-0003"]);
	});

	it("wants every word of the search: a time and an amount together", () => {
		expect(names(filterTickets(tickets, { term: "card 45.5" }))).toEqual([
			"INV-0001",
			"INV-0003",
		]);
		expect(names(filterTickets(tickets, { term: "card 11:4" }))).toEqual(["INV-0001"]);
		expect(names(filterTickets(tickets, { term: "card 12:0" }))).toEqual([]);
	});

	it("answers an empty search with every ticket", () => {
		expect(filterTickets(tickets, { term: "  " })).toHaveLength(3);
		expect(matchesSearch(tickets[0], "")).toBe(true);
	});
});

describe("filtering the tickets of a session", () => {
	it("keeps the tickets with a payment of the mode, a ticket paid in two modes being in both", () => {
		expect(names(filterTickets(tickets, { mode: "Card" }))).toEqual(["INV-0001", "INV-0003"]);
		expect(names(filterTickets(tickets, { mode: "Cash" }))).toEqual(["INV-0002", "INV-0003"]);
		expect(hasMode(tickets[2], "Cash")).toBe(true);
		expect(hasMode(tickets[0], "Cash")).toBe(false);
	});

	it("keeps the tickets of one cashier", () => {
		expect(names(filterTickets(tickets, { user: "bob@example.test" }))).toEqual(["INV-0003"]);
	});

	it("combines a mode, a cashier and a search", () => {
		const filters = { mode: "Card", user: "ana@example.test", term: "11:" };
		expect(names(filterTickets(tickets, filters))).toEqual(["INV-0001"]);
	});
});

describe("what the list in front of the person adds up to", () => {
	it("adds the totals, the tips and what each mode took", () => {
		expect(summarize(tickets)).toEqual({
			count: 3,
			total: 221,
			tips: 5,
			byMode: { Card: 91, Cash: 130 },
		});
	});

	it("adds only the tickets left by the filter, so that a mode's amount can be held against the terminal's own total", () => {
		expect(summarize(filterTickets(tickets, { mode: "Card" })).byMode.Card).toBe(91);
		expect(summarize([])).toEqual({ count: 0, total: 0, tips: 0, byMode: {} });
	});

	it("counts a return as the negative amount it is", () => {
		const back = ticket("INV-0004", {
			is_return: 1,
			total: -30,
			payments: [{ mode_of_payment: "Cash", amount: -30 }],
		});
		expect(summarize([tickets[1], back])).toMatchObject({ total: 0, byMode: { Cash: 0 } });
	});
});

// A closing can cover several days: the date is read, searched, picked and sorted on, as well as the time (20.12.2026)
const onTwoDays = [
	ticket("INV-0101", { date: "2026-12-19", time: "09:15", total: 22, cashier: "Bob Meier", user: "bob@example.test" }),
	ticket("INV-0102", { date: "2026-12-20", time: "13:37", total: 2.9 }),
	ticket("INV-0103", { date: "2026-12-19", time: "18:12", total: 45.5 }),
	ticket("INV-0104", { date: "2026-12-20", time: "13:37", total: 26 }),
];

describe("the date of a ticket", () => {
	it("is written day, month, year, whatever the language of the till", () => {
		expect(formatTicketDate("2026-12-20")).toBe("20.12.2026");
		expect(formatTicketDate("2026-01-05")).toBe("05.01.2026");
		expect(formatTicketDate("")).toBe("");
		expect(formatTicketDate(undefined)).toBe("");
	});

	it("is found by what a person types of it: « 20.12 », « 19.12.2026 »", () => {
		expect(filterTickets(onTwoDays, { term: "20.12" }).map((t) => t.name)).toEqual(["INV-0102", "INV-0104"]);
		expect(filterTickets(onTwoDays, { term: "19.12.2026" }).map((t) => t.name)).toEqual(["INV-0101", "INV-0103"]);
	});

	it("narrows the list to one day when a day is picked", () => {
		expect(filterTickets(onTwoDays, { date: "2026-12-19" }).map((t) => t.name)).toEqual(["INV-0101", "INV-0103"]);
		expect(filterTickets(onTwoDays, { date: "" })).toHaveLength(4);
	});

	it("lists the days of the tickets, the newest first, each once", () => {
		expect(daysOf(onTwoDays)).toEqual(["2026-12-20", "2026-12-19"]);
		expect(daysOf([])).toEqual([]);
	});

	it("gives the first and the last day of a list", () => {
		expect(dateRange(onTwoDays)).toEqual({ from: "2026-12-19", to: "2026-12-20" });
		expect(dateRange([onTwoDays[1]])).toEqual({ from: "2026-12-20", to: "2026-12-20" });
		expect(dateRange([])).toEqual({ from: "", to: "" });
	});
});

describe("sorting the tickets of a session", () => {
	const names = (list) => list.map((t) => t.name);

	it("puts the newest first by default: by day, then by time, then by number", () => {
		expect(names(sortTickets(onTwoDays))).toEqual(["INV-0104", "INV-0102", "INV-0103", "INV-0101"]);
	});

	it("puts the oldest first when the direction is ascending", () => {
		expect(names(sortTickets(onTwoDays, { key: "date", dir: "asc" }))).toEqual([
			"INV-0101",
			"INV-0103",
			"INV-0102",
			"INV-0104",
		]);
	});

	it("sorts by total as numbers, not as text", () => {
		expect(names(sortTickets(onTwoDays, { key: "total", dir: "desc" }))).toEqual([
			"INV-0103",
			"INV-0104",
			"INV-0101",
			"INV-0102",
		]);
		expect(names(sortTickets(onTwoDays, { key: "total", dir: "asc" }))[0]).toBe("INV-0102");
	});

	it("sorts by number and by cashier, keeping the newest first inside a cashier", () => {
		expect(names(sortTickets(onTwoDays, { key: "number", dir: "asc" }))).toEqual([
			"INV-0101",
			"INV-0102",
			"INV-0103",
			"INV-0104",
		]);
		const byCashier = sortTickets(onTwoDays, { key: "cashier", dir: "asc" });
		expect(byCashier[0].cashier).toBe("Ana Keller");
		expect(names(byCashier).slice(0, 3)).toEqual(["INV-0104", "INV-0102", "INV-0103"]);
		expect(names(byCashier)[3]).toBe("INV-0101");
	});

	it("leaves the list it was given as it was", () => {
		const before = names(onTwoDays);
		sortTickets(onTwoDays, { key: "total", dir: "asc" });
		expect(names(onTwoDays)).toEqual(before);
	});
});
