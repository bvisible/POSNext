//// Neoffice — added file (no upstream equivalent). The opening balances of a shift ask an amount for the cash Modes of Payment only
//// (asked on 21.12.2026: « on rentre le montant pour l'espèce, proposé et modifiable, et dessous on nomme Twint et les autres, sans
//// valeur, puisqu'ils sont à zéro »). A card, TWINT or a terminal has no float: it is named under the cash and opens at zero. Two cash
//// Modes (one in euros, one in francs) are two amounts to fill. A till with no cash mode keeps a field for each of its modes.
// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";

// What the server answers: the dialog data of the till, and the amount the last closing proposes
const server = vi.hoisted(() => ({ profiles: [], methods: [], suggested: null, opened: [] }));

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
					resource.data = { payments_method: server.methods };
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

describe("the opening balances ask the cash only and name the other modes", () => {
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
			global: { plugins: [router], mocks: { __: globalThis.__ } },
		});
		await flushPromises();
		return wrapper.vm.$.setupState;
	}

	beforeEach(() => {
		server.profiles = [TILL];
		server.methods = [];
		server.suggested = null;
		server.opened = [];
	});
	afterEach(() => {
		wrapper?.unmount();
		wrapper = null;
	});

	it("has one field, for the cash, and names the card and TWINT under it", async () => {
		server.methods = [
			method("Carte de crédit"),
			method("Espèces", { is_cash: 1 }),
			method("Twint"),
		];
		server.suggested = { suggested_amount: 200, cash_mode_of_payment: "Espèces" };
		await open();

		const fields = wrapper.findAll("input[type=number]");
		expect(fields).toHaveLength(1);
		// the cash amount is proposed from the last closing, and says so
		expect(fields[0].element.value).toBe("200");
		expect(wrapper.find("[data-test=opening-suggested]").exists()).toBe(true);
		// the other modes are named, without a value
		const other = wrapper.find("[data-test=opening-other]");
		expect(other.text()).toContain("Carte de crédit");
		expect(other.text()).toContain("Twint");
		expect(other.find("input").exists()).toBe(false);
	});

	// In a tab of Chrome on a phone the keyboard leaves 409 px: « Open the shift » stood under it (seen on 28.12.2026). What asks for nothing makes way
	it("leaves its height to the button when a phone's keyboard is up", async () => {
		server.methods = [method("Carte de crédit"), method("Espèces", { is_cash: 1 })];
		await open();
		expect(wrapper.find("[data-test=opening-other]").classes()).toContain("[@media(max-height:480px)]:hidden");
		// 277 px on a tablet laid down, in a tab: the till's name makes way too
		expect(wrapper.find("[data-test=opening-till]").classes()).toContain("[@media(max-height:300px)]:hidden");
		expect(wrapper.find("[data-test=opening-cash]").classes().join(" ")).not.toContain("hidden");
	});

	it("opens every mode, the named ones at zero and the cash at the amount typed", async () => {
		server.methods = [method("Carte de crédit"), method("Espèces", { is_cash: 1 })];
		const state = await open();

		await wrapper.find("input[type=number]").setValue("150");
		await state.openShift();

		expect(server.opened).toHaveLength(1);
		expect(server.opened[0].balance_details).toEqual([
			{ mode_of_payment: "Carte de crédit", opening_amount: 0 },
			{ mode_of_payment: "Espèces", opening_amount: 150 },
		]);
	});

	it("asks one amount for each cash mode when a till has two, in francs and in euros", async () => {
		server.methods = [
			method("Espèces CHF", { is_cash: 1 }),
			method("Espèces EUR", { is_cash: 1, currency: "EUR" }),
			method("Twint"),
		];
		await open();

		expect(wrapper.findAll("input[type=number]")).toHaveLength(2);
		expect(wrapper.find("[data-test=opening-other]").text()).toContain("Twint");
		expect(wrapper.findAll("[data-test=opening-cash]").map((box) => box.text())).toEqual([
			expect.stringContaining("Espèces CHF"),
			expect.stringContaining("Espèces EUR"),
		]);
	});

	it("keeps a field for each mode when the till has no cash mode", async () => {
		server.methods = [method("Carte de crédit"), method("Twint")];
		await open();

		expect(wrapper.findAll("input[type=number]")).toHaveLength(2);
		expect(wrapper.find("[data-test=opening-other]").exists()).toBe(false);
	});

	it("treats the mode the last closing proposed an amount for as cash", async () => {
		// the profile's own cash mode may not be typed Cash: the proposal still points at it
		server.methods = [method("Carte de crédit"), method("Caisse du bar")];
		server.suggested = { suggested_amount: 80, cash_mode_of_payment: "Caisse du bar" };
		await open();

		const fields = wrapper.findAll("input[type=number]");
		expect(fields).toHaveLength(1);
		expect(fields[0].element.value).toBe("80");
		expect(wrapper.find("[data-test=opening-other]").text()).toContain("Carte de crédit");
	});

	it("puts the question and the eyebrow in the head", async () => {
		server.methods = [method("Espèces", { is_cash: 1 })];
		await open();

		const head = wrapper.find("[data-test=opening-head]");
		expect(head.text()).toContain("Opening · Till");
		expect(head.text()).toContain("How much is in the cash drawer?");
	});
});
