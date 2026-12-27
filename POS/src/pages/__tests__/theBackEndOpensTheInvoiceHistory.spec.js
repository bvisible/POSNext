//// Neoffice — added file (no upstream equivalent). The back end of the till (« Manage the restaurant », no shift to open) opens the till's own
//// window « Invoice History », where a till manager corrects how a ticket was paid (asked on 27.12.2026: the same window everywhere, and nothing
//// in the desk). A return takes money out of a drawer: with no shift there is none, so the window offers no return there.
/**
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => {
	globalThis.__ = (text) => text;
	return { profile: {}, printed: [] };
});
const PROFILE = {
	pos_profile: "Bar",
	company: "Co",
	currency: "CHF",
	warehouse: "Store",
	restaurant: "Rest",
};

const nothing = vi.hoisted(() => ({ default: { template: "<div />" } }));
vi.mock("frappe-ui", () => ({
	call: async () => state.profile,
	FeatherIcon: { template: "<i />" },
}));
vi.mock("@/components/pos/FloorPlanEditor.vue", () => nothing);
vi.mock("@/components/restaurant/CardEditor.vue", () => nothing);
vi.mock("@/components/restaurant/MenuEditorDialog.vue", () => nothing);
vi.mock("@/components/restaurant/ProductOptionsEditor.vue", () => nothing);
vi.mock("@/components/restaurant/ReservationDialog.vue", () => nothing);
vi.mock("@/components/restaurant/TipsPanel.vue", () => nothing);
vi.mock("@/components/restaurant/ServiceFlowEditor.vue", () => nothing);
vi.mock("@/components/sale/ProductManagement.vue", () => nothing);
vi.mock("@/components/sale/PromotionManagement.vue", () => nothing);
vi.mock("@/components/settings/POSSettings.vue", () => nothing);
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({ settings: {}, loadSettings: async () => {} }),
}));
vi.mock("@/stores/restaurant", () => ({
	useRestaurantStore: () => ({
		restaurantName: "Rest",
		isEnabled: true,
		tipsEnabled: false,
		can: {},
		fetchFromNetwork: async () => {},
	}),
}));
vi.mock("@/composables/useTasks", () => ({
	useTasks: () => ({ offered: false, waited: 0, openTasks: () => {} }),
}));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }),
}));
vi.mock("@/utils/printInvoice", () => ({
	printInvoiceByName: async (name) => state.printed.push(name),
}));
vi.mock("@/components/sale/InvoiceHistoryDialog.vue", () => ({
	default: {
		name: "InvoiceHistoryDialog",
		props: ["modelValue", "posProfile", "currency", "allowReturn", "tills"],
		emits: ["update:modelValue", "update:posProfile", "view-invoice", "print-invoice"],
		template: "<div data-test='history' />",
	},
}));
vi.mock("@/components/invoices/InvoiceDetailDialog.vue", () => ({
	default: {
		name: "InvoiceDetailDialog",
		props: ["modelValue", "invoiceName", "posProfile", "currency"],
		template: "<div data-test='detail' />",
	},
}));

const { default: POSManage } = await import("../POSManage.vue");

let wrapper;
const open = async (tills) => {
	state.profile = { ...PROFILE, history_tills: tills };
	wrapper = mount(POSManage, { global: { mocks: { __: globalThis.__ } } });
	await flushPromises();
};
const history = () => wrapper.findComponent({ name: "InvoiceHistoryDialog" });
const detail = () => wrapper.findComponent({ name: "InvoiceDetailDialog" });
const BAR = { pos_profile: "Bar", currency: "CHF" };
const TERRACE = { pos_profile: "Terrace", currency: "EUR" };

beforeEach(() => {
	state.printed = [];
});
afterEach(() => wrapper?.unmount());

describe("the back end of the till", () => {
	it("opens the till's own invoice history from its rail, with no return", async () => {
		await open([BAR]);
		expect(history().exists()).toBe(false);

		await wrapper.find('[data-test="rail-invoice-history"]').trigger("click");

		expect(history().props()).toMatchObject({
			modelValue: true,
			posProfile: "Bar",
			currency: "CHF",
			allowReturn: false,
		});
	});

	it("offers it to a till manager only", async () => {
		await open([]);
		expect(wrapper.find('[data-test="rail-invoice-history"]').exists()).toBe(false);
		expect(wrapper.find('[data-test="manage-invoice-history"]').exists()).toBe(false);
		expect(history().exists()).toBe(false);
	});

	it("opens it from its head where the rail is not drawn (a tablet, a phone)", async () => {
		await open([BAR]);
		const button = wrapper.find('[data-test="manage-invoice-history"]');
		expect(button.classes()).toContain("lg:hidden");
		// Beside the name of the restaurant the two buttons are wider than a phone: they go under it
		expect(button.element.closest("header").classList.contains("flex-wrap")).toBe(true);
		await button.trigger("click");
		expect(history().props("modelValue")).toBe(true);
	});

	it("shows the history of another till when it is chosen, in that till's currency", async () => {
		await open([BAR, TERRACE]);
		await wrapper.find('[data-test="rail-invoice-history"]').trigger("click");
		expect(history().props("tills")).toEqual(["Bar", "Terrace"]);

		history().vm.$emit("update:posProfile", "Terrace");
		await flushPromises();

		expect(history().props()).toMatchObject({ posProfile: "Terrace", currency: "EUR" });
	});

	it("shows a ticket and prints it, from the list or from its detail", async () => {
		await open([BAR]);
		await wrapper.find('[data-test="rail-invoice-history"]').trigger("click");

		history().vm.$emit("view-invoice", { name: "FA-1" });
		await flushPromises();
		expect(detail().props()).toMatchObject({
			modelValue: true,
			invoiceName: "FA-1",
			posProfile: "Bar",
		});

		history().vm.$emit("print-invoice", { name: "FA-2" });
		detail().vm.$emit("print-invoice", { name: "FA-1" });
		await flushPromises();
		expect(state.printed).toEqual(["FA-2", "FA-1"]);
	});
});
