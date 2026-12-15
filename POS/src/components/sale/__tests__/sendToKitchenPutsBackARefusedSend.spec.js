/**
 * //// Neoffice — added file (no upstream equivalent), 15.12.2026. The kitchen dialog marks a line "Pending" before the
 * //// order is sent. A send the server refused (the session was closed from another screen) left the line marked:
 * //// the till read « waiting » and offered nothing to send, while the bar had received nothing.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s);
});
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({ valid: true })),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
	Button: { template: "<button><slot /></button>" },
	Dialog: {
		template: "<div><slot name='body-content' /><slot name='actions' /></div>",
	},
}));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({
		showSuccess: vi.fn(),
		showError: vi.fn(),
		showWarning: vi.fn(),
		showInfo: vi.fn(),
	}),
}));
vi.mock("@/utils/offline", () => ({
	isOffline: () => false,
	getCachedItem: vi.fn(),
}));
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }),
}));
vi.mock("@/stores/restaurant", () => ({
	useRestaurantStore: () => ({
		stationLabel: (station) => station,
		getStationForItem: () => ({ station: "Bar", station_name: "Bar" }),
	}),
}));

const { usePOSCartStore } = await import("@/stores/posCart");
const { default: SendToKitchenDialog } = await import("../SendToKitchenDialog.vue");

const line = (item_code, kds_status) => ({
	item_code,
	item_name: item_code,
	rate: 4,
	uom: "Unit",
	stock_uom: "Unit",
	conversion_factor: 1,
	item_uoms: [],
	kds_status,
	preparation_station: "Bar",
});

describe("the lines of a send the server refused", () => {
	let cart;
	let dialog;
	beforeEach(() => {
		setActivePinia(createPinia());
		cart = usePOSCartStore();
		cart.addItem(line("wine", "Ready"), 1);
		cart.addItem(line("coffee", ""), 1);
		cart.addItem(line("cake", "Waiting"), 1);
		dialog = mount(SendToKitchenDialog, {
			global: { mocks: { __: globalThis.__ } },
		});
	});

	const marks = () => cart.invoiceItems.map((row) => row.kds_status || "");

	it("can be put back as they were before the send", () => {
		dialog.vm.open();
		dialog.vm.selectAll();
		dialog.vm.sendSelected();
		expect(marks()).toEqual(["Ready", "Pending", "Pending"]);

		const [putBack] = dialog.emitted("items-sent")[0];
		putBack();

		expect(marks()).toEqual(["Ready", "", "Waiting"]);
	});

	it("leaves alone what the kitchen moved on meanwhile", () => {
		dialog.vm.open();
		dialog.vm.selectAll();
		dialog.vm.sendSelected();
		cart.invoiceItems[1].kds_status = "Preparing";

		const [putBack] = dialog.emitted("items-sent")[0];
		putBack();

		expect(marks()).toEqual(["Ready", "Preparing", "Waiting"]);
	});
});
