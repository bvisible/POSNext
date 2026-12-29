/**
 * //// Neoffice — added file (no upstream equivalent). An appointment put on hold at the till is still that appointment when its ticket is opened again (product owner, 28.12.2026: « Garder le
 * //// lien »). Held, the ticket forgot the appointment and the sale the site had prepared for it: its payment made a second invoice, and the appointment, still « Unpaid », could be collected
 * //// again. The page is too large to mount: its two functions are taken from its source and played on the real stores, the site and the device's storage standing in.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import pageSource from "../POSSale.vue?raw";

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? args.reduce((out, arg, at) => out.replace(`{${at}}`, arg), s) : s);
});
const toast = vi.hoisted(() => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn(), showInfo: vi.fn() }));
const call = vi.hoisted(() => vi.fn());
const network = vi.hoisted(() => ({ isOffline: false }));
const device = vi.hoisted(() => ({ tickets: [] }));
const settings = vi.hoisted(() => ({
	enableSalesPersons: true,
	trackProductSalesByPerson: false,
	appointmentsAtTheAnnouncedPrice: false,
	shouldEnforceStockValidation: () => false,
}));

vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({ valid: true })),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
}));
vi.mock("@/composables/useToast", () => ({ useToast: () => toast }));
vi.mock("@/utils/offline", () => ({ isOffline: () => network.isOffline, getCachedItem: vi.fn(async () => null) }));
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: network }));
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => settings }));
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till A" }) }));
vi.mock("@/utils/apiWrapper", () => ({ call }));
vi.mock("@/composables/useOpenTable", () => ({
	customerOfTheOrder: (order) => ({ name: order.customer, customer_name: order.customer_name }),
}));
vi.mock("@/utils/draftManager", () => {
	const kept = (data) => JSON.parse(JSON.stringify(data));
	return {
		saveDraft: vi.fn(async (data) => {
			const ticket = { ...kept(data), draft_id: `DRAFT-${device.tickets.length + 1}` };
			device.tickets.push(ticket);
			return ticket;
		}),
		updateDraft: vi.fn(async (id, data) => Object.assign(device.tickets.find((one) => one.draft_id === id), kept(data))),
		deleteDraft: vi.fn(async (id) => {
			device.tickets = device.tickets.filter((one) => one.draft_id !== id);
		}),
		getAllDrafts: vi.fn(async () => kept(device.tickets)),
	};
});

const { usePOSCartStore } = await import("@/stores/posCart");
const { usePOSDraftsStore } = await import("@/stores/posDrafts");
const { useAppointmentsStore } = await import("@/stores/appointments");
const { useAppointment } = await import("@/composables/useAppointment");
const { phoneCartToHold, useShopCart } = await import("@/composables/useShopCart");
const { heldLineTerms } = await import("@/utils/linePriceTerms");
const { default: AppointmentBanner } = await import("@/components/sale/AppointmentBanner.vue");

const line = (code, rate, extra = {}) => ({
	item_code: code,
	item_name: code,
	qty: 1,
	rate,
	price_list_rate: rate,
	uom: "Nos",
	stock_uom: "Nos",
	conversion_factor: 1,
	sales_person: "Sonia",
	sales_person_name: "Sonia",
	...extra,
});
const SHAMPOO = { ...line("SHAMPOO", 30), sales_person: null, sales_person_name: null };
let prepared;
let row;

/** The functions of the page that hold a ticket, open it and collect an appointment, on the stores of the test. */
function thePage() {
	const from = (start, end) => {
		const at = pageSource.indexOf(start);
		const to = pageSource.indexOf(end, at);
		expect(at, start).toBeGreaterThan(-1);
		expect(to, end).toBeGreaterThan(at);
		return pageSource.slice(at, to);
	};
	const code = [
		from("const whoComes = ref(null);", "//// Neoffice — what the customer chose to pay with when she booked"),
		from("async function handleSaveDraft() {", "function handleReturnCreated("),
	].join("\n");
	const payAsChosenOnline = vi.fn();
	const waitsForTheSite = { value: null };
	const needs = {
		cartStore: usePOSCartStore(),
		draftsStore: usePOSDraftsStore(),
		appointmentsStore: useAppointmentsStore(),
		appointmentGestures: useAppointment(),
		shopCartGestures: useShopCart({ openHeldTicket: null }),
		phoneCartToHold,
		uiStore: { showDraftDialog: true },
		showAppointments: { value: true },
		handleTabSwitch: vi.fn(),
		computeCartHash: () => "",
		log: { error: (...said) => { throw said.at(-1); } },
		showError: toast.showError,
		heldLineTerms,
		payAsChosenOnline,
		waitsForTheSite,
		ref,
		offlineStore: network,
		showWarning: toast.showWarning,
	};
	const made = new Function(
		...Object.keys(needs),
		`let previousCartHash = ""\n${code}\nreturn { collectAppointment, handleSaveDraft, handleLoadDraft, whoComes, showWhoComes, onWhoComes }`,
	)(...Object.values(needs));
	return { ...made, payAsChosenOnline, waitsForTheSite };
}

