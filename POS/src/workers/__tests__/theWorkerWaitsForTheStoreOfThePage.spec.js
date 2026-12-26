/**
 * //// Neoffice — added file (no upstream equivalent). The page makes the store of the device, the worker only opens it (26.12.2026). On a device that never opened the till,
 * //// the worker's opening could be answered first: Dexie, which finds nothing under that name, has it deleted, and what it deleted was the store the page had just made. The
 * //// till stayed on « Loading… » until it was opened again (2 first openings of 12). The worker runs as it is written, on a browser that says which stores it has.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const opened = vi.hoisted(() => []);
vi.mock("dexie", () => ({
	default: class {
		tables = [{ name: "items" }];
		constructor(name) {
			this.name = name;
		}
		async open() {
			opened.push(this.name);
		}
		async close() {}
	},
}));

let said;

/** The worker starts, on a browser that has these stores. */
async function start(browser) {
	said = [];
	vi.stubGlobal("self", { postMessage: ({ type }) => said.push(type), indexedDB: browser });
	await import("../offline.worker.js");
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.resetModules();
	opened.length = 0;
	vi.stubGlobal("fetch", async () => ({ ok: true, headers: { get: () => null } }));
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe("the store of the device", () => {
	it("is not opened by the worker before the page has made it, and is as soon as it is there", async () => {
		const stores = [{ name: "pos_next_service", version: 30 }];
		await start({ databases: async () => stores });
		await vi.advanceTimersByTimeAsync(500);
		expect(opened).toEqual([]);

		stores.push({ name: "pos_next_offline", version: 200 });
		await vi.advanceTimersByTimeAsync(100);
		expect(opened).toEqual(["pos_next_offline"]);
		expect(said).toContain("WORKER_READY");
	});

	it("is never made by the worker: it says that it has none when the page does not make it", async () => {
		await start({ databases: async () => [] });
		await vi.advanceTimersByTimeAsync(20000);

		expect(opened).toEqual([]);
		expect(said).toEqual(["ERROR"]);
	});

	it("is opened at once by a browser that does not say which stores it has", async () => {
		await start({});
		await vi.advanceTimersByTimeAsync(1);

		expect(opened).toEqual(["pos_next_offline"]);
	});
});
