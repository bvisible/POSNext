/**
 * //// Neoffice — added file (no upstream equivalent). The payment window asks the worker for its keys when the site does not answer: they come in the order the office chose, not in the alphabet's
 * //// (reported on 26.12.2026: cash and card changed places in the middle of a service). The worker runs as it is written, on a database in memory that gives its rows as IndexedDB does, by key.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const kept = vi.hoisted(() => new Map());
vi.mock("dexie", () => ({
	default: class {
		tables = [{ name: "payment_methods" }];
		async open() {}
		table(name) {
			if (name !== "payment_methods") return { put: async () => {}, count: async () => 0 };
			const byKey = () =>
				[...kept.keys()].sort().map((key) => structuredClone(kept.get(key)));
			return {
				bulkPut: async (list) =>
					list.forEach((row) => kept.set(row.mode_of_payment, structuredClone(row))),
				toArray: async () => byKey(),
				where: (field) => ({
					equals: (value) => ({
						toArray: async () => byKey().filter((row) => row[field] === value),
					}),
				}),
			};
		}
	},
}));

const answers = new Map();
let asked = 0;
async function ask(type, payload) {
	const id = ++asked;
	const answer = new Promise((resolve) => answers.set(id, resolve));
	self.onmessage({ data: { type, id, payload } });
	return (await answer).payload;
}

beforeAll(async () => {
	vi.stubGlobal("self", { postMessage: (message) => answers.get(message.id)?.(message) });
	vi.stubGlobal("fetch", async () => ({ ok: true, headers: { get: () => null } }));
	vi.stubGlobal("setInterval", () => 0);
	await import("../offline.worker.js");
});
beforeEach(() => kept.clear());
afterAll(() => vi.unstubAllGlobals());

const of = (posProfile, ...names) =>
	names.map((mode_of_payment, at) => ({
		mode_of_payment,
		pos_profile: posProfile,
		default: at === 0 ? 1 : 0,
	}));

describe("the payment keys the worker gives in a cut", () => {
	it.each([["Bar"], [undefined]])(
		"stand where the office put them (till: %s)",
		async (posProfile) => {
			await ask("CACHE_PAYMENT_METHODS", {
				paymentMethods: of("Bar", "Espèce", "TWINT", "Carte de crédit"),
			});

			const given = await ask("GET_PAYMENT_METHODS", { posProfile });

			expect(given.map((method) => method.mode_of_payment)).toEqual([
				"Espèce",
				"TWINT",
				"Carte de crédit",
			]);
		}
	);
});