const lines = (cart) => cart.invoiceItems.filter((item) => !item.is_free_item).map((item) => [item.item_code, item.quantity, item.rate]);
/** What the cashier reads above the cart. A message that passes proves nothing here: the next one takes its place on the screen. */
const aboveTheCart = () => mount(AppointmentBanner, { global: { mocks: { __: globalThis.__ } } }).text();
const asked = (method) => call.mock.calls.filter(([name]) => name.endsWith(method)).map(([, args]) => args);

describe("an appointment put on hold at the till", () => {
	let cart;
	let page;
	beforeEach(() => {
		setActivePinia(createPinia());
		device.tickets = [];
		network.isOffline = false;
		for (const said of Object.values(toast)) said.mockReset();
		prepared = {
			booking: "BKG-1",
			invoice: "ACC-SINV-1",
			customer: "CUST-7",
			customer_name: "Mme Dupont",
			starts_at: "2026-11-10 09:30:00",
			ends_at: "2026-11-10 10:15:00",
			paid_amount: 10,
			payments: [{ mode_of_payment: "Wallee", amount: 10 }],
			items: [line("COUPE", 65)],
		};
		row = { booking: "BKG-1", invoice: null, customer: "CUST-7", customer_name: "Mme Dupont", starts_at: "2026-11-10 09:30:00", ends_at: "2026-11-10 10:15:00", steps: [{ booking: "BKG-1", item_code: "COUPE" }] };
		call.mockReset();
		call.mockImplementation(async (method, args) => {
			if (method.endsWith("take_appointment")) return { message: JSON.parse(JSON.stringify(prepared)) };
			if (method.endsWith("get_item_details")) return { message: { price_list_rate: { COUPE: 65 }[args.item_code] } };
			return { message: {} };
		});
		useAppointmentsStore().day = "2026-11-10";
		cart = usePOSCartStore();
		cart.setPosProfile("Till A");
		page = thePage();
	});
	const held = async () => {
		await page.collectAppointment(row);
		cart.addItem(SHAMPOO, 1);
		await page.handleSaveDraft();
		expect(cart.invoiceItems).toHaveLength(0);
		expect(cart.appointment).toBeNull();
		return device.tickets[0];
	};

	it("asks who it is before it collects the appointment of somebody noted on the phone, once (29.12.2026)", async () => {
		const noted = { ...row, customer: null, noted: { name: "Mme Dupont", phone: "+41790416207", email: "" } };
		await page.collectAppointment(noted);
		expect([page.showWhoComes.value, page.whoComes.value.booking]).toEqual([true, "BKG-1"]);
		expect(asked("take_appointment")).toEqual([]);

		await page.onWhoComes({ customer: "CUST-7", customer_name: "Mme Dupont", told: "Nothing will be sent." });
		expect(asked("take_appointment")).toHaveLength(1);
		expect(cart.appointment.booking).toBe("BKG-1");
		// the last word: a message takes the place of the one before it
		expect(toast.showWarning.mock.lastCall[0]).toBe("Nothing will be sent.");
	});

	it("collects it for the walk-in customer when nobody is said, and without the network asks nothing", async () => {
		const noted = { ...row, customer: null, noted: { name: "Mme Dupont", phone: "", email: "" } };
		await page.collectAppointment(noted);
		await page.onWhoComes(null);
		expect(asked("take_appointment")).toHaveLength(1);
		expect(toast.showWarning).not.toHaveBeenCalled();

		cart.clearCart();
		page.showWhoComes.value = false;
		network.isOffline = true;
		await page.collectAppointment(noted);
		expect(page.showWhoComes.value).toBe(false);
	});

	it("is the same appointment when its ticket is opened again: the sale the site prepared, what she paid online, and what was added", async () => {
		const ticket = await held();

		expect(await page.handleLoadDraft(ticket)).toBe(true);

		expect(cart.appointment).toMatchObject({ booking: "BKG-1", invoice: "ACC-SINV-1", customer_name: "Mme Dupont", starts_at: "2026-11-10 09:30:00" });
		expect([cart.shopCartInvoice, cart.guestPaidAmount]).toEqual(["ACC-SINV-1", 10]);
		expect(lines(cart)).toEqual([["COUPE", 1, 65], ["SHAMPOO", 1, 30]]);
		expect(cart.currentDraftId).toBe("DRAFT-1");
		expect(asked("take_appointment").at(-1)).toMatchObject({ booking: "BKG-1", date: "2026-11-10" });
		expect(toast.showWarning).not.toHaveBeenCalled();
	});

	it("held again, it is still that appointment", async () => {
		await page.handleLoadDraft(await held());
		await page.handleSaveDraft();
		expect(device.tickets).toHaveLength(1);
		await page.handleLoadDraft(device.tickets[0]);
		expect([cart.appointment.booking, cart.shopCartInvoice]).toEqual(["BKG-1", "ACC-SINV-1"]);
	});

	it("collected or cancelled meanwhile, its ticket stays on hold, the reason is said and the cart stays as it was", async () => {
		const ticket = await held();
		cart.addItem(line("BRUSHING", 50), 1);
		call.mockRejectedValue({ exc_type: "ValidationError", _server_messages: JSON.stringify([JSON.stringify({ message: "This appointment has already been billed." })]) });

		expect(await page.handleLoadDraft(ticket)).toBe(false);

		expect(toast.showError.mock.calls.at(-1)[0]).toMatch(/held ticket cannot be collected.*already been billed/);
		expect(lines(cart)).toEqual([["BRUSHING", 1, 50]]);
		expect(cart.appointment).toBeNull();
		expect(device.tickets).toHaveLength(1);
	});

	it("no longer on her agenda that day, the till says so in words, never « Not permitted » (the refusal the site gives, seen on the screen on 28.12.2026)", async () => {
		const ticket = await held();
		call.mockRejectedValue({ exc_type: "PermissionError", _server_messages: JSON.stringify([JSON.stringify({ message: "Not permitted" })]) });

		expect(await page.handleLoadDraft(ticket)).toBe(false);

		const said = toast.showError.mock.calls.at(-1)[0];
		expect(said).toMatch(/held ticket cannot be collected: It is no longer on your agenda of that day/);
		expect(said).not.toMatch(/Not permitted/);
		expect(device.tickets).toHaveLength(1);

		// A later refusal for another reason says that reason
		call.mockRejectedValue({ exc_type: "ValidationError", _server_messages: JSON.stringify([JSON.stringify({ message: "This appointment has already been billed." })]) });
		await page.handleLoadDraft(ticket);
		expect(toast.showError.mock.calls.at(-1)[0]).toMatch(/already been billed/);
	});

	it("without the network it goes on as it was held, and its sale carries the appointment", async () => {
		const ticket = await held();
		network.isOffline = true;
		call.mockClear();

		await page.handleLoadDraft(ticket);

		expect([cart.appointment.booking, cart.shopCartInvoice, cart.guestPaidAmount]).toEqual(["BKG-1", "ACC-SINV-1", 10]);
		expect(asked("take_appointment")).toEqual([]);
	});

	it("says when the appointment was changed while its ticket waited", async () => {
		const ticket = await held();
		prepared.items = [line("COUPE", 85)];

		await page.handleLoadDraft(ticket);

		expect(cart.appointment.booking).toBe("BKG-1");
		expect(aboveTheCart()).toMatch(/changed while its ticket was on hold/);
		// Put on hold again as it is: it still collects what was booked before
		await page.handleSaveDraft();
		await page.handleLoadDraft(device.tickets.at(-1));
		expect(aboveTheCart()).toMatch(/changed while its ticket was on hold/);
	});

	it("says nothing of the kind when the appointment is as it was", async () => {
		await page.handleLoadDraft(await held());

		expect(cart.appointment.booking).toBe("BKG-1");
		expect(aboveTheCart()).not.toMatch(/changed while its ticket was on hold/);
	});

	it("« Resume » in the agenda opens the ticket on hold, with what was added to it, on whatever step it is pressed", async () => {
		await held();
		const second = { ...row, booking: "BKG-2", starts_at: "2026-11-12 11:00:00", steps: [{ booking: "BKG-1" }, { booking: "BKG-2" }] };

		await page.collectAppointment(second);

		expect(lines(cart)).toEqual([["COUPE", 1, 65], ["SHAMPOO", 1, 30]]);
		expect(cart.currentDraftId).toBe("DRAFT-1");
		// The appointment was moved meanwhile: the site is asked on the day the agenda shows it on
		expect(asked("take_appointment").at(-1)).toMatchObject({ booking: "BKG-1", date: "2026-11-12" });
	});

	it("« Resume » on another appointment takes that one, and leaves the ticket on hold", async () => {
		await held();
		prepared = { ...prepared, booking: "BKG-9", invoice: "ACC-SINV-9" };

		await page.collectAppointment({ ...row, booking: "BKG-9", steps: [{ booking: "BKG-9" }] });

		expect(cart.appointment.booking).toBe("BKG-9");
		expect(cart.currentDraftId).toBeNull();
	});

	it("« Resume » never mixes with a cart that is not empty", async () => {
		await held();
		cart.addItem(line("BRUSHING", 50), 1);

		await page.collectAppointment(row);

		expect(lines(cart)).toEqual([["BRUSHING", 1, 50]]);
		expect(toast.showWarning.mock.calls.at(-1)[0]).toMatch(/Empty the cart/);
	});

	it("the cart in hand goes on hold with its own lines when another ticket is opened: neither its lines nor its appointment stay", async () => {
		cart.addItem(line("BRUSHING", 50), 1);
		await page.handleSaveDraft();
		await page.collectAppointment(row);

		await page.handleLoadDraft(device.tickets[0]);

		expect(lines(cart)).toEqual([["BRUSHING", 1, 50]]);
		expect([cart.appointment, cart.shopCartInvoice, cart.guestPaidAmount]).toEqual([null, null, 0]);
		expect(device.tickets[1].appointment.booking).toBe("BKG-1");
		expect(device.tickets[1].items.map((item) => item.item_code)).toEqual(["COUPE"]);
	});

	it("the ticket already in the cart is not opened over itself", async () => {
		const ticket = await held();
		await page.handleLoadDraft(ticket);
		cart.addItem(line("BRUSHING", 50), 1);

		expect(await page.handleLoadDraft(ticket)).toBe(true);

		expect(lines(cart).map(([code]) => code)).toEqual(["COUPE", "SHAMPOO", "BRUSHING"]);
	});

	it("what she chose to pay with online is applied once, and on her ticket only when it still waited for the network", async () => {
		prepared.pay_with = { kind: "Code", code: "RENTREE" };
		const ticket = await held();
		expect(page.payAsChosenOnline).toHaveBeenCalledTimes(1);
		await page.handleLoadDraft(ticket);
		expect(page.payAsChosenOnline).toHaveBeenCalledTimes(1);

		page.waitsForTheSite.value = { choice: prepared.pay_with, booking: "BKG-1" };
		await page.handleSaveDraft();
		page.waitsForTheSite.value = null;
		await page.handleLoadDraft(device.tickets[0]);
		expect(page.payAsChosenOnline).toHaveBeenCalledTimes(2);
		expect(page.payAsChosenOnline).toHaveBeenLastCalledWith({ kind: "Code", code: "RENTREE" });
	});

	it("the choice that waits for the network goes on the appointment it is for, never on the next customer's cart", () => {
		expect(pageSource).toContain("waitsForTheSite.value = { choice, booking: cartStore.appointment?.booking };");
		expect(pageSource).toContain("cartStore.appointment?.booking === waiting.booking");
		expect(pageSource).not.toContain("cartStore.appointment?.name");
	});

	it("an ordinary ticket keeps no appointment and asks the site nothing", async () => {
		cart.addItem(SHAMPOO, 1);
		await page.handleSaveDraft();
		expect(device.tickets[0].appointment).toBeNull();
		await page.handleLoadDraft(device.tickets[0]);
		expect(lines(cart)).toEqual([["SHAMPOO", 1, 30]]);
		expect(asked("take_appointment")).toEqual([]);
	});
});
