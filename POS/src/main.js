/**
 //// rebrand: rename POS Next to Neopos — 771950b
 * Neopos - Application Entry Point
 *
 * Initialization sequence:
 * 1. Register PWA service worker
 * 2. Configure Vue app with plugins and global components
 * 3. Authenticate user and initialize CSRF token (in parallel)
 * 4. Preload bootstrap data for faster page rendering
 * 5. Register router and mount app
 */

//// Neoffice — first of all, before anything imported below asks the site for something: an answer that came after a sign-in put the session of before back, and a phone that opened a code of the till was
//// signed out (28.12.2026). It stays the first import.
import "./utils/makeWayForSignIns";

import { createPinia } from "pinia";
import { createApp } from "vue";

import App from "./App.vue";
import { session, sessionUser } from "./data/session";
import { userResource } from "./data/user";
import router from "./router";
import {
	createCSRFAwareRequest,
	ensureCSRFToken,
	getCSRFTokenFromCookie,
	onCSRFTokenRefresh,
} from "./utils/csrf";
//// Neoffice — the colour mode lives in one place now (task 38a-2, ruling 131); see syncColorMode() below
import { syncColorMode } from "./utils/colorMode";
import { logger } from "./utils/logger";
import { offlineWorker } from "./utils/offline/workerClient";
import translationPlugin from "./utils/translation";
//// Neoffice — added import. The POS is a standalone SPA, so nothing mints
//// window.frappe.realtime for it the way the desk does. The customer display, the KDS
//// and runner screens and the guest-order sync all publish over the Frappe socket, so
//// the app initialises it itself at startup — see initRealtime() below (9566a909,
//// 2026-02-04 "initialize Socket.IO for customer display notifications"; a212d426, same
//// day, "dynamic site name resolution for Socket.IO namespace").
//// initialize Socket.IO for customer display notifications — 9566a90 + a212d42
import { initRealtime } from "./realtime";
import { initSocket } from "./socket";

import {
	Alert,
	Badge,
	Button,
	Dialog,
	ErrorMessage,
	FormControl,
	Input,
	TextInput,
	//// Neoffice — removed frappeRequest from this import (3ab0105e "fix(guest pages): a refusal answered as an HTML page is a refusal, and a visitor is not asked what needs a session"): frappe-ui's fetcher read a non-JSON error body (a guest's 403 HTML page) as JSON and threw; see the ./utils/frappeRequest import below
	pageMetaPlugin,
	resourcesPlugin,
	setConfig,
} from "frappe-ui";
//// Neoffice — frappe-ui's fetcher read an error answer that is not JSON (a 403 page for a visitor) as JSON and threw a TypeError on it:
//// ours reads it as a refusal with its status (maintenance#1975, utils/frappeRequest.js)
import { frappeRequest } from "./utils/frappeRequest";
import { isAVisitorWithoutSession, isCustomersPage, keepTheWords } from "./utils/visitorPage";
//// Neoffice — the till's own page kept for a cut or slow network, in a form a browser opens (utils/keepTheTillPage.js)
import { keepTheTillPage } from "./utils/keepTheTillPage";
//// Neoffice — a server that stays silent is a cut (utils/serverSilence.js)
import { heedTheSilence } from "./utils/serverSilence";
//// Neoffice — a person signed out while he works is told so (utils/sessionEnded.js)
import { heedTheEndOfTheSession } from "./utils/sessionEnded";
//// Neoffice — what makes the till a restaurant's, kept on the device for a cut (utils/keptAnswers.js)
import { keepTheAnswers } from "./utils/keptAnswers";
//// Neoffice — a sign-out the site did not hear, in a cut (utils/signOutOwed.js)
import { sendTheSignOut } from "./utils/signOutOwed";
//// Neoffice — a page that fails is said, never left white (utils/neverAWhitePage.js)
import { lookForAWhitePage, neverAWhitePage } from "./utils/neverAWhitePage";

import "./index.css";

//// Neoffice — on a phone that speaks another language than the site, Chrome laid « Translate page? » over the tables of the installed till, and words it translates are no longer the ones the till keeps
//// up to date (28.12.2026). The till has its own languages. The pages of the customers keep the offer: a tourist reads the card in his own.
if (!isCustomersPage()) keepTheWords();
//// Neoffice — before the first request of the page: a till that opened while its server stayed silent waited for its token and its user, white, as long as the browser waited (24.12.2026)
heedTheSilence();
//// Neoffice — a refusal that leaves the browser signed out: the page asks for the password again (components/common/SignInAgain.vue)
heedTheEndOfTheSession();
//// Neoffice — and after it, for a silent server is a failure by then: the last answer the device kept is given in its place
keepTheAnswers({ who: sessionUser });

