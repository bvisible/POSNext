/**
 * //// Neoffice — added file (no upstream equivalent). The end-of-day report, the X ticket and the recap go to the till's own Star
 * //// printer, queued by the server; the report also to the QZ Tray printer saved on the device. A normal printer takes the PDF.
 * //// Upstream printed it silently through QZ Tray, which a tablet does not have, and as an 80 mm column wherever it went.
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.frappe = { boot: { lang: "fr" } };
	globalThis.__ = (s, args) =>
		args ? String(s).replace(/\{(\d+)\}/g, (m, i) => args[i] ?? m) : s;
});
const callMock = vi.hoisted(() => vi.fn());
vi.mock("@/utils/apiWrapper", () => ({ call: callMock }));
vi.mock("@/utils/logger", () => ({
	logger: { create: () => new Proxy({}, { get: () => vi.fn() }) },
}));
vi.mock("@/utils/offline/offlineReceiptCache", () => ({
	getOfflineReceiptPayload: vi.fn(),
}));
vi.mock("@/utils/offline/sync", () => ({
	getOfflineInvoiceByOfflineId: vi.fn(),
}));
vi.mock("@/utils/offline/workerClient", () => ({ offlineWorker: {} }));
const qzPrintHTML = vi.hoisted(() => vi.fn());
vi.mock("@/utils/qzTray", () => ({ printHTML: qzPrintHTML }));
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ settings: {} }) }));

const { EOD_TILL_PRINTER, eodPrintFailureMessage, printEODReport, printRecap, printXReport } = await import("../printEod");

const REPORT_ANSWER = { message: { html: "<div>report</div>", style: "" } };

afterEach(() => {
	document.body.innerHTML = "";
	vi.restoreAllMocks();
	callMock.mockReset();
	qzPrintHTML.mockReset();
});

function printViewCalls() {
	return callMock.mock.calls.filter(
		([method]) => method === "frappe.www.printview.get_html_and_style"
	);
}

describe("the end-of-day report on the till's receipt printer", () => {
	it("is queued by the server for the closing shift, and nothing is fetched or printed in the browser", async () => {
		callMock.mockResolvedValue({ message: { success: true } });

		await printEODReport("POS-CLO-1", EOD_TILL_PRINTER);

		expect(callMock).toHaveBeenCalledTimes(1);
		expect(callMock).toHaveBeenCalledWith("pos_next.api.eod_report.print_on_till_printer", {
			closing_shift: "POS-CLO-1",
			with_tickets: 0,
		});
		expect(qzPrintHTML).not.toHaveBeenCalled();
	});

	it("tells the cashier when the server refuses it, rather than reading as printed", async () => {
		callMock.mockRejectedValue(new Error("No CloudPRNT printer"));

		await expect(printEODReport("POS-CLO-1", EOD_TILL_PRINTER)).rejects.toThrow();
	});
});

describe("the X ticket and the recap on the till's receipt printer", () => {
	it("queues the X ticket of the open shift, and only that", async () => {
		callMock.mockResolvedValue({ message: { success: true } });

		await printXReport("POS-OPEN-1");

		expect(callMock).toHaveBeenCalledTimes(1);
		expect(callMock).toHaveBeenCalledWith("pos_next.api.eod_report.print_x_on_till_printer", {
			opening_shift: "POS-OPEN-1",
		});
	});

	it("sends the amounts typed so far with an X, and nothing of them when none is typed (22.12.2026)", async () => {
		callMock.mockResolvedValue({ message: { success: true } });

		await printXReport("POS-OPEN-1", { Cash: 158.5 });
		await printXReport("POS-OPEN-1", {});
		await printRecap({ posProfile: "Till 1", counted: { "OPEN-1": { Cash: 0 } } });

		expect(callMock.mock.calls.map(([, params]) => params.counted)).toEqual([
			'{"Cash":158.5}',
			undefined,
			'{"OPEN-1":{"Cash":0}}',
		]);
	});

	it("queues the recap of the till with the closings it covers", async () => {
		callMock.mockResolvedValue({ message: { success: true } });

		await printRecap({ posProfile: "Till 1", closingShifts: ["CLO-1", "CLO-2"] }, true);

		expect(callMock).toHaveBeenCalledTimes(1);
		expect(callMock).toHaveBeenCalledWith(
			"pos_next.api.open_shifts.print_recap_on_till_printer",
			{
				pos_profile: "Till 1",
				closing_shifts: '["CLO-1","CLO-2"]',
				with_tickets: 1,
			}
		);
	});

	it("does not read as printed when the server refuses", async () => {
		callMock.mockRejectedValue(new Error("No CloudPRNT printer"));

		await expect(printXReport("POS-OPEN-1")).rejects.toThrow();
		await expect(printRecap({ posProfile: "Till 1" })).rejects.toThrow();
	});
});

describe("the end-of-day report on a QZ Tray printer", () => {
	it("keeps the roll's layout: no paper asked for", async () => {
		callMock.mockResolvedValue(REPORT_ANSWER);

		await printEODReport("POS-CLO-1", "Star TSP100");

		const [, params] = printViewCalls()[0];
		expect(params.paper).toBeUndefined();
		expect(qzPrintHTML).toHaveBeenCalledWith(expect.any(String), "Star TSP100");
	});
});

// D-R4-04: a print format error reaches the cashier with its reason, not as a silent
// failure or a "check QZ Tray" hint.
describe("EOD print failure", () => {
	it("names the server's reason", () => {
		const error = {
			exc_type: "PrintFormatError",
			httpStatus: 417,
			messages: ["Error in print format on line 41: (1054, \"Unknown column 'address' in 'SELECT'\")"],
		}
		expect(eodPrintFailureMessage(error)).toBe(
			"EOD report did not print: Error in print format on line 41: (1054, \"Unknown column 'address' in 'SELECT'\")"
		)
	})

	it("falls back to the retry hint when there is no reason", () => {
		expect(eodPrintFailureMessage(null)).toBe("EOD report did not print. Use the Reprint button to retry.")
	})
})
