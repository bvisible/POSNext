//// Neoffice — a server that stays silent is a cut (asked on 24.12.2026, after ten minutes without the Internet in a restaurant: « un écran blanc »). The Wi-Fi was there, the server did not
//// answer: a request neither failed nor answered for tens of seconds, and nothing of what the till keeps on the device was used, for all of it starts on a failure.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { givenUpWhenCut } from "../giveUpWhenCut";
import { heedTheSilence, LOOK_AGAIN_MS, PATIENCE_MS } from "../serverSilence";

const READING = "/api/method/pos_next.api.restaurant.get_tables";
const WRITING = "/api/method/pos_next.api.cash_entries.create_cash_entry";
const json = (value) => new Response(JSON.stringify(value), { status: 200, headers: { "Content-Type": "application/json", "X-Said": "yes" } });

/** The network state as the wrapper reads it; `answers` says what a look at the server finds. */
function networkState({ answers = true } = {}) {
	const listeners = new Set();
	const state = {
		manualOffline: false,
		browserOnline: true,
		serverSilent: false,
		answers,
		lookNow: vi.fn(async () => {
			await new Promise((resolve) => setTimeout(resolve, state.answers ? 50 : 3000));
			state.say(!state.answers);
			return { answered: state.answers };
		}),
		heard: vi.fn(),
		subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)),
		say(silent) {
			if (state.serverSilent === silent) return;
			state.serverSilent = silent;
			for (const listener of listeners) listener({ serverSilent: silent });
		},
	};
	return state;
}

/** A page whose requests are answered by hand. */
function page() {
	const asked = [];
	const target = {
		location: { origin: "https://till.example", href: "https://till.example/pos/" },
		fetch: vi.fn((input, init = {}) => {
			const request = { url: String(input?.url || input), init };
			request.promise = new Promise((resolve, reject) => {
				request.answer = resolve;
				request.fail = reject;
				const giveUp = () => reject(init.signal.reason || new DOMException("aborted", "AbortError"));
				if (init.signal?.aborted) giveUp();
				else init.signal?.addEventListener("abort", giveUp);
			});
			asked.push(request);
			return request.promise;
		}),
	};
	return { target, asked };
}

let state, target, asked, undo;
function start(options) {
	state = networkState(options);
	({ target, asked } = page());
	undo = heedTheSilence({ target, state });
}
/** What became of a request: "waiting", or its answer, or its error. */
function follow(promise) {
	const seen = { is: "waiting" };
	promise.then(
		(answer) => Object.assign(seen, { is: "answered", answer }),
		(error) => Object.assign(seen, { is: "failed", error }),
	);
	return seen;
}
const pass = (ms) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
	undo?.();
	vi.useRealTimers();
});

describe("a request the server answers", () => {
	it("says that the server is there, were the answer an error: a slow server is not a cut", async () => {
		start();
		follow(target.fetch(READING, { method: "POST" }));
		await pass(100);
		expect(state.heard).not.toHaveBeenCalled();
		asked[0].answer(new Response("{}", { status: 500 }));
		await pass(0);
		expect(state.heard).toHaveBeenCalledTimes(1);

		follow(target.fetch(WRITING, { method: "POST" }));
		asked[1].answer(json({}));
		await pass(0);
		expect(state.heard).toHaveBeenCalledTimes(2);

		follow(target.fetch(READING, { method: "POST" }));
		asked[2].fail(new TypeError("Failed to fetch"));
		await pass(0);
		expect(state.heard).toHaveBeenCalledTimes(2);
	});

	it("is given as it was: its status, its headers, its words", async () => {
		start();
		const seen = follow(target.fetch(READING, { method: "POST" }));
		asked[0].answer(json({ message: "ok" }));
		await pass(10);
		expect(seen.is).toBe("answered");
		expect(seen.answer.status).toBe(200);
		expect(seen.answer.headers.get("X-Said")).toBe("yes");
		expect(await seen.answer.json()).toEqual({ message: "ok" });
		expect(state.lookNow).not.toHaveBeenCalled();
	});

	it("is given when it is a refusal too, and an answer without a body", async () => {
		start();
		const refused = follow(target.fetch(READING, { method: "POST" }));
		const empty = follow(target.fetch(READING));
		asked[0].answer(new Response("{}", { status: 403 }));
		asked[1].answer(new Response(null, { status: 204 }));
		await pass(10);
		expect(refused.answer.status).toBe(403);
		expect(refused.answer.ok).toBe(false);
		expect(empty.answer.status).toBe(204);
	});

	it("may take its time as long as the server answers a look", async () => {
		start({ answers: true });
		const seen = follow(target.fetch(READING, { method: "POST" }));
		await pass(PATIENCE_MS + LOOK_AGAIN_MS * 2 + 500);
		expect(seen.is).toBe("waiting");
		expect(state.lookNow).toHaveBeenCalledTimes(3);
		asked[0].answer(json({ message: 1 }));
		await pass(10);
		expect(seen.is).toBe("answered");
		await pass(LOOK_AGAIN_MS * 2);
		expect(state.lookNow).toHaveBeenCalledTimes(3);
	});
});

