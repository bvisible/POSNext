/**
 * //// Neoffice — added file (no upstream equivalent). The report dialog gives three ways out for each of its three papers (the closing's
 * //// report, the X ticket of a shift, the recap of the whole till): print, a PDF to save, an e-mail (20.12.2026). A till worked from a computer
 * //// has no receipt printer; the person picks the way, and the main button says what it will do.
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
const qz = vi.hoisted(() => ({ saved: "" }));
const store = vi.hoisted(() => ({ receiptPrinter: null, load: null, loaded: null }));

vi.mock("@/utils/apiWrapper", () => ({ call: callMock }));
store.load = vi.fn(async (profile) => {
	// What the cloudprnt app answers for a till linked to a printer: the store then holds it
	if (store.loaded && store.loaded.profile === profile)
		store.receiptPrinter = store.loaded.printer;
});
vi.mock("@/stores/cloudPrnt", () => ({ useCloudPrntStore: () => store }));
vi.mock("../../utils/qzTray", () => ({ getSavedPrinterName: () => qz.saved }));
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
		name: "Dialog",
		props: ["modelValue", "options"],
		emits: ["update:modelValue"],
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
	store.loaded = null;
	qz.saved = "";
	localStorage.clear?.();
});

async function open(props) {
	callMock.mockResolvedValue({ message: { recipients: "boss@example.com" } });
	const wrapper = mount(EodPrintDialog, {
		props: { modelValue: true, ...props },
		global: { mocks: { __: globalThis.__ } },
	});
	await flushPromises();
	return wrapper;
}

const choose = (wrapper, way) => wrapper.get(`[data-way="${way}"]`).trigger("click");
const mainButton = (wrapper, label) =>
	wrapper.findAll("button").find((button) => button.text() === label);

describe("the three ways out of a paper", () => {
	it("starts on Ticket, and the main button follows the way chosen", async () => {
		store.receiptPrinter = { label: "Star kitchen" };
		const wrapper = await open({ openingShift: "OPEN-1" });
		expect(wrapper.get('[data-way="print"]').attributes("aria-checked")).toBe("true");
		expect(mainButton(wrapper, "Print")).toBeTruthy();

		await choose(wrapper, "pdf");
		expect(wrapper.get('[data-way="pdf"]').attributes("aria-checked")).toBe("true");
		expect(mainButton(wrapper, "Download the PDF")).toBeTruthy();
		expect(wrapper.find("select").exists()).toBe(false);

		await choose(wrapper, "email");
		expect(mainButton(wrapper, "Send by e-mail")).toBeTruthy();
		expect(wrapper.find("input[type=text]").element.value).toBe("boss@example.com");
	});

	it("opens the PDF of the X ticket of the shift", async () => {
		const open_ = vi.spyOn(window, "open").mockReturnValue(null);
		const wrapper = await open({ openingShift: "OPEN-1" });

		await choose(wrapper, "pdf");
		await mainButton(wrapper, "Download the PDF").trigger("click");

		expect(open_.mock.calls[0][0]).toBe(
			"/api/method/pos_next.api.eod_report.get_x_report_pdf?opening_shift=OPEN-1"
		);
		open_.mockRestore();
	});

	it("opens the PDF of the recap of the till, with the closings it covers", async () => {
		const open_ = vi.spyOn(window, "open").mockReturnValue(null);
		const wrapper = await open({ recap: { posProfile: "Till 1", closingShifts: ["CLO-1"] } });

		await choose(wrapper, "pdf");
		await mainButton(wrapper, "Download the PDF").trigger("click");

		const url = open_.mock.calls[0][0];
		expect(url).toContain("pos_next.api.open_shifts.get_recap_pdf");
		expect(url).toContain("pos_profile=Till%201");
		expect(decodeURIComponent(url)).toContain('closing_shifts=["CLO-1"]');
		open_.mockRestore();
	});

	it("takes the amounts typed so far along on an X, as a PDF and by e-mail, and never on a Z (22.12.2026)", async () => {
		const open_ = vi.spyOn(window, "open").mockReturnValue(null);
		const typed = { "OPEN-1": { Cash: 158.5 } };
		for (const [props, sent] of [
			[{ openingShift: "OPEN-1", counted: { Cash: 158.5 } }, '{"Cash":158.5}'],
			[
				{ recap: { posProfile: "Till 1", closingShifts: [], counted: typed } },
				JSON.stringify(typed),
			],
			[{ closingShiftName: "CLO-9", counted: { Cash: 158.5 } }, null],
		]) {
			open_.mockClear();
			const wrapper = await open(props);
			await choose(wrapper, "pdf");
			await mainButton(wrapper, "Download the PDF").trigger("click");
			const url = new URL(open_.mock.calls[0][0], "https://till.example");
			expect(url.searchParams.get("counted")).toBe(sent);

			await choose(wrapper, "email");
			callMock.mockClear();
			callMock.mockResolvedValue({ message: { success: true } });
			await mainButton(wrapper, "Send by e-mail").trigger("click");
			await flushPromises();
			expect(callMock.mock.calls[0][1].counted ?? null).toBe(sent);
		}
		open_.mockRestore();
	});

	it("mails the X ticket to the addresses written", async () => {
		const wrapper = await open({ openingShift: "OPEN-1" });
		await choose(wrapper, "email");
		callMock.mockClear();
		callMock.mockResolvedValue({ message: { success: true } });

		await wrapper.find("input[type=text]").setValue("a@example.com, b@example.com");
		await mainButton(wrapper, "Send by e-mail").trigger("click");
		await flushPromises();

		expect(callMock).toHaveBeenCalledWith("pos_next.api.eod_report.send_x_report_email", {
			opening_shift: "OPEN-1",
			recipients: "a@example.com, b@example.com",
		});
		expect(wrapper.text()).toContain("The report was sent by e-mail.");
	});

	it("mails the recap of the till, and the closing's report through its own route", async () => {
		const recap = await open({ recap: { posProfile: "Till 1", closingShifts: [] } });
		await choose(recap, "email");
		callMock.mockClear();
		callMock.mockResolvedValue({ message: { success: true } });
		await mainButton(recap, "Send by e-mail").trigger("click");
		await flushPromises();
		expect(callMock).toHaveBeenCalledWith("pos_next.api.open_shifts.send_recap_email", {
			pos_profile: "Till 1",
			closing_shifts: "[]",
			recipients: "boss@example.com",
			with_tickets: 0,
		});

		const closing = await open({ closingShiftName: "CLO-9" });
		await closing.get('[data-z-tickets][data-with="1"]').trigger("click");
		await choose(closing, "email");
		callMock.mockClear();
		callMock.mockResolvedValue({ message: { success: true } });
		await mainButton(closing, "Send by e-mail").trigger("click");
		await flushPromises();
		expect(callMock).toHaveBeenCalledWith("pos_next.api.eod_report.send_eod_email", {
			closing_shift: "CLO-9",
			recipients: "boss@example.com",
			with_tickets: 1,
		});
	});

	it("says it when the mail did not go, and keeps the address", async () => {
		const wrapper = await open({ openingShift: "OPEN-1" });
		await choose(wrapper, "email");
		callMock.mockRejectedValue(new Error("smtp down"));

		await mainButton(wrapper, "Send by e-mail").trigger("click");
		await flushPromises();

		expect(wrapper.text()).toContain("The e-mail was not sent");
		expect(wrapper.find("input[type=text]").element.value).toBe("boss@example.com");
	});

	it("sends nothing without an address", async () => {
		const wrapper = await open({ openingShift: "OPEN-1" });
		await choose(wrapper, "email");
		callMock.mockClear();

		await wrapper.find("input[type=text]").setValue("   ");
		await mainButton(wrapper, "Send by e-mail").trigger("click");
		await flushPromises();

		expect(callMock).not.toHaveBeenCalled();
	});
});

describe("the till printer after the session is closed", () => {
	it("is read again for the till when the store lost it, so the Z report can take the ticket", async () => {
		// The sale page stops following the till when its session closes: the store is empty when the Z window opens
		store.loaded = { profile: "Caisse", printer: { label: "Star bar" } };
		const wrapper = await open({ closingShiftName: "CLOSE-1", posProfile: "Caisse" });
		expect(store.load).toHaveBeenCalledWith("Caisse");
		expect(wrapper.get('[data-way="print"]').attributes("aria-checked")).toBe("true");
		expect(wrapper.get('[data-way="print"]').attributes("disabled")).toBeUndefined();
		expect(wrapper.text()).toContain("Star bar");
	});

	it("does not ask again when the store already holds the printer", async () => {
		store.receiptPrinter = { label: "Star bar" };
		await open({ closingShiftName: "CLOSE-1", posProfile: "Caisse" });
		expect(store.load).not.toHaveBeenCalled();
	});

	it("keeps the way the person picked while the till is read", async () => {
		store.loaded = { profile: "Caisse", printer: { label: "Star bar" } };
		let release;
		store.load.mockImplementationOnce(
			(profile) =>
				new Promise((resolve) => {
					release = () => {
						store.receiptPrinter = store.loaded.printer;
						resolve(profile);
					};
				})
		);
		const wrapper = await open({ closingShiftName: "CLOSE-1", posProfile: "Caisse" });
		await choose(wrapper, "email");
		release();
		await flushPromises();
		expect(wrapper.get('[data-way="email"]').attributes("aria-checked")).toBe("true");
	});

	it("stays on the PDF for a till with no printer", async () => {
		const wrapper = await open({ closingShiftName: "CLOSE-1", posProfile: "Caisse" });
		expect(store.load).toHaveBeenCalledWith("Caisse");
		expect(wrapper.get('[data-way="pdf"]').attributes("aria-checked")).toBe("true");
		expect(wrapper.get('[data-way="print"]').attributes("disabled")).toBeDefined();
	});
});

describe("leaving the paper of a closing", () => {
	// What the Dialog of frappe-ui does on its cross, on Escape and on a click beside it: it says « closed » itself, twice or three times for one Escape
	const leaveByItself = (wrapper, times = 1) => {
		for (let i = 0; i < times; i += 1)
			wrapper.findComponent({ name: "Dialog" }).vm.$emit("update:modelValue", false);
	};
	const said = (wrapper, what) => (wrapper.emitted(what) || []).length;

	it.each([1, 3])(
		"by its cross or by Escape is « Print later », said once (%i times by the window)",
		async (times) => {
			const wrapper = await open({ closingShiftName: "CLOSE-1" });
			leaveByItself(wrapper, times);
			expect(said(wrapper, "later")).toBe(1);
			expect(wrapper.emitted("update:modelValue").at(-1)).toEqual([false]);
		}
	);

	it("says it again when the window is opened again", async () => {
		const wrapper = await open({ closingShiftName: "CLOSE-1" });
		leaveByItself(wrapper);
		await wrapper.setProps({ modelValue: false });
		await wrapper.setProps({ modelValue: true });
		await flushPromises();
		await mainButton(wrapper, "Print later").trigger("click");
		expect(said(wrapper, "later")).toBe(2);
	});

	it("says nothing of the kind once the paper is out", async () => {
		store.receiptPrinter = { label: "Star bar" };
		const wrapper = await open({ closingShiftName: "CLOSE-1" });
		await mainButton(wrapper, "Print").trigger("click");
		await flushPromises();
		leaveByItself(wrapper);
		expect(said(wrapper, "done")).toBe(1);
		expect(said(wrapper, "later")).toBe(0);
	});
});
