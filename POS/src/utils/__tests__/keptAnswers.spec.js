//// Neoffice — a restaurant's till opened again while the Internet is cut is still the restaurant's till (asked on 24.12.2026). It opened as a shop: neither its settings, its cards, its options
//// nor its stations were on the device, only its articles.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KEPT_READINGS, keepTheAnswers, SHELF_WITHIN_MS } from "../keptAnswers";

const CARDS = "/api/method/pos_next.api.restaurant.get_active_cards";
const BALANCE = "/api/method/pos_next.api.credit_sales.get_customer_balance";
const json = (value, status = 200, headers = {}) =>
	new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...headers } });
const cut = () => new TypeError("Failed to fetch");
const asking = (args = { restaurant: "Auberge" }) => ({ method: "POST", body: JSON.stringify(args) });

/** The shelf of the device, as utils/offline/serviceStore.js keeps it. */
function shelfOf(kept = new Map()) {
	return {
		kept,
		read: vi.fn(async (key) => kept.get(key)),
		write: vi.fn(async (key, value) => void kept.set(key, value)),
		//// Neoffice — emptied by serviceStore.js, forgetWhatIsKept, with the rest of what the device keeps (24.12.2026)
	};
}

let target, server, shelf, user, answers, network;
function open() {
	const listeners = new Set();
	network = {
		isOffline: false,
		subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)),
		say: (isOffline) => {
			network.isOffline = isOffline;
			for (const listener of listeners) listener({ isOffline });
		},
	};
	target = { location: { origin: "https://till.example", href: "https://till.example/pos/" }, fetch: (...asked) => server(...asked) };
	answers = keepTheAnswers({ target, shelf, state: network, who: () => user });
}
const words = async (answer) => (await answer).json();
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
	user = "waiter@example.com";
	shelf = shelfOf();
	server = vi.fn(async () => json({ message: ["Lunch"] }));
	open();
});
afterEach(() => {
	answers?.stop();
	vi.useRealTimers();
});

describe("a reading the till needs to be itself", () => {
	it("is kept when the server answers, and given back when it does not", async () => {
		expect(await words(target.fetch(CARDS, asking()))).toEqual({ message: ["Lunch"] });
		await settled();
		server = vi.fn(async () => Promise.reject(cut()));
		const answer = await target.fetch(CARDS, asking());
		expect(answer.status).toBe(200);
		expect(answer.headers.get("content-type")).toContain("application/json");
		expect(answer.headers.get("x-neoffice-kept")).toBeTruthy();
		expect(await answer.json()).toEqual({ message: ["Lunch"] });
	});

	it("gives the last answer, and the one that was asked for", async () => {
		await target.fetch(CARDS, asking());
		server = vi.fn(async (_path, { body }) => json({ message: body.includes("Terrace") ? ["Ice creams"] : ["Dinner"] }));
		await target.fetch(CARDS, asking());
		await target.fetch(CARDS, asking({ restaurant: "Terrace" }));
		await settled();
		server = vi.fn(async () => Promise.reject(cut()));
		expect(await words(target.fetch(CARDS, asking()))).toEqual({ message: ["Dinner"] });
		expect(await words(target.fetch(CARDS, asking({ restaurant: "Terrace" })))).toEqual({ message: ["Ice creams"] });
	});

	//// Neoffice — the kitchen's and the runner's screens, opened again in a cut (24.12.2026)
	it("is what the screens of the kitchen are made of: its stations and its rooms", () => {
		expect(KEPT_READINGS).toContain("pos_next.api.restaurant.get_preparation_stations");
		expect(KEPT_READINGS).toContain("pos_next.api.restaurant.get_tables");
	});

	it("is the same question whatever the time a screen adds to it", async () => {
		await target.fetch(CARDS, asking({ _: 1798100000000, restaurant: "Auberge" }));
		await target.fetch(CARDS, asking({ _: 1798100015000, restaurant: "Auberge" }));
		await settled();
		expect(shelf.kept.size).toBe(1);
		server = vi.fn(async () => Promise.reject(cut()));
		expect(await words(target.fetch(CARDS, asking({ _: 1798100030000, restaurant: "Auberge" })))).toEqual({ message: ["Lunch"] });
		expect(await words(target.fetch(CARDS, asking()))).toEqual({ message: ["Lunch"] });
	});

	it("fails as it did when nothing was kept", async () => {
		const lost = cut();
		server = vi.fn(async () => Promise.reject(lost));
		await expect(target.fetch(CARDS, asking())).rejects.toBe(lost);
	});

	it("comes from the device too when a proxy answers that nobody is behind it", async () => {
		await target.fetch(CARDS, asking());
		await settled();
		for (const status of [502, 503, 504]) {
			server = vi.fn(async () => new Response("<html>", { status }));
			expect(await words(target.fetch(CARDS, asking()))).toEqual({ message: ["Lunch"] });
		}
		server = vi.fn(async () => new Response("<html>", { status: 502 }));
		expect((await target.fetch(CARDS, asking({ restaurant: "Never read" }))).status).toBe(502);
	});

	it("keeps the headers that say in which training the answer was given", async () => {
		server = vi.fn(async () => json({ message: [] }, 200, { "X-Neoffice-Training": "t-1" }));
		await target.fetch(CARDS, asking());
		await settled();
		server = vi.fn(async () => Promise.reject(cut()));
		expect((await target.fetch(CARDS, asking())).headers.get("X-Neoffice-Training")).toBe("t-1");
	});
});

