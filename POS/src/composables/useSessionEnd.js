//// Neoffice — added file (no upstream equivalent). The end of a session (validated on 28.12.2026: « on reste sur la clôture »): once it is closed, from here or from the main till, the
//// screen stays on it until its person signs out or opens the next one. The till opened the window of the next session half a second after the closing. It is kept on the device, so
//// that a page read again (an update, a tablet that slept) comes back to it, and forgotten when a session opens or the person signs out.
//// The server side is pos_next/api/closed_session.py.
import { ref } from "vue";
import { call } from "@/utils/apiWrapper";
import { currentUser } from "@/utils/draftOwner";
import { logger } from "@/utils/logger";

const log = logger.create("SessionEnd");
const KEY = "pos_session_end";
/** The event the server sends to the screens of the person whose session was closed (closed_session.EVENT). */
export const SESSION_CLOSED = "pos_session_closed";

// One for the page: the drawer that says it and the page that opens it read the same one
const session = ref("");
const end = ref(null);
const shown = ref(false);
// "" | "reading" | "failed": in both the figures are not there, the two ways on are
const state = ref("");

// Kept with whose it is: on a till several people share, the next one to sign in is neither shown it nor refused it by the server
function keep(name) {
	try {
		if (name) localStorage.setItem(KEY, JSON.stringify({ name, user: currentUser() }));
		else localStorage.removeItem(KEY);
	} catch {
		// No storage: the page that is open says it, the next one does not
	}
}
function kept() {
	try {
		const { name = "", user = "" } = JSON.parse(localStorage.getItem(KEY)) || {};
		return user === currentUser() ? name : "";
	} catch {
		// No storage, or something else under this name
		return "";
	}
}

async function read() {
	const asked = session.value;
	if (!asked) return null;
	state.value = "reading";
	try {
		const answer = await call("pos_next.api.closed_session.get_closed_session", { opening_shift: asked });
		if (asked !== session.value) return null;
		// None is a session that is open: the answer holds no closing
		const said = answer?.message ?? answer;
		end.value = said?.closing_shift ? said : null;
		state.value = "";
	} catch (error) {
		if (asked !== session.value) return null;
		log.warn("The figures of the closed session could not be read:", error);
		state.value = "failed";
	}
	return end.value;
}

/** The session `name` is closed: its screen stays on it. */
function show(name) {
	if (!name) return Promise.resolve(null);
	if (session.value !== name) end.value = null;
	session.value = name;
	keep(name);
	shown.value = true;
	return read();
}

/** Back to what a page read again had left; false when there is nothing, or when that session is not closed any more (its day was opened again). */
async function restore() {
	const name = kept();
	if (!name) return false;
	session.value = name;
	end.value = null;
	const said = await read();
	// Another person signed in on this device, or the day was opened again: nothing of it is theirs
	if (!said) {
		forget();
		return false;
	}
	shown.value = true;
	return true;
}

function forget() {
	session.value = "";
	end.value = null;
	shown.value = false;
	state.value = "";
	keep("");
}

export function useSessionEnd() {
	return { session, end, shown, state, show, read, restore, forget };
}
