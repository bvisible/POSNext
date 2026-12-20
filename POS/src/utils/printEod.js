//// Neoffice — the papers of the end of the day: on the till's receipt printer, on a QZ Tray one, as a PDF, by e-mail
//// (maintenance#1235; the browser print dialog is gone, 20.12.2026).
import { call } from "@/utils/apiWrapper";
import { silentPrintDoc } from "./printInvoice";

const EOD_PRINT_FORMAT = "POS Next EOD Report";

//// Neoffice — the end-of-day report no longer always goes silently to the printer saved in
//// the settings: it goes to the receipt printer of the till (the Star one, or the QZ Tray one saved on the device), or the cashier
//// prints it later from the shift history (neoffice-maintenance#1235). A normal printer takes the PDF: the browser's print dialog
//// and its A4 sheet are gone (20.12.2026), so is the list of printers to pick from.

//// Neoffice — the report on the till's own receipt printer, the Star CloudPRNT one (the server queues it, the printer
//// fetches it): no QZ Tray and no browser needed, so it works from a tablet.
/** Value meaning "the till's own receipt printer" (not a QZ Tray printer name). */
export const EOD_TILL_PRINTER = "__till__";

const EOD_PRINTER_STORAGE_KEY = "pos_eod_printer";

export function getSavedEodPrinter() {
	try {
		return localStorage.getItem(EOD_PRINTER_STORAGE_KEY) || "";
	} catch {
		return "";
	}
}

//// Neoffice — no `saveEodPrinter` any more (20.12.2026): the dialog picks nothing, the receipt printer is the till's. A QZ Tray printer
//// picked there before stays readable above, for a device that has no printer saved in the POS settings.

/**
 * Print a POS Closing Shift end-of-day report.
 * @param {string} closingShiftName
 * @param {string} [printer] - EOD_TILL_PRINTER for the till's receipt printer, or a QZ Tray printer name.
 *   Empty falls back to the QZ Tray printer saved in the POS settings.
 */
export async function printEODReport(closingShiftName, printer = "") {
	//// Neoffice — the till's own receipt printer (the Star CloudPRNT one): the server queues the report and nothing runs on this device; see EOD_TILL_PRINTER above.
	if (printer === EOD_TILL_PRINTER) {
		await call("pos_next.api.eod_report.print_on_till_printer", {
			closing_shift: closingShiftName,
		});
		return;
	}
	//// Neoffice — no browser print dialog and no A4 sheet from here any more (20.12.2026): a normal printer takes the PDF (`pdfUrlOf` below).
	await silentPrintDoc("POS Closing Shift", closingShiftName, EOD_PRINT_FORMAT, printer);
}

//// Neoffice — the X ticket (14.12.2026): the shift so far, printed before the closing and closing nothing. It goes to the till's own
//// receipt printer; there is no closing yet, so it is named by its open shift, not by a closing. A normal printer takes its PDF (20.12.2026).
/**
 * Print the X ticket of an open shift on the till's receipt printer.
 * @param {string} openingShift - the POS Opening Shift still open
 */
export async function printXReport(openingShift) {
	//// Neoffice — the till's receipt printer only (20.12.2026): a normal printer takes the PDF, with no browser print dialog.
	await call("pos_next.api.eod_report.print_x_on_till_printer", { opening_shift: openingShift });
}

//// Neoffice — the recap of the whole till (14.12.2026): one sheet for every session, person by person. `recap` is { posProfile,
//// closingShifts }: the closings of the sessions closed together, or none for the X recap of the sessions still open.
/**
 * Print the recap of the whole till on the till's receipt printer.
 * @param {{posProfile: string, closingShifts?: string[]}} recap
 */
export async function printRecap(recap) {
	//// Neoffice — the till's receipt printer only (20.12.2026): a normal printer takes the PDF, with no browser print dialog.
	await call("pos_next.api.open_shifts.print_recap_on_till_printer", {
		pos_profile: recap.posProfile,
		closing_shifts: JSON.stringify(recap.closingShifts || []),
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

//// Neoffice — the A4 sheets that the browser print dialog read from the server (`fetchReportHTML`, `fetchXReportHTML`) and its Android tab
//// are gone (20.12.2026): the PDF routes lay the same sheets out on the server.
