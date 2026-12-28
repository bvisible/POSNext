// @vitest-environment jsdom
//// Neoffice — added file (no upstream equivalent). The whole refund window, opened on a sale of 60.00 paid by 100 points (10.00) and 50.00 in cash
//// (measured on 2026-12-25: all of it came back in money). What the server answers is given; nothing of the window itself is replaced.
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({ answers: {}, sent: [] }));
const POINTS = "get_what_goes_back_as_points";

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
			const given = server.answers[name];
			const answer =
				typeof given === "function" ? await given(args) : structuredClone(given ?? null);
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
	vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
	wrapper?.unmount();
	vi.restoreAllMocks();
});

/** A sale of `pieces` at 10.00: `points` is what they paid of it, `cash` what was given, `due` what is still owed. */
async function open({
	pieces = 6,
	points = 10,
	cash = 50,
	due = 0,
	back = { amount: 1.7, said: "17 points" },
} = {}) {
	server.answers = {
		get_returnable_invoices: [],
		get_payment_methods: [{ mode_of_payment: "Cash", type: "Cash" }],
		check_invoice_return_validity: { valid: true },
		prepare_return_invoice: {
			return_against: "SINV-1",
			customer: "Marie",
			company: "Company",
			items: [
				{
					item_code: "Cream",
					item_name: "Cream",
					sales_invoice_item: "row-1",
					qty: -pieces,
					remaining_qty: pieces,
					original_qty: pieces,
					already_returned: 0,
					rate: 10,
					rate_with_tax: 10,
				},
			],
			_original_invoice: {
				grand_total: pieces * 10,
				// As ERPNext writes it: the points are in it
				paid_amount: cash + points,
				paid_with_points: points,
				outstanding_amount: due,
				payments: cash ? [{ mode_of_payment: "Cash", amount: cash }] : [],
			},
		},
		[POINTS]: back,
		submit_invoice: { name: "SINV-2", grand_total: -10 },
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
	wrapper.vm.toggleItemSelection(wrapper.vm.returnItems[0]);
	await choose(1);
}
async function choose(qty) {
	wrapper.vm.returnItems[0].return_qty = qty;
	await flushPromises();
}
const money = () => wrapper.vm.refundPayments.map((row) => [row.mode_of_payment, row.amount]);
const shown = (what) => {
	const found = wrapper.find(`[data-test="${what}"]`);
	return found.exists() ? found.text().replace(/\s+/g, " ") : null;
};
/** Every amount of money the window says it gives back, once each. */
const figures = () => {
	const typed = wrapper
		.findAll('input[inputmode="decimal"]')
		.map((field) => field.element.value);
	const read = wrapper
		.findAll(
			'[data-test="refund-total"], [data-test="refund-paid"], [data-test="refund-amount"]'
		)
		.map((place) => place.text());
	return [...new Set([...typed, ...read].flatMap((text) => text.match(/\d+\.\d\d/) || []))];
};
const asked = () =>
	server.sent
		.filter(([name]) => name === POINTS)
		.map(([, args]) => [args.invoice_name, JSON.parse(args.items)]);
async function create() {
	await wrapper.vm.handleCreateReturn();
	await flushPromises();
	const [, params] = server.sent.find(([name]) => name === "submit_invoice");
	return JSON.parse(params.invoice).payments;
}

describe("the refund of a sale paid in part with points", () => {
	it("gives back the part of the points, and the rest in cash", async () => {
		await open();
		expect(asked().at(-1)).toEqual(["SINV-1", [{ sales_invoice_item: "row-1", qty: 1 }]]);
		expect(shown("refund-points")).toMatch(/^Given back as points: 17 points ?-.*1\.70$/);
		expect(money()).toEqual([["Cash", 8.3]]);
		expect(wrapper.vm.canCreateReturn).toBe(true);
		expect(await create()).toEqual([{ mode_of_payment: "Cash", amount: 8.3 }]);
	});

	it("follows the articles chosen", async () => {
		await open();
		server.answers[POINTS] = { amount: 10, said: "100 points" };
		await choose(6);
		expect(asked().at(-1)[1]).toEqual([{ sales_invoice_item: "row-1", qty: 6 }]);
		expect(money()).toEqual([["Cash", 50]]);
	});

	it("waits for the answer: the cashier never reads the whole price first", async () => {
		let answer;
		await open({ back: () => new Promise((resolve) => (answer = resolve)) });
		expect(wrapper.vm.canCreateReturn).toBe(false);
		expect(shown("refund-points")).toContain("…");
		expect(figures()).toEqual([]);
		answer({ amount: 1.7, said: "17 points" });
		await flushPromises();
		expect(money()).toEqual([["Cash", 8.3]]);
		expect(figures()).toEqual(["8.30"]);
		expect(wrapper.vm.canCreateReturn).toBe(true);
	});

	it("says the points beside the money: the summary is out of sight on the screen of a till", async () => {
		await open();
		//// Neoffice — one card says it all, always in sight beside the lines (28.12.2026)
		expect(shown("refund-amount")).toContain("8.30");
		expect(wrapper.get('[data-test="refund-sum"]').text().replace(/\s+/g, " ")).toMatch(/Given back as points: 17 points ?-.*1\.70/);
	});

	it("never cuts an amount in two on a phone", async () => {
		await open();
		for (const line of wrapper.findAll('[data-test="refund-points"]')) {
			expect(line.findAll("span").at(-1).classes()).toContain("whitespace-nowrap");
		}
	});

	it("drops an answer about articles no longer chosen", async () => {
		await open();
		const answers = [];
		server.answers[POINTS] = () => new Promise((resolve) => answers.push(resolve));
		await choose(2);
		await choose(3);
		answers[1]({ amount: 5, said: "50 points" });
		await flushPromises();
		answers[0]({ amount: 3.3, said: "33 points" });
		await flushPromises();
		expect(money()).toEqual([["Cash", 25]]);
	});

	it("gives nothing back while the points cannot be read, and asks again", async () => {
		await open({
			back: () => {
				throw new Error("away");
			},
		});
		expect(wrapper.vm.canCreateReturn).toBe(false);
		// The whole price stood there in large, for the cashier to hand over (seen on 2026-12-25)
		expect(figures()).toEqual([]);
		expect(wrapper.findAll('[data-test="refund-points-failed"]').length).toBe(1);
		expect(shown("refund-points-failed")).toContain(
			"The points to give back could not be read."
		);
		server.answers[POINTS] = { amount: 1.7, said: "17 points" };
		await wrapper.find('[data-test="refund-points-failed"] button').trigger("click");
		await flushPromises();
		expect(shown("refund-points-failed")).toBeNull();
		expect(money()).toEqual([["Cash", 8.3]]);
	});

	it("gives no money of a sale paid whole with points, and does not take it for a sale on account", async () => {
		await open({
			pieces: 2,
			points: 20,
			cash: 0,
			back: { amount: 10, said: "100 points" },
		});
		expect(wrapper.vm.isOriginalCreditSale).toBe(false);
		expect(wrapper.find('[data-test="refund-money"]').exists()).toBe(false);
		expect(wrapper.vm.canCreateReturn).toBe(true);
		expect(await create()).toEqual([]);
	});

	it("gives back the cash paid in the proportion of the articles when some of the sale is still owed", async () => {
		await open({ cash: 20, due: 30 });
		expect(money()).toEqual([["Cash", 3.33]]);
		expect(wrapper.vm.canCreateReturn).toBe(true);
	});

	it("on account, credits neither the points nor what is still owed", async () => {
		await open({ cash: 20, due: 30, back: { amount: 10, said: "100 points" } });
		await choose(6);
		await wrapper.get('[data-test="refund-way-credit"]').trigger("click");
		expect(shown("refund-caption")).toBe("Kept for the customer");
		expect(shown("refund-amount")).toMatch(/20\.00$/);
	});
});

describe("the refund of a sale without points", () => {
	it("asks nothing and is as it was", async () => {
		await open({ points: 0, cash: 60 });
		expect(asked()).toEqual([]);
		expect(shown("refund-points")).toBeNull();
		expect(money()).toEqual([["Cash", 10]]);
		expect(await create()).toEqual([{ mode_of_payment: "Cash", amount: 10 }]);
	});
});
