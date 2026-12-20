/**
 * //// Neoffice — added file (no upstream equivalent). The end-of-day report dialog offers the till's own Star printer first
 * //// when the till has one, a normal printer as an A4 sheet, and the QZ Tray printers found; it no longer says, as a permanent
 * //// line, that QZ Tray was not found.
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
const findPrinters = vi.hoisted(() => vi.fn());
const store = vi.hoisted(() => ({ receiptPrinter: null }));

vi.mock("@/utils/apiWrapper", () => ({ call: callMock }));
vi.mock("@/stores/cloudPrnt", () => ({ useCloudPrntStore: () => store }));
vi.mock("../../utils/qzTray", () => ({ findPrinters }));
vi.mock("../../utils/printEod", async () => {
	const actual = await vi.importActual("../../utils/printEod");
	return { ...actual, printEODReport };
});
vi.mock("frappe-ui", () => ({
	FeatherIcon: defineComponent({
		props: ["name"],
		setup: (props) => () => h("i", { "data-icon": props.name }),
	}),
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
			(_, { slots }) =>
			() =>
				h("div", [slots["body-content"]?.(), slots.actions?.()]),
	}),
}));

const { default: EodPrintDialog } = await import("../EodPrintDialog.vue");

afterEach(() => {
	vi.clearAllMocks();
	store.receiptPrinter = null;
	localStorage.clear?.();
});

async function openDialog() {
	callMock.mockResolvedValue({ message: { recipients: "" } });
	findPrinters.mockResolvedValue([]);
	const wrapper = mount(EodPrintDialog, {
		props: { modelValue: true, closingShiftName: "POS-CLO-1" },
		global: { mocks: { __: globalThis.__ } },
	});
	await flushPromises();
	return wrapper;
}

describe("the end-of-day report dialog", () => {
	it("starts on the till's own printer when the till has one", async () => {
		store.receiptPrinter = { name: "p1", label: "Star Bar" };

		const wrapper = await openDialog();

		const options = wrapper.findAll("option").map((option) => option.text());
		expect(options[0]).toBe("Till receipt printer (Star Bar)");
		expect(options).toContain("Normal printer, A4 sheet (print dialog)");
		expect(wrapper.get("select").element.value).toBe("__till__");
	});

	it("starts on the normal printer when the till has none, and offers no till printer", async () => {
		const wrapper = await openDialog();

		const options = wrapper.findAll("option").map((option) => option.text());
		expect(options).toEqual(["Normal printer, A4 sheet (print dialog)"]);
		expect(wrapper.get("select").element.value).toBe("__browser__");
	});

	it("does not keep a line about QZ Tray not being found", async () => {
		const wrapper = await openDialog();

		expect(wrapper.text()).not.toContain("QZ Tray");
	});

	it("prints the report on the printer that is selected", async () => {
		store.receiptPrinter = { name: "p1", label: "Star Bar" };
		printEODReport.mockResolvedValue();
		const wrapper = await openDialog();

		await wrapper
			.findAll("button")
			.find((b) => b.text() === "Print")
			.trigger("click");
		await flushPromises();

		expect(printEODReport).toHaveBeenCalledWith("POS-CLO-1", "__till__");
	});

	it("opens the PDF as an A4 sheet", async () => {
		const open = vi.spyOn(window, "open").mockReturnValue(null);
		const wrapper = await openDialog();

		await wrapper.get('[data-way="pdf"]').trigger("click");
		await wrapper
			.findAll("button")
			.find((b) => b.text() === "Download the PDF")
			.trigger("click");

		expect(open.mock.calls[0][0]).toContain("paper=a4");
		expect(open.mock.calls[0][0]).toContain("POS-CLO-1");
		open.mockRestore();
	});
});
