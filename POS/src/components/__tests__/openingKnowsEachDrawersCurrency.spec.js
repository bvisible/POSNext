//// Neoffice — added file (no upstream equivalent). A till that takes euros opens with two drawers, each in its currency, at a rate said
//// before the session starts (asked on 21.12.2026, design validated on 22.12.2026). A till manager changes a fixed rate there; a cashier
//// only reads it; a rate that cannot be read never keeps a shift from opening.
// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";

const server = vi.hoisted(() => ({
	methods: [],
	suggested: null,
	opened: [],
	rates: [],
	day: 0.93,
	refusal: null,
	calls: [],
}));

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (_, i) => args[i]) : s);
});

const TILL = { name: "Caisse bar", company: "Acme SA", currency: "CHF" };

vi.mock("frappe-ui", () => ({
	Button: {
		props: ["disabled", "type"],
		template: "<button :type=\"type || 'button'\" :disabled='disabled'><slot /></button>",
	},
	Dialog: {
		template:
			"<div><slot name='body-header' /><slot name='body-content' /><slot name='actions' /></div>",
	},
	createResource: (options) => {
		const resource = {
			data: null,
			loading: false,
			error: null,
			fetch: vi.fn(async () => {
				if (options.url === "pos_next.api.pos_profile.get_pos_profiles") resource.data = [TILL];
				if (options.url === "pos_next.api.shifts.get_opening_dialog_data") {
					resource.data = { payments_method: server.methods };
				}
				return resource.data;
			}),
			submit: vi.fn(async () => server.suggested),
			reset: vi.fn(),
		};
		return resource;
	},
}));
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method, args) => {
		const name = method.split(".").pop();
		server.calls.push([name, args]);
		if (name === "get_opening_rates") {
			if (server.rates instanceof Error) throw server.rates;
			return server.rates;
		}
		if (name === "get_till_currency_day_rate") return server.day;
		if (server.refusal) throw server.refusal;
		server.rates = server.rates.map((rate) => ({ ...rate, rate: args.rate }));
		return {};
	}),
}));
vi.mock("@/composables/useShift", () => ({
	useShift: () => ({
		createOpeningShift: {
			loading: false,
			error: null,
			reset: vi.fn(),
			submit: vi.fn(async (args) => server.opened.push(args)),
		},
		getOpeningDialogData: {},
		checkOpeningShift: { fetch: vi.fn(async () => null) },
	}),
}));
vi.mock("@/composables/useFormatters", () => ({
	useFormatters: () => ({
		formatDateTime: (value) => value,
		formatDate: (value) => value.slice(0, 10),
		formatTime: (value) => value.slice(11, 16),
	}),
}));
vi.mock("@/components/ShiftClosingDialog.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/components/common/TranslatedHTML.vue", () => ({ default: { template: "<div />" } }));

const { default: ShiftOpeningDialog } = await import("../ShiftOpeningDialog.vue");

const method = (mode_of_payment, extra = {}) => ({
	name: `${TILL.name}-${mode_of_payment}`,
	parent: TILL.name,
	mode_of_payment,
	currency: "CHF",
	currency_symbol: "",
	is_cash: 1,
	...extra,
});
const FRANCS = method("Espèces");
const EUROS = method("Espèces en euros", { currency: "EUR", currency_symbol: "€" });
const RATE = {
	mode_of_payment: "Espèces en euros",
	currency: "EUR",
	symbol: "€",
	company_currency: "CHF",
	rate_source: "Fixed",
	rate: 0.93,
	since: "2026-12-20 09:15:00",
	read: true,
	may_change: true,
};

