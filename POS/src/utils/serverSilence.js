//// Neoffice — added file (no upstream equivalent). A server that stays silent is a cut (asked on 24.12.2026, after ten minutes without the Internet in a restaurant: « un écran blanc »).
////
//// What the till keeps on the device for a cut (its session, its articles, its tables, a sale to send later) is used when a request FAILS. A browser fails at once when the device has no
//// network; but the common cut is another one: the Wi-Fi is there and nothing answers behind it. A request then neither fails nor answers for tens of seconds, and the till waits with it: a
//// page left white, a wheel that turns as long as the cut lasts, a button that does nothing.
////
//// So every request of the till to its server goes through here:
////
//// - left without an answer for PATIENCE_MS, it has the server looked at (utils/offline/offlineState.js, `lookNow`). A server that answers is slow, not away: the request goes on waiting;
//// - when nothing answers the look either, the till is cut off. What only READS is given up, with the error a lost network gives: everything that was written for a cut starts then. What WRITES
////   goes on waiting: whether it was done is not known, and most cuts are short. A caller that can send its writing again without doing it twice says so (utils/giveUpWhenCut.js);
//// - a request that fails by itself has the server looked at too, before its caller hears of it: behind a router the Internet has left, everything fails at once, and the till knew of the cut
////   half a minute later only;
//// - an answer that nobody gave (the site is closed for an update, a proxy finds nobody behind it: utils/nobodyBehind.js) is that same failure (25.12.2026);
//// - as long as the till is cut off, a request is refused at once, and the error says that it never left (`notSent`).
////
//// A till put offline by its cashier, a device that knows it has no network and a request to anything else are left as they are.
import { isGivenUpWhenCut } from "./giveUpWhenCut";
import { isNoAnswer } from "./noAnswer";
import { nobodyBehind } from "./nobodyBehind";
import { offlineState } from "./offline/offlineState";

/** How long a request waits for an answer before the server is looked at. */
export const PATIENCE_MS = 4000;
/** A server that answers may be slow: it is looked at again at this pace while the request waits. */
export const LOOK_AGAIN_MS = 10000;
/** While the till is cut off the server is looked at every few seconds: a look younger than this stands for a request. */
const STILL_TRUE_MS = 10000;

const PING = "/api/method/pos_next.api.ping";
const READS = /^(get|check|search|list|has|is|fetch|read|load|count|find|validate)_/;
/** The methods that write nothing and whose name does not say so. */
const READS_TOO = new Set([
	"get",
	"open_table",
	"plan_kitchen_send",
	"apply_offers",
	"item_kinds",
	"kitchen_copy_stations",
	"kitchen_copy_status",
	"rooms_of",
	"prepare_return_invoice",
	"status",
]);

/** The error of a lost network, in the words the browser gives it: what already handles one handles this one. */
function unreachable(notSent) {
	const error = new TypeError("Failed to fetch");
	if (notSent) error.notSent = true;
	return error;
}

/** `{ path, method }` of a request to the till's own server, or null for everything else. */
function askedOfTheServer(target, input, init) {
	const address = typeof input === "string" ? input : input?.url || String(input);
	let url;
	try {
		url = new URL(address, target.location.href);
	} catch {
		return null;
	}
	if (url.origin !== target.location.origin || !url.pathname.startsWith("/api/") || url.pathname === PING) return null;
	return { path: url.pathname, method: String(init?.method || input?.method || "GET").toUpperCase() };
}

function onlyReads({ path, method }) {
	if (method === "GET" || method === "HEAD") return true;
	const name = path.split("/").pop().split(".").pop();
	return READS.test(name) || READS_TOO.has(name);
}

/** The same answer with its words already here: a network can also go in the middle of an answer. */
async function wholeAnswer(answer) {
	const { status, statusText, headers } = answer;
	const words = await answer.arrayBuffer();
	return new Response([101, 204, 205, 304].includes(status) ? null : words, { status, statusText, headers });
}

/**
 * Makes the requests of a page heed the silence of its server.
 *
 * @param {{ target?: Window, state?: typeof offlineState }} [options] - for the tests
 * @returns {() => void} puts the page's own `fetch` back
 */
export function heedTheSilence({ target = window, state = offlineState } = {}) {
	const own = target.fetch;
	const ask = own.bind(target);
	const givingUp = new Set();
	const forget = state.subscribe(({ serverSilent }) => {
		if (serverSilent) for (const giveUp of [...givingUp]) giveUp();
	});

	async function heed(input, init) {
		const asked = askedOfTheServer(target, input, init);
		if (!asked || state.manualOffline || !state.browserOnline) return ask(input, init);
		if (state.serverSilent && !(await state.lookNow({ freshFor: STILL_TRUE_MS })).answered) throw unreachable(true);
		if (!onlyReads(asked) && !isGivenUpWhenCut(init)) return watched(() => ask(input, init));

		const controller = new AbortController();
		const caller = init?.signal || input?.signal;
		const callerGaveUp = () => controller.abort(caller.reason);
		if (caller?.aborted) callerGaveUp();
		else caller?.addEventListener("abort", callerGaveUp, { once: true });
		let cut = false;
		const giveUp = () => {
			cut = true;
			controller.abort(unreachable());
		};
		givingUp.add(giveUp);
		try {
			return await watched(async () => wholeAnswer(await ask(input, { ...init, signal: controller.signal })));
		} catch (error) {
			// A browser that knows no reason of its own for an abort throws an AbortError. A request that had failed before the cut was known keeps what its failure says
			throw cut && !isNoAnswer(error) ? unreachable() : error;
		} finally {
			givingUp.delete(giveUp);
			caller?.removeEventListener("abort", callerGaveUp);
		}
	}

	/** Has the server looked at as long as the request is not settled. The verdict reaches every request that waits, by the state. */
	async function watched(request) {
		let timer = null;
		let settled = false;
		const look = async () => {
			await state.lookNow().catch(() => {});
			if (!settled) timer = setTimeout(look, LOOK_AGAIN_MS);
		};
		timer = setTimeout(look, PATIENCE_MS);
		try {
			const answer = await request();
			const nobody = await nobodyBehind(answer);
			// A closed site looked at nothing of it: as good as never sent
			if (nobody) throw unreachable(nobody.closed);
			state.heard?.();
			return answer;
		} catch (error) {
			if (!state.serverSilent && isNoAnswer(error)) await state.lookNow().catch(() => {});
			throw error;
		} finally {
			settled = true;
			clearTimeout(timer);
		}
	}

	target.fetch = heed;
	return () => {
		forget();
		if (target.fetch === heed) target.fetch = own;
	};
}
