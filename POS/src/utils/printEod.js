//// Neoffice — now also imports browserPrintDoc, used below for the browser-print-dialog
//// choice (5024c1cd, maintenance#1235).
import { call } from "@/utils/apiWrapper";
import { silentPrintDoc } from "./printInvoice";

const EOD_PRINT_FORMAT = "POS Next EOD Report";

//// Neoffice — the end-of-day report no longer always goes silently to the printer saved in
//// the settings: the cashier picks a QZ Tray printer or the browser's print dialog, or
//// prints later from the shift history (neoffice-maintenance#1235).
/** Value of the printer menu meaning "browser print dialog" (not a QZ Tray printer name). */
export const EOD_BROWSER_PRINTER = "__browser__";

//// Neoffice — the report on the till's own receipt printer, the Star CloudPRNT one (the server queues it, the printer
//// fetches it): no QZ Tray and no browser needed, so it works from a tablet.
/** Value of the printer menu meaning "the till's own receipt printer" (not a QZ Tray printer name). */
export const EOD_TILL_PRINTER = "__till__";

const EOD_PRINTER_STORAGE_KEY = "pos_eod_printer";

export function getSavedEodPrinter() {
	try {
		return localStorage.getItem(EOD_PRINTER_STORAGE_KEY) || "";
	} catch {
		return "";
	}
}

export function saveEodPrinter(value) {
	try {
		localStorage.setItem(EOD_PRINTER_STORAGE_KEY, value || "");
	} catch {
		// localStorage can be blocked; the choice then only lasts for this dialog.
	}
}

/**
 * Print a POS Closing Shift end-of-day report.
 * @param {string} closingShiftName
 * @param {string} [printer] - a QZ Tray printer name, EOD_BROWSER_PRINTER for the browser dialog
 *   (A4 sheet) or EOD_TILL_PRINTER for the till's receipt printer. Empty falls back to the QZ Tray
 *   printer saved in the POS settings.
 */
export async function printEODReport(closingShiftName, printer = "") {
	//// Neoffice — the till's own receipt printer (the Star CloudPRNT one): the server queues the report and nothing runs on this device; see EOD_TILL_PRINTER above.
	if (printer === EOD_TILL_PRINTER) {
		await call("pos_next.api.eod_report.print_on_till_printer", {
			closing_shift: closingShiftName,
		});
		return;
	}
	if (printer === EOD_BROWSER_PRINTER) {
		//// Neoffice — the browser dialog goes through `printOnPaper` (an A4 sheet, defined below) instead of upstream's `browserPrintDoc`, which prints the roll's 80 mm column.
		await printOnPaper(() => fetchReportHTML(closingShiftName));
		return;
	}
	await silentPrintDoc("POS Closing Shift", closingShiftName, EOD_PRINT_FORMAT, printer);
}

//// Neoffice — the report through the browser's own print dialog, on a normal printer: the print format lays it out for an
//// A4 sheet when the request says `paper=a4`, where the shared browserPrintDoc (printInvoice.js) sends no such parameter and
//// prints the roll's 80 mm column. It lives here and not in printInvoice.js so that this upstream file stays as it is.
//// On an Android tablet the print goes through a tab of its own: Chrome for Android prints the whole till page for
//// `iframe.contentWindow.print()` rather than the iframe, and the tab is what hands the sheet to Mopria or the system's
//// print service. The tab is opened before the report is fetched, while the tap still counts for the popup blocker.
//// Not checked on a tablet yet.
//// Neoffice — the sheet is read by the caller (`getHtml`): the closing's report, or the X ticket of the open shift (14.12.2026).
async function printOnPaper(getHtml) {
	const tab = isAndroidBrowser() ? window.open("", "_blank") : null;
	let html;
	try {
		//// Neoffice — see above: not always the closing report any more.
		html = await getHtml();
	} catch (err) {
		tab?.close();
		throw err;
	}
	if (tab) {
		tab.document.open();
		tab.document.write(html);
		tab.document.close();
		tab.focus();
		// The sheet needs a moment to lay out before the system's print dialog takes it.
		setTimeout(() => tab.print(), 300);
		return;
	}
	await new Promise((resolve, reject) => {
		const frame = document.createElement("iframe");
		frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
		frame.onload = () => {
			try {
				frame.contentWindow.focus();
				frame.contentWindow.print();
				resolve();
			} catch (err) {
				reject(err);
			} finally {
				setTimeout(() => frame.remove(), 60_000);
			}
		};
		frame.srcdoc = html;
		document.body.appendChild(frame);
	});
}

//// Neoffice — the X ticket (14.12.2026): the shift so far, printed before the closing and closing nothing. It goes to the till's own
//// receipt printer, or to an A4 sheet through the browser; there is no closing yet, so it is named by its open shift, not by a closing.
/**
 * Print the X ticket of an open shift.
 * @param {string} openingShift - the POS Opening Shift still open
 * @param {string} [printer] - EOD_TILL_PRINTER for the till's receipt printer, anything else for the A4 sheet
 */
