// @vitest-environment jsdom
//// Neoffice — added file (no upstream equivalent). The till's tickets in their drawer (validated on 28.12.2026). What is typed is searched by the server over all of them: the window
//// asked it before the field had given its text, so that it only ever narrowed the twenty tickets on screen. The next page is added under the list, which upstream emptied meanwhile.
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => {
	globalThis.__ = (text, args) => (args ? text.replace(/\{(\d+)\}/g, (_, i) => String(args[i])) : text);
	return { asked: [], answer: () => ({ tickets: [], found: 0, modes: [] }) };
});
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method, args) => {
		if (!method.endsWith("get_tickets")) return {};
		state.asked.push(args);
		return { message: await state.answer(args) };
	}),
}));
vi.mock("@/utils/offline/offlineState", () => ({ isOffline: () => false, offlineState: { subscribe: () => () => {} } }));
vi.mock("@/composables/useOfflineStatus", async () => {
	const { ref } = await import("vue");
	return { useOfflineStatus: () => ({ isOffline: ref(false) }) };
});
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }) }));
vi.mock("@/components/TicketCorrectionDialog.vue", () => ({ default: { template: "<div />" } }));
vi.mock("../RoomChargeDialog.vue", () => ({ default: { template: "<div />" } }));
vi.mock("../ReturnInvoiceDialog.vue", () => ({
	default: { name: "ReturnInvoiceDialog", props: ["modelValue", "preselectedInvoice"], emits: ["update:modelValue", "back", "leave", "return-created"], template: "<div />" },
}));
vi.mock("@/components/NeoDrawer.vue", () => ({
	default: {
		name: "NeoDrawer",
		props: ["modelValue", "title", "eyebrow", "cardStays", "canGoBack", "backLabel", "still", "quietFocus"],
		emits: ["update:modelValue", "back"],
		template: `<section v-if="modelValue" data-neo-drawer><h2>{{ title }}</h2><slot name="tools" /><div class="overflow-y-auto"><slot /></div><aside><slot name="card-head" /><slot name="card" /></aside><footer><slot name="foot" /></footer></section>`,
	},
}));

const { default: InvoiceHistoryDialog } = await import("../InvoiceHistoryDialog.vue");
const { daysOfPeriod } = await import("@/composables/useTicketHistory");

const dish = (item_name, qty = 1, amount = 10) => ({ item_code: item_name, item_name, qty, rate: amount, amount: qty * amount });
const ticket = (name, dishes = [dish("Espresso")], extra = {}) => ({
	name, pos_profile: "Till", customer: "Passage", customer_name: "Passage", posting_date: "2026-12-22", posting_time: "18:54:01", total: 10, discount_amount: 0, grand_total: 10, rounded_total: 10,
	status: "Paid", docstatus: 1, is_return: 0, can_return: true, returned: 0, payments: [{ mode_of_payment: "Cash", amount: 10 }],
	items: dishes, items_preview: dishes.slice(0, 3).map(({ item_name, qty }) => ({ item_name, qty, uom: null })), items_count: dishes.length, in_currencies: [], ...extra,
});
const many = (from, count) => Array.from({ length: count }, (_, i) => ticket(`FA-${from + i}`));

let wrapper;
async function open(props = {}, room = true) {
	window.matchMedia = () => ({ matches: room, addEventListener() {}, removeEventListener() {} });
	wrapper = mount(InvoiceHistoryDialog, {
		props: { modelValue: false, posProfile: "Till", posOpeningShift: "S-1", currency: "CHF", ...props },
		global: { mocks: { __: globalThis.__ } },
	});
	await wrapper.setProps({ modelValue: true });
	await flushPromises();
}
const at = (what) => wrapper.find(`[data-test="${what}"]`);
const names = () => wrapper.findAll(".ticket-row").map((row) => row.attributes("data-test").replace("ticket-", ""));
const type = async (text) => {
	await at("history-search").setValue(text);
	vi.advanceTimersByTime(300);
	await flushPromises();
};
const refund = () => wrapper.findComponent({ name: "ReturnInvoiceDialog" });

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
	state.asked = [];
	state.answer = () => ({ tickets: [ticket("FA-2"), ticket("FA-1")], found: 2, modes: ["Cash", "Card"] });
});
afterEach(() => {
	wrapper?.unmount();
	vi.useRealTimers();
});

