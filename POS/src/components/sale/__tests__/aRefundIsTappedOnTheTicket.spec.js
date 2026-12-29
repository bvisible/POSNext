// @vitest-environment jsdom
//// Neoffice — added file (no upstream equivalent). The refund of a ticket (validated on 28.12.2026): the lines are grey and at zero until they are tapped, and the amount follows them.
//// Opened from the history, the window proposed the whole ticket whatever was ticked: 80.00 for a dish of 23.40. The earlier tests never saw it: their parent did not follow the
//// window's v-model, as the history does.
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => {
	globalThis.__ = (text, values) => (Array.isArray(values) ? text.replace(/\{(\d)\}/g, (_, i) => values[i]) : text);
	return { answers: {}, sent: [] };
});
vi.mock("frappe-ui", () => ({
	Dialog: { props: ["modelValue", "options"], template: `<div v-if="modelValue" class="window">{{ options.title }}<slot name="body-content" /><slot name="actions" /></div>` },
	Button: { template: "<button><slot /></button>" },
	FeatherIcon: { template: "<i />" },
	call: vi.fn(async () => null),
	createResource: (options) => {
		const ask = async (params) => {
			const name = options.url.split(".").pop();
			server.sent.push([name, options.makeParams ? options.makeParams(params) : params]);
			const answer = structuredClone(server.answers[name] ?? null);
			options.onSuccess?.(answer);
			return answer;
		};
		return { data: null, loading: false, fetch: ask, reload: ask, submit: ask };
	},
}));
vi.mock("@/components/NeoDrawer.vue", () => ({
	default: {
		name: "NeoDrawer",
		props: ["modelValue", "title", "eyebrow", "cardStays", "canGoBack", "backLabel", "still", "quietFocus"],
		emits: ["update:modelValue", "back"],
		template: `<section v-if="modelValue"><p data-test="eyebrow">{{ eyebrow }}</p><slot name="tools" /><slot /><aside><slot name="card-head" /><slot name="card" /></aside><footer><slot name="foot" /></footer></section>`,
	},
}));
vi.mock("@/composables/useAuthorization", () => ({ useAuthorization: () => ({ requireAuthorization: async () => ({ token: null }) }) }));

const { default: ReturnInvoiceDialog } = await import("../ReturnInvoiceDialog.vue");

const line = (item_name, rate, quantity = 1, extra = {}) => ({
	item_code: item_name, item_name, sales_invoice_item: item_name, qty: -quantity, remaining_qty: quantity, original_qty: quantity, already_returned: 0, rate, rate_with_tax: rate, ...extra,
});
const TICKET = [line("Assiette valaisanne", 21), line("Carpaccio de bœuf", 23.4, 2), line("Espresso", 4.5, 3), line("Pourboire", 5.1)];

let wrapper;
async function open({ items = TICKET, payments = [{ mode_of_payment: "Cash", amount: 86.4 }], total = 86.4, sale = {}, room = false, modes = ["Cash", "Card", "Twint"] } = {}) {
	window.matchMedia = () => ({ matches: room, addEventListener() {}, removeEventListener() {} });
	server.answers = {
		get_payment_methods: modes.map((mode) => ({ mode_of_payment: mode, type: mode === "Cash" ? "Cash" : "Bank" })),
		check_invoice_return_validity: { valid: true },
		prepare_return_invoice: {
			return_against: "FA-1", customer: "Passage", company: "Company", items,
			_original_invoice: { customer_name: "Passage", posting_date: "2026-12-22", grand_total: total, rounded_total: total, paid_amount: total, outstanding_amount: 0, already_refunded: 0, payments, ...sale },
		},
		submit_invoice: { name: "RET-1", grand_total: -23.4 },
	};
	wrapper = mount(ReturnInvoiceDialog, {
		props: {
			modelValue: false, posProfile: "Till", posOpeningShift: "POS-1", currency: "CHF", preselectedInvoice: { name: "FA-1" },
			// As the history does: what the window says of itself is what it is told next
			"onUpdate:modelValue": (value) => wrapper.setProps({ modelValue: value }),
		},
		global: { mocks: { __: globalThis.__ } },
	});
	await flushPromises();
	await wrapper.setProps({ modelValue: true });
	await flushPromises();
}
const row = (name) => wrapper.get(`[data-test="refund-line-${name}"]`);
const tap = async (name) => {
	await row(name).trigger("click");
	await flushPromises();
};
const in_ = (name, what) => row(name).find(`[data-test="${what}"]`);
const read = (what) => wrapper.get(`[data-test="${what}"]`).text().replace(/\s+/g, " ");
const ways = () =>
	Object.fromEntries(wrapper.findAll('[data-test="refund-way"]').map((way) => [way.attributes("data-mode"), way.attributes("aria-pressed") === "true"]));
