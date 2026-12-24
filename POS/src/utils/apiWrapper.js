//// Neoffice — frappe-ui's `call` threw a TypeError on an error answer that is not JSON (a 403 page for a visitor): ours reads it as a
//// refusal with its status (maintenance#1975, utils/frappeRequest.js)
import { call as frappeCall } from "./frappeRequest";

import { awaitFirstToken, forceRefreshCSRFToken, isCSRFApiError } from "./csrf";

// Wrapped call function with CSRF auto-refresh
//// Neoffice — `options` goes to the request (frappeRequest.js, call): `giveUpWhenCut`, for a writing that can be sent again (24.12.2026).
export async function call(method, params, options) {
	//// Neoffice — the page's token first: without it the first calls of a load were refused (400) and sent again (maintenance#2929, utils/csrf.js).
	await awaitFirstToken();
	try {
		return await frappeCall(method, params, options);
	} catch (error) {
		if (isCSRFApiError(error)) {
			console.warn("CSRF token error in call(), refreshing token and retrying...");
			const refreshed = await forceRefreshCSRFToken();

			if (refreshed) {
				console.log("Retrying call after CSRF refresh...");
				//// Neoffice — `options`, as above
				return await frappeCall(method, params, options);
			}

			console.warn("Could not refresh CSRF token. Server may have ignore_csrf enabled.");
		}

		throw error;
	}
}