describe("the search", () => {
	it("asks the server for what is typed, once the typing rests, and shows its answer alone", async () => {
		await open();
		state.answer = ({ search }) => ({ tickets: [ticket("FA-900", [dish("Eau"), dish("Pain"), dish("Café"), dish("Carpaccio de bœuf")])], found: 1, modes: [], search });
		await at("history-search").setValue("car");
		await at("history-search").setValue("carpaccio");
		expect(state.asked).toHaveLength(1);
		vi.advanceTimersByTime(300);
		await flushPromises();
		expect(state.asked).toHaveLength(2);
		expect(state.asked[1]).toMatchObject({ pos_profile: "Till", search: "carpaccio", offset: 0 });
		// Its number and its customer hold nothing of what was typed: the server says that it is found
		expect(names()).toEqual(["FA-900"]);
		expect(at("history-count").text()).toBe("1 ticket");
	});

	it("names the dish that was searched for first, marked, wherever it stands on the ticket", async () => {
		await open();
		state.answer = () => ({ tickets: [ticket("FA-900", [dish("Eau"), dish("Pain"), dish("Café"), dish("Carpaccio de bœuf", 2)])], found: 1, modes: [] });
		await type("boeuf");
		const row = wrapper.get(".ticket-dishes");
		expect(row.text()).toMatch(/^2× Carpaccio de bœuf, 1× Eau, 1× Pain ?\+1/);
		expect(row.findAll("mark").map((mark) => mark.text())).toEqual(["bœuf"]);
	});

	it("shows the answer to the last question, whichever comes back first", async () => {
		await open();
		const waiting = {};
		state.answer = ({ search }) => new Promise((resolve) => (waiting[search] = () => resolve({ tickets: [ticket(`FA-${search}`)], found: 1, modes: [] })));
		await type("a");
		await type("ab");
		waiting.ab();
		await flushPromises();
		waiting.a();
		await flushPromises();
		expect(names()).toEqual(["FA-ab"]);
	});

	it("narrows by the period, the date and the way it was paid", async () => {
		await open();
		await at("history-period-today").trigger("click");
		await flushPromises();
		expect(state.asked.at(-1)).toMatchObject(daysOfPeriod("today"));
		await at("history-day").setValue("2026-12-14");
		await flushPromises();
		expect(state.asked.at(-1)).toMatchObject({ from_date: "2026-12-14", to_date: "2026-12-14" });
		await wrapper.findAll('[data-test="history-mode"]')[1].trigger("click");
		await flushPromises();
		expect(state.asked.at(-1)).toMatchObject({ mode_of_payment: "Card", from_date: "2026-12-14" });
	});

	it("reads seven days as today and the six before, across a month", () => {
		expect(daysOfPeriod("week", "", new Date(2027, 0, 3, 23, 30))).toEqual({ from_date: "2026-12-28", to_date: "2027-01-03" });
		expect(daysOfPeriod("", "")).toEqual({});
	});

	it("says so when nothing is found, and offers another try when the server did not answer", async () => {
		await open();
		state.answer = () => ({ tickets: [], found: 0, modes: [] });
		await type("zzz");
		expect(at("history-empty").text()).toBe("No ticket matches this search.");
		wrapper.unmount();

		vi.spyOn(console, "warn").mockImplementation(() => {});
		state.answer = () => Promise.reject(new Error("down"));
		await open();
		expect(wrapper.get('[role="alert"]').text()).toContain("The tickets could not be read.");
		state.answer = () => ({ tickets: [ticket("FA-1")], found: 1, modes: [] });
		await wrapper.get('[role="alert"] button').trigger("click");
		await flushPromises();
		expect(names()).toEqual(["FA-1"]);
	});
});