//// Neoffice — added block, no upstream equivalent. Upstream POSNext is light-only; the
//// Neoffice desk carries a NeoCockpit colour-mode toggle that writes the localStorage
//// key neocockpit-colormode, and the till has to look like the rest of the suite. This
//// runs before Vue mounts so the POS opens in the right theme with no flash, and listens
//// on the storage event so a toggle made in another tab lands here too (cfc64c9c,
//// 2026-06-15 "fix(pos-dark): live theme sync with Frappe"). The dark rules it switches
//// on live in POS/src/index.css.
//// Neoffice — the body of this block moved to utils/colorMode.js (NeoResto lot 1, task 38a-2, ruling 131): the user menu and the theme button of the
//// kitchen and runner screens read and write the same mode, and three copies of the logic drifted. Same behaviour, one place.
// Adopt the shared cockpit colour mode (neocockpit-colormode) BEFORE Vue mounts,
// so the till opens in the right theme with no flash AND follows live changes
// made elsewhere (the Frappe desk NeoCockpit toggle writes the same key). POS
// runs without the NeoCockpit chrome, so it must drive data-theme itself and
// listen for cross-tab changes via the storage event. //// neoffice
syncColorMode();

const log = logger.create("Main");

// =============================================================================
// PWA Service Worker Registration
// =============================================================================

if ("serviceWorker" in navigator) {
	window.addEventListener(
		"load",
		() => {
			//// Neoffice — upstream develop registers its worker at /pos-sw.js with scope /pos, so it
			//// now controls the till page (the old /assets/pos_next/pos/ worker never did, verified
			//// osiris 2026-08-18). It no longer goes through registerSW, so a new worker never reloads
			//// the till (the reason we had set registerType to "prompt"); moving a running till onto a
			//// new build is still setupTillAutoUpdate()'s job below, at rest.
			// Scope /pos (not /assets/...) so the POS page itself can open offline.
			// No trailing slash: the page is first opened as /pos, then routed to /pos/
			navigator.serviceWorker
				.register("/pos-sw.js", { scope: "/pos" })
				.then(async (reg) => {
					log.info("Service Worker registered", reg);
					// Drop the old worker registered under the assets scope
					for (const old of await navigator.serviceWorker.getRegistrations()) {
						if (old.scope.endsWith("/assets/pos_next/pos/")) old.unregister();
					}
					// Cache the POS page now so the first visit already works offline
					await navigator.serviceWorker.ready;
					//// Neoffice — was `shell.add("/pos/")`, which kept a redirected copy no browser opens: see utils/keepTheTillPage.js (24.12.2026).
					await keepTheTillPage();
				})
				.catch((err) => log.error("Service Worker registration error", err));
		},
		{ passive: true }
	);
}

// =============================================================================
// Global Components (available in all templates without import)
// =============================================================================

const globalComponents = {
	Button,
	TextInput,
	Input,
	FormControl,
	ErrorMessage,
	Dialog,
	Alert,
	Badge,
};

// =============================================================================
// CSRF Token Management
// =============================================================================

/** Sync CSRF token to offline worker for authenticated API calls */
async function syncCSRFTokenToWorker() {
	if (window.csrf_token && typeof window.csrf_token === "string") {
		try {
			await offlineWorker.setCSRFToken(window.csrf_token);
			log.debug("CSRF token synced to worker");
		} catch (error) {
			log.warn("Failed to sync CSRF token to worker", error);
		}
	}
}

// =============================================================================
// Application Initialization
// =============================================================================