const button = () => wrapper.get('[data-test="refund-create"]');
async function create() {
	await button().trigger("click");
	await flushPromises();
	const sent = JSON.parse(server.sent.findLast(([name]) => name === "submit_invoice")[1].invoice);
	return { items: sent.items.map((item) => [item.item_name, item.qty]), payments: sent.payments, account: sent.add_to_customer_balance };
}

beforeEach(() => {
	setActivePinia(createPinia());
	server.sent = [];
	vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
	wrapper?.unmount();
	vi.restoreAllMocks();
});

describe("the lines of the ticket", () => {
	it("are at zero, and nothing can be given back, until one is tapped", async () => {
		await open();
		for (const [name, of] of [["Assiette valaisanne", "0 of 1"], ["Carpaccio de bœuf", "0 of 2"], ["Espresso", "0 of 3"]]) {
			expect(in_(name, "refund-of").text()).toBe(of);
			expect(in_(name, "refund-worth").text()).toBe("0.00");
			expect(in_(name, "refund-quantity").exists()).toBe(false);
		}
		expect(read("refund-amount")).toBe("CHF0.00");
		expect(button().text()).toBe("Tap an article");
		expect(button().attributes("disabled")).toBeDefined();
	});

	it("tapped, one unit comes back, and the amount to give back is its price", async () => {
		await open();
		await tap("Carpaccio de bœuf");
		expect(in_("Carpaccio de bœuf", "refund-quantity").element.value).toBe("1");
		expect(in_("Carpaccio de bœuf", "refund-worth").text()).toBe("− 23.40");
		expect(in_("Espresso", "refund-worth").text()).toBe("0.00");
		expect(read("refund-amount")).toBe("CHF23.40");
		expect(read("refund-kept")).toBe("63.00");
		expect(button().text()).toBe("Give back 23.40 in cash");
		expect(await create()).toEqual({ items: [["Carpaccio de bœuf", -1]], payments: [{ mode_of_payment: "Cash", amount: 23.4 }], account: false });
	});

	it("tapped again, it goes back to zero", async () => {
		await open();
		await tap("Assiette valaisanne");
		await tap("Assiette valaisanne");
		expect(in_("Assiette valaisanne", "refund-of").text()).toBe("0 of 1");
		expect(button().attributes("disabled")).toBeDefined();
	});

	it("counts with + and −, never past what was sold; the last one taken off puts the line out", async () => {
		await open();
		await tap("Espresso");
		const press = async (what) => {
			await in_("Espresso", what).trigger("click");
			await flushPromises();
		};
		await press("refund-more");
		await press("refund-more");
		expect(read("refund-amount")).toBe("CHF13.50");
		expect(in_("Espresso", "refund-more").attributes("disabled")).toBeDefined();
		await press("refund-less");
		await press("refund-less");
		expect(read("refund-amount")).toBe("CHF4.50");
		await press("refund-less");
		expect(in_("Espresso", "refund-of").text()).toBe("0 of 3");
		expect(read("refund-amount")).toBe("CHF0.00");
	});

	it("takes a quantity typed, held to what is left", async () => {
		await open();
		await tap("Espresso");
		const type = async (text) => {
			await in_("Espresso", "refund-quantity").setValue(text);
			await flushPromises();
			return in_("Espresso", "refund-quantity").exists() ? in_("Espresso", "refund-quantity").element.value : null;
		};
		expect(await type("2")).toBe("2");
		expect(await type("9")).toBe("3");
		expect(await type("0")).toBeNull();
	});

	it("keeps to whole ones for a unit that cannot be cut, and cuts the others", async () => {
		await open({ items: [line("Menu", 54.05, 3, { comes_back_whole: true }), line("Fromage", 20, 3)], total: 222.15, payments: [{ mode_of_payment: "Cash", amount: 222.15 }] });
		await tap("Menu");
		await tap("Fromage");
		const type = async (name, text) => {
			await in_(name, "refund-quantity").setValue(text);
			await flushPromises();
			return in_(name, "refund-quantity").element.value;
		};
		expect(await type("Menu", "0,5")).toBe("1");
		expect(await type("Menu", "2.7")).toBe("2");
		expect(await type("Fromage", "0,5")).toBe("0.5");
		expect((await create()).items).toEqual([["Menu", -2], ["Fromage", -0.5]]);
	});

	it("shows the money of the quantity the credit note keeps, three decimals of it", async () => {
		await open({ items: [line("Safran", 1000, 1.5)], total: 1500, payments: [{ mode_of_payment: "Cash", amount: 1500 }] });
		await tap("Safran");
		await in_("Safran", "refund-quantity").setValue("0,3333");
		await flushPromises();
		expect(read("refund-amount")).toBe("CHF333.00");
		expect(await create()).toMatchObject({ items: [["Safran", -0.333]], payments: [{ mode_of_payment: "Cash", amount: 333 }] });
	});

	it("gives back the whole of what is left, however a machine writes it", async () => {
		const left = 3.3 - 1.1; // 2.1999999999999997
		await open({ items: [line("Tomme", 20, left)], total: 44, payments: [{ mode_of_payment: "Cash", amount: 44 }] });
		await tap("Tomme");
		await in_("Tomme", "refund-quantity").setValue("2.2");
		await flushPromises();
		expect((await create()).items).toEqual([["Tomme", -left]]);
	});

	it("a piece of less than one comes back whole when it is tapped, or in part when it is typed", async () => {
		await open({ items: [line("Vacherin", 30, 0.8), line("Café", 4.5)], total: 28.5, payments: [{ mode_of_payment: "Cash", amount: 28.5 }] });
		await tap("Vacherin");
		await tap("Café");
		expect(in_("Vacherin", "refund-quantity").element.value).toBe("0.8");
		expect(in_("Vacherin", "refund-more").attributes("disabled")).toBeDefined();
		expect(in_("Café", "refund-quantity").exists()).toBe(false);
		await in_("Vacherin", "refund-quantity").setValue("0,3");
		await flushPromises();
		expect(read("refund-amount")).toBe("CHF13.50");
		expect((await create()).items).toEqual([["Vacherin", -0.3], ["Café", -1]]);
	});

	it("brings an article sold by weight back whole", async () => {
		await open({ items: [line("Saumon", 40, 0.35, { uom: "Kg", stock_uom: "Nos" })], total: 14, payments: [{ mode_of_payment: "Cash", amount: 14 }] });
		await tap("Saumon");
		// The weight is in its box, to be typed over where a part of it comes back (29.12.2026)
		expect(in_("Saumon", "refund-quantity").element.value).toBe("0.35");
		expect(in_("Saumon", "refund-of").text()).toBe("of 0.35");
		expect((await create()).items).toEqual([["Saumon", -0.35]]);
	});

	it("shows the price with its tax: one more tap gives back what is written", async () => {
		await open({ items: [line("Crème", 10, 2, { rate_with_tax: 10.81, tax_per_unit: 0.81 })], total: 21.6, payments: [{ mode_of_payment: "Card", amount: 21.6 }] });
		expect(row("Crème").text()).toContain("2 × 10.81");
		await tap("Crème");
		expect(in_("Crème", "refund-worth").text()).toBe("− 10.81");
	});

	it("comes back whole at once, and is put back at once", async () => {
		await open();
		const all = () => wrapper.get('[data-test="refund-everything"]');
		await all().trigger("click");
		await flushPromises();
		expect(read("refund-amount")).toBe("CHF86.40");
		expect(read("refund-kept")).toBe("0.00");
		expect(all().text()).toBe("Back to zero");
		await all().trigger("click");
		await flushPromises();
		expect(read("refund-amount")).toBe("CHF0.00");
	});

	it("says what an earlier refund gave back, on the line and in the sum", async () => {
		await open({ items: [line("Carpaccio de bœuf", 23.4, 1, { already_returned: 1 }), line("Espresso", 4.5, 3)], sale: { already_refunded: 23.4 } });
		expect(row("Carpaccio de bœuf").text()).toContain("1 already given back");
		await tap("Carpaccio de bœuf");
		expect(read("refund-sum")).toMatch(/Ticket ?86\.40 ?Already given back ?− 23\.40 ?Given back now ?− 23\.40 ?The customer keeps ?39\.60/);
	});
});