describe("the pages", () => {
	it("come under the list, which stays on screen meanwhile, and a ticket is not listed twice", async () => {
		state.answer = () => ({ tickets: many(0, 30), found: 32, modes: [] });
		await open();
		let arrive;
		// A sale was made meanwhile: the last ticket of the first page is the first of the second
		state.answer = () => new Promise((resolve) => (arrive = () => resolve({ tickets: many(29, 3), found: 32, modes: [] })));
		await at("history-more").trigger("click");
		expect(state.asked.at(-1)).toMatchObject({ offset: 30 });
		expect(names()).toHaveLength(30);
		arrive();
		await flushPromises();
		expect(names()).toHaveLength(32);
		expect(new Set(names()).size).toBe(32);
		expect(at("history-more").exists()).toBe(false);
	});

	it("are all read again after a refund, where upstream read the last one alone", async () => {
		state.answer = ({ offset }) => ({ tickets: many(offset, 30), found: 90, modes: [] });
		await open();
		await at("history-more").trigger("click");
		await flushPromises();
		await at("history-refund").trigger("click");
		refund().vm.$emit("return-created", { name: "RET-1" });
		refund().vm.$emit("update:modelValue", false);
		await flushPromises();
		expect(state.asked.at(-1)).toMatchObject({ offset: 0, limit: 60 });
		expect(wrapper.emitted("return-created")).toHaveLength(1);
		expect(wrapper.props("modelValue")).toBe(true);
	});
});

describe("the ticket in hand", () => {
	it("is the first one, then the one tapped: its lines, its total, its actions in words", async () => {
		state.answer = () => ({ tickets: [ticket("FA-2"), ticket("FA-1", [dish("Tartare", 1, 18.5), dish("Eau", 2, 4)], { grand_total: 26.5, rounded_total: 26.5, returned: 4 })], found: 2, modes: [] });
		await open();
		expect(wrapper.get("aside").text()).toContain("FA-2");
		await at("ticket-FA-1").trigger("click");
		const card = wrapper.get("aside").text().replace(/\s+/g, " ");
		expect(card).toMatch(/FA-1.*26\.50.*1 × Tartare ?18\.50.*2 × Eau ?8\.00.*Already given back ?-4\.00/);
		expect(at("ticket-FA-1").text()).toContain("Refunded in part");
		await at("history-print").trigger("click");
		await at("history-view").trigger("click");
		expect(wrapper.emitted("print-invoice")[0][0].name).toBe("FA-1");
		expect(wrapper.emitted("view-invoice")[0][0].name).toBe("FA-1");
	});

	it("is refunded as long as something of it is left, whatever ERPNext calls it", async () => {
		const states = [
			ticket("part", undefined, { status: "Credit Note Issued", returned: 5 }),
			ticket("whole", undefined, { status: "Credit Note Issued", returned: 10, can_return: false }),
			ticket("draft", undefined, { status: "Draft", docstatus: 0, can_return: false }),
			ticket("refund", undefined, { status: "Return", is_return: 1, can_return: false }),
		];
		state.answer = () => ({ tickets: states, found: 4, modes: [] });
		await open();
		const offered = {};
		for (const { name } of states) {
			await at(`ticket-${name}`).trigger("click");
			offered[name] = at("history-refund").exists();
		}
		expect(offered).toEqual({ part: true, whole: false, draft: false, refund: false });
		wrapper.unmount();
		await open({ allowReturn: false });
		expect(at("history-refund").exists()).toBe(false);
	});

	it("is refunded in the same drawer: the list gives its place and has it back", async () => {
		await open();
		const drawer = wrapper.findComponent({ name: "NeoDrawer" });
		await at("ticket-FA-1").trigger("click");
		await at("history-refund").trigger("click");
		expect(refund().props()).toMatchObject({ modelValue: true, preselectedInvoice: { name: "FA-1" } });
		expect(drawer.props()).toMatchObject({ modelValue: false, still: true });
		refund().vm.$emit("back");
		await flushPromises();
		expect(drawer.props("modelValue")).toBe(true);
		expect(at("ticket-FA-1").attributes("aria-current")).toBe("true");
		refund().vm.$emit("leave");
		await flushPromises();
		expect(wrapper.emitted("update:modelValue").at(-1)).toEqual([false]);
	});

	it("takes the place of the list on a phone, and gives it back", async () => {
		await open({}, false);
		const drawer = wrapper.findComponent({ name: "NeoDrawer" });
		expect(at("ticket-card").exists()).toBe(false);
		expect(at("history-refund").exists()).toBe(false);
		await at("ticket-FA-1").trigger("click");
		expect(drawer.props()).toMatchObject({ title: "FA-1", canGoBack: true, cardStays: false });
		expect(at("ticket-card").exists()).toBe(true);
		expect(at("history-search").exists()).toBe(false);
		expect(at("history-refund").exists()).toBe(true);
		drawer.vm.$emit("back");
		await flushPromises();
		expect(at("ticket-card").exists()).toBe(false);
		expect(at("history-search").exists()).toBe(true);
	});
});