async function initializeApp() {
	const app = createApp(App);
	const pinia = createPinia();

	// Keep worker in sync when CSRF token refreshes
	onCSRFTokenRefresh((newToken) => {
		offlineWorker.setCSRFToken(newToken).catch((error) => {
			log.warn("Failed to sync refreshed CSRF token to worker", error);
		});
	});

	// Enable automatic CSRF token refresh on 401/403 errors
	const csrfAwareFrappeRequest = createCSRFAwareRequest(frappeRequest);
	setConfig("resourceFetcher", csrfAwareFrappeRequest);

	// Register plugins
	app.use(pinia);
	app.use(resourcesPlugin);
	app.use(pageMetaPlugin);
	app.use(translationPlugin);

	// Register global components
	for (const key in globalComponents) {
		app.component(key, globalComponents[key]);
	}

	// Disable double-tap zoom on mobile for faster touch response
	app.directive("touch-action", {
		mounted: (el) => (el.style.touchAction = "manipulation"),
	});

	// -------------------------------------------------------------------------
	// Authentication (CSRF + User fetched in parallel for faster startup)
	// -------------------------------------------------------------------------

	//// Neoffice — before the page asks who is signed in (25.12.2026)
	await sendTheSignOut();

	const csrfPromise = (async () => {
		const existingToken = getCSRFTokenFromCookie();
		if (existingToken) {
			log.debug("CSRF token found in cookie");
			await syncCSRFTokenToWorker();
			return true;
		}

		//// Neoffice — a visitor with no session on a customer's page is refused the token (403): not asked (maintenance#1975, utils/visitorPage.js)
		if (isAVisitorWithoutSession()) return false;

		log.debug("Fetching CSRF token...");
		try {
			await ensureCSRFToken({ silent: true });
			await syncCSRFTokenToWorker();
			return true;
		} catch {
			log.debug("CSRF fetch failed, will retry on first API call");
			return false;
		}
	})();

	const userPromise = (async () => {
		//// Neoffice — a visitor with no session on a customer's page has no user to read: get_logged_user refused him (403) on every
		//// such page (maintenance#1975, utils/visitorPage.js). The sign-in reads the user it opens (data/session.js).
		if (isAVisitorWithoutSession()) return null;
		try {
			//// Neoffice — frappe-ui's fetch() rethrows a refusal after its handlers: unread, a signed-out tablet's or till's start (403) was a page
			//// error on top of the refusal it reports below (maintenance#1975); the refusal itself is read from `promise`, as before
			if (!userResource.loading) userResource.fetch().catch(() => {});
			await userResource.promise;
			return sessionUser();
		} catch (error) {
			log.debug("User not logged in", error?.message || "No session");
			// Only a server "not logged in" logs out. A network failure (offline start,
			// server unreachable) can't confirm the session, so trust the session cookie.
			// navigator.onLine is not used: it stays true on a LAN without the server.
			return error?.exc_type === "AuthenticationError" ? null : sessionUser();
		}
	})();

	const [, user] = await Promise.all([csrfPromise, userPromise]);
	session.user = user;
	log.info(`User authenticated: ${session.user}`);

	//// Neoffice — the POS is a standalone SPA, not a desk page, so window.frappe.realtime
	//// does not exist here. We mint it at startup (only for an authenticated user) because
	//// the customer display, the KDS/runner screens and the guest-order sync all publish
	//// over the Frappe socket. `await` matters: the namespace needs the resolved site name
	//// (9566a909 2026-02-04 "initialize Socket.IO for customer display notifications";
	//// a212d426 2026-02-04 "dynamic site name resolution for Socket.IO namespace").
	// -------------------------------------------------------------------------
	// Initialize Realtime (Socket.IO for live updates)
	// -------------------------------------------------------------------------

	if (user) {
		await initRealtime();
		log.info("Realtime initialized for authenticated user");
	}

	// -------------------------------------------------------------------------
	// Bootstrap Preload (non-blocking, improves perceived performance)
	// -------------------------------------------------------------------------

	if (user) {
		import("./stores/bootstrap")
			.then(async ({ useBootstrapStore }) => {
				const bootstrapStore = useBootstrapStore();
				try {
					await bootstrapStore.loadInitialData();
					// Initialize precision settings from bootstrap data
					const { initPrecision } = await import("./utils/currency");
					//// Neoffice — Swiss cash has no coin below 0.05, so an untouched grand total (CHF 12.37)
					//// cannot be tendered. Upstream passed the bootstrap precision straight to
					//// initPrecision(); we merge in smallest_currency_fraction_value read off the POS
					//// Profile so currency.js roundTotal() can snap the total to the 0.05 step (4fdb5df4,
					//// 2026-04-04 "rounding total, tips visibility, cash quick amounts").
					//// rounding total, tips visibility, cash quick amounts — 4fdb5df
					const precision = bootstrapStore.getPreloadedPrecision();
					const posProfile = bootstrapStore.getPreloadedPOSProfile();
					initPrecision({
						...precision,
						smallest_currency_fraction:
							posProfile?.smallest_currency_fraction_value || 0,
					});
					log.debug("Precision settings initialized from bootstrap");

					// Initialize Socket.IO with correct site name from bootstrap
					if (typeof window !== "undefined") {
						if (!window.frappe) window.frappe = {};
						const siteName = bootstrapStore.getSiteName();
						window.frappe.realtime = initSocket(siteName);

						// Ensure connection is established
						//// Neoffice — Biome reformat only: the two-part condition wrapped onto four lines
						//// (458d81a9, 2026-03-20 "remove BrainWise branding, add restaurant mode, and code
						//// formatting"). Same guard, same connect().
						//// remove BrainWise branding, add restaurant mode, and code formatting — 458d81a
						if (
							window.frappe.realtime &&
							typeof window.frappe.realtime.connect === "function"
						) {
							window.frappe.realtime.connect();
							log.info("Socket initialized and connecting...", { siteName });
						}
					}
				} catch (error) {
					log.debug("Bootstrap preload failed (non-critical)", error);
				}
			})
			//// Neoffice — FORMATTING ONLY: Biome pass of 458d81a9 (2026-03-20) closed the empty
			//// arrow body, `.catch(() => { })` -> `.catch(() => {})`. `git blame -w` hides this and
			//// credits the upstream author of the line; without -w it is 458d81a9. No behaviour
			//// change — take upstream's file at the next merge and re-run `biome check --write`.
			.catch(() => {});
	}

	// -------------------------------------------------------------------------
	// Mount Application
	// -------------------------------------------------------------------------

	log.debug("Registering router, auth state:", session.isLoggedIn);
	app.use(router);
	//// Neoffice — upstream mounts at once: the waiting page (index.html) was gone before the files of the first screen were there, and the page stayed white meanwhile. And a screen
	//// that fails while it is drawn is said, with a way out (utils/neverAWhitePage.js, 24.12.2026).
	const root = document.querySelector("#app");
	const opened = await router.isReady().then(
		() => true,
		(error) => log.error("The first screen did not open", error)
	);
	neverAWhitePage(app, root);
	app.mount(root);
	if (!opened) lookForAWhitePage(root);

	//// Neoffice — a till tab stays open for days and would otherwise keep
	//// serving the build it was opened with (one till ran 14→18 Aug on stale
	//// code, straight through the deploy that fixed the double charge).
	//// Compares build stamps and reloads only when the till is at rest.
	import("./utils/tillAutoUpdate")
		.then(({ setupTillAutoUpdate }) => setupTillAutoUpdate())
		.catch((err) => log.warn("till auto-update unavailable", err));

	//// Neoffice — remote assistance on the till: a session that followed the user to /pos rejoins
	//// here (loadNeoAssist below). Customer-facing screens (meta.allowGuest) are skipped.
	router
		.isReady()
		.then(() => {
			if (!router.currentRoute.value.meta.allowGuest) loadNeoAssist(sessionUser());
		})
		.catch(() => {});

	// -------------------------------------------------------------------------
	// Scheduled CSRF Token Refresh (every 30 minutes)
	// -------------------------------------------------------------------------

	setInterval(async () => {
		log.debug("Scheduled CSRF token refresh");
		await ensureCSRFToken({ forceRefresh: true, silent: true });
		await syncCSRFTokenToWorker();
	}, 30 * 60 * 1000);
}

