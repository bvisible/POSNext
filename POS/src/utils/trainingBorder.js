//// Neoffice — added file (no upstream equivalent). A till never carries anything from a training into the real data, nor
//// the reverse (design: neoffice-devops, docs/superpowers/specs/2026-12-18-training-mode-design.md, decision 21).
////
//// During a training the shop's data is a copy that is erased at the end. A till lives through both borders with its page
//// open and, when the network is down, with its sales waiting in the browser. So:
////
//// - a page is in the training the server drew it in, and outside one otherwise. The server names its own on every answer
////   (neoffice_theme training_page.py). When the two differ, the page is loaded again before it sends anything;
//// - each training has its own databases in the browser. The sales, the held tickets, the articles and the prices of the
////   shop are not touched while the staff trains, a real sale that waits for the network waits for the end of the training
////   too, and the databases of a training are deleted once it is over;
//// - the till that opens without a network, or on a slow server, gets the browser's own copy of its page: the shop's, with no
////   frame. While a training runs nobody may sell in it, so it asks the server instead, whatever the time it takes. Once the
////   hour of the training has passed, the same copy is the shop again: its sales are real, and go to the shop's databases.
/**
 * @module utils/trainingBorder
 */

const HEADER = "X-Neoffice-Training";
/** The training this browser was last in, {world, until}: until its databases are deleted. */
const KNOWN = "pos_training";
const ASKED = "pos_training_asked";
/** What the browser knew of the shop when a training came in: {key: value}, given back once it is over. */
const ASIDE = "pos_training_shop";
/** In the address of the till: this page is the server's, not the browser's copy (vite.config.js, the page's cache). */
const FROM_THE_SERVER = "training";
const AGAIN_AFTER = 20000;
/** The databases of the till: a base missing here would be shared by the two worlds. */
export const DATABASES = ["pos_next_offline", "pos_next_drafts", "pos_next_checkout_attempts", "pos_next_service"];
/** What the browser keeps about the shop's data beside the databases: it names records of the world that is left. */
const ABOUT_THE_DATA = [
	"pos_shift_data",
	"pos_recent_customers",
	"pos_frequent_customers",
	"pos_customers_last_sync",
	"pos_invoice_filters",
	// The rest of a ticket whose part was being paid (stores/posSelection.js) would go back on a cart of the other world
	"neo.pos.selection.rest",
	"neo.pos.selection.table",
];

let world = null;
let leaving = false;

/** The world this page is in; a worker is given its page's as its name. */
export function ownWorld() {
	if (world === null) world = typeof window === "undefined" ? globalThis.name || "" : settle();
	return world;
}

function settle() {
	const drawn = window.neo_training?.world || "";
	const known = recall();
	if (drawn) {
		if (known?.world !== drawn) {
			// From one training to the next, what waits is the shop's still
			if (!known) putTheShopAside();
			forgetTheData();
			deleteDatabases(known?.world);
		}
		keepKnown(drawn);
		return drawn;
	}
	if (!known) return "";
	if (fromTheServer() || !(Date.now() / 1000 < known.until)) {
		// The training is over: the server drew this page outside one, or its hour has passed
		forgetTheData();
		giveTheShopBack();
		deleteDatabases(known.world);
		write(KNOWN, null);
		if (fromTheServer()) history.replaceState(history.state, "", addressWith(null));
		return "";
	}
	askTheServer(known.world);
	return "";
}

/** The hour may move while the page is open: neoffice_theme's training_sign.js keeps `neo_training.until` right. */
function keepKnown(drawn) {
	write(KNOWN, JSON.stringify({ world: drawn, until: window.neo_training?.until || 0 }));
}

function recall() {
	try {
		const known = JSON.parse(localStorage.getItem(KNOWN) || "null");
		return known?.world ? known : null;
	} catch {
		return null;
	}
}

function write(key, value) {
	try {
		if (value === null) localStorage.removeItem(key);
		else localStorage.setItem(key, value);
	} catch {
		// A browser that refuses its storage keeps nothing from one world to the other
	}
}

function forgetTheData() {
	for (const key of ABOUT_THE_DATA) write(key, null);
}

