//// Neoffice — added file (no upstream equivalent).
// A till carries nothing across the border of a training (utils/trainingBorder.js, 23.12.2026). The staff trains on a copy of
// the shop's data that is erased at the end, and a till lives through both borders with its page open and its sales waiting.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The network layer of frappe-ui is not what is tried here
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn() }));

const answer = (training, { status = 200, type = "application/json" } = {}) => ({
	ok: status < 400,
	status,
	headers: {
		get: (name) => ({ "X-Neoffice-Training": training, "content-type": type })[name] ?? null,
	},
	json: async () => ({ message: { csrf_token: "new-token" } }),
	text: async () => '{"message":"pong"}',
});

const HOUR = 3600;
const NOW = 1798034880; // 23.12.2026, 15:08 in Switzerland
const deleted = [];
const replace = vi.fn();
let kept;
let asked;
let href;

/** The names are listed as a browser lists them: `Object.keys(localStorage)`. */
const storage = (map) =>
	new Proxy(
		{
			getItem: (key) => map.get(key) ?? null,
			setItem: (key, value) => map.set(key, String(value)),
			removeItem: (key) => map.delete(key),
		},
		{
			ownKeys: (methods) => [...Reflect.ownKeys(methods), ...map.keys()],
			getOwnPropertyDescriptor: (methods, key) =>
				Reflect.getOwnPropertyDescriptor(methods, key) || {
					value: map.get(key),
					enumerable: true,
					configurable: true,
				},
		},
	);

/** A page loaded anew: what the server drew in it (nothing for the browser's own copy), at which address. */
async function page(
	drawn,
	{ until = NOW + HOUR, address = "https://till.example.test/pos/" } = {},
) {
	vi.resetModules();
	href = address;
	vi.stubGlobal("window", {
		neo_training: drawn ? { world: drawn, until } : undefined,
		location: {
			get href() {
				return href;
			},
			replace,
			hostname: "till.example.test",
		},
		addEventListener() {},
		dispatchEvent() {},
	});
	const border = await import("../trainingBorder");
	border.ownWorld();
	return border;
}

