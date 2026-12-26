//// Neoffice — added file (no upstream equivalent). Who is signed in at the till, for the queues of the device and for the client of the worker, which asks for nothing else (26.12.2026: read from
//// cashMovements.js, where it stood, it brought the calls of the server along)
/**
 * The signed-in user, as the server sees the session (the `user_id` cookie Frappe sets), or null.
 * @returns {string|null}
 */
export const sessionUserId = () => {
	let user = null;
	try {
		const cookie = String(globalThis.document?.cookie || "")
			.split("; ")
			.find((part) => part.startsWith("user_id="));
		user = cookie ? decodeURIComponent(cookie.slice("user_id=".length)) : null;
	} catch {
		user = null;
	}
	user = user || globalThis.window?.frappe?.session?.user || null;
	return user && user !== "Guest" ? user : null;
};
