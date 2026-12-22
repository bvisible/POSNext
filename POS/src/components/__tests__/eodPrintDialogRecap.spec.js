/**
 * //// Neoffice — added file (no upstream equivalent). The print dialog of the end-of-day report also prints the recap of the whole till
 * //// (14.12.2026): given `recap` it offers the till's own printer and an A4 sheet, no QZ Tray printer, no PDF and no e-mail, says whether
 * //// the sessions are still open (X recap) or closed, and sends the recap through printRecap.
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
const printRecap = vi.hoisted(() => vi.fn());
const qz = vi.hoisted(() => ({ saved: "" }));
const store = vi.hoisted(() => ({ receiptPrinter: null }));

vi.mock("@/utils/apiWrapper", () => ({ call: callMock }));
vi.mock("@/stores/cloudPrnt", () => ({ useCloudPrntStore: () => store }));
vi.mock("../../utils/qzTray", () => ({ getSavedPrinterName: () => qz.saved }));
vi.mock("../../utils/printEod", async () => {
	const actual = await vi.importActual("../../utils/printEod");
	return { ...actual, printEODReport, printXReport, printRecap };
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
			(props, { slots }) =>
			() =>
				h("div", { "data-title": props.options?.title }, [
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
});

async function openRecap(closingShifts = []) {
	const wrapper = mount(EodPrintDialog, {
		props: { modelValue: true, recap: { posProfile: "Till", closingShifts } },
		global: { mocks: { __: globalThis.__ } },
	});
	await flushPromises();
	return wrapper;
}

describe("the recap of the whole till in the print dialog", () => {
	it("goes to the till's printer with no list, and proposes the address for the till", async () => {
		store.receiptPrinter = { label: "Star kitchen" };
		const wrapper = await openRecap();

		expect(wrapper.find("select").exists()).toBe(false);
		expect(wrapper.text()).toContain(
			"The report goes to the till's receipt printer (Star kitchen)."
		);
		// the address proposed for the mail is asked for the till, as a till manager
		expect(callMock).toHaveBeenCalledWith("pos_next.api.eod_report.get_eod_email_defaults", {
			pos_profile: "Till",
		});
	});

	it("greys Ticket without the till's printer: a QZ Tray one does not take the recap", async () => {
		qz.saved = "Office QZ";
		const wrapper = await openRecap();

		expect(wrapper.get('[data-way="print"]').attributes("disabled")).toBeDefined();
		expect(wrapper.get('[data-way="pdf"]').attributes("aria-checked")).toBe("true");
	});

	it("says the sessions are still open for the X recap, and offers the Z with or without its tickets once they are closed", async () => {
		const x = await openRecap();
		expect(x.find("[data-title]").attributes("data-title")).toBe("X recap of all sessions");
		expect(x.text()).toContain("The sessions stay open");

		const closed = await openRecap(["CLO-1"]);
		expect(closed.find("[data-title]").attributes("data-title")).toBe("Print the Z");
		expect(closed.findAll("[data-z-tickets]")).toHaveLength(2);
		// sessions still open have no closing to list the tickets of
		expect(x.find("[data-z-tickets]").exists()).toBe(false);
	});

	it("prints the recap of the till on the chosen printer and says it is done", async () => {
		store.receiptPrinter = { label: "Star kitchen" };
		printRecap.mockResolvedValue();
		const wrapper = await openRecap(["CLO-1", "CLO-2"]);

		await wrapper
			.findAll("button")
			.find((button) => button.text() === "Print")
			.trigger("click");
		await flushPromises();

		expect(printRecap).toHaveBeenCalledWith(
			{ posProfile: "Till", closingShifts: ["CLO-1", "CLO-2"] },
			false
		);
		expect(printEODReport).not.toHaveBeenCalled();
		expect(printXReport).not.toHaveBeenCalled();
		expect(wrapper.emitted("done")).toHaveLength(1);
	});

	it("says it when the recap did not print, and does not say done", async () => {
		store.receiptPrinter = { label: "Star kitchen" };
		printRecap.mockRejectedValue(new Error("no printer"));
		const wrapper = await openRecap();

		await wrapper
			.findAll("button")
			.find((button) => button.text() === "Print")
			.trigger("click");
		await flushPromises();

		expect(wrapper.text()).toContain("did not print");
		expect(wrapper.emitted("done")).toBeUndefined();
	});
});
