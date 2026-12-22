/**
 * //// Neoffice — added file (no upstream equivalent). The end-of-day report dialog has a "Ticket" way that goes to the receipt
 * //// printer of the till, with no list of printers to pick from: the till's own Star printer, or the QZ Tray printer saved on the
 * //// device. A till with neither has the way greyed and starts on the PDF (20.12.2026).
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
const qz = vi.hoisted(() => ({ saved: "" }));
const store = vi.hoisted(() => ({ receiptPrinter: null }));

vi.mock("@/utils/apiWrapper", () => ({ call: callMock }));
vi.mock("@/stores/cloudPrnt", () => ({ useCloudPrntStore: () => store }));
vi.mock("../../utils/qzTray", () => ({ getSavedPrinterName: () => qz.saved }));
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
	qz.saved = "";
	localStorage.clear?.();
});

async function openDialog() {
	callMock.mockResolvedValue({ message: { recipients: "" } });
	const wrapper = mount(EodPrintDialog, {
		props: { modelValue: true, closingShiftName: "POS-CLO-1" },
		global: { mocks: { __: globalThis.__ } },
	});
	await flushPromises();
	return wrapper;
}

const way = (wrapper, value) => wrapper.get(`[data-way="${value}"]`);

describe("the end-of-day report dialog", () => {
	it("starts on Ticket and says the report goes to the till's own printer, with no list to pick from", async () => {
		store.receiptPrinter = { name: "p1", label: "Star Bar" };

		const wrapper = await openDialog();

		expect(way(wrapper, "print").text()).toBe("Ticket");
		expect(way(wrapper, "print").attributes("aria-checked")).toBe("true");
		expect(way(wrapper, "print").attributes("disabled")).toBeUndefined();
		expect(wrapper.find("select").exists()).toBe(false);
		expect(wrapper.text()).toContain(
			"The report goes to the till's receipt printer (Star Bar)."
		);
	});

	it("greys Ticket when the till has no receipt printer, starts on the PDF and says why", async () => {
		const wrapper = await openDialog();

		expect(way(wrapper, "print").attributes("disabled")).toBeDefined();
		expect(way(wrapper, "pdf").attributes("aria-checked")).toBe("true");
		expect(wrapper.find("select").exists()).toBe(false);
		expect(wrapper.text()).toContain("This till has no receipt printer");
		expect(wrapper.text()).not.toContain("Normal printer");
	});

	it("takes the QZ Tray printer saved on the device as the till's receipt printer", async () => {
		qz.saved = "Office QZ";
		printEODReport.mockResolvedValue();

		const wrapper = await openDialog();

		expect(way(wrapper, "print").attributes("disabled")).toBeUndefined();
		expect(wrapper.text()).toContain(
			"The report goes to the till's receipt printer (Office QZ)."
		);
		await wrapper
			.findAll("button")
			.find((b) => b.text() === "Print")
			.trigger("click");
		await flushPromises();
		expect(printEODReport).toHaveBeenCalledWith("POS-CLO-1", "Office QZ", false);
	});

	it("prefers the till's own Star printer to a QZ Tray one", async () => {
		qz.saved = "Office QZ";
		store.receiptPrinter = { name: "p1", label: "Star Bar" };
		printEODReport.mockResolvedValue();

		const wrapper = await openDialog();
		await wrapper
			.findAll("button")
			.find((b) => b.text() === "Print")
			.trigger("click");
		await flushPromises();

		expect(printEODReport).toHaveBeenCalledWith("POS-CLO-1", "__till__", false);
	});

	it("does not keep a line about QZ Tray not being found", async () => {
		const wrapper = await openDialog();

		expect(wrapper.text()).not.toContain("QZ Tray");
	});

	it("opens the PDF as an A4 sheet", async () => {
		const open = vi.spyOn(window, "open").mockReturnValue(null);
		const wrapper = await openDialog();

		await wrapper.get('[data-way="pdf"]').trigger("click");
		await wrapper
			.findAll("button")
			.find((b) => b.text() === "Download the PDF")
			.trigger("click");

		// the Z sheet, the same paper as the desk's, and no longer the 80 mm ticket on an A4 page (22.12.2026)
		expect(open.mock.calls[0][0]).toBe(
			"/api/method/pos_next.api.open_shifts.get_closing_recap_pdf?closing_shift=POS-CLO-1"
		);
		open.mockRestore();
	});

	it("asks whether the tickets are wanted, the sheet alone by default, and forgets the answer at the next opening", async () => {
		const open = vi.spyOn(window, "open").mockReturnValue(null);
		const wrapper = await openDialog();
		const cards = () =>
			wrapper.findAll("[data-z-tickets]").map((card) => card.attributes("aria-checked"));

		expect(cards()).toEqual(["true", "false"]);
		await wrapper.get('[data-z-tickets][data-with="1"]').trigger("click");
		expect(cards()).toEqual(["false", "true"]);
		await wrapper.get('[data-way="pdf"]').trigger("click");
		await wrapper
			.findAll("button")
			.find((b) => b.text() === "Download the PDF")
			.trigger("click");
		expect(open.mock.calls[0][0]).toContain("closing_shift=POS-CLO-1&with_tickets=1");

		await wrapper.setProps({ modelValue: false });
		await wrapper.setProps({ modelValue: true });
		await flushPromises();
		expect(cards()).toEqual(["true", "false"]);
		open.mockRestore();
	});

	it("prints the tickets on the till's own printer, and says it when a QZ Tray one cannot", async () => {
		store.receiptPrinter = { name: "p1", label: "Star Bar" };
		printEODReport.mockResolvedValue();
		const star = await openDialog();
		await star.get('[data-z-tickets][data-with="1"]').trigger("click");
		await star
			.findAll("button")
			.find((b) => b.text() === "Print")
			.trigger("click");
		await flushPromises();
		expect(printEODReport).toHaveBeenCalledWith("POS-CLO-1", "__till__", true);

		store.receiptPrinter = null;
		qz.saved = "Office QZ";
		const tray = await openDialog();
		await tray.get('[data-z-tickets][data-with="1"]').trigger("click");
		expect(way(tray, "print").attributes("disabled")).toBeDefined();
		expect(way(tray, "pdf").attributes("aria-checked")).toBe("true");
		expect(tray.text()).toContain("This receipt printer cannot print the list of the tickets");
	});
});