describe("the way it is given back", () => {
	it("is the one the ticket was paid by, and another is a tap away with the whole amount", async () => {
		await open();
		await tap("Assiette valaisanne");
		expect(ways()).toEqual({ Cash: true, Card: false, Twint: false });
		await wrapper.get('[data-mode="Card"]').trigger("click");
		expect(ways()).toEqual({ Cash: false, Card: true, Twint: false });
		expect(button().text()).toBe("Give back 21.00 by Card");
		// The amount goes on following the lines
		await tap("Espresso");
		expect((await create()).payments).toEqual([{ mode_of_payment: "Card", amount: 25.5 }]);
	});

	it("shares a ticket paid two ways as it was paid, each with its amount, and comes back to it", async () => {
		await open({ payments: [{ mode_of_payment: "Card", amount: 64.8 }, { mode_of_payment: "Cash", amount: 21.6 }] });
		await tap("Assiette valaisanne");
		const said = () => wrapper.findAll('[data-test="refund-way"]').slice(0, 2).map((way) => way.text().replace(/\s+/g, " "));
		expect(said()).toEqual(["Card15.75", "Cash5.25"]);
		expect(button().text()).toBe("Give back 21.00");
		await wrapper.get('[data-mode="Cash"]').trigger("click");
		expect(button().text()).toBe("Give back 21.00 in cash");
		await wrapper.get('[data-test="refund-as-paid"]').trigger("click");
		await flushPromises();
		expect(said()).toEqual(["Card15.75", "Cash5.25"]);
		expect(wrapper.find('[data-test="refund-as-paid"]').exists()).toBe(false);
	});

	// Seen on osiris on 28.12.2026: on a till with six ways to pay, the customer's credit was behind « Another way… » with the last of them
	it("keeps the customer's credit in sight on a till with many ways, the last ways behind one tile", async () => {
		await open({ modes: ["Cash", "Card", "Twint", "Terminal A", "Terminal B", "Voucher"] });
		await tap("Carpaccio de bœuf");
		const ways = () => wrapper.findAll('[data-test="refund-way"]').map((way) => way.attributes("data-mode"));
		expect(ways()).toEqual(["Cash", "Card", "Twint", "Terminal A"]);
		expect(wrapper.find('[data-test="refund-way-credit"]').exists()).toBe(true);
		await wrapper.get('[data-test="refund-other-ways"]').trigger("click");
		expect(ways()).toHaveLength(6);
		expect(wrapper.find('[data-test="refund-other-ways"]').exists()).toBe(false);
	});

	it("is kept for the customer when asked", async () => {
		await open();
		await tap("Assiette valaisanne");
		await wrapper.get('[data-test="refund-way-credit"]').trigger("click");
		expect(read("refund-caption")).toBe("Kept for the customer");
		expect(Object.values(ways())).toEqual([false, false, false]);
		expect(await create()).toMatchObject({ payments: [], account: true });
	});

	it("says what is left to share out before the button lives", async () => {
		await open();
		await tap("Assiette valaisanne");
		await wrapper.get('[data-test="refund-share-out"]').trigger("click");
		const field = wrapper.get('input[aria-label="Cash CHF"]');
		await field.trigger("focus");
		await field.setValue("20");
		await flushPromises();
		expect(read("refund-why-not")).toBe("1.00 left to share out");
		expect(button().attributes("disabled")).toBeDefined();
		await field.setValue("22");
		expect(read("refund-why-not")).toBe("1.00 too much");
	});

	it("is not asked for a ticket put on account", async () => {
		await open({ payments: [], sale: { paid_amount: 0, outstanding_amount: 86.4 } });
		await tap("Assiette valaisanne");
		expect(wrapper.find('[data-test="refund-money"]').exists()).toBe(false);
		expect(read("refund-caption")).toBe("Comes off the customer's account");
		expect(read("refund-amount")).toBe("CHF21.00");
		expect(button().text()).toBe("Take 21.00 off the account");
	});
});