describe("a request the server leaves without an answer", () => {
	it("is a cut for a reading: it fails as a lost network does, seven seconds after it was asked", async () => {
		start({ answers: false });
		const seen = follow(target.fetch(READING, { method: "POST" }));
		await pass(PATIENCE_MS + 2900);
		expect(seen.is).toBe("waiting");
		await pass(200);
		expect(seen.is).toBe("failed");
		expect(seen.error).toBeInstanceOf(TypeError);
		expect(seen.error.message).toBe("Failed to fetch");
	});

	it("goes on waiting for a writing: whether it was done is not known, and the network may come back", async () => {
		start({ answers: false });
		const seen = follow(target.fetch(WRITING, { method: "POST" }));
		await pass(30000);
		expect(seen.is).toBe("waiting");
		asked[0].answer(json({ message: "CE-1" }));
		await pass(10);
		expect(await seen.answer.json()).toEqual({ message: "CE-1" });
	});

	//// Neoffice — utils/giveUpWhenCut.js (24.12.2026)
	it("is given up for a writing whose caller can send it again without doing it twice", async () => {
		start({ answers: false });
		const seen = follow(target.fetch(WRITING, { method: "POST", headers: givenUpWhenCut({ Accept: "application/json" }) }));
		await pass(PATIENCE_MS + 3100);
		expect(seen.is).toBe("failed");
		expect(seen.error.notSent).toBeUndefined();
	});

	it("is given up when the answer stops in the middle of its words", async () => {
		start({ answers: false });
		const seen = follow(target.fetch(READING, { method: "POST" }));
		let words;
		const body = new ReadableStream({ start: (controller) => (words = controller) });
		words.enqueue(new TextEncoder().encode('{"message": "ha'));
		asked[0].init.signal.addEventListener("abort", () => words.error(asked[0].init.signal.reason));
		asked[0].answer(new Response(body, { status: 200 }));
		await pass(PATIENCE_MS + 3100);
		expect(seen.is).toBe("failed");
		expect(seen.error.message).toBe("Failed to fetch");
	});

	it("is given up with the others as soon as the cut is known by another way", async () => {
		start({ answers: false });
		const reading = follow(target.fetch(READING));
		const writing = follow(target.fetch(WRITING, { method: "POST" }));
		await pass(500);
		state.say(true);
		await pass(10);
		expect(reading.is).toBe("failed");
		expect(writing.is).toBe("waiting");
	});
});

describe("once the till is cut off", () => {
	it("refuses a request at once and says it never left", async () => {
		start({ answers: false });
		state.say(true);
		state.lookNow = vi.fn(async () => ({ answered: false }));
		const seen = follow(target.fetch(WRITING, { method: "POST" }));
		await pass(5);
		expect(seen.is).toBe("failed");
		expect(seen.error).toBeInstanceOf(TypeError);
		expect(seen.error.notSent).toBe(true);
		expect(asked).toHaveLength(0);
	});

	it("lets it go when the server answers again", async () => {
		start({ answers: true });
		state.say(true);
		const seen = follow(target.fetch(WRITING, { method: "POST" }));
		await pass(60);
		expect(asked).toHaveLength(1);
		asked[0].answer(json({ message: 1 }));
		await pass(10);
		expect(seen.is).toBe("answered");
	});
});

