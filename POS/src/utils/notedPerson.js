//// Neoffice — added file (no upstream equivalent). Somebody booked on the phone by a name and a number, who is no customer yet (29.12.2026):
//// what the windows of the till make of what was typed, tested without a window.

/** What was typed for the customer, when the window turns to somebody it does not know: a number goes to the mobile, words to the name. */
export function typedFor(text) {
	const typed = String(text || "").trim();
	return /^[+\d\s()./'\u2019-]{5,}$/.test(typed)
		? { name: "", phone: typed }
		: { name: typed, phone: "" };
}

/** Whether a number is long enough to be somebody's: fewer digits are the country's code, or a number hardly begun. */
export const isANumber = (text) => String(text || "").replace(/\D/g, "").length >= 9;

/**
 * The person noted, as the window that makes the customer opens on them: the first word is the first name, the rest the last name. A guess the cashier
 * reads and corrects before anything is made.
 * @param {{ name?: string, phone?: string, email?: string } | null} noted
 */
export function customerOfThePerson(noted) {
	const [first = "", ...rest] = String(noted?.name || "")
		.trim()
		.split(/\s+/);
	return {
		first_name: first,
		last_name: rest.join(" "),
		mobile_no: noted?.phone || "",
		email_id: noted?.email || "",
	};
}