describe("how a ticket was paid", () => {
	const two = { payments: [{ mode_of_payment: "Card", amount: 60, type: "Bank" }, { mode_of_payment: "Cash", amount: 50, type: "Cash" }], change_amount: 30, grand_total: 80, rounded_total: 80 };
	const amounts = (text) => text.match(/\d+[.,]\d{2}/g);

	it("gives the amount of each way, on its row and in the card, the change taken off the cash", async () => {
		state.answer = () => ({ tickets: [ticket("FA-1", undefined, two)], found: 1, modes: [] });
		await open();
		for (const place of ["paid-FA-1", "ticket-paid"]) {
			expect(at(place).text()).toMatch(/Card.*Cash/s);
			expect(amounts(at(place).text())).toEqual(["60.00", "20.00"]);
		}
	});

	it("names the way alone when there is one: its amount is the ticket's", async () => {
		await open();
		expect(at("paid-FA-2").exists()).toBe(false);
		expect(at("ticket-paid").text()).toBe("Cash");
	});

	it("says a way used twice once, with what both make", async () => {
		const twice = { payments: [{ mode_of_payment: "Card", amount: 25 }, { mode_of_payment: "Card", amount: 15 }, { mode_of_payment: "Cash", amount: 5 }] };
		state.answer = () => ({ tickets: [ticket("FA-1", undefined, twice)], found: 1, modes: [] });
		await open();
		expect(amounts(at("ticket-paid").text())).toEqual(["40.00", "5.00"]);
	});
});

describe("the button that refunds", () => {
	it("says that a part can be given back, unless the ticket is of one thing", async () => {
		state.answer = () => ({ tickets: [ticket("FA-1", [dish("Soup"), dish("Espresso")])], found: 1, modes: [] });
		await open();
		expect(at("history-refund").text()).toContain("Refund all or part");
		wrapper.unmount();
		state.answer = () => ({ tickets: [ticket("FA-1", [dish("Soup", 2)])], found: 1, modes: [] });
		await open();
		expect(at("history-refund").text()).toContain("Refund all or part");
		wrapper.unmount();
		state.answer = () => ({ tickets: [ticket("FA-1", [dish("Soup")])], found: 1, modes: [] });
		await open();
		expect(at("history-refund").text()).toContain("Refund this ticket");
	});
});

describe("opened to refund", () => {
	it("lists what a customer may bring back, those of another till named, and closes once it is done", async () => {
		state.answer = () => ({ tickets: [ticket("FA-1", undefined, { pos_profile: "Terrace" })], found: 1, modes: [] });
		await open({ purpose: "return" });
		expect(state.asked[0]).toMatchObject({ to_return: 1 });
		expect(wrapper.get("h2").text()).toBe("Which ticket to refund?");
		expect(at("ticket-FA-1").text()).toContain("Terrace");
		await at("history-refund").trigger("click");
		refund().vm.$emit("return-created", { name: "RET-1" });
		await flushPromises();
		expect(wrapper.emitted("update:modelValue").at(-1)).toEqual([false]);
	});

	it("is not what the history asks", async () => {
		await open();
		expect(state.asked[0]).toMatchObject({ to_return: 0 });
	});
});
