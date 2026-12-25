//// Neoffice — the first calls of a page wait for its token (below); a visitor with no session has none to wait for (maintenance#1975, utils/visitorPage.js).
import { isAVisitorWithoutSession } from "./visitorPage";
//// Neoffice — the first call of a page opened before a training is refused with its old token and asks for a new one here: the page is loaded again instead of sending a real sale into the training (utils/trainingBorder.js).
import { crossed } from "./trainingBorder";

const CSRF_COOKIE = "csrf_token";
const CSRF_PLACEHOLDER = "{{ csrf_token }}";
const CSRF_TOKEN_ENDPOINT = "/api/method/pos_next.api.utilities.get_csrf_token";

let refreshPromise = null;
let lastKnownToken = null;
//// Neoffice — Biome lint only (useConst): `let tokenRefreshCallbacks` became `const`.
//// The array is pushed into but never reassigned, so nothing changes (458d81a9, 2026-03-20
//// "remove BrainWise branding, add restaurant mode, and code formatting").
//// remove BrainWise branding, add restaurant mode, and code formatting — 458d81a
const tokenRefreshCallbacks = []; // Callbacks to notify when token is refreshed

function readCookie(name) {
	const value = `; ${document.cookie}`;
	const parts = value.split(`; ${name}=`);
	if (parts.length === 2) {
		return parts.pop().split(";").shift() || null;
	}
	return null;
}

function normalizeToken(token) {
	if (typeof token !== "string" || token === CSRF_PLACEHOLDER || !token) {
		return null;
	}
	return token;
}

function setGlobalToken(token, source) {
	if (!token) {
		return null;
	}

	window.csrf_token = token;

	if (token !== lastKnownToken) {
		const prefix = token.substring(0, 10);
		const context = source === "response" ? "initialized" : "loaded";
		if (import.meta.env.DEV) {
			console.log(`CSRF token ${context}: ${prefix}...`);
		}
		lastKnownToken = token;

		// Notify all registered callbacks about the token refresh
		//// Neoffice — the "code formatting" third of 458d81a9 (2026-03-20 "remove BrainWise
		//// branding, add restaurant mode, and code formatting"): a repo-wide Biome pass that
		//// put parentheses round arrow parameters, rewrote single quotes to double and reflowed
		//// long lines. It changes no behaviour — this file's only real divergence from upstream
		//// is the customer-display Authorization block further down (6ad7a068).
		tokenRefreshCallbacks.forEach((callback) => {
			try {
				callback(token);
			} catch (error) {
				console.error("Error in CSRF token refresh callback:", error);
			}
		});
	}

	return token;
}

//// Neoffice — the token for a RAW fetch (NeoResto lot 1, Daniel 01.11: the menu designer's preview was blank, « ça a marché, et là ça ne marche plus »). The menu designer posts with `fetch`, to get an HTML page and a PDF
//// that `call` cannot return, and read the token from a `csrf_token` COOKIE: Frappe sets none (the token lives in `window.csrf_token`, from the page's boot), so the header was empty and the server answered 400, the
//// preview got no HTML and stayed white. This is the one place that says where the token comes from: the page's own, else the cookie, else the server's.
export async function currentCSRFToken() {
	await ensureCSRFToken({ silent: true });
	return normalizeToken(window.csrf_token) || getCSRFTokenFromCookie() || "";
}

export function onCSRFTokenRefresh(callback) {
	//// Neoffice — same Biome formatter pass (458d81a9): single quotes rewritten to double.
	if (typeof callback === "function") {
		tokenRefreshCallbacks.push(callback);
	}
}

export function getCSRFTokenFromCookie() {
	const token = normalizeToken(readCookie(CSRF_COOKIE));
	if (token) {
		setGlobalToken(token, "cookie");
	}
	return token;
}

async function fetchCSRFToken() {
	// Use raw fetch (not frappeRequest) to avoid circular dependency:
	// - This function is called when CSRF token is invalid
	// - frappeRequest is wrapped with CSRF auto-refresh
	// - Using frappeRequest here would cause infinite loop
	// GET requests to @frappe.whitelist() endpoints don't require CSRF tokens
	const response = await fetch(CSRF_TOKEN_ENDPOINT, {
		method: "GET",
		credentials: "include", // Include session cookies
		cache: "no-store", // Bypass service worker cache for CSRF token refresh
		headers: {
			Accept: "application/json",
			"X-Frappe-Site-Name": window.location.hostname,
		},
	});

	//// Neoffice — no token for a page that is on the wrong side of a training: what it was about to send stays unsent.
	if (crossed(response)) return { response: { ok: false, status: 0 }, data: null };

	let data = null;
	const contentType = response.headers.get("content-type") || "";
	if (contentType.includes("application/json")) {
		try {
			data = await response.json();
		} catch (error) {
			console.warn("Could not parse CSRF refresh response as JSON");
		}
	}

	return { response, data };
}

function extractTokenFromResponse(data) {
	// Frappe API response structure: { message: { csrf_token: "..." } }
	return normalizeToken(data?.message?.csrf_token);
}

//// Neoffice — the token, awaited once before the first call of a page (maintenance#2929, the audit of 18.11). Frappe puts none in the till's page, so the calls that start with
//// it (the user, the dictionary's stamp, the colour mode) went out without one, were refused (400, « CSRFTokenError ») and sent again after a refresh: two refusals in the
//// browser's log on every load of /pos, and three requests doubled. The wrappers below wait for the token the app asks for in parallel anyway. Asked once per page, the answer
//// kept, so a page that has no session (the customer display) is not asked again at every call.
let tokenBeforeFirstCall = null;
export function awaitFirstToken() {
	if (typeof window !== "undefined" && normalizeToken(window.csrf_token))
		return Promise.resolve(true);
	if (isAVisitorWithoutSession()) return Promise.resolve(false);
	//// Neoffice — a renewal empties the token before it asks for the new one: the kitchen's and the floor's readings, asked every few seconds, left in between
	//// with none and were refused, « no token sent » (maintenance#4143, 25.12.2026).
	if (refreshPromise) return refreshPromise;
	tokenBeforeFirstCall ||= ensureCSRFToken({ silent: true }).catch(() => false);
	return tokenBeforeFirstCall;
}