describe("a till with a drawer in francs and one in euros", () => {
	let wrapper;

	async function open() {
		const router = createRouter({
			history: createMemoryHistory(),
			routes: [{ path: "/", name: "POSSale", component: { template: "<div />" } }],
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
	const at = (name) => wrapper.find(`[data-test=${name}]`);
	const asked = (name) => server.calls.filter(([called]) => called === name);

	beforeEach(() => {
		Object.assign(server, {
			methods: [FRANCS, EUROS, method("Twint", { is_cash: 0 })],
			suggested: null,
			opened: [],
			rates: [{ ...RATE }],
			day: 0.93,
			refusal: null,
			calls: [],
		});
	});
	afterEach(() => {
		wrapper?.unmount();
		wrapper = null;
	});

	it("asks both amounts, each with its currency, and says the rate of the session", async () => {
		await open();

		expect(at("opening-head").text()).toContain("How much is in the cash drawers?");
		const drawers = wrapper.findAll("[data-test=opening-cash]").map((box) => box.text());
		expect(drawers[0]).toContain("CHF");
		expect(drawers[1]).toContain("€");
		expect(at("opening-rate").text().replace(/\s+/g, " ")).toContain("1 € = 0.93 CHF for this session");
	});

	it("proposes in each drawer what the last closing left in it, in its currency", async () => {
		server.suggested = {
			suggested_amount: 180,
			cash_mode_of_payment: "Espèces",
			by_mode: { Espèces: 180, "Espèces en euros": 45 },
		};
		await open();

		expect(wrapper.findAll("input[type=number]").map((field) => field.element.value)).toEqual([
			"180",
			"45",
		]);
		expect(wrapper.findAll("[data-test=opening-suggested]")).toHaveLength(2);
	});

	it("opens with the euros counted, and sends no rate: the server writes it", async () => {
		const state = await open();
		const fields = wrapper.findAll("input[type=number]");
		await fields[0].setValue("200");
		await fields[1].setValue("50");
		await state.openShift();

		expect(server.opened[0].balance_details).toEqual([
			{ mode_of_payment: "Espèces", opening_amount: 200 },
			{ mode_of_payment: "Espèces en euros", opening_amount: 50 },
			{ mode_of_payment: "Twint", opening_amount: 0 },
		]);
		expect(JSON.stringify(server.opened[0])).not.toContain("rate");
	});

	it("lets a till manager change the fixed rate, with Enter, without opening the shift", async () => {
		await open();
		await at("opening-rate-change").trigger("click");
		await flushPromises();
		expect(at("opening-rate-field").element.value).toBe("0.93");

		await at("opening-rate-field").setValue("0,95");
		expect(at("opening-rate-far").exists()).toBe(false);
		await at("opening-rate-field").trigger("keydown", { key: "Enter" });
		await flushPromises();

		expect(asked("set_till_currency_rate")).toEqual([
			[
				"set_till_currency_rate",
				{ pos_profile: "Caisse bar", currency: "EUR", rate_source: "Fixed", rate: 0.95 },
			],
		]);
		expect(at("opening-rate-said").text()).toContain("0.95");
		expect(server.opened).toHaveLength(0);
	});

	it("says a rate far from the day's, and refuses one that is no number", async () => {
		await open();
		await at("opening-rate-change").trigger("click");
		await flushPromises();
		await at("opening-rate-field").setValue("93");
		expect(at("opening-rate-far").text()).toContain("0.93");
		expect(at("opening-rate-save").attributes("disabled")).toBeUndefined();

		await at("opening-rate-field").setValue("abc");
		expect(at("opening-rate-save").attributes("disabled")).toBeDefined();
		await at("opening-rate-field").trigger("keydown", { key: "Enter" });
		expect(asked("set_till_currency_rate")).toHaveLength(0);
	});

	it("keeps the field open and says why when the server refuses the rate", async () => {
		server.refusal = Object.assign(new Error("no"), { messages: ["The rate must be above zero"] });
		await open();
		await at("opening-rate-change").trigger("click");
		await flushPromises();
		await at("opening-rate-save").trigger("submit");
		await flushPromises();

		expect(at("opening-rate-error").text()).toContain("The rate must be above zero");
		expect(at("opening-rate-field").exists()).toBe(true);
	});

	it("only shows the rate to a cashier", async () => {
		server.rates = [{ ...RATE, may_change: false }];
		await open();
		expect(at("opening-rate-said").exists()).toBe(true);
		expect(at("opening-rate-change").exists()).toBe(false);
	});

	it("says since when a rate of the day that could not be read is known", async () => {
		server.rates = [{ ...RATE, rate_source: "Rate of the day", read: false, may_change: false }];
		await open();
		expect(at("opening-rate-late").text()).toContain("2026-12-20 at 09:15");
	});

	it("opens all the same when the rate cannot be asked", async () => {
		server.rates = new Error("offline");
		const state = await open();
		expect(at("opening-rate").exists()).toBe(false);
		await state.openShift();
		expect(server.opened).toHaveLength(1);
	});

	it("asks no rate for a till with its own currency only, even with two cash drawers", async () => {
		server.methods = [FRANCS, method("Espèces bar")];
		await open();
		expect(asked("get_opening_rates")).toHaveLength(0);
		expect(at("opening-rate").exists()).toBe(false);
	});
});