beforeEach(() => {
	vi.useFakeTimers({ now: NOW * 1000, toFake: ["Date", "setTimeout", "clearTimeout"] });
	vi.stubGlobal("navigator", { onLine: true }); // Node has one of its own from version 21 only
	kept = new Map();
	asked = new Map();
	deleted.length = 0;
	replace.mockReset();
	vi.stubGlobal("localStorage", storage(kept));
	vi.stubGlobal("sessionStorage", storage(asked));
	vi.stubGlobal("history", {
		state: null,
		replaceState(_state, _title, address) {
			href = address;
		},
	});
	// Vue, which the sales of the queue bring along, makes an element as it is loaded
	vi.stubGlobal("document", { cookie: "", addEventListener() {}, createElement: () => ({}) });
	vi.stubGlobal("indexedDB", { deleteDatabase: (name) => deleted.push(name) });
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

/** The databases of TRN-1: the till's own, and the answers kept by frappe-ui. */
const ofTheTraining = (till) => [
	...till.DATABASES.map((base) => `${base}_TRN-1`),
	"neo-training:TRN-1:keyval-store",
];
const FRESH = "https://till.example.test/pos/?training=TRN-1";

describe("which world a page is in", () => {
	it("is the shop's own when nothing says otherwise, and its databases keep their names", async () => {
		const till = await page();
		expect(till.ownWorld()).toBe("");
		expect(till.databaseName("pos_next_offline")).toBe("pos_next_offline");
	});

	it("is the training the server drew it in, with databases of its own", async () => {
		const till = await page("TRN-1");
		expect(till.databaseName("pos_next_drafts")).toBe("pos_next_drafts_TRN-1");
		expect(deleted).toEqual([]);
	});
});

describe("the browser's own copy of the page, which has no frame", () => {
	it("while the training runs: nobody sells in it, the server is asked instead", async () => {
		await page("TRN-1");
		const copy = await page();
		expect(replace).toHaveBeenCalledWith(FRESH);
		expect(copy.crossed(answer("TRN-1"))).toBe(true);
		expect(copy.crossed(answer(null))).toBe(true);
	});

	it("even right after the page came in: opened again without a network, it asks at once", async () => {
		(await page()).crossed(answer("TRN-1"));
		await page("TRN-1", { address: FRESH });
		vi.setSystemTime((NOW + 5) * 1000);
		const copy = await page();
		expect(replace).toHaveBeenCalledTimes(2);
		expect(replace).toHaveBeenLastCalledWith(FRESH);
		expect(copy.crossed(answer(null))).toBe(true);
	});

	it("once the hour has passed: it is the shop again, and a real sale made without a network is kept", async () => {
		await page("TRN-1");
		vi.setSystemTime((NOW + 2 * HOUR) * 1000);
		const morning = await page();
		expect(replace).not.toHaveBeenCalled();
		// The sales of the morning go to the shop's own database, and what is deleted is the training's
		expect(morning.databaseName("pos_next_offline")).toBe("pos_next_offline");
		expect(deleted).toEqual(ofTheTraining(morning));
		expect(morning.crossed(answer(null))).toBe(false);
		await page();
		expect(deleted).toHaveLength(ofTheTraining(morning).length);
	});

	it("the hour that was moved counts", async () => {
		const till = await page("TRN-1");
		window.neo_training.until = NOW + 3 * HOUR; // one hour more, read by the sign
		till.crossed(answer("TRN-1"));
		vi.setSystemTime((NOW + 2 * HOUR) * 1000);
		await page();
		expect(replace).toHaveBeenCalledWith(FRESH);
	});
});

describe("the border", () => {
	it("in: the page leaves before it sends anything, and the shop's databases are left alone", async () => {
		const till = await page();
		expect(till.crossed(answer("TRN-1"))).toBe(true);
		expect(replace).toHaveBeenCalledWith(FRESH);
		kept.set("pos_shift_data", "the shop's shift");
		kept.set("neo.pos.selection.rest", "the rest of a real ticket");
		await page("TRN-1", { address: FRESH });
		expect(kept.has("pos_shift_data")).toBe(false);
		expect(kept.has("neo.pos.selection.rest")).toBe(false);
		expect(deleted).toEqual([]);
	});

	it("out: the page of the server is the shop's again and deletes what the training left, and nothing else", async () => {
		const till = await page("TRN-1");
		expect(till.crossed(answer(null))).toBe(true);
		expect(replace).toHaveBeenCalledWith("https://till.example.test/pos/?training=over");
		const shop = await page(undefined, {
			address: "https://till.example.test/pos/?training=over",
		});
		expect(shop.databaseName("pos_next_offline")).toBe("pos_next_offline");
		expect(deleted).toEqual(ofTheTraining(shop));
		expect(href).toBe("https://till.example.test/pos/");
		expect(shop.crossed(answer(null))).toBe(false);
	});

	it("gives back what the browser knew of the shop: the till finds its session the next morning, even without a network", async () => {
		kept.set("pos_shift_data", "the shop's session");
		kept.set("pos_recent_customers", "the shop's customers");
		await page("TRN-1");
		expect(kept.has("pos_shift_data")).toBe(false);
		kept.set("pos_shift_data", "the training's session");
		await page("TRN-2");
		expect(kept.has("pos_shift_data")).toBe(false);
		kept.set("pos_shift_data", "the second training's session");
		kept.set("pos_invoice_filters", "of the training");
		vi.setSystemTime((NOW + 2 * HOUR) * 1000);
		await page();
		expect(kept.get("pos_shift_data")).toBe("the shop's session");
		expect(kept.get("pos_recent_customers")).toBe("the shop's customers");
		expect(kept.has("pos_invoice_filters")).toBe(false);
		expect([...kept.keys()].filter((key) => key.startsWith("pos_training"))).toEqual([]);
	});

	it("a person who signs out during a training leaves nothing of theirs for the next one", async () => {
		kept.set("pos_shift_data", "her session");
		kept.set("neo.pos.selection.rest", "the rest of a real ticket");
		(await page("TRN-1")).forgetAside(["pos_shift_data"]);
		vi.setSystemTime((NOW + 2 * HOUR) * 1000);
		await page();
		expect(kept.has("pos_shift_data")).toBe(false);
		expect(kept.get("neo.pos.selection.rest")).toBe("the rest of a real ticket");
	});

	it("deletes the appointments a training set aside, and keeps the shop's", async () => {
		kept.set("neo-agenda-set-aside:her", "a real appointment");
		await page("TRN-1");
		kept.set("neo-training:TRN-1:neo-agenda-set-aside:her", "an exercise");
		vi.setSystemTime((NOW + 2 * HOUR) * 1000);
		await page();
		expect([...kept.keys()]).toEqual(["neo-agenda-set-aside:her"]);
	});

	it("from one training to the next", async () => {
		await page("TRN-1");
		const next = await page("TRN-2");
		expect(next.databaseName("pos_next_offline")).toBe("pos_next_offline_TRN-2");
		expect(deleted).toContain("pos_next_offline_TRN-1");
	});

	it("is crossed once, whatever answers come while the page is leaving", async () => {
		const till = await page();
		till.crossed(answer("TRN-1"));
		// Nothing leaves in the moment before the browser has let the page go: each answer still says « on the wrong side »
		expect(till.crossed(answer("TRN-1"))).toBe(true);
		expect(till.crossed(answer(null))).toBe(true);
		expect(replace).toHaveBeenCalledTimes(1);
	});

	it("never turns in circles: a page drawn in the wrong world again stays offline", async () => {
		(await page()).crossed(answer("TRN-1"));
		const again = await page(undefined, { address: FRESH });
		expect(again.crossed(answer("TRN-1"))).toBe(true);
		expect(replace).toHaveBeenCalledTimes(1);
	});

	it("and asks again a little later, so that nobody has to load it by hand", async () => {
		(await page()).crossed(answer("TRN-1"));
		(await page(undefined, { address: FRESH })).crossed(answer("TRN-1"));
		vi.advanceTimersByTime(19000);
		expect(replace).toHaveBeenCalledTimes(1);
		vi.advanceTimersByTime(2000);
		expect(replace).toHaveBeenCalledTimes(2);
	});

	it("is not crossed by an answer that is not the site's", async () => {
		const till = await page("TRN-1");
		for (const other of [
			answer(null, { status: 503 }),
			answer(null, { status: 502 }),
			answer(null, { status: 405 }),
			answer(null, { type: "text/html" }),
			undefined,
		]) {
			expect(till.crossed(other)).toBe(false);
		}
		expect(replace).not.toHaveBeenCalled();
	});
});

describe("a real sale of a page opened before the training", () => {
	it("gets no new token, so it is not sent", async () => {
		await page();
		window.csrf_token = "token-of-before";
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => answer("TRN-1")),
		);
		const { forceRefreshCSRFToken } = await import("../csrf");
		expect(await forceRefreshCSRFToken({ silent: true })).toBe(false);
		expect(window.csrf_token).not.toBe("new-token");
		expect(replace).toHaveBeenCalledTimes(1);
	});

	it("does not leave its queue: the till is not back online on the other side", async () => {
		await page();
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => answer("TRN-1")),
		);
		const { pingServer } = await import("../offline/sync");
		expect(await pingServer()).toBe(false);
		expect(replace).toHaveBeenCalledTimes(1);
	});

	it("the same till, in its own world, is online", async () => {
		await page();
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => answer(null)),
		);
		const { pingServer } = await import("../offline/sync");
		expect(await pingServer()).toBe(true);
		expect(replace).not.toHaveBeenCalled();
	});
});

