/**
 * //// Neoffice — added file (no upstream equivalent). The list of the tickets of a session, searched and filtered in the till (14.12.2026):
 * what a person types (a time, an amount, a number, a customer, a table, a cashier, a payment mode) and what they pick (a mode, a cashier).
 */
import { describe, expect, it } from "vitest";
import { filterTickets, hasMode, matchesSearch, summarize } from "../shiftTickets";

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