describe("what is left alone", () => {
	it.each([
		["the look itself", "/api/method/pos_next.api.ping?x=1"],
		["a file of the page", "/assets/pos_next/pos/assets/index.js"],
		["another site", "https://elsewhere.example/api/method/get_it"],
	])("%s", async (_what, url) => {
		start({ answers: false });
		const init = { method: "GET" };
		target.fetch(url, init);
		await pass(60000);
		expect(asked[0].init).toBe(init);
		expect(state.lookNow).not.toHaveBeenCalled();
	});

	it("a till that its cashier put offline, and a device that knows it has no network", async () => {
		start({ answers: false });
		state.manualOffline = true;
		target.fetch(READING);
		state.manualOffline = false;
		state.browserOnline = false;
		target.fetch(READING);
		await pass(60000);
		expect(asked).toHaveLength(2);
		expect(state.lookNow).not.toHaveBeenCalled();
	});

	it("a caller that gives up by itself keeps its own reason", async () => {
		start();
		const controller = new AbortController();
		const seen = follow(target.fetch(READING, { signal: controller.signal }));
		await pass(100);
		controller.abort();
		await pass(10);
		expect(seen.is).toBe("failed");
		expect(seen.error.name).toBe("AbortError");
	});

	it("a request given as a Request object, read by its own method", async () => {
		start({ answers: false });
		const seen = follow(target.fetch(new Request("https://till.example/api/method/pos_next.api.items.save", { method: "POST" })));
		await pass(30000);
		expect(seen.is).toBe("waiting");
	});
});

//// Neoffice — utils/nobodyBehind.js (25.12.2026): an order validated while the site was closed for an update was taken for a refused one, and the waiter was told to press again
describe("a site closed for an update, and a proxy that finds nobody behind it", () => {
	const closed = () => new Response('{"exc_type":"SessionStopped"}', { status: 503, headers: { "Content-Type": "application/json" } });

	it.each([
		["a reading", READING, {}],
		["a writing", WRITING, {}],
		["an order its caller can send again", WRITING, { headers: givenUpWhenCut({}) }],
	])("is a cut for %s, which the site did not look at", async (_what, url, init) => {
		start({ answers: false });
		const seen = follow(target.fetch(url, { method: "POST", ...init }));
		asked[0].answer(closed());
		await pass(3100);
		expect(state.lookNow).toHaveBeenCalledTimes(1);
		expect(state.heard).not.toHaveBeenCalled();
		expect(seen.error).toBeInstanceOf(TypeError);
		expect(seen.error.message).toBe("Failed to fetch");
		expect(seen.error.notSent).toBe(true);
	});

	it.each([502, 503, 504])("is a cut too when the proxy says it (%d): whether the question arrived is not known then", async (status) => {
		start({ answers: false });
		const seen = follow(target.fetch(WRITING, { method: "POST" }));
		asked[0].answer(new Response("<html>nobody</html>", { status }));
		await pass(3100);
		expect(seen.error.message).toBe("Failed to fetch");
		expect(seen.error.notSent).toBeUndefined();
		expect(state.heard).not.toHaveBeenCalled();
	});

	it("is not a site that refuses with the same number: it is there, and its words are given", async () => {
		start();
		const seen = follow(target.fetch(WRITING, { method: "POST" }));
		asked[0].answer(new Response('{"exc_type":"InReadOnlyMode"}', { status: 503 }));
		await pass(10);
		expect(seen.is).toBe("answered");
		expect(await seen.answer.json()).toEqual({ exc_type: "InReadOnlyMode" });
		expect(state.heard).toHaveBeenCalledTimes(1);
	});
});

//// Neoffice — a request that fails by itself has the server looked at before its caller hears of it (24.12.2026)
describe("a request that fails at once, as behind a router the Internet has left", () => {
	it("has the server looked at before its caller hears of it: he knows then that the till is cut off", async () => {
		start({ answers: false });
		const seen = follow(target.fetch(WRITING, { method: "POST" }));
		asked[0].fail(new TypeError("Failed to fetch"));
		await pass(2900);
		expect(state.lookNow).toHaveBeenCalledTimes(1);
		expect(seen.is).toBe("waiting");
		await pass(200);
		expect(state.serverSilent).toBe(true);
		expect(seen.error.message).toBe("Failed to fetch");
	});

	it("is that one's failure alone when the server answers", async () => {
		start({ answers: true });
		const seen = follow(target.fetch(WRITING, { method: "POST" }));
		asked[0].fail(new TypeError("Failed to fetch"));
		await pass(100);
		expect(seen.is).toBe("failed");
		expect(state.serverSilent).toBe(false);
	});

	it("is no sign of a cut when its caller gave it up himself", async () => {
		start({ answers: true });
		const caller = new AbortController();
		const seen = follow(target.fetch(READING, { method: "POST", signal: caller.signal }));
		caller.abort();
		await pass(100);
		expect(seen.is).toBe("failed");
		expect(state.lookNow).not.toHaveBeenCalled();
	});
});
