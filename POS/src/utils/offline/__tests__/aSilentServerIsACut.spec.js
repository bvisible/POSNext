// @vitest-environment jsdom
//// Neoffice — how fast the till knows that it is cut off, and that it is no longer (asked on 24.12.2026). With a server that stays silent it took up to a minute to know the first, and up
//// to forty seconds to know the second.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let server, looks, state;
/** The server: "answers", "silent" (nothing comes back), "gone" (the network fails at once), "ill" (an error of its own), "closed" (for an update) or "restarting" (a proxy answers for it). */
function answer(_url, { signal }) {
	looks.push(Date.now());
	if (server === "gone") return Promise.reject(new TypeError("Failed to fetch"));
	//// Neoffice — "closed" and "restarting" are no answer (25.12.2026, utils/nobodyBehind.js)
	if (server === "ill") return Promise.resolve(new Response("<html>", { status: 500 }));
	if (server === "closed") return Promise.resolve(new Response('{"exc_type":"SessionStopped"}', { status: 503 }));
	if (server === "restarting") return Promise.resolve(new Response("<html>", { status: 502 }));
	if (server === "answers") return Promise.resolve(new Response('{"message":"pong"}', { status: 200 }));
	return new Promise((_resolve, reject) => {
		signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
	});
}
const pass = (ms) => vi.advanceTimersByTimeAsync(ms);
/** The till opened a while ago on a server that answered, and then this happened to the server. */
async function openThen(next) {
	await pass(1000);
	expect(state.isOffline).toBe(false);
	server = next;
	looks.length = 0;
}

beforeEach(async () => {
	localStorage.clear();
	vi.useFakeTimers();
	vi.spyOn(Math, "random").mockReturnValue(0.5);
	vi.resetModules();
	server = "answers";
	looks = [];
	vi.stubGlobal("fetch", vi.fn(answer));
	state = (await import("../offlineState")).offlineState;
});
afterEach(() => {
	state.destroy();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	vi.useRealTimers();
});

describe("the look a silent request asks for", () => {
	it("decides alone when nothing answers it, and says that the server is silent", async () => {
		await openThen("silent");
		const verdict = state.lookNow();
		await pass(2900);
		expect(state.serverOnline).toBe(true);
		await pass(200);
		expect(await verdict).toMatchObject({ answered: false });
		expect(state.serverOnline).toBe(false);
		expect(state.serverSilent).toBe(true);
		expect(state.getState()).toMatchObject({ isOffline: true, serverSilent: true });
	});

	//// Neoffice — a payment whose request failed at once asked the state before it was told of the cut, 150 ms later: an error was shown and the sale was not kept (25.12.2026)
	it("has told everyone by the time it gives its verdict, and tells them once", async () => {
		await openThen("gone");
		const told = [];
		state.subscribe(({ isOffline, transition }) => told.push([isOffline, transition]));
		await state.lookNow();
		expect(told).toEqual([[true, "went-offline"]]);
		await pass(1000);
		expect(told).toHaveLength(1);
	});

	it("is one look for all who ask at the same time", async () => {
		await openThen("silent");
		const all = Promise.all([state.lookNow(), state.lookNow(), state.lookNow()]);
		await pass(3100);
		expect(await all).toHaveLength(3);
		expect(looks).toHaveLength(1);
	});

	it("says the server is there when it answers with an error, and does not cut the till off for it", async () => {
		await openThen("ill");
		const verdict = await state.lookNow();
		expect(verdict).toMatchObject({ answered: true });
		expect(state.serverOnline).toBe(true);
		expect(state.serverSilent).toBe(false);
	});

	//// Neoffice — utils/nobodyBehind.js (25.12.2026)
	it.each(["closed", "restarting"])("cuts the till off at once from a site that is %s, and brings it back a few seconds after", async (gone) => {
		await openThen(gone);
		expect(await state.lookNow()).toMatchObject({ answered: false });
		expect(state.isOffline).toBe(true);
		expect(state.serverSilent).toBe(true);
		server = "answers";
		await pass(7000);
		expect(state.isOffline).toBe(false);
	});

	it("waits longer for a server that has been slow all along, never more than five seconds", async () => {
		await openThen("silent");
		state._networkMonitor._latencyHistory = [2400, 2200];
		state.lookNow();
		await pass(4500);
		expect(state.serverOnline).toBe(true);
		await pass(200);
		expect(state.serverOnline).toBe(false);
	});

	it("uses the last verdict when it is fresh enough for who asks", async () => {
		await openThen("gone");
		await state.lookNow();
		const seen = looks.length;
		await pass(2000);
		expect(await state.lookNow({ freshFor: 10000 })).toMatchObject({ answered: false });
		expect(looks).toHaveLength(seen);
	});
});

