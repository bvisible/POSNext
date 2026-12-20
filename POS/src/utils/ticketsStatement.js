//// Neoffice — added file (no upstream equivalent). The statement of the tickets of a closing, as a PDF (20.12.2026): the list the manager has in
//// front of them (filters and order kept), with a box per ticket, ticked or empty, to hold against the card terminal's own slip. The call is a POST that
//// answers with the file itself, so it does not go through `call` (which reads JSON): the token is the page's own, as for the menu designer's PDF.
import { currentCSRFToken } from "@/utils/csrf";

export const STATEMENT_METHOD = "pos_next.api.tickets_statement.get_statement_pdf";

/**
 * Ask the server for the statement of some tickets.
 * @param {{pos_profile: string, opening_shifts?: string[], tickets: string[], checked: string[], filters: string[]}} args
 * @returns {Promise<Blob>} the PDF
 * @throws an error carrying the server's own messages (`_server_messages`) when it refuses, so that failureSentence can say why
 */
export async function fetchStatement(args) {
	const response = await fetch(`/api/method/${STATEMENT_METHOD}`, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			"X-Frappe-CSRF-Token": await currentCSRFToken(),
		},
		body: JSON.stringify(args),
	});
	if (!response.ok) {
		const body = await response.json().catch(() => null);
		throw Object.assign(new Error(`HTTP ${response.status}`), body || {}, {
			httpStatus: response.status,
		});
	}
	return response.blob();
}
