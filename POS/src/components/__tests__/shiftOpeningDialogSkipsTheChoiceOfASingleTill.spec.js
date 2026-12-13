//// Neoffice — added file (no upstream equivalent). A cashier who may use one till only has no till to choose: the shift
//// opening dialog goes straight to the opening balances of that till (asked on 13.12.2026: after a closing, « s'il n'y a
//// qu'une caisse, il ne faut pas devoir choisir »). With several tills the choice stays, and a shift already open is
//// still offered to resume or to close.
// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";

const made = vi.hoisted(() => []);
// What the server answers: the tills the user may use, and the shift they already hold open (none)
const server = vi.hoisted(() => ({ profiles: [], existing: null }));

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (_, i) => args[i]) : s);
});

vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	Dialog: {
		template: "<div><slot name='body-content' /><slot name='actions' /></div>",
	},
	Input: { template: "<input />" },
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
				return resource.data;
			}),
			submit: vi.fn(async () => null),
			reset: vi.fn(),
		};
		made.push(resource);
		return resource;
	},
}));
vi.mock("@/composables/useShift", () => ({
	useShift: () => ({
		createOpeningShift: {
			loading: false,
			error: null,
			reset: vi.fn(),
			submit: vi.fn(),
		},
		getOpeningDialogData: {},
		checkOpeningShift: { fetch: vi.fn(async () => server.existing) },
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

const TILL = { name: "Caisse restaurant", company: "Acme SA", currency: "CHF" };
const OTHER_TILL = { name: "Caisse bar", company: "Acme SA", currency: "CHF" };
const page = { template: "<div />" };

describe("the shift opening dialog with one till, or several", () => {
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
		made.length = 0;
		server.profiles = [];
		server.existing = null;
	});
	afterEach(() => {
		wrapper?.unmount();
		wrapper = null;
	});

	it("goes straight to the opening balances when the user has one till only", async () => {
		server.profiles = [TILL];
		const state = await open();

		expect(state.selectedProfile?.name).toBe(TILL.name);
		expect(state.step).toBe(2);
		// The balances of that till were asked for, and the suggestion of the last closing too
		const urls = made
			.filter(
				(resource) => resource.fetch.mock.calls.length || resource.submit.mock.calls.length
			)
			.map((resource) => resource.options.url);
		expect(urls).toContain("pos_next.api.shifts.get_opening_dialog_data");
		expect(urls).toContain("pos_next.api.shifts.get_suggested_opening_balance");
		// There is no choice of till to go back to: neither the Back button nor « Change Profile »
		expect(wrapper.text()).not.toContain("Back");
		expect(wrapper.text()).not.toContain("Change Profile");
	});

	it("still offers to change the till once the user picked one of several", async () => {
		server.profiles = [TILL, OTHER_TILL];
		const state = await open();
		state.selectedProfile = TILL;
		state.step = 2;
		await flushPromises();

		expect(wrapper.text()).toContain("Change Profile");
	});

	it("asks which till when the user may use several", async () => {
		server.profiles = [TILL, OTHER_TILL];
		const state = await open();

		expect(state.step).toBe(1);
		expect(state.selectedProfile).toBeNull();
	});

	it("offers the shift already open instead of skipping to the balances", async () => {
		server.profiles = [TILL];
		server.existing = {
			pos_opening_shift: { name: "POSA-OS-26-0000001" },
			pos_profile: { name: TILL.name },
		};
		const state = await open();

		expect(state.step).toBe(3);
		expect(state.existingShift?.pos_opening_shift?.name).toBe("POSA-OS-26-0000001");
	});

	it("says so when the user may use no till", async () => {
		const state = await open();

		expect(state.step).toBe(1);
		expect(wrapper.text()).toContain("No POS Profiles available");
	});
});
