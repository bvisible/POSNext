//// Neoffice — added file (no upstream equivalent), 14.12.2026. A session can be closed from another screen (« close all sessions »)
//// while this one still shows it: the server refuses a sale on it (pos_next.api.invoices.ShiftClosedError).

export function isClosedSessionError(error) {
	return error?.exc_type === "ShiftClosedError";
}

/**
 * The marks of the lines not sent to the kitchen yet. A send marks them "Pending" before it asks the server: the function
 * returned puts them back, for a send the server refused. A line the kitchen moved on since keeps its state.
 */
export function holdUnsentMarks(lines) {
	const unsent = lines
		.filter((row) => !row.kds_status || row.kds_status === "Waiting")
		.map((row) => [row, row.kds_status]);
	return () => {
		for (const [row, status] of unsent) {
			if (row.kds_status === "Pending") row.kds_status = status;
		}
	};
}

/**
 * What became of the session on screen, asked from the server: "gone" (no session of mine is open), "replaced" (another one is),
 * "open" (unchanged, or the server cannot be asked: an offline sale is queued, never refused).
 */
export async function sessionFate(shown, call) {
	if (!shown) return "open";
	let data;
	try {
		data = await call("pos_next.api.shifts.check_opening_shift");
	} catch {
		return "open";
	}
	const now = data?.pos_opening_shift?.name || null;
	if (now === shown) return "open";
	return now ? "replaced" : "gone";
}
