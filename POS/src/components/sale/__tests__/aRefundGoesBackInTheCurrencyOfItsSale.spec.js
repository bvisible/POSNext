// @vitest-environment jsdom
//// Neoffice — added file (no upstream equivalent). The whole refund window, opened on a sale of 12.50 paid with 20 € (asked on 2026-12-24): how it
//// starts at each setting of the till, the other money at hand, an amount typed, and what it hands to the server. What the server answers is given;
//// nothing of the window itself is replaced.
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({ answers: {}, sent: [] }));

vi.mock("frappe-ui", () => ({
	Dialog: {
		props: ["modelValue", "options"],
		template: `<div v-if="modelValue"><slot name="body-content" /><slot name="actions" /></div>`,
	},
	Button: { template: "<button><slot /></button>" },
	FeatherIcon: { props: ["name"], template: "<i />" },
	call: vi.fn(async () => null),
	createResource: (options) => {
		const ask = async (params) => {
			const name = options.url.split(".").pop();
			const args = options.makeParams ? options.makeParams(params) : params;
			server.sent.push([name, args]);
			const answer = structuredClone(server.answers[name] ?? null);
			options.onSuccess?.(answer);
			return answer;
		};
		return { data: null, loading: false, fetch: ask, reload: ask, submit: ask };
	},
}));
//// Neoffice — the refund is the till's drawer since 28.12.2026: its slots alone are read here
vi.mock("@/components/NeoDrawer.vue", () => ({
	default: {
		name: "NeoDrawer",
		props: ["modelValue", "title", "eyebrow", "cardStays", "canGoBack", "backLabel", "still", "quietFocus"],
		emits: ["update:modelValue", "back"],
		template: `<section v-if="modelValue"><h2>{{ title }}</h2><slot name="tools" /><div class="overflow-y-auto"><slot /></div><aside><slot name="card-head" /><slot name="card" /></aside><footer><slot name="foot" /></footer></section>`,
	},
}));
vi.mock("@/composables/useAuthorization", () => ({
	useAuthorization: () => ({ requireAuthorization: async () => ({ token: null }) }),
}));

const said = (text, values) =>
	Array.isArray(values) ? text.replace(/\{(\d)\}/g, (_, i) => values[i]) : text;
const EUROS = {
	mode_of_payment: "Cash in euros",
	currency: "EUR",
	symbol: "€",
	rate: 0.93,
	left: 20,
	paid: 12.5,
	home_mode: "Cash",
	by_default: 1,
	with_coins: 1,
};
const item = (name, price) => ({
	item_code: name,
	item_name: name,
	sales_invoice_item: `row-${name}`,
	qty: -1,
	remaining_qty: 1,
	original_qty: 1,
	already_returned: 0,
	rate: price,
	rate_with_tax: price,
});

