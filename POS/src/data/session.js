import router from "@/router";
import { createResource } from "frappe-ui";
import { computed, reactive } from "vue";

import { ensureCSRFToken } from "@/utils/csrf";
import { cleanupUserSession } from "@/utils/sessionCleanup";
//// Neoffice — the bootstrap is reloaded at sign-in, below.
import { useBootstrapStore } from "@/stores/bootstrap";
//// Neoffice — a sign-in is a session of its own: the till asks again to keep its staff signed in (utils/keepSignedIn.js).
import { forgetKeepSignedIn } from "@/utils/keepSignedIn";
//// Neoffice — a sign-out the site did not hear, in a cut
import { forgetTheSignOut, oweTheSignOut, whoSignedOutHere } from "@/utils/signOutOwed";
import { userResource, userData } from "./user";

export function sessionUser() {
	const cookies = new URLSearchParams(document.cookie.split("; ").join("&"));
	let _sessionUser = cookies.get("user_id");
	//// Neoffice — nor is he who signed out while nobody answered: his cookies still name him (utils/signOutOwed.js, 25.12.2026)
	if (_sessionUser === "Guest" || _sessionUser === whoSignedOutHere()) {
		_sessionUser = null;
	}
	return _sessionUser;
}

export const session = reactive({
	login: createResource({
		url: "login",
		makeParams({ email, password }) {
			return {
				usr: email,
				pwd: password,
			};
		},
		async onSuccess(data) {
			//// Neoffice — first: he may be the one whose sign-out was waiting for the site
			forgetTheSignOut();
			// Initialize CSRF token immediately after successful login
			await ensureCSRFToken();

			//// Neoffice — the session just opened has not been stamped: the till's profile load asks for its days (NeoResto lot 1, 01.11.2026).
			forgetKeepSignedIn();

			await userResource.reload();

			//// Neoffice — the bootstrap carries what the till asks of its user (the authorization policy and the PIN
			//// length, the switch to the desk, the till's settings): a sign-out resets it (utils/sessionCleanup), and the
			//// page loads it once, so a sign-in in the same tab loads the new user's before the till opens. Without it
			//// an expense void failed with "requires authorization" and the PIN field fell back to 4 digits until a
			//// reload (NeoResto lot 1, task 3).
			await useBootstrapStore().loadInitialData();

			// Refresh userData from cookies after login
			// The auto-refresh interval will also pick this up, but we do it immediately for responsiveness
			userData.refresh();

			session.user = sessionUser();
			session.login.reset();
			// Don't redirect here - let the Login page watcher handle navigation
			// This prevents conflicts with the shift opening dialog flow
		},
		onError(error) {
			console.error("Login error:", error);
		},
	}),
	logout: createResource({
		url: "logout",
		async onSuccess() {
			forgetTheSignOut(); //// Neoffice — the site heard it
			await cleanupUserSession();
			userResource.reset();
			session.user = sessionUser();
			router.replace({ name: "Login" });
		},
		async onError(error) {
			console.error("Logout error:", error);
			//// Neoffice — upstream stopped at the page: his session went on, and the next person to open the till was signed in as him
			oweTheSignOut();
			// Even if logout fails on server, clear local session
			await cleanupUserSession();
			userResource.reset();
			session.user = null;
			router.replace({ name: "Login" });
		},
	}),
	user: sessionUser(),
	isLoggedIn: computed(() => !!session.user),
});