export async function printXReport(openingShift, printer = EOD_BROWSER_PRINTER) {
	if (printer === EOD_TILL_PRINTER) {
		await call("pos_next.api.eod_report.print_x_on_till_printer", { opening_shift: openingShift });
		return;
	}
	await printOnPaper(() => fetchXReportHTML(openingShift));
}

//// Neoffice — the recap of the whole till (14.12.2026): one sheet for every session, person by person. `recap` is { posProfile,
//// closingShifts }: the closings of the sessions closed together, or none for the X recap of the sessions still open.
/**
 * Print the recap of the whole till.
 * @param {{posProfile: string, closingShifts?: string[]}} recap
 * @param {string} [printer] - EOD_TILL_PRINTER for the till's receipt printer, anything else for the A4 sheet
 */
export async function printRecap(recap, printer = EOD_BROWSER_PRINTER) {
	const params = {
		pos_profile: recap.posProfile,
		closing_shifts: JSON.stringify(recap.closingShifts || []),
	};
	if (printer === EOD_TILL_PRINTER) {
		await call("pos_next.api.open_shifts.print_recap_on_till_printer", params);
		return;
	}
	await printOnPaper(async () => {
		const result = await call("pos_next.api.open_shifts.get_recap_html", params);
		const html = result?.html || result?.message?.html;
		if (!html) throw new Error("Failed to get the recap from the server");
		return `<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"></head>
<body>${html}</body>
</html>`;
	});
}

//// Neoffice — the report as a file and as a mail, whatever the till has for a printer (20.12.2026): a till worked from a computer has no
//// receipt printer, and the boss wants the figures by mail. The same three papers as above: the closing's report, the X ticket, the recap.
/**
 * The address that gives the PDF (A4 sheet) of a paper, to open in a tab.
 * @param {{closingShift?: string, openingShift?: string, recap?: {posProfile: string, closingShifts?: string[]}}} paper
 */
export function pdfUrlOf({ closingShift = "", openingShift = "", recap = null }) {
	if (recap) {
		const shifts = encodeURIComponent(JSON.stringify(recap.closingShifts || []));
		return `/api/method/pos_next.api.open_shifts.get_recap_pdf?pos_profile=${encodeURIComponent(recap.posProfile)}&closing_shifts=${shifts}`;
	}
	if (closingShift) {
		return `/api/method/frappe.utils.print_format.download_pdf?doctype=${encodeURIComponent(
			"POS Closing Shift"
		)}&name=${encodeURIComponent(closingShift)}&format=${encodeURIComponent(
			EOD_PRINT_FORMAT
		)}&no_letterhead=1&paper=a4`;
	}
	return `/api/method/pos_next.api.eod_report.get_x_report_pdf?opening_shift=${encodeURIComponent(openingShift)}`;
}

/**
 * Mail the PDF of a paper (same argument as pdfUrlOf, plus the addresses).
 * @returns {Promise<void>}
 */
export async function emailPaper({ closingShift = "", openingShift = "", recap = null }, recipients) {
	if (recap) {
		await call("pos_next.api.open_shifts.send_recap_email", {
			pos_profile: recap.posProfile,
			closing_shifts: JSON.stringify(recap.closingShifts || []),
			recipients,
		});
	} else if (closingShift) {
		await call("pos_next.api.eod_report.send_eod_email", { closing_shift: closingShift, recipients });
	} else {
		await call("pos_next.api.eod_report.send_x_report_email", { opening_shift: openingShift, recipients });
	}
}

/** The arguments that tell the server whose recipients to propose for a paper. */
export function emailDefaultsArgsOf({ closingShift = "", openingShift = "", recap = null }) {
	if (recap) return { pos_profile: recap.posProfile };
	if (closingShift) return { closing_shift: closingShift };
	return { opening_shift: openingShift };
}

async function fetchXReportHTML(openingShift) {
	const result = await call("pos_next.api.eod_report.get_x_report_html", { opening_shift: openingShift });
	const html = result?.html || result?.message?.html;
	if (!html) throw new Error("Failed to get the X ticket from the server");
	return `<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"></head>
<body>${html}</body>
</html>`;
}

async function fetchReportHTML(closingShiftName) {
	const result = await call("frappe.www.printview.get_html_and_style", {
		doc: "POS Closing Shift",
		name: closingShiftName,
		print_format: EOD_PRINT_FORMAT,
		no_letterhead: 1,
		paper: "a4",
	});
	const html = result?.html || result?.message?.html;
	const style = result?.style || result?.message?.style || "";
	if (!html) throw new Error("Failed to get print HTML from server");
	return `<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"><style>${style}</style></head>
<body>${html}</body>
</html>`;
}

function isAndroidBrowser() {
	return typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent || "");
}