describe("the browser's copy of the page", () => {
	it("is never made in a training, and never answers for the server around one", async () => {
		const { readFileSync } = await import("node:fs");
		const config = readFileSync(new URL("../../../vite.config.js", import.meta.url), "utf8");
		const fresh = config.indexOf('url.searchParams.has("training")');
		expect(fresh).toBeGreaterThan(0);
		expect(config.slice(fresh, fresh + 80)).toContain("NetworkOnly");
		expect(fresh).toBeLessThan(config.indexOf('cacheName: "pos-page-cache"'));
		expect(config).toContain('!response.headers.get("X-Neoffice-Training")');
	});
});

describe("every database of the till is named by the border", () => {
	it("no file opens one under a fixed name", async () => {
		const { readFileSync } = await import("node:fs");
		const { resolve } = await import("node:path");
		const src = resolve(process.cwd(), "src");
		const { DATABASES } = await page();
		for (const [file, base] of [
			["utils/offline/db.js", "pos_next_offline"],
			["workers/offline.worker.js", "pos_next_offline"],
			["utils/draftManager.js", "pos_next_drafts"],
			["utils/checkoutAttempts.js", "pos_next_checkout_attempts"],
			["utils/offline/serviceStore.js", "pos_next_service"],
		]) {
			const text = readFileSync(resolve(src, file), "utf8");
			expect(DATABASES).toContain(base);
			expect(text).toContain(`databaseName("${base}")`);
			expect(text.replaceAll(`databaseName("${base}")`, "")).not.toContain(`"${base}"`);
		}
	});
});

describe("a ticket the till makes by itself", () => {
	const escaping = () => {
		const node = { textContent: "" };
		Object.defineProperty(node, "innerHTML", {
			get: () => node.textContent.replaceAll("<", "&lt;"),
		});
		return node;
	};

	it("says it on its first line during a training, and nothing on any other day", async () => {
		expect((await page()).trainingLine()).toBe("");
		const till = await page("TRN-1");
		vi.stubGlobal("document", { createElement: escaping });
		expect(till.trainingLine()).toContain("FORMATION");
		window.neo_training.texts = { print: "FORMATION, SANS VALEUR <b>" };
		expect(till.trainingLine()).toContain("FORMATION, SANS VALEUR &lt;b>");
	});
});
