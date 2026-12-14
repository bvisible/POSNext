//// Neoffice — added file (no upstream equivalent).
import { describe, expect, it, vi } from "vitest";

import { isClosedSessionError, sessionFate } from "@/utils/closedSession";

const answering = (name) => vi.fn(async () => (name ? { pos_opening_shift: { name } } : null));

describe("a session closed from another screen", () => {
	it("is recognised from the server's refusal, and from no other error", () => {
		expect(isClosedSessionError({ exc_type: "ShiftClosedError" })).toBe(true);
		expect(isClosedSessionError({ exc_type: "ValidationError" })).toBe(false);
		expect(isClosedSessionError(undefined)).toBe(false);
	});

	it("is gone when the server has no open session left", async () => {
		const call = answering(null);

		expect(await sessionFate("SHIFT-1", call)).toBe("gone");
		expect(call).toHaveBeenCalledWith("pos_next.api.shifts.check_opening_shift");
	});

	it("is replaced when another session of the cashier is open", async () => {
		expect(await sessionFate("SHIFT-1", answering("SHIFT-2"))).toBe("replaced");
	});

	it("stays when the server still has it open", async () => {
		expect(await sessionFate("SHIFT-1", answering("SHIFT-1"))).toBe("open");
	});

	it("stays when the server cannot be asked: the sale is queued offline, never lost", async () => {
		const call = vi.fn(async () => {
			throw new TypeError("Failed to fetch");
		});

		expect(await sessionFate("SHIFT-1", call)).toBe("open");
	});

	it("asks nothing where no session is shown", async () => {
		const call = answering(null);

		expect(await sessionFate(null, call)).toBe("open");
		expect(call).not.toHaveBeenCalled();
	});
});