let wrapper;
let ReturnInvoiceDialog;
beforeAll(async () => {
	globalThis.__ = window.__ = said;
	window.matchMedia =
		window.matchMedia ||
		(() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
	ReturnInvoiceDialog = (await import("../ReturnInvoiceDialog.vue")).default;
}, 60000);
afterAll(() => {
	delete globalThis.__;
});
beforeEach(() => {
	setActivePinia(createPinia());
	server.sent = [];
});
afterEach(() => wrapper?.unmount());

async function open(
	in_currency,
	{
		items = [item("Plate", 12.5)],
		payments = [{ mode_of_payment: "Cash", amount: 12.5 }],
		total = 12.5,
	} = {}
) {
	server.answers = {
		get_returnable_invoices: [],
		get_payment_methods: [
			{ mode_of_payment: "Cash", type: "Cash" },
			{ mode_of_payment: "Card", type: "Bank" },
			{
				mode_of_payment: "Cash in euros",
				type: "Cash",
				currency: "EUR",
				symbol: "€",
				rate: 0.95,
			},
		],
		check_invoice_return_validity: { valid: true },
		prepare_return_invoice: {
			return_against: "SINV-1",
			customer: "Guest",
			company: "Company",
			items,
			_original_invoice: {
				grand_total: total,
				paid_amount: total,
				outstanding_amount: 0,
				payments,
				in_currency,
			},
		},
		submit_invoice: { name: "SINV-2", grand_total: -total },
	};
	wrapper = mount(ReturnInvoiceDialog, {
		props: {
			modelValue: false,
			posProfile: "Till",
			posOpeningShift: "POS-1",
			currency: "CHF",
			preselectedInvoice: { name: "SINV-1" },
		},
		global: { mocks: { __: said } },
		attachTo: document.body,
	});
	await flushPromises();
	await wrapper.setProps({ modelValue: true });
	await flushPromises();
	for (const one of items) {
		wrapper.vm.toggleItemSelection(
			wrapper.vm.returnItems.find((row) => row.item_code === one.item_code)
		);
		await flushPromises();
	}
	//// Neoffice — the amount of each way is behind « Share it out » since 28.12.2026; the tiles show the same rows
	await wrapper.find('[data-test="refund-share-out"]').trigger("click");
}
const fields = () =>
	wrapper
		.findAll('input[inputmode="decimal"]')
		.filter((one) => (one.attributes("aria-label") || "").match(/CHF|€/));
/** « Cash in euros 13.45 € »: each row, as it is read. */
const rows = () => {
	const units = wrapper.findAll('[data-test="refund-unit"]').map((one) => one.text());
	const modes = wrapper.findAll("select.payment-select").map((one) => one.element.value);
	return fields().map((field, i) =>
		`${modes[i]} ${field.element.value} ${units[i] || ""}`.trim()
	);
};
const under = () =>
	wrapper
		.findAll('[data-test="refund-currency"] p')
		.map((line) => line.text().replace(/\s+/g, " "))
		.join(" ");
const other = async () => {
	await wrapper.find('[data-test="refund-currency"] button').trigger("click");
	await flushPromises();
};
const type = async (row, text) => {
	await fields()[row].trigger("focus");
	await fields()[row].setValue(text);
	await flushPromises();
};
async function create() {
	await wrapper.vm.handleCreateReturn();
	await flushPromises();
	const [, params] = server.sent.find(([name]) => name === "submit_invoice");
	return JSON.parse(params.invoice).payments;
}

describe("the refund of a sale paid with euros", () => {
	it("starts in francs at a till that refunds in francs, the euros at hand", async () => {
		await open({ ...EUROS, by_default: 0 });
		expect(rows()).toEqual(["Cash 12.50 CHF"]);
		expect(under()).toBe("Paid in euros. Refund in euros");
		expect(await create()).toEqual([{ mode_of_payment: "Cash", amount: 12.5 }]);
	});

	it("starts in euros at a till that refunds in euros, at the rate of the ticket", async () => {
		await open(EUROS);
		expect(rows()).toEqual(["Cash in euros 13.45 €"]);
		expect(under()).toBe(
			"12.50 CHF at the rate of the ticket: 1 € = 0.93 CHF Refund in francs"
		);
		expect(wrapper.vm.canCreateReturn).toBe(true);
		expect(await create()).toEqual([
			{
				mode_of_payment: "Cash in euros",
				amount: 12.5,
				drawer_currency: "EUR",
				drawer_amount: 13.45,
				drawer_rate: 0.93,
			},
		]);
	});

	it("gives notes only at a till without coins, the rest in francs", async () => {
		await open({ ...EUROS, with_coins: 0 });
		expect(rows()).toEqual(["Cash in euros 10.00 €", "Cash 3.20 CHF"]);
		expect(under()).toBe(
			"Notes only: the rest is given back in francs. Rate of the ticket: 1 € = 0.93 CHF Refund in francs"
		);
		expect(await create()).toEqual([
			{
				mode_of_payment: "Cash in euros",
				amount: 9.3,
				drawer_currency: "EUR",
				drawer_amount: 10,
				drawer_rate: 0.93,
			},
			{ mode_of_payment: "Cash", amount: 3.2 },
		]);
	});

	it("takes the other money for this refund, and back", async () => {
		await open({ ...EUROS, with_coins: 0 });
		await other();
		expect(rows()).toEqual(["Cash 12.50 CHF"]);
		await other();
		expect(rows()).toEqual(["Cash in euros 10.00 €", "Cash 3.20 CHF"]);
	});

	it("follows the articles chosen, in the money chosen", async () => {
		await open(EUROS, { items: [item("Plate", 6.25), item("Bowl", 6.25)] });
		expect(rows()).toEqual(["Cash in euros 13.45 €"]);
		wrapper.vm.toggleItemSelection(wrapper.vm.returnItems[1]);
		await flushPromises();
		expect(rows()).toEqual(["Cash in euros 6.75 €"]);
		await other();
		wrapper.vm.toggleItemSelection(wrapper.vm.returnItems[1]);
		await flushPromises();
		expect(rows()).toEqual(["Cash 12.50 CHF"]);
	});

	it("gives the rest in francs when the cashier types fewer euros, and refuses more than the refund", async () => {
		await open(EUROS);
		await type(0, "10,00");
		expect(rows()).toEqual(["Cash in euros 10,00 €", "Cash 3.20 CHF"]);
		expect(wrapper.vm.canCreateReturn).toBe(true);
		await type(0, "20");
		expect(rows()).toEqual(["Cash in euros 20 €"]);
		expect(wrapper.vm.canCreateReturn).toBe(false);
		await type(0, "");
		expect(rows()).toEqual(["Cash in euros  €", "Cash 12.50 CHF"]);
		expect(wrapper.vm.canCreateReturn).toBe(false);
	});

	it("offers the euros among the modes of a row, and leaves them for a card", async () => {
		await open({ ...EUROS, by_default: 0 });
		const select = () => wrapper.find("select.payment-select");
		expect(
			select()
				.findAll("option")
				.map((one) => one.element.value)
		).toEqual(["", "Cash", "Card", "Cash in euros"]);
		await select().setValue("Cash in euros");
		expect(rows()).toEqual(["Cash in euros 13.45 €"]);
		await select().setValue("Card");
		expect(rows()).toEqual(["Card 12.50 CHF"]);
	});

	it("leaves the part paid by card alone", async () => {
		await open(
			{ ...EUROS, left: 5, paid: 4.65 },
			{
				payments: [
					{ mode_of_payment: "Cash", amount: 4.65 },
					{ mode_of_payment: "Card", amount: 7.85 },
				],
			}
		);
		expect(rows()).toEqual(["Cash in euros 5.00 €", "Card 7.85 CHF"]);
		expect(wrapper.vm.canCreateReturn).toBe(true);
	});
});

describe("the refund of a sale paid with francs", () => {
	it("is as it was: no euros, no unit, no line", async () => {
		await open(null);
		expect(rows()).toEqual(["Cash 12.50"]);
		expect(wrapper.find('[data-test="refund-currency"]').exists()).toBe(false);
		expect(
			wrapper.findAll("select.payment-select option").map((one) => one.element.value)
		).toEqual(["", "Cash", "Card"]);
		await type(0, "12.5");
		expect(await create()).toEqual([{ mode_of_payment: "Cash", amount: 12.5 }]);
	});
});
