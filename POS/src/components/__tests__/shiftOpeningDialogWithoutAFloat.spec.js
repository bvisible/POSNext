//// Neoffice — added file (no upstream equivalent). A person the till lists as having no cash float (asked on 24.12.2026: the takings of
//// a waiter's phone go to the till) is asked for no amount: every Mode of Payment is named as opening at 0.00 and the shift opens with
//// zeros. The server holds the rule (pos_next/cash_float.py); the window follows what it says of the till.
// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";

// What the server answers: the dialog data of the till, and the amount the last closing proposes
const server = vi.hoisted(() => ({ profiles: [], tills: [], methods: [], suggested: null, opened: [] }));

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (_, i) => args[i]) : s);
});

vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	Dialog: {
		template:
			"<div><slot name='body-header' /><slot name='body-content' /><slot name='actions' /></div>",
	},
	// the field of upstream's frappe-ui, so that the original dialog also draws its fields in this spec
	Input: {
		props: ["modelValue"],
		emits: ["update:modelValue"],
		template:
			"<input type='number' :value='modelValue' @input='$emit(\"update:modelValue\", $event.target.value)' />",
	},
	createResource: (options) => {
		const resource = {
			options,
			data: null,
			loading: false,
			error: null,
			fetch: vi.fn(async () => {
				if (options.url === "pos_next.api.pos_profile.get_pos_profiles") {
					resource.data = server.profiles;
				}
				if (options.url === "pos_next.api.shifts.get_opening_dialog_data") {
					resource.data = { pos_profiles_data: server.tills, payments_method: server.methods };
				}
				return resource.data;
			}),
			submit: vi.fn(async () => {
				if (options.url === "pos_next.api.shifts.get_suggested_opening_balance") {
					return server.suggested;
				}
				return null;
			}),
			reset: vi.fn(),
		};
		return resource;
	},
}));
vi.mock("@/composables/useShift", () => ({
	useShift: () => ({
		createOpeningShift: {
			loading: false,
			error: null,
			reset: vi.fn(),
			submit: vi.fn(async (args) => {
				server.opened.push(args);
			}),
		},
		getOpeningDialogData: {},
		checkOpeningShift: { fetch: vi.fn(async () => null) },
	}),
}));
vi.mock("@/composables/useFormatters", () => ({
	useFormatters: () => ({ formatDateTime: (value) => value }),
}));
vi.mock("@/components/ShiftClosingDialog.vue", () => ({
	default: { template: "<div />" },
}));
vi.mock("@/components/common/TranslatedHTML.vue", () => ({
	default: { template: "<div />" },
}));

const { default: ShiftOpeningDialog } = await import("../ShiftOpeningDialog.vue");

const TILL = { name: "Caisse bar", company: "Acme SA", currency: "CHF" };
const method = (mode_of_payment, extra = {}) => ({
	name: `${TILL.name}-${mode_of_payment}`,
	parent: TILL.name,
	mode_of_payment,
	currency: "CHF",
	is_cash: 0,
	...extra,
});
const page = { template: "<div />" };

describe("a person without a cash float is asked for no amount", () => {
	let wrapper;

	async function open() {
		const router = createRouter({
			history: createMemoryHistory(),
			routes: [{ path: "/", name: "POSSale", component: page }],
		});
		await router.push("/");
		await router.isReady();
		wrapper = mount(ShiftOpeningDialog, {
			props: { modelValue: true },
			attachTo: document.body,
			global: { plugins: [router], mocks: { __: globalThis.__ } },
		});
		await flushPromises();
		return wrapper.vm.$.setupState;
	}

	beforeEach(() => {
		server.profiles = [TILL];
		server.tills = [{ name: TILL.name, no_cash_float: 1 }];
		server.methods = [method("Espèces", { is_cash: 1 }), method("Twint")];
		server.suggested = null;
		server.opened = [];
	});
	afterEach(() => {
		wrapper?.unmount();
		wrapper = null;
	});

	it("draws no amount field and names every mode as opening at zero", async () => {
		await open();

		expect(wrapper.findAll("input[type=number]")).toHaveLength(0);
		const named = wrapper.find("[data-test=opening-other]").text();
		expect(named).toContain("Espèces");
		expect(named).toContain("Twint");
		expect(named).toContain("They open at 0.00: nothing to enter.");
		// the heading says why nothing is asked: « Also at this till » would refer to a field that is not there
		expect(named).toContain("No cash float");
		expect(named).not.toContain("Also at this till");
	});

	it("does not ask how much is in the drawer", async () => {
		await open();

		const head = wrapper.find("[data-test=opening-head]").text();
		expect(head).not.toContain("How much is in the cash drawer?");
		expect(head).toContain("Open POS Shift");
	});

	it("opens with zeros, even after an amount was typed for another till", async () => {
		const state = await open();
		state.openingBalances["Espèces"] = 500;
		await state.openShift();

		expect(server.opened[0].balance_details).toEqual([
			{ mode_of_payment: "Espèces", opening_amount: 0 },
			{ mode_of_payment: "Twint", opening_amount: 0 },
		]);
	});

	it("keeps the Enter key: the button that opens the shift has the focus", async () => {
		await open();

		expect(document.activeElement?.tagName).toBe("BUTTON");
		expect(document.activeElement.textContent).toContain("Open Shift");
	});

	it("still asks the amount of a person who holds a float at that till", async () => {
		server.tills = [{ name: TILL.name, no_cash_float: 0 }];
		await open();

		expect(wrapper.findAll("input[type=number]")).toHaveLength(1);
	});
});
