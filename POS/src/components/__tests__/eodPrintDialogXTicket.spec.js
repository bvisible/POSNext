/**
 * //// Neoffice — added file (no upstream equivalent). The print dialog of the end-of-day report also prints the X ticket, the shift
 * //// so far (14.12.2026): given the open shift and no closing, it offers the till's own printer and an A4 sheet, no QZ Tray printer,
 * //// and sends the ticket through printXReport; as a PDF and by e-mail too since 20.12.2026 (see eodPrintDialogWays.spec.js).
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
const qz = vi.hoisted(() => ({ saved: "" }));
const store = vi.hoisted(() => ({ receiptPrinter: null }));

vi.mock("@/utils/apiWrapper", () => ({ call: callMock }));
vi.mock("@/stores/cloudPrnt", () => ({ useCloudPrntStore: () => store }));
vi.mock("../../utils/qzTray", () => ({ getSavedPrinterName: () => qz.saved }));
vi.mock("../../utils/printEod", async () => {
	const actual = await vi.importActual("../../utils/printEod");
	return { ...actual, printEODReport, printXReport };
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
	qz.saved = "";
	localStorage.clear?.();
});

async function openX(props = {}) {
	callMock.mockResolvedValue({ message: { recipients: "" } });
	const wrapper = mount(EodPrintDialog, {
		props: { modelValue: true, openingShift: "POS-OPEN-1", ...props },
		global: { mocks: { __: globalThis.__ } },
	});
	await flushPromises();
	return wrapper;
}

describe("the X ticket in the print dialog", () => {
	it("is printed from a pad: its two buttons have the height of a finger", async () => {
		store.receiptPrinter = { label: "Star kitchen" };
		const wrapper = await openX();
		const feet = wrapper.findAll("button").filter((b) => /^(Cancel|Print)$/.test(b.text()));
		expect(feet).toHaveLength(2);
		for (const foot of feet) expect(foot.classes()).toContain("!h-11");
	});

	it("goes to the till's printer, with no list of printers", async () => {
		store.receiptPrinter = { label: "Star kitchen" };
		const wrapper = await openX();

		expect(wrapper.find("select").exists()).toBe(false);
		expect(wrapper.text()).toContain(
			"The report goes to the till's receipt printer (Star kitchen)."
		);
	});

	it("does not take a QZ Tray printer for the X ticket: the server lays it out for the Star only", async () => {
		qz.saved = "Office QZ";
		const wrapper = await openX();

		expect(wrapper.get('[data-way="print"]').attributes("disabled")).toBeDefined();
		expect(wrapper.get('[data-way="pdf"]').attributes("aria-checked")).toBe("true");
	});

	it("offers the PDF and the e-mail too, says the shift stays open, and proposes an address for the shift", async () => {
		const wrapper = await openX();

		expect(wrapper.findAll("[data-output-way]").map((way) => way.text())).toEqual([
			"Ticket",
			"PDF",
			"E-mail",
		]);
		expect(wrapper.text()).toContain("The shift stays open");
		expect(callMock).toHaveBeenCalledWith("pos_next.api.eod_report.get_eod_email_defaults", {
			opening_shift: "POS-OPEN-1",
		});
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

		expect(printXReport).toHaveBeenCalledWith("POS-OPEN-1", null);
		expect(printEODReport).not.toHaveBeenCalled();
		expect(wrapper.emitted("done")).toHaveLength(1);
	});

	it("prints it with the amounts typed so far in the closing window (22.12.2026)", async () => {
		store.receiptPrinter = { label: "Star kitchen" };
		printXReport.mockResolvedValue();
		const wrapper = await openX({ counted: { Cash: 158.5 } });

		await wrapper
			.findAll("button")
			.find((button) => button.text() === "Print")
			.trigger("click");
		await flushPromises();

		expect(printXReport).toHaveBeenCalledWith("POS-OPEN-1", { Cash: 158.5 });
	});

	it("says that the amounts entered are on it, and never that nothing is counted (22.12.2026)", async () => {
		const typed = await openX({ counted: { Cash: 0 } });
		expect(typed.get("[data-x-count]").text()).toContain("marked as provisional");
		expect(typed.text()).not.toContain("nothing is counted");

		for (const counted of [null, {}]) {
			const wrapper = await openX({ counted });
			expect(wrapper.find("[data-x-count]").exists()).toBe(false);
			expect(wrapper.text()).toContain("nothing is counted");
		}
	});

	it("says it when the ticket did not print, and does not say done", async () => {
		store.receiptPrinter = { label: "Star kitchen" };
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