describe("the window", () => {
	const drawer = () => wrapper.findComponent({ name: "NeoDrawer" });

	it("names the ticket, its day, how it was paid and by whom", async () => {
		await open();
		expect(read("eyebrow")).toMatch(/^FA-1 · .*2026 · Cash · Passage$/);
	});

	it("goes back to the tickets, or is left altogether by its cross", async () => {
		await open();
		await drawer().vm.$emit("back");
		await flushPromises();
		expect(wrapper.emitted("back")).toHaveLength(1);
		expect(wrapper.emitted("leave")).toBeUndefined();
		expect(drawer().props("modelValue")).toBe(false);

		await wrapper.setProps({ modelValue: true });
		await flushPromises();
		await drawer().vm.$emit("update:modelValue", false);
		await flushPromises();
		expect(wrapper.emitted("leave")).toHaveLength(1);
	});

	it("goes back to the tickets when the period is over, and says why over them", async () => {
		await open();
		await drawer().vm.$emit("back");
		await flushPromises();
		server.answers.check_invoice_return_validity = { valid: false, error_type: "return_period_expired", invoice_name: "FA-1", invoice_date: "01.11.2026", days_since: 57, allowed_days: 30 };
		await wrapper.setProps({ modelValue: true });
		await flushPromises();
		expect(drawer().props("modelValue")).toBe(false);
		expect(wrapper.get(".window").text()).toContain("Return Period Expired");
	});

	it("puts the card beside the lines where there is room, and under them on a phone, once either way", async () => {
		for (const room of [true, false]) {
			await open({ room });
			expect(drawer().props("cardStays")).toBe(room);
			expect(wrapper.findAll('[data-test="refund-amount"]')).toHaveLength(1);
			expect(wrapper.findAll('[data-test="refund-caption"]')).toHaveLength(1);
			wrapper.unmount();
		}
	});
});
