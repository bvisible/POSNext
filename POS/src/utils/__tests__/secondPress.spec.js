/** //// Neoffice — added file (no upstream equivalent). The second press of a double click is not an answer to what the button has just become. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSecondPress } from "../secondPress";

describe("a button that has just changed its role", () => {
	beforeEach(() => vi.useFakeTimers({ toFake: ["performance"] }));
	afterEach(() => vi.useRealTimers());

	it("takes a press at any time while it has not changed", () => {
		expect(useSecondPress().isTooSoon()).toBe(false);
	});

	it("takes none for a moment, then the next one", () => {
		const button = useSecondPress();
		button.changed();
		vi.advanceTimersByTime(300);
		expect(button.isTooSoon()).toBe(true);
		vi.advanceTimersByTime(600);
		expect(button.isTooSoon()).toBe(false);
	});

	it("goes by the moment the finger came down, not by the one the page hears of it", () => {
		const button = useSecondPress();
		button.changed();
		vi.advanceTimersByTime(5_000);
		expect(button.isTooSoon({ timeStamp: 120 })).toBe(true);
		expect(button.isTooSoon({ timeStamp: 4_900 })).toBe(false);
	});

	it("never takes a key held down", () => {
		const button = useSecondPress();
		button.changed();
		for (let i = 0; i < 100; i += 1) {
			vi.advanceTimersByTime(40);
			expect(button.isTooSoon()).toBe(true);
		}
	});
});
