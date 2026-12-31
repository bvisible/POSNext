/**
 * //// Neoffice — added file (no upstream equivalent). The print window of the X, of the recap and of a Z shuts as soon as the paper is asked for, and the till then said « printed »,
 * //// whatever the printer did (asked on 31.12.2026): it says that it is sent, what holds it, then that it is printed, or that it is not.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";

const { said, store, qz, job, asked } = vi.hoisted(() => {
	globalThis.__ = (s, args) =>
		args ? String(s).replace(/\{(\d+)\}/g, (m, i) => args[i] ?? m) : s;
	return {
		said: [],
		store: { receiptPrinter: null, receiptTrouble: null, load: async () => {} },
		qz: { saved: "" },
		job: { now: null },
		asked: [],
	};
});
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method) => {
		if (method.endsWith("ticket_status")) return job.now;
		asked.push(method.split(".").pop());
		return method.includes("print_") ? { job_token: "J-1" } : { message: { recipients: "" } };
	}),
}));
vi.mock("@/stores/cloudPrnt", () => ({ useCloudPrntStore: () => store }));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({
		showSuccess: (text) => said.push(["success", text]),
		showWarning: (text) => said.push(["warning", text]),
		showError: (text) => said.push(["error", text]),
		showInfo: (text) => said.push(["info", text]),
	}),
}));
vi.mock("../../utils/printInvoice", () => ({
	silentPrintDoc: vi.fn(async () => asked.push("qz")),
}));
vi.mock("../../utils/qzTray", () => ({ getSavedPrinterName: () => qz.saved }));
vi.mock("frappe-ui", () => ({
	FeatherIcon: defineComponent({ setup: () => () => h("i") }),
	Button: defineComponent({
		emits: ["click"],
		setup:
			(_, { slots, emit }) =>
			() =>
				h("button", { onClick: () => emit("click") }, slots.default?.()),
	}),
	Dialog: defineComponent({
		setup:
			(_, { slots }) =>
			() =>
				h("div", [slots["body-content"]?.(), slots.actions?.()]),
	}),
}));
const { default: EodPrintDialog } = await import("../EodPrintDialog.vue");

const PAPERS = [
	["an X", { openingShift: "OS-1" }, "print_x_on_till_printer", "X ticket printed"],
	[
		"a recap",
		{ recap: { posProfile: "Till", closingShifts: [] } },
		"print_recap_on_till_printer",
		"Recap printed",
	],
	[
		"a Z",
		{ closingShiftName: "CS-1" },
		"print_on_till_printer",
		"EOD report printed successfully",
	],
];
async function print(props) {
	const wrapper = mount(EodPrintDialog, {
		props: { modelValue: true, ...props },
		global: { mocks: { __: globalThis.__ } },
	});
	await flushPromises();
	await wrapper
		.findAll("button")
		.find((button) => button.text() === "Print")
		.trigger("click");
	await flushPromises();
	return wrapper;
}

beforeEach(() => {
	vi.useFakeTimers();
	said.length = asked.length = 0;
	Object.assign(store, { receiptPrinter: { label: "Star" }, receiptTrouble: null });
	job.now = { status: "Printed" };
	qz.saved = "";
});
afterEach(() => vi.useRealTimers());

describe.each(PAPERS)("%s sent to the till's printer", (_name, props, method, printed) => {
	it("is said printed once the printer says so, though its window is shut", async () => {
		const wrapper = await print(props);
		expect(asked).toContain(method);
		expect(wrapper.emitted("done")).toHaveLength(1);
		wrapper.unmount();
		expect(said).toEqual([["info", "Sent to Star…"]]);
		await vi.advanceTimersByTimeAsync(1500);
		expect(said.at(-1)).toEqual(["success", printed]);
	});

	it("is said held, then not printed, when the printer stays away", async () => {
		store.receiptTrouble = "off";
		job.now = { status: "Pending", printer_online: false };
		await print(props);
		await vi.advanceTimersByTimeAsync(3000);
		expect(said.slice(1)).toEqual([
			["warning", "Printer offline: the ticket will come out when it is back (60 min)"],
		]);
		job.now = { status: "Expired", reason: "Not printed in time" };
		await vi.advanceTimersByTimeAsync(1500);
		expect(said.at(-1)).toEqual(["error", "Not printed: Not printed in time"]);
	});
});

it("a Z printed by the QZ Tray printer of the device is printed when it answers: nothing is followed", async () => {
	store.receiptPrinter = null;
	qz.saved = "Office";
	await print({ closingShiftName: "CS-1" });
	expect(asked).toContain("qz");
	expect(said).toEqual([["success", "EOD report printed successfully"]]);
});
