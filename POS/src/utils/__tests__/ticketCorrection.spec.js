//// Neoffice — added file (no upstream equivalent). The correction of a ticket's payments, worked out in the till (14.12.2026).
import { describe, expect, it, vi } from "vitest";
import {
	correctionState,
	failureSentence,
	modesFor,
	nextRow,
	payloadOf,
	startingRows,
} from "../ticketCorrection";

vi.hoisted(() => {
	globalThis.__ = (s, args) =>
		args ? String(s).replace(/\{(\d+)\}/g, (m, i) => args[i] ?? m) : s;
});

const ticket = (payments) => ({
	name: "INV-1",
	total: payments.reduce((sum, p) => sum + p.amount, 0),
	payments: payments.map((p) => ({ ...p, online: false })),
});
const cash = (amount) => ({ mode_of_payment: "Cash", amount });
const card = (amount) => ({ mode_of_payment: "Card", amount });

describe("starting rows", () => {
	it("starts from what the ticket took, one line per mode", () => {
		expect(startingRows(ticket([card(40), cash(20), card(10)]))).toEqual([
			{ mode_of_payment: "Card", amount: 50 },
			{ mode_of_payment: "Cash", amount: 20 },
		]);
	});

	it("keeps the cents exact where floats would not", () => {
		expect(startingRows(ticket([card(0.1), card(0.2)]))).toEqual([
			{ mode_of_payment: "Card", amount: 0.3 },
		]);
	});
});

describe("modes a line may be set to", () => {
	it("are the till's modes plus the ones the ticket holds", () => {
		expect(modesFor(ticket([card(10)]), ["Cash"]).sort()).toEqual(["Card", "Cash"]);
	});
});

describe("where the typed lines stand", () => {
	it("is valid when another mode takes the same total", () => {
		const t = ticket([cash(30)]);
		const state = correctionState(t, [{ mode_of_payment: "Card", amount: 30 }]);
		expect(state).toMatchObject({
			paid: 30,
			entered: 30,
			difference: 0,
			changed: true,
			valid: true,
		});
	});

	it("is not valid while nothing changed", () => {
		const t = ticket([cash(30)]);
		expect(correctionState(t, startingRows(t))).toMatchObject({
			changed: false,
			valid: false,
		});
	});

	it("says how much is left to place, and how much is too much", () => {
		const t = ticket([cash(60)]);
		expect(
			correctionState(t, [
				{ mode_of_payment: "Card", amount: 40 },
				{ mode_of_payment: "Cash", amount: 10 },
			])
		).toMatchObject({ difference: -10, valid: false });
		expect(correctionState(t, [{ mode_of_payment: "Card", amount: 70 }])).toMatchObject({
			difference: 10,
			valid: false,
		});
	});

	it("counts a split the same as the sum of its parts", () => {
		const t = ticket([card(40), cash(20)]);
		const state = correctionState(t, [
			{ mode_of_payment: "Card", amount: 10 },
			{ mode_of_payment: "Cash", amount: 50 },
		]);
		expect(state).toMatchObject({ paid: 60, entered: 60, valid: true });
	});

	it("is not valid with a line that has no mode or no amount", () => {
		const t = ticket([cash(30)]);
		expect(
			correctionState(t, [
				{ mode_of_payment: "Card", amount: 30 },
				{ mode_of_payment: "", amount: 5 },
			]).valid
		).toBe(false);
		expect(
			correctionState(t, [
				{ mode_of_payment: "Card", amount: 30 },
				{ mode_of_payment: "Cash", amount: 0 },
			]).valid
		).toBe(false);
	});

	it("is not valid with no line at all", () => {
		expect(correctionState(ticket([cash(30)]), []).valid).toBe(false);
	});

	it("takes the same mode typed twice as one line when it compares with what was paid", () => {
		const t = ticket([card(40), cash(20)]);
		expect(
			correctionState(t, [
				{ mode_of_payment: "Card", amount: 15 },
				{ mode_of_payment: "Card", amount: 25 },
				{ mode_of_payment: "Cash", amount: 20 },
			])
		).toMatchObject({ changed: false, valid: false });
	});
});

describe("what is sent", () => {
	it("is one line per mode, with no empty line", () => {
		expect(
			payloadOf([
				{ mode_of_payment: "Card", amount: 15 },
				{ mode_of_payment: "Card", amount: "25.05" },
				{ mode_of_payment: "Cash", amount: 0 },
			])
		).toEqual([{ mode_of_payment: "Card", amount: 40.05 }]);
	});
});

describe("the line to add", () => {
	it("takes the first mode not in use, with no amount when everything is placed", () => {
		const t = ticket([cash(30)]);
		const rows = [{ mode_of_payment: "Cash", amount: 30 }];
		expect(nextRow(t, rows, ["Cash", "Card"])).toEqual({ mode_of_payment: "Card", amount: 0 });
	});

	it("has the amount left to place when a line was lowered", () => {
		const t = ticket([cash(30)]);
		const rows = [{ mode_of_payment: "Cash", amount: 20 }];
		expect(correctionState(t, rows).difference).toBe(-10);
		expect(nextRow(t, rows, ["Cash", "Card"]).amount).toBe(10);
	});
});

describe("what a refused call says", () => {
	const technical = "pos_next.api.ticket_correction.correct_ticket ValidationError";

	it("is the sentence of the server when it gave one, without its markup", () => {
		const failure = Object.assign(new Error(technical), {
			messages: ["<b>The session of this ticket</b> is closed."],
		});
		expect(failureSentence(failure, "Please try again.")).toBe(
			"The session of this ticket is closed."
		);
	});

	it("is read from the server's messages when they are still raw", () => {
		const failure = Object.assign(new Error(technical), {
			_server_messages: JSON.stringify([JSON.stringify({ message: "Not for a cashier." })]),
		});
		expect(failureSentence(failure, "Please try again.")).toBe("Not for a cashier.");
	});

	it("is the caller's own words when there is no sentence, never the method's name", () => {
		expect(failureSentence(new Error(technical), "Please try again.")).toBe(
			"Please try again."
		);
		expect(
			failureSentence(Object.assign(new Error(technical), { messages: [] }), "Again.")
		).toBe("Again.");
		expect(failureSentence(undefined, "Please try again.")).toBe("Please try again.");
	});
});
