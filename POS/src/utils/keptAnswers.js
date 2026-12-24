//// Neoffice — added file (no upstream equivalent). What a restaurant's till needs to be itself, kept on the device (asked on 24.12.2026, after ten minutes without the Internet in a restaurant).
////
//// Upstream keeps what a shop sells offline: articles, prices, customers, payment methods, taxes. What makes the till a restaurant's was asked of the server at every opening and kept nowhere: its
//// settings, its cards, its menus, the options of the dishes, their stations, its rooms. Opened again during a cut, the till of a restaurant was the till of a shop.
////
//// So the last good answer of each reading of the list below is kept, by person and by what was asked, and given back when the server cannot be reached. The answer says so in its header
//// (`X-Neoffice-Kept`: since when it is on the device), and what was given that way is read again as soon as the server is back (`readAgainOnReturn`).
////
//// Never on the list: money that somebody else may have spent, stock, and whatever has its own way of being kept already.
import { offlineState } from "./offline/offlineState";
import { answersShelf } from "./offline/serviceStore";

/** The readings whose last answer is kept: what the till is, never what it owes nor what it has left. */
export const KEPT_READINGS = new Set([
	// The person, the till and its settings
	"frappe.auth.get_logged_user",
	"frappe.client.has_permission",
	"pos_next.api.bootstrap.get_initial_data",
	"pos_next.pos_next.doctype.pos_settings.pos_settings.get_pos_settings",
	"pos_next.api.localization.get_allowed_locales",
	"pos_next.api.localization.get_user_language",
	"pos_next.api.pos_profile.get_default_customer",
	"pos_next.api.pos_profile.get_payment_methods",
	"pos_next.api.pos_profile.get_pos_profile_data",
	"pos_next.api.pos_profile.get_taxes",
	"pos_next.api.pos_profile.get_warehouses",
	"pos_next.api.customers.get_default_customer_group",
	"pos_next.api.product_management.get_product_management_permissions",
	"cloudprnt.till.get_till_printing",
	// The restaurant
	"pos_next.api.kitchen_events.kitchen_copy_stations",
	"pos_next.api.portions.get_portions",
	"pos_next.api.restaurant.get_active_cards",
	"pos_next.api.restaurant.get_active_menus",
	"pos_next.api.restaurant.get_all_product_option_groups",
	"pos_next.api.restaurant.get_other_cards",
	"pos_next.api.restaurant.get_preparation_stations",
	"pos_next.api.restaurant.get_restaurant_settings",
	"pos_next.api.restaurant.get_restaurant_status",
	"pos_next.api.restaurant.get_station_items_map",
	"pos_next.api.restaurant.get_tables",
	"pos_next.api.service_families.get_group_families",
]);

/** How long the device is given to find an answer: a till never waits for its own memory. */
export const SHELF_WITHIN_MS = 2000;
/** An answer given from the device while the network is said to be fine (one request lost) is read again after this. */
const READ_AGAIN_MS = 60 * 1000;
/** What a proxy says when nobody is behind it. */
const NOBODY_BEHIND = new Set([502, 503, 504]);
const METHOD_PATH = "/api/method/";
/** The body is kept as words: these said how it travelled. */
const OF_THE_JOURNEY = new Set(["content-encoding", "content-length", "transfer-encoding"]);

function methodAsked(target, input) {
	if (typeof input !== "string" && !(input instanceof URL)) return null;
	let url;
	try {
		url = new URL(input, target.location.href);
	} catch {
		return null;
	}
	if (url.origin !== target.location.origin || !url.pathname.startsWith(METHOD_PATH)) return null;
	return { name: url.pathname.slice(METHOD_PATH.length), search: url.search };
}

/** What is asked, without the time some screens add to it so that no cache answers them: with it, each reading would be another question, kept once more and never found again. */
function questionOf(body) {
	if (!body.includes('"_"')) return body;
	try {
		const { _: _askedAt, ...question } = JSON.parse(body);
		return JSON.stringify(question);
	} catch {
		return body;
	}
}

/** What the device knows, or undefined: a memory that fails or does not come is an empty one. */
function within(ms, promise) {
	return new Promise((resolve) => {
		const timer = setTimeout(resolve, ms);
		const done = (value) => {
			clearTimeout(timer);
			resolve(value);
		};
		Promise.resolve(promise).then(done, () => done());
	});
}

let ofThisPage = null;

/** Calls back once the server is there again after answers were given from the device. Gives the way to stop. */
export function readAgainOnReturn(readAgain) {
	return ofThisPage?.onReturn(readAgain) || (() => {});
}

/**
 * Has the page keep the answers of its readings, and give them back in a cut. To be called after `heedTheSilence` (utils/serverSilence.js), which makes a silent server a failure.
 *
 * @param {{ target?: Window, shelf?: typeof answersShelf, state?: typeof offlineState, who: () => string|null }} options - `who` says who is signed in; the others are for the tests
 */
export function keepTheAnswers({ target = window, shelf = answersShelf, state = offlineState, who }) {
	const own = target.fetch;
	const ask = own.bind(target);
	const given = new Set();
	const listeners = new Set();
	let timer = null;

	function keyOf(input, init) {
		const asked = methodAsked(target, input);
		if (!asked || !KEPT_READINGS.has(asked.name)) return null;
		const body = init?.body ?? "";
		const person = who();
		return person && typeof body === "string" ? [person, asked.name + asked.search, questionOf(body)].join("\n") : null;
	}

	async function fromTheDevice(key) {
		const kept = await within(SHELF_WITHIN_MS, shelf.read(key));
		if (!kept) return null;
		given.add(key);
		if (!state.isOffline) timer ||= setTimeout(readAgain, READ_AGAIN_MS);
		return new Response(kept.words, { status: 200, headers: [...kept.headers, ["X-Neoffice-Kept", new Date(kept.at).toISOString()]] });
	}

	async function keep(key, answer) {
		given.delete(key);
		try {
			const words = await answer.text();
			const headers = [...answer.headers].filter(([name]) => !OF_THE_JOURNEY.has(name.toLowerCase()));
			await shelf.write(key, { words, headers, at: Date.now() });
		} catch {
			// A device that has no room, or a network lost in the middle: the answer kept before stays
		}
	}

	function readAgain() {
		clearTimeout(timer);
		timer = null;
		if (state.isOffline || !given.size) return;
		given.clear();
		// After everyone else heard that the network is back: what reads again asks the till's own state
		Promise.resolve().then(() => [...listeners].forEach((listener) => listener()));
	}
	const forget = state.subscribe(readAgain);

	async function fetchKeeping(input, init) {
		const key = keyOf(input, init);
		if (!key) return ask(input, init);
		let answer;
		try {
			answer = await ask(input, init);
		} catch (error) {
			const kept = init?.signal?.aborted ? null : await fromTheDevice(key);
			if (!kept) throw error;
			return kept;
		}
		if (answer.ok) keep(key, answer.clone());
		else if (NOBODY_BEHIND.has(answer.status)) return (await fromTheDevice(key)) || answer;
		return answer;
	}

	target.fetch = fetchKeeping;
	const answers = {
		onReturn(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		stop() {
			clearTimeout(timer);
			forget();
			if (target.fetch === fetchKeeping) target.fetch = own;
		},
	};
	if (typeof window !== "undefined" && target === window) ofThisPage = answers;
	return answers;
}
