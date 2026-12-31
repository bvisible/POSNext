//// Neoffice — added file (no upstream equivalent). What becomes of a report sent to the till's receipt printer (asked on 31.12.2026): the till said « Printed » as soon as the server had
//// queued it. The printer was away, four Z were asked for, and none came out.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { call } = vi.hoisted(() => {
	globalThis.__ = (text, args) =>
		args ? text.replace(/\{(\d+)\}/g, (_, i) => String(args[i])) : text;
	return { call: vi.fn() };
});
vi.mock("@/utils/apiWrapper", () => ({ call }));

const { SLOWLY_MS, STATUS_METHOD, followPaper } = await import("../tillPaper");
const { POLL_MS, POLL_TRIES } = await import("../provisionalTicket");

const OFFLINE = "Printer offline: the ticket will come out when it is back (60 min)";
let said;
let lack;
const follow = (answer = { job_token: "J-1" }) =>
	followPaper(answer, {
		printer: "Star",
		lacks: async () => lack,
		say: (phase, text) => said.push([phase, text]),
	});
const pass = (ms) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
	vi.useFakeTimers();
	said = [];
	lack = null;
	call.mockReset().mockResolvedValue({ status: "Pending", printer_online: true });
});
afterEach(() => vi.useRealTimers());

describe("a report sent to the till's printer", () => {
	it("is said sent, and printed once the printer says so", async () => {
		follow();
		await pass(POLL_MS);
		expect(said).toEqual([["sent", "Sent to Star…"]]);
		expect(call).toHaveBeenLastCalledWith(STATUS_METHOD, { job: "J-1" });
		call.mockResolvedValue({ status: "Printed", printer_online: true });
		await pass(POLL_MS);
		expect(said.at(-1)[0]).toBe("printed");
		const asked = call.mock.calls.length;
		await pass(SLOWLY_MS * 5);
		expect(call).toHaveBeenCalledTimes(asked);
	});

	it("is said held by a printer that is away, by what the till reads or by what the server answers, and sent again once it is back", async () => {
		lack = "off";
		follow();
		await pass(POLL_MS);
		expect(said).toEqual([
			["sent", "Sent to Star…"],
			["held", OFFLINE],
		]);
		lack = null;
		await pass(POLL_MS * 5);
		expect(said.at(-1)).toEqual(["sent", "Sent to Star…"]);
		call.mockResolvedValue({ status: "Pending", printer_online: false });
		await pass(POLL_MS);
		expect(said.at(-1)).toEqual(["held", OFFLINE]);
	});

	it("says each thing once, however often it is asked", async () => {
		lack = "paper";
		follow();
		await pass(POLL_MS * 20);
		expect(said).toEqual([
			["sent", "Sent to Star…"],
			["held", "No more paper: the ticket will come out once the roll is changed (60 min)"],
		]);
	});

	it("is followed until it is too late for it, less often after a minute", async () => {
		follow();
		await pass(POLL_MS * POLL_TRIES);
		const often = call.mock.calls.length;
		await pass(SLOWLY_MS * 3);
		expect(call.mock.calls.length - often).toBe(3);
		call.mockResolvedValue({ status: "Expired", reason: "Not printed in time" });
		await pass(SLOWLY_MS);
		expect(said.at(-1)).toEqual(["failed", "Not printed: Not printed in time"]);
	});

	it("outlives a cut of the network, and says that nothing is known when the server will not tell", async () => {
		const cut = new Error("Failed to fetch");
		call.mockRejectedValueOnce(cut)
			.mockRejectedValueOnce(cut)
			.mockResolvedValueOnce({ status: "Printed" });
		follow();
		await pass(POLL_MS * 3);
		expect(said.at(-1)[0]).toBe("printed");

		said = [];
		call.mockRejectedValue(Object.assign(new Error("no"), { exc_type: "PermissionError" }));
		follow();
		await pass(POLL_MS);
		expect(said.at(-1)).toEqual(["unknown", "Sent to the printer"]);
	});

	it("has nothing to follow without a job, and stops when it is told to", async () => {
		follow({ success: true });
		await pass(POLL_MS);
		expect(said).toEqual([["unknown", "Sent to the printer"]]);
		expect(call).not.toHaveBeenCalled();

		said = [];
		follow()();
		await pass(POLL_MS * 5);
		expect(call).not.toHaveBeenCalled();
		expect(said).toEqual([["sent", "Sent to Star…"]]);
	});
});