/** The shop's data does not move during a training: its open session, without which a till cannot sell offline, holds after it. */
function putTheShopAside() {
	let values = [];
	try {
		values = ABOUT_THE_DATA.map((key) => [key, localStorage.getItem(key)]);
	} catch {
		return;
	}
	write(ASIDE, JSON.stringify(Object.fromEntries(values.filter(([, value]) => value !== null))));
}

function setAside() {
	try {
		return JSON.parse(localStorage.getItem(ASIDE) || "{}");
	} catch {
		return {};
	}
}

function giveTheShopBack() {
	for (const [key, value] of Object.entries(setAside())) write(key, value);
	write(ASIDE, null);
}

/** Somebody signs out during a training: what was put aside of theirs is not for the next person (utils/sessionCleanup.js). */
export function forgetAside(keys) {
	const kept = Object.entries(setAside()).filter(([key]) => !keys.includes(key));
	write(ASIDE, kept.length ? JSON.stringify(Object.fromEntries(kept)) : null);
}

/** Those of a training that is over; the shop's have no training in their name. */
function deleteDatabases(training) {
	if (!training) return;
	for (const base of DATABASES) globalThis.indexedDB?.deleteDatabase(`${base}_${training}`);
	// The answers frappe-ui keeps and the appointments set aside, under the names neoffice_theme's training_storage.js gave them:
	// a till may never open the desk, which sweeps what the other pages left
	globalThis.indexedDB?.deleteDatabase(`neo-training:${training}:keyval-store`);
	for (const key of Object.keys(localStorage))
		if (key.startsWith(`neo-training:${training}:`)) write(key, null);
}

function addressWith(training) {
	const address = new URL(window.location.href);
	if (training === null) address.searchParams.delete(FROM_THE_SERVER);
	else address.searchParams.set(FROM_THE_SERVER, training);
	return address.href;
}

const fromTheServer = () => new URL(window.location.href).searchParams.has(FROM_THE_SERVER);

/** Load the page again from the server alone. Until it is gone, nothing leaves it. */
function askTheServer(training) {
	leaving = true;
	const last = JSON.parse(sessionStorage.getItem(ASKED) || "{}");
	// A server that would draw the page in the wrong world again and again must not turn it in circles: it stays offline and
	// asks again a little later. The browser's own copy asks at once: it has no frame, and nobody may sell in it meanwhile.
	const early = AGAIN_AFTER - (Date.now() - last.at);
	if (fromTheServer() && last.training === training && early > 0) {
		setTimeout(() => askTheServer(training), early);
		return;
	}
	sessionStorage.setItem(ASKED, JSON.stringify({ training, at: Date.now() }));
	window.location.replace(addressWith(training || "over"));
}

/** The name of a database of the till in its own world. */
export function databaseName(base) {
	const mine = ownWorld();
	return mine ? `${base}_${mine}` : base;
}

/** The world an answer comes from; null when it is not an answer of the site (a closed site, a hotspot's own page). */
export function worldOf(response) {
	if (!response?.headers?.get || response.status >= 500 || response.status === 405) return null;
	if (!(response.headers.get("content-type") || "").includes("application/json")) return null;
	return response.headers.get(HEADER) || "";
}

/**
 * The server is in another world than this page: the page is loaded again, and nothing it was about to send may leave.
 * @param {string|null} there - what `worldOf` read
 * @returns {boolean} true when the page is leaving
 */
export function crossedTo(there) {
	const mine = ownWorld();
	// Until it is gone the page stays on the wrong side: every later answer is refused too, whatever world it names
	if (leaving) return true;
	if (there === null) return false;
	if (there === mine) {
		if (mine) keepKnown(mine);
		return false;
	}
	askTheServer(there);
	return true;
}

/** `crossedTo`, on an answer of `fetch`. */
export function crossed(response) {
	return crossedTo(worldOf(response));
}

/** The first line of a ticket the till makes by itself; "" outside a training. The server marks the ones it makes. */
export function trainingLine() {
	if (!ownWorld()) return "";
	const text = document.createElement("i");
	text.textContent = window.neo_training?.texts?.print || "FORMATION";
	return `<div style="margin:0 0 8px;padding:3px 6px;border:2px solid #000;font-weight:bold;text-align:center">${text.innerHTML}</div>`;
}
