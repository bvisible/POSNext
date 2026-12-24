//// Neoffice — the opening of the till without a network says that it waits for it, and goes on by itself when it is back (asked on 24.12.2026). It said « No POS Profiles available. Please contact
//// your administrator. », and stayed there once the network was back.
// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";

const server = vi.hoisted(() => ({ away: false, profiles: [], shift: null, asked: 0 }));
const network = vi.hoisted(() => ({ isOffline: false, listeners: new Set() }));
vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (_, i) => args[i]) : s);
});
vi.mock("@/utils/offline/offlineState", () => ({
	offlineState: {
		get isOffline() {
			return network.isOffline;
		},
		subscribe: (listener) => (network.listeners.add(listener), () => network.listeners.delete(listener)),
	},
}));
vi.mock("frappe-ui", async () => {
	const { reactive } = await import("vue");
	return {
		Button: { template: "<button><slot /></button>" },
		Dialog: { template: "<div><slot name='body-header' /><slot name='body-content' /><slot name='actions' /></div>" },
		Input: { template: "<input />" },
		createResource: (options) => {
			const resource = reactive({
				data: null,
				loading: false,
				error: null,
				fetch: async () => {
					if (options.url === "pos_next.api.pos_profile.get_pos_profiles") {
						server.asked++;
						if (server.away) {
							resource.error = new TypeError("Failed to fetch");
							throw resource.error;
						}
						resource.data = server.profiles;
					}
					if (options.url === "pos_next.api.shifts.get_opening_dialog_data") resource.data = { payments_method: [] };
					return resource.data;
				},
				submit: async () => null,
				reset: () => Object.assign(resource, { data: null, error: null }),
			});
			return resource;
		},
	};
});
vi.mock("@/composables/useShift", () => ({
	useShift: () => ({
		createOpeningShift: { loading: false, error: null, reset: () => {}, submit: async () => {} },
		getOpeningDialogData: {},
		checkOpeningShift: { fetch: async () => server.shift },
	}),
}));
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn(async () => null) }));
vi.mock("@/composables/useFormatters", () => ({ useFormatters: () => ({ formatDateTime: (value) => value }) }));
vi.mock("@/components/ShiftClosingDialog.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/components/common/TranslatedHTML.vue", () => ({ default: { template: "<div />" } }));

const { default: ShiftOpeningDialog } = await import("../ShiftOpeningDialog.vue");
const TILLS = [
	{ name: "Bar", company: "Acme SA", currency: "CHF" },
	{ name: "Terrace", company: "Acme SA", currency: "CHF" },
];
const page = { template: "<div />" };

let wrapper;
const say = async (isOffline) => {
	network.isOffline = isOffline;
	server.away = isOffline;
	for (const listener of network.listeners) listener({ isOffline });
	await flushPromises();
};
async function open() {
	const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/", name: "POSSale", component: page }] });
	await router.push("/");
	await router.isReady();
	wrapper = mount(ShiftOpeningDialog, { props: { modelValue: true }, global: { plugins: [router], mocks: { __: globalThis.__ } } });
	await flushPromises();
}
beforeEach(() => {
	Object.assign(server, { away: false, profiles: TILLS, shift: null, asked: 0 });
	network.isOffline = false;
	network.listeners.clear();
});
afterEach(() => wrapper?.unmount());

describe("the opening of the till without a network", () => {
	it("says that it waits for the network, and neither blames the settings nor shows an error of the browser", async () => {
		await say(true);
		await open();
		expect(wrapper.find("[data-test=opening-offline]").text()).toContain("No connection");
		expect(wrapper.text()).toContain("Opening the till needs the network. It goes on by itself when the network is back.");
		expect(wrapper.text()).not.toContain("Please contact your administrator");
		expect(wrapper.text()).not.toContain("Failed to fetch");
	});

	it("goes on by itself when the network is back", async () => {
		await say(true);
		await open();
		await say(false);
		expect(wrapper.find("[data-test=opening-offline]").exists()).toBe(false);
		expect(wrapper.text()).toContain("Terrace");
	});

	it("does not start again what the cashier had begun: only what the network had kept from opening", async () => {
		await open();
		expect(server.asked).toBe(1);
		await say(true);
		expect(wrapper.text()).toContain("Terrace");
		await say(false);
		expect(server.asked).toBe(1);
	});

	it("still says that there is no till when the server answers so", async () => {
		server.profiles = [];
		await open();
		expect(wrapper.text()).toContain("No POS Profiles available. Please contact your administrator.");
		expect(wrapper.find("[data-test=opening-offline]").exists()).toBe(false);
	});
});
