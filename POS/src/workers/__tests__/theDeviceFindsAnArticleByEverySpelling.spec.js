/**
 * //// Neoffice — added file (no upstream equivalent). What the till's search shows at once, and all it has while the network is cut: the articles kept on the device, searched
 * //// by the worker. A word is read in every way it is written (asked on 25.12.2026: « roe » did not find « Rœsti »), the best answer first, and a word that begins one name no
 * //// longer hides the articles that hold it further on. The worker runs as it is written, on a database in memory.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const DISHES = [
	{ item_code: "AROMAT", item_name: "Aromat", barcodes: ["7610100"] },
	{ item_code: "CROUTE-FROMAGE", item_name: "Croûte fromage" },
	{ item_code: "GALETTE", item_name: "Galette de pommes de terre", description: "<p>Un rœsti rond</p>" },
	{ item_code: "OLD", item_name: "Rœsti de l'an dernier", disabled: 1 },
	{ item_code: "ASSIETTE", item_name: "Assiette rœsti" },
	{ item_code: "R-1", item_name: "Rœsti fromage" },
	{ item_code: "R-2", item_name: "Rösti nature" },
	{ item_code: "ROESTI-JAMBON", item_name: "Le montagnard" },
	{ item_code: "TARTE", item_name: "Tarte aux abricots" },
	{ item_code: "GRANDE-TARTE", item_name: "Grande tarte" },
	{ item_code: "WATER", item_name: "Eau 7610100 ml" },
];

// A collection of Dexie, with what the worker asks of it
class Rows {
	constructor(rows) {
		this.rows = rows;
	}
	filter(keep) {
		return new Rows(this.rows.filter(keep));
	}
	limit(count) {
		return new Rows(this.rows.slice(0, count));
	}
	where(field) {
		return {
			equals: (value) => this.filter((row) => [row[field]].flat().includes(value)),
			startsWithIgnoreCase: (start) => this.filter((row) => row[field].toLowerCase().startsWith(start.toLowerCase())),
		};
	}
	async count() {
		return this.rows.length;
	}
	async toArray() {
		return this.rows.map((row) => ({ ...row }));
	}
}

const rows = vi.hoisted(() => ({ kept: [] }));
vi.mock("dexie", () => ({
	default: class {
		tables = [{ name: "items" }];
		async open() {}
		table() {
			return new Rows(rows.kept);
		}
	},
}));

const answers = new Map();
let asked = 0;

/** The names the worker finds, asked as the till asks it. */
async function found(searchTerm, limit = 50) {
	const id = ++asked;
	const answer = new Promise((resolve) => answers.set(id, resolve));
	self.onmessage({ data: { type: "SEARCH_ITEMS", id, payload: { searchTerm, limit } } });
	return (await answer).payload.map((item) => item.item_name);
}

beforeAll(async () => {
	rows.kept = DISHES;
	vi.stubGlobal("self", { postMessage: (message) => answers.get(message.id)?.(message) });
	vi.stubGlobal("fetch", async () => ({ ok: true, headers: { get: () => null } }));
	vi.stubGlobal("setInterval", () => 0);
	await import("../offline.worker.js");
});
afterAll(() => vi.unstubAllGlobals());

describe("the articles kept on the device", () => {
	it.each(["roe", "roesti", "rosti", "Rœsti"])("are found by « %s » in every way they are written, by name, code or description, the best first", async (typed) => {
		expect(await found(typed)).toEqual([
			"Rœsti fromage",
			"Rösti nature",
			"Le montagnard",
			"Assiette rœsti",
			"Galette de pommes de terre",
		]);
	});

	it("are found by several words in any order", async () => {
		expect(await found("fromage roe")).toEqual(["Rœsti fromage"]);
	});

	it("are all found by a word that begins the name or the code of one of them, that one first", async () => {
		expect(await found("tarte")).toEqual(["Tarte aux abricots", "Grande tarte"]);
	});

	it("are found by a bar code alone when one is typed", async () => {
		expect(await found("7610100")).toEqual(["Aromat"]);
	});

	it("are none when nothing holds what is typed", async () => {
		expect(await found("pizza")).toEqual([]);
	});

	it("are cut after the best are put first", async () => {
		expect(await found("rosti", 2)).toEqual(["Rœsti fromage", "Rösti nature"]);
	});

	it("give the article of a code asked alone", async () => {
		expect(await found("R-2", 1)).toEqual(["Rösti nature"]);
	});
});