describe("a server that is slow, not away", () => {
	it("is not taken for a cut when it answered anything while it was looked at", async () => {
		await openThen("silent");
		const verdict = state.lookNow();
		await pass(2000);
		state.heard();
		await pass(1100);
		expect(await verdict).toMatchObject({ answered: true });
		expect(state.isOffline).toBe(false);
		expect(state.serverSilent).toBe(false);
	});

	it("is taken for a cut when its last answer is older than the look", async () => {
		await openThen("silent");
		state.heard();
		await pass(10);
		state.lookNow();
		await pass(3100);
		expect(state.serverSilent).toBe(true);
	});

	it("brings the till back at once when an answer comes during a cut", async () => {
		await openThen("gone");
		await state.lookNow();
		expect(state.isOffline).toBe(true);
		server = "answers";
		state.heard();
		await pass(300);
		expect(state.isOffline).toBe(false);
	});
});

describe("a page that opens on a silent server", () => {
	const reopen = async () => {
		state.destroy();
		vi.resetModules();
		state = (await import("../offlineState")).offlineState;
	};

	it("knows it in six seconds: a server at work can take that long for its first answer", async () => {
		server = "silent";
		await pass(5900);
		expect(state.serverOnline).toBe(true);
		await pass(200);
		expect(state.isOffline).toBe(true);
		expect(state.serverSilent).toBe(true);
	});

	it("knows it in two seconds when it was cut off a moment ago: opened again in the middle of a cut, it does not wait again", async () => {
		await openThen("silent");
		state.lookNow();
		await pass(3100);
		await pass(60 * 1000);
		await reopen();
		await pass(1900);
		expect(state.serverOnline).toBe(true);
		await pass(200);
		expect(state.serverSilent).toBe(true);
	});

	it("remembers a cut that lasts, and forgets it at the first answer of the page that opened in it", async () => {
		await openThen("silent");
		state.lookNow();
		await pass(3100);
		await pass(40 * 60 * 1000);
		await reopen();
		await pass(2100);
		expect(state.serverSilent).toBe(true);

		server = "answers";
		await reopen();
		await pass(100);
		server = "silent";
		await reopen();
		await pass(2100);
		expect(state.serverOnline).toBe(true);
	});

	it("takes its six seconds again once the network came back, or the next day", async () => {
		await openThen("silent");
		state.lookNow();
		await pass(3100);
		server = "answers";
		await pass(8000);
		expect(state.serverSilent).toBe(false);
		server = "silent";
		await reopen();
		await pass(2100);
		expect(state.serverOnline).toBe(true);
		await pass(4000);
		expect(state.serverSilent).toBe(true);

		vi.setSystemTime(Date.now() + 16 * 60 * 60 * 1000);
		await reopen();
		await pass(2100);
		expect(state.serverOnline).toBe(true);
	});
});

describe("a till that is cut off", () => {
	async function cut() {
		await openThen("gone");
		await state.lookNow();
		expect(state.isOffline).toBe(true);
	}

	it("looks for the server every five seconds, for ten minutes, then more and more rarely", async () => {
		await cut();
		looks.length = 0;
		await pass(60 * 1000);
		expect(looks.length).toBeGreaterThanOrEqual(11);
		await pass(10 * 60 * 1000);
		looks.length = 0;
		await pass(60 * 1000);
		expect(looks.length).toBeLessThanOrEqual(6);
	});

	it("is back a second after the server answered for the first time", async () => {
		await cut();
		server = "answers";
		looks.length = 0;
		while (!looks.length) await pass(500);
		expect(state.serverOnline).toBe(false);
		await pass(1100);
		expect(state.serverOnline).toBe(true);
		expect(state.serverSilent).toBe(false);
		expect(state.isOffline).toBe(false);
	});

	it("is told to the other tabs with the silence, and heard from them", async () => {
		await openThen("answers");
		const heard = vi.fn();
		state.subscribe(heard);
		state._handleCrossTabSync({ serverOnline: false, serverSilent: true });
		await pass(200);
		expect(state.serverSilent).toBe(true);
		expect(heard).toHaveBeenCalledWith(expect.objectContaining({ isOffline: true, serverSilent: true }));
	});
});