describe("what is not kept", () => {
	it("is money, stock and everything that is not on the list", async () => {
		await target.fetch(BALANCE, asking({ customer: "Anna" }));
		await target.fetch("/files/logo.png");
		await settled();
		expect(shelf.write).not.toHaveBeenCalled();
		server = vi.fn(async () => Promise.reject(cut()));
		await expect(target.fetch(BALANCE, asking({ customer: "Anna" }))).rejects.toThrow("Failed to fetch");
		for (const method of KEPT_READINGS) expect(method).not.toMatch(/balance|wallet_info|stock|coupon|customers$|gift/);
	});

	it("is a refusal: it is given as it is, and the last good answer stays", async () => {
		await target.fetch(CARDS, asking());
		await settled();
		server = vi.fn(async () => json({ exc_type: "PermissionError" }, 403));
		expect((await target.fetch(CARDS, asking())).status).toBe(403);
		await settled();
		server = vi.fn(async () => Promise.reject(cut()));
		expect(await words(target.fetch(CARDS, asking()))).toEqual({ message: ["Lunch"] });
	});

	it("is another person's: each reads their own, and a visitor's page keeps nothing", async () => {
		await target.fetch(CARDS, asking());
		await settled();
		server = vi.fn(async () => Promise.reject(cut()));
		user = "chef@example.com";
		await expect(target.fetch(CARDS, asking())).rejects.toThrow();
		user = null;
		server = vi.fn(async () => json({ message: ["Lunch"] }));
		shelf.write.mockClear();
		await target.fetch(CARDS, asking());
		await settled();
		expect(shelf.write).not.toHaveBeenCalled();
	});

	it("is an answer its caller gave up", async () => {
		await target.fetch(CARDS, asking());
		await settled();
		const caller = new AbortController();
		caller.abort();
		server = vi.fn(async (_path, { signal }) => Promise.reject(signal.reason));
		await expect(target.fetch(CARDS, { ...asking(), signal: caller.signal })).rejects.toMatchObject({ name: "AbortError" });
	});
});

describe("a device that keeps nothing", () => {
	it("never holds an answer back nor breaks it", async () => {
		shelf.write.mockRejectedValue(new Error("QuotaExceededError"));
		shelf.read.mockRejectedValue(new Error("InvalidStateError"));
		expect(await words(target.fetch(CARDS, asking()))).toEqual({ message: ["Lunch"] });
		server = vi.fn(async () => Promise.reject(cut()));
		await expect(target.fetch(CARDS, asking())).rejects.toThrow("Failed to fetch");
	});

	it("is not waited for", async () => {
		vi.useFakeTimers();
		shelf.read.mockReturnValue(new Promise(() => {}));
		server = vi.fn(async () => Promise.reject(cut()));
		const lost = expect(target.fetch(CARDS, asking())).rejects.toThrow("Failed to fetch");
		await vi.advanceTimersByTimeAsync(SHELF_WITHIN_MS + 10);
		await lost;
	});
});

describe("the return of the network", () => {
	it("has what came from the device read again, once", async () => {
		const readAgain = vi.fn();
		answers.onReturn(readAgain);
		await target.fetch(CARDS, asking());
		await settled();
		network.say(true);
		server = vi.fn(async () => Promise.reject(cut()));
		await target.fetch(CARDS, asking());
		expect(readAgain).not.toHaveBeenCalled();
		network.say(false);
		await settled();
		expect(readAgain).toHaveBeenCalledTimes(1);
		network.say(true);
		network.say(false);
		await settled();
		expect(readAgain).toHaveBeenCalledTimes(1);
	});

	it("has nothing read again when the till read all it needs from the server", async () => {
		const readAgain = vi.fn();
		answers.onReturn(readAgain);
		await target.fetch(CARDS, asking());
		network.say(true);
		network.say(false);
		await settled();
		expect(readAgain).not.toHaveBeenCalled();
	});
});
