/**
 * //// Neoffice — added file (no upstream equivalent). The end-of-day report goes to the till's own Star printer, or to a
 * //// normal printer as an A4 sheet through the browser (a tablet hands it to Mopria or the system's print service).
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

const { EOD_BROWSER_PRINTER, EOD_TILL_PRINTER, printEODReport } = await import("../printEod");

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
		});
		expect(qzPrintHTML).not.toHaveBeenCalled();
	});

	it("tells the cashier when the server refuses it, rather than reading as printed", async () => {
		callMock.mockRejectedValue(new Error("No CloudPRNT printer"));

		await expect(printEODReport("POS-CLO-1", EOD_TILL_PRINTER)).rejects.toThrow();
	});
});

describe("the end-of-day report on a normal printer", () => {
	it("asks the print format for the A4 sheet", async () => {
		callMock.mockResolvedValue(REPORT_ANSWER);
		const printed = vi.fn();
		vi.spyOn(HTMLIFrameElement.prototype, "contentWindow", "get").mockReturnValue({
			focus: vi.fn(),
			print: printed,
		});

		const done = printEODReport("POS-CLO-1", EOD_BROWSER_PRINTER);
		await vi.waitFor(() => expect(document.querySelector("iframe")).not.toBeNull());
		document.querySelector("iframe").onload();
		await done;

		const [, params] = printViewCalls()[0];
		expect(params.paper).toBe("a4");
		expect(params.print_format).toBe("POS Next EOD Report");
		expect(printed).toHaveBeenCalled();
	});

	it("goes through a tab of its own on an Android tablet, opened before the report is fetched", async () => {
		vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
			"Mozilla/5.0 (Linux; Android 14; Tablet) Chrome/126"
		);
		const order = [];
		const tab = {
			document: { open: vi.fn(), write: vi.fn(), close: vi.fn() },
			focus: vi.fn(),
			print: vi.fn(),
			close: vi.fn(),
		};
		vi.spyOn(window, "open").mockImplementation(() => {
			order.push("open");
			return tab;
		});
		callMock.mockImplementation(async () => {
			order.push("fetch");
			return REPORT_ANSWER;
		});
		vi.useFakeTimers();

		await printEODReport("POS-CLO-1", EOD_BROWSER_PRINTER);
		await vi.advanceTimersByTimeAsync(400);
		vi.useRealTimers();

		expect(order).toEqual(["open", "fetch"]);
		expect(tab.document.write).toHaveBeenCalledWith(
			expect.stringContaining("<div>report</div>")
		);
		expect(tab.print).toHaveBeenCalledTimes(1);
		expect(document.querySelector("iframe")).toBeNull();
	});

	it("closes the tab it opened when the report cannot be fetched", async () => {
		vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
			"Mozilla/5.0 (Linux; Android 14) Chrome/126"
		);
		const tab = { document: {}, close: vi.fn() };
		vi.spyOn(window, "open").mockReturnValue(tab);
		callMock.mockRejectedValue(new Error("offline"));

		await expect(printEODReport("POS-CLO-1", EOD_BROWSER_PRINTER)).rejects.toThrow("offline");

		expect(tab.close).toHaveBeenCalled();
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