initializeApp();

//// Neoffice — added function, no upstream equivalent: remote assistance on the till. The desk
//// loads the theme's assist_client.js through app_include_js and the other standalone apps through
//// the NeoCockpit (frappe-sidebar-react src/assistLoader.ts); the till wears neither, so a session
//// that followed the user to /pos showed the agent nothing. Same contract as the cockpit: the theme
//// says whether assistance is set up here and which script to load (client_config, desk users only),
//// and only that script is accepted. frappe.boot.user is set because the client checks the stored
//// session's user against it before it rejoins. Nothing here blocks the till: a failure is silent.
const NEO_ASSIST_CLIENT = /^\/assets\/neoffice_theme\/js\/assist_client\.js(\?v=[\w.-]+)?$/;

function loadNeoAssist(user) {
	if (!user || window.neo_assist) return;
	fetch("/api/method/neoffice_theme.assist.client_config", {
		credentials: "same-origin",
		headers: { Accept: "application/json" },
	})
		.then((response) => (response.ok ? response.json() : null))
		.then((body) => {
			const conf = body?.message;
			const src = (conf?.enabled && conf.script) || "";
			if (!NEO_ASSIST_CLIENT.test(src)) return;
			window.frappe = window.frappe || {};
			window.frappe.boot = window.frappe.boot || {};
			window.frappe.boot.neo_assist = conf;
			window.frappe.boot.user = window.frappe.boot.user || { name: user };
			const tag = document.createElement("script");
			tag.src = src;
			document.head.appendChild(tag);
		})
		.catch(() => {});
}
