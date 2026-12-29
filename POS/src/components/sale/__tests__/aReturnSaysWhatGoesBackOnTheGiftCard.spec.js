// @vitest-environment jsdom
//// Neoffice — added file (no upstream equivalent). The refund window on a ticket a gift card paid, whole or in part (neoffice-maintenance#4340, 29.12.2026). Paid whole, its total is 0.00
//// and it has no payment: the window took it for a ticket put on account, and said nothing of the card. What the server answers is given; nothing of the window is replaced.
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({ answers: {}, sent: [] }));
const CARD = "get_what_goes_back_on_the_card";
const ACCOUNT = "This ticket was put on account";

vi.mock("frappe-ui", () => ({
	Dialog: { props: ["modelValue", "options"], template: `<div v-if="modelValue"><slot name="body-content" /><slot name="actions" /></div>` },
	Button: { template: "<button><slot /></button>" },
	FeatherIcon: { props: ["name"], template: "<i />" },
	call: vi.fn(async () => null),
	createResource: (options) => {
		const ask = async (params) => {
			const name = options.url.split(".").pop();
			const args = options.makeParams ? options.makeParams(params) : params;
			server.sent.push([name, args]);
			const given = server.answers[name];
			const answer = typeof given === "function" ? await given(args) : structuredClone(given ?? null);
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
		template: `<section v-if="modelValue"><h2>{{ title }}</h2><slot name="tools" /><div><slot /></div><aside><slot name="card-head" /><slot name="card" /></aside><footer><slot name="foot" /></footer></section>`,
	},
}));
vi.mock("@/composables/useAuthorization", () => ({ useAuthorization: () => ({ requireAuthorization: async () => ({ token: null }) }) }));

const said = (text, values) => (Array.isArray(values) ? text.replace(/\{(\d)\}/g, (_, i) => values[i]) : text);

let wrapper;
let ReturnInvoiceDialog;
beforeAll(async () => {
	globalThis.__ = window.__ = said;
	window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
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

/** A cut at 80.00 and a blow-dry at 50.00: `card` is what a gift card paid, `cash` the money, `due` what is still owed. `back`: what the server says of the card. */
async function open({ card = 130, cash = 0, due = 0, givenBack = 0, coupon = 0, back = { amount: 50, holds: 120 }, tells = true } = {}) {
	const off = (card + coupon) / 130;
	const line = (item_code, price) => ({
		item_code, item_name: item_code, sales_invoice_item: `row-${item_code}`, qty: -1, remaining_qty: 1, original_qty: 1, already_returned: 0, rate: price, rate_with_tax: price,
		invoice_discount_per_unit: price * off,
	});
	server.answers = {
		get_returnable_invoices: [],
		get_payment_methods: [{ mode_of_payment: "Cash", type: "Cash" }],
		check_invoice_return_validity: { valid: true },
		prepare_return_invoice: {
			return_against: "SINV-1", customer: "Marie", company: "Company",
			items: [line("Cut", 80), line("Blow-dry", 50)],
			_original_invoice: {
				grand_total: 130 - card - coupon, paid_amount: cash, outstanding_amount: due, payments: cash ? [{ mode_of_payment: "Cash", amount: cash }] : [],
				...(tells ? { paid_with_card: card ? { amount: card, given_back: givenBack } : null } : {}),
			},
		},
		[CARD]: back,
		submit_invoice: { name: "SINV-2", grand_total: 0 },
	};
	wrapper = mount(ReturnInvoiceDialog, {
		props: { modelValue: false, posProfile: "Till", posOpeningShift: "POS-1", currency: "CHF", preselectedInvoice: { name: "SINV-1" } },
		global: { mocks: { __: said } },
		attachTo: document.body,
	});
	await flushPromises();
	await wrapper.setProps({ modelValue: true });
	await flushPromises();
	wrapper.vm.toggleItemSelection(wrapper.vm.returnItems[1]);
	await flushPromises();
}
/** The words of a place, a space between two of its elements. */
const words = (node) => (node.nodeType === 3 ? [node.data.replace(/\s+/g, " ").trim()] : [...node.childNodes].flatMap(words)).filter(Boolean);
const shown = (what) => {
	const found = wrapper.find(`[data-test="${what}"]`);
	return found.exists() ? words(found.element).join(" ") : null;
};
const button = () => wrapper.find('[data-test="refund-create"]');
const asked = () => server.sent.filter(([name]) => name === CARD).map(([, args]) => args);

it("the card paid it whole: what goes back on it, what it then holds, and not a word of an account", async () => {
	await open();

	expect(asked()).toEqual([{ invoice_name: "SINV-1", items: JSON.stringify([{ sales_invoice_item: "row-Blow-dry", qty: 1 }]) }]);
	expect(shown("refund-caption")).toBe("Back on the gift card");
	expect(shown("refund-amount")).toBe("CHF 50.00");
	expect(shown("refund-card")).toBe("Back on the gift card It will then hold 120.00 50.00");
	expect(wrapper.text()).not.toContain(ACCOUNT);
	expect(shown("refund-money")).toBeNull();
	expect(button().text()).toBe("Put 50.00 back on the gift card");

	await button().trigger("click");
	await flushPromises();
	const [, sent] = server.sent.find(([name]) => name === "submit_invoice");
	expect(JSON.parse(sent.invoice).payments).toEqual([]);
});

it("the sum counts the card as what was paid: the ticket, what came back, what the customer keeps", async () => {
	await open();
	expect(shown("refund-sum")).toMatch(/^Ticket 130\.00 Given back now − 50\.00 The customer keeps 80\.00 /);
});

it("the card paid a part: its part goes back on it, the rest in money", async () => {
	await open({ card: 39, cash: 91, back: { amount: 15, holds: 26 } });

	expect(shown("refund-caption")).toBe("To give back to the customer");
	expect(shown("refund-amount")).toBe("CHF 35.00");
	expect(shown("refund-card")).toBe("Back on the gift card It will then hold 26.00 15.00");
	expect(shown("refund-discount")).toBeNull();
	expect(button().text()).toBe("Give back 35.00 in cash");
	expect(button().attributes("disabled")).toBeUndefined();
});

it("another discount beside the card is still said, without the part of the card", async () => {
	await open({ card: 39, coupon: 13, cash: 78, back: { amount: 15, holds: 26 } });
	expect(shown("refund-discount")).toBe("less 5.00 of the ticket's discount");
});

it("while the server has not said it, the cashier waits; it could not be read: she may ask again", async () => {
	let answer;
	await open({ back: () => new Promise((resolve) => (answer = resolve)) });
	expect(shown("refund-amount")).toBe("CHF …");
	expect(button().attributes("disabled")).toBeDefined();
	answer({ amount: 50, holds: 120 });
	await flushPromises();
	expect(button().attributes("disabled")).toBeUndefined();

	wrapper.unmount();
	await open({ back: () => Promise.reject(new Error("no answer")) });
	expect(shown("refund-card-failed")).toContain("What goes back on the gift card could not be read.");
	expect(button().attributes("disabled")).toBeDefined();
	server.answers[CARD] = { amount: 50, holds: 120 };
	await wrapper.find('[data-test="refund-card-failed"] button').trigger("click");
	await flushPromises();
	expect(shown("refund-amount")).toBe("CHF 50.00");
});

it("a ticket really put on account says it, with a card beside it or not", async () => {
	await open({ card: 0, due: 130 });
	expect(wrapper.text()).toContain(ACCOUNT);
	expect(shown("refund-card")).toBeNull();
	expect(asked()).toEqual([]);

	wrapper.unmount();
	await open({ card: 39, due: 91, back: { amount: 15, holds: 26 } });
	expect(wrapper.text()).toContain(ACCOUNT);
	expect(shown("refund-card")).toBe("Back on the gift card It will then hold 26.00 15.00");
});

it("a ticket a coupon made free, or a site that does not tell of the card yet: nothing in money, no account", async () => {
	for (const sale of [{ card: 0, coupon: 130 }, { tells: false }]) {
		await open(sale);
		expect(wrapper.text()).not.toContain(ACCOUNT);
		expect(shown("refund-money")).toBeNull();
		expect(button().text()).toBe("Take the articles back");
		expect(button().attributes("disabled")).toBeUndefined();
		wrapper.unmount();
	}
});
