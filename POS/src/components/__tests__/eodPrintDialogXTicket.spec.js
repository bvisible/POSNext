/**
 * //// Neoffice — added file (no upstream equivalent). The print dialog of the end-of-day report also prints the X ticket, the shift
 * //// so far (14.12.2026): given the open shift and no closing, it offers the till's own printer and an A4 sheet, no QZ Tray printer,
 * //// no PDF and no e-mail (nothing is closed, so there is no report to keep), and sends the ticket through printXReport.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";

vi.hoisted(() => {
	globalThis.__ = (s, args) =>
		args ? String(s).replace(/\{(\d+)\}/g, (m, i) => args[i] ?? m) : s;
});

const callMock = vi.hoisted(() => vi.fn());
const printEODReport = vi.hoisted(() => vi.fn());
const printXReport = vi.hoisted(() => vi.fn());
const findPrinters = vi.hoisted(() => vi.fn());
const store = vi.hoisted(() => ({ receiptPrinter: null }));

vi.mock("@/utils/apiWrapper", () => ({ call: callMock }));
vi.mock("@/stores/cloudPrnt", () => ({ useCloudPrntStore: () => store }));
vi.mock("../../utils/qzTray", () => ({ findPrinters }));
vi.mock("../../utils/printEod", async () => {
	const actual = await vi.importActual("../../utils/printEod");
	return { ...actual, printEODReport, printXReport };
});
vi.mock("frappe-ui", () => ({
	Button: defineComponent({
		emits: ["click"],
		setup:
			(_, { slots, emit }) =>
			() =>
				h("button", { onClick: () => emit("click") }, slots.default?.()),
	}),
	Dialog: defineComponent({
		props: ["modelValue", "options"],
		setup:
			(_, { slots, attrs }) =>
			() =>
				h("div", { "data-title": attrs.options?.title }, [
					slots["body-content"]?.(),
					slots.actions?.(),
				]),
	}),
}));

const { default: EodPrintDialog } = await import("../EodPrintDialog.vue");

afterEach(() => {
	vi.clearAllMocks();
	store.receiptPrinter = null;
	localStorage.clear?.();
});

async function openX() {
	callMock.mockResolvedValue({ message: { recipients: "" } });
	findPrinters.mockResolvedValue(["Office QZ printer"]);
	const wrapper = mount(EodPrintDialog, {
		props: { modelValue: true, openingShift: "POS-OPEN-1" },
		global: { mocks: { __: globalThis.__ } },
	});
	await flushPromises();
	return wrapper;
}

describe("the X ticket in the print dialog", () => {
	it("offers the till's printer first and an A4 sheet, and no QZ Tray printer", async () => {
		store.receiptPrinter = { label: "Star kitchen" };
		const wrapper = await openX();

		const options = wrapper.findAll("option").map((option) => option.text());
		expect(options).toEqual([
			"Till receipt printer (Star kitchen)",
			"Normal printer, A4 sheet (print dialog)",
		]);
		expect(wrapper.find("select").element.value).toBe("__till__");
		expect(findPrinters).not.toHaveBeenCalled();
	});

	it("has no PDF, no e-mail, and says the shift stays open", async () => {
		const wrapper = await openX();

		expect(wrapper.find("input[type=text]").exists()).toBe(false);
		expect(wrapper.text()).not.toContain("Send by e-mail");
		expect(wrapper.text()).not.toContain("Download the PDF");
		expect(wrapper.text()).toContain("The shift stays open");
		expect(callMock).not.toHaveBeenCalledWith(
			"pos_next.api.eod_report.get_eod_email_defaults",
			expect.anything()
		);
	});

	it("prints the X ticket of the shift on the chosen printer and says it is done", async () => {
		store.receiptPrinter = { label: "Star kitchen" };
		printXReport.mockResolvedValue();
		const wrapper = await openX();

		await wrapper
			.findAll("button")
			.find((button) => button.text() === "Print")
			.trigger("click");
		await flushPromises();

		expect(printXReport).toHaveBeenCalledWith("POS-OPEN-1", "__till__");
		expect(printEODReport).not.toHaveBeenCalled();
		expect(wrapper.emitted("done")).toHaveLength(1);
	});

	it("says it when the ticket did not print, and does not say done", async () => {
		printXReport.mockRejectedValue(new Error("no printer"));
		const wrapper = await openX();

		await wrapper
			.findAll("button")
			.find((button) => button.text() === "Print")
			.trigger("click");
		await flushPromises();

		expect(wrapper.text()).toContain("did not print");
		expect(wrapper.emitted("done")).toBeUndefined();
	});
});
