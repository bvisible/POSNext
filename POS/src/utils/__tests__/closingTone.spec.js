/**
 * //// Neoffice — added file (no upstream equivalent). The colour of the closing's main button and of its net variance (20.12.2026): grey
 * //// until everything is counted, then green when the count balances and red when it does not. A till that counts blind never shows the
 * //// variance, so its button must not show it either.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (s, args) =>
		args ? String(s).replace(/\{(\d+)\}/g, (m, i) => args[i] ?? m) : s;
});
import { closingHint, closingTone, varianceTone } from "../closingTone";

describe("the tone of the closing button", () => {
	it("is grey while something is not counted yet, whatever the figures say", () => {
		expect(closingTone({ ready: false, difference: 0 })).toBe("idle");
		expect(closingTone({ ready: false, difference: -40 })).toBe("idle");
	});

	it("is green when everything is counted and the count balances", () => {
		expect(closingTone({ ready: true, difference: 0 })).toBe("balanced");
	});

	it("is red when everything is counted and the count is over or short", () => {
		expect(closingTone({ ready: true, difference: -3.5 })).toBe("gap");
		expect(closingTone({ ready: true, difference: 12 })).toBe("gap");
	});

	it("never tells the variance to a till that counts blind: ink once counted, grey before", () => {
		expect(closingTone({ ready: true, difference: -3.5, blind: true })).toBe("ink");
		expect(closingTone({ ready: true, difference: 0, blind: true })).toBe("ink");
		expect(closingTone({ ready: false, difference: 0, blind: true })).toBe("idle");
	});
});

describe("the tone of a variance", () => {
	it("tells balanced, over and short, and takes a float residue for a balance", () => {
		expect(varianceTone(0)).toBe("balanced");
		expect(varianceTone(0.001)).toBe("balanced");
		expect(varianceTone(-0.004)).toBe("balanced");
		expect(varianceTone(5)).toBe("over");
		expect(varianceTone(-5)).toBe("short");
	});
});

// The sentence under the button says why it is grey, green or red (20.12.2026): the person must never have to guess.
describe("the sentence under the closing button", () => {
	const fmt = (value) => `CHF ${value.toFixed(2)}`;

	it("says how many amounts are still to enter while the button is grey", () => {
		expect(closingHint({ tone: "idle", missing: 2, format: fmt })).toEqual({
			text: "2 amounts left to enter",
			tone: "muted",
		});
		expect(closingHint({ tone: "idle", missing: 1, format: fmt }).text).toBe("1 amount left to enter");
	});

	it("says everything is counted and right when the button is green", () => {
		expect(closingHint({ tone: "balanced", format: fmt })).toEqual({
			text: "✓ Everything is counted and right",
			tone: "ok",
		});
	});

	it("says the variance, and that closing with it is allowed, when the button is red", () => {
		expect(closingHint({ tone: "gap", difference: -2.9, format: fmt })).toEqual({
			text: "Net variance CHF -2.90: count again, or close with the variance",
			tone: "bad",
		});
	});

	it("says why the button stays black when the till hides the expected amounts, and tells no variance", () => {
		const hint = closingHint({ tone: "ink", difference: -2.9, format: fmt });
		expect(hint).toEqual({
			text: "The expected amounts are hidden: the variance shows after the closing",
			tone: "muted",
		});
		expect(hint.text).not.toContain("2.90");
	});
});