export async function ensureCSRFToken({ forceRefresh = false, silent = false } = {}) {
	if (!forceRefresh) {
		// Check if we already have a valid token in window.csrf_token
		if (
			window.csrf_token &&
			typeof window.csrf_token === "string" &&
			window.csrf_token !== CSRF_PLACEHOLDER
		) {
			return true;
		}

		// Fallback: check cookie (though Frappe typically doesn't use csrf_token cookies)
		const existingToken = getCSRFTokenFromCookie();
		if (existingToken) {
			return true;
		}
	}

	if (refreshPromise) {
		return refreshPromise;
	}

	refreshPromise = (async () => {
		try {
			// Clear any stale token before fetching a new one
			if (forceRefresh) {
				window.csrf_token = null;
				lastKnownToken = null;
				//// Neoffice — the calls that start before the new token comes wait for it (awaitFirstToken); cut, it is asked again at the next call
				tokenBeforeFirstCall = null;
			}

			const { response, data } = await fetchCSRFToken();

			if (response.status === 401 || response.status === 403) {
				if (!silent && import.meta.env.DEV) {
					console.log("User not authenticated, skipping CSRF token refresh");
				}
				return false;
			}

			if (!response.ok) {
				if (!silent) {
					console.warn("Failed to refresh CSRF token, status:", response.status);
				}
				// For non-OK responses, don't try to extract token from potentially invalid data
				return false;
			}

			// First check if the cookie was updated by the API call
			const tokenFromCookie = getCSRFTokenFromCookie();
			if (tokenFromCookie) {
				if (!silent && forceRefresh && import.meta.env.DEV) {
					console.log("CSRF token refreshed via cookie update");
				}
				return true;
			}

			// Extract token from response payload (this is the primary method for Frappe)
			const tokenFromResponse = extractTokenFromResponse(data);
			if (tokenFromResponse) {
				setGlobalToken(tokenFromResponse, "response");
				if (!silent && forceRefresh && import.meta.env.DEV) {
					console.log("CSRF token refreshed from response payload");
				}
				return true;
			}

			if (!silent) {
				console.warn("CSRF token not found after refresh attempt");
			}
			return false;
		} catch (error) {
			if (!silent) {
				console.error("Failed to refresh CSRF token:", error);
			}
			return false;
		} finally {
			refreshPromise = null;
		}
	})();

	return refreshPromise;
}

export async function forceRefreshCSRFToken(options = {}) {
	return ensureCSRFToken({ ...options, forceRefresh: true });
}

export function isCSRFApiError(error) {
	if (!error) {
		return false;
	}

	if (error.exc_type === "CSRFTokenError") {
		return true;
	}

	if (typeof error.message === "string" && error.message.toLowerCase().includes("csrf")) {
		return true;
	}

	if (Array.isArray(error.messages)) {
		return error.messages.some(
			(message) => typeof message === "string" && message.toLowerCase().includes("csrf")
		);
	}

	return false;
}

export function createCSRFAwareRequest(originalRequest, { silent = false } = {}) {
	return async function csrfAwareRequest(...args) {
		//// Neoffice — added block, no upstream equivalent. A paired second screen (/display) has
		//// no Frappe session, only an API key in localStorage: validate_api_key's
		//// frappe.set_user() lasts a single request, so every later call ran as Guest and came
		//// back 403 — the POS-profile dropdown on the display stayed empty. Scoped to /display
		//// so the till itself is untouched (6ad7a068, 2026-07-09 "authenticate the customer
		//// display with its API key on every request").
		//// customer-display auth: paired display devices have no Frappe session,
		// only an API key (localStorage). Send it as a Frappe token Authorization
		// header so every request authenticates as the key's user and is
		// CSRF-exempt. Scoped to the /display route so it never affects the POS.
		try {
			if (typeof window !== "undefined" && window.location?.pathname?.includes("/display")) {
				//// Neoffice — the key of the display's own account (stores/customerDisplay.js STORAGE_KEY_API_KEY,
				//// maintenance#2296 audit Q2), never the client's super account's it kept before under "pos_display_api_key"
				const displayKey = window.localStorage?.getItem("pos_display_key");
				if (displayKey && args[0] && typeof args[0] === "object") {
					args[0].headers = {
						...(args[0].headers || {}),
						Authorization: `token ${displayKey}`,
					};
				}
			}
		} catch {
			// ignore — fall back to normal (session) auth
		}

		//// Neoffice — the page's token first, so the first request is not refused and sent again (maintenance#2929).
		await awaitFirstToken();
		try {
			return await originalRequest.apply(this, args);
		} catch (error) {
			if (isCSRFApiError(error)) {
				if (!silent) {
					console.warn("CSRF token error detected, refreshing token and retrying...");
				}

				const refreshed = await forceRefreshCSRFToken({ silent });
				if (refreshed) {
					if (!silent && import.meta.env.DEV) {
						console.log("Retrying request after CSRF token refresh...");
					}
					return await originalRequest.apply(this, args);
				}

				if (!silent) {
					console.warn(
						"CSRF token refresh failed; request will reject with original error"
					);
				}
			}

			throw error;
		}
	};
}
