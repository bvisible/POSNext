//// Neoffice — added file (no upstream equivalent). « Close & Open New » closes a session as « Close Shift » does, and by the same rule: what was paid from the drawer without the network can no longer be
//// booked once the session is closed (25.12.2026). It opened the closing without looking: 20.00 out of the drawer were in none of its figures.
// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (_, i) => args[i]) : s);
});
// What waits on the device: the queues as they are, and what the store of the till last counted of them
const device = vi.hoisted(() => ({ expenses: 0, movements: {}, sales: 0 }));
const store = vi.hoisted(() => ({}));
const said = vi.hoisted(() => ({ error: null }));

vi.mock("frappe-ui", async () => {
	const { reactive } = await import("vue");
	return {
		Button: { template: "<button><slot /></button>" },
		Dialog: {
			props: ["modelValue"],
			template:
				"<div v-if='modelValue' data-test='opening'><slot name='body-header' /><slot name='body-content' /><slot name='actions' /></div>",
		},
		Input: { template: "<input />" },
		createResource: () =>
			reactive({
				data: null,
				loading: false,
				error: null,
				fetch: async () => [],
				submit: async () => null,
				reset: () => {},
			}),
	};
});
vi.mock("@/composables/useShift", () => ({
	useShift: () => ({
		createOpeningShift: {
			loading: false,
			error: null,
			reset: () => {},
			submit: async () => {},
		},
		getOpeningDialogData: {},
		// The session of the day before, still open: the till has none of its own on screen
		checkOpeningShift: {
			fetch: async () => ({
				pos_opening_shift: { name: "SHIFT-OF-YESTERDAY" },
				pos_profile: { name: "Bar" },
			}),
		},
	}),
}));
vi.mock("@/stores/posSync", () => ({ usePOSSyncStore: () => store }));
vi.mock("@/utils/offline/cashMovements", () => ({
	canCloseShiftWithPendingCashMovements: (count) => !(count > 0),
	countCashMovementsKeepingTheShiftOpen: async (session) => device.movements[session] || 0,
}));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: (words) => (said.error = words) }),
}));
vi.mock("@/utils/offline/offlineState", () => ({
	offlineState: { isOffline: false, subscribe: () => () => {} },
}));
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn(async () => null) }));
vi.mock("@/composables/useFormatters", () => ({
	useFormatters: () => ({ formatDateTime: (value) => value }),
}));
vi.mock("@/components/ShiftClosingDialog.vue", () => ({
	default: {
		props: ["modelValue", "openingShift"],
		emits: ["update:modelValue"],
		template:
			"<div v-if='modelValue' data-test='closing' @keyup.esc=\"$emit('update:modelValue', false)\">{{ openingShift }}</div>",
	},
}));
vi.mock("@/components/common/TranslatedHTML.vue", () => ({ default: { template: "<div />" } }));

const { default: ShiftOpeningDialog } = await import("../ShiftOpeningDialog.vue");

let wrapper;
const button = () => wrapper.findAll("button").find((b) => b.text() === "Close & Open New");
const closing = () => wrapper.find("[data-test=closing]");
beforeEach(async () => {
	Object.assign(device, { expenses: 0, movements: {}, sales: 0 });
	said.error = null;
	// Right after a sign-in the store has counted nothing yet
	Object.assign(store, {
		isOffline: false,
		pendingExpensesCount: 0,
		hasPendingInvoices: false,
		updatePendingCount: vi.fn(async () =>
			Object.assign(store, {
				pendingExpensesCount: device.expenses,
				hasPendingInvoices: device.sales > 0,
			})
		),
		syncAllPending: vi.fn(async () => ({ success: 1 })),
	});
	const router = createRouter({
		history: createMemoryHistory(),
		routes: [{ path: "/", name: "POSSale", component: { template: "<div />" } }],
	});
	await router.push("/");
	wrapper = mount(ShiftOpeningDialog, {
		props: { modelValue: true },
		global: { plugins: [router], mocks: { __: globalThis.__ } },
	});
	await flushPromises();
});
afterEach(() => {
	vi.useRealTimers();
	wrapper.unmount();
});

describe("« Close & Open New »", () => {
	it("does not close while an expense waits on the device, and says why", async () => {
		device.expenses = 1;
		await button().trigger("click");
		await flushPromises();

		expect(closing().exists()).toBe(false);
		expect(said.error).toContain(
			"Sync or delete pending offline expenses before closing this shift."
		);
	});

	it("does not close while a cash movement of the session it closes waits, and says why", async () => {
		device.movements = { "SHIFT-OF-YESTERDAY": 1 };
		await button().trigger("click");
		await flushPromises();

		expect(closing().exists()).toBe(false);
		expect(said.error).toContain(
			"Sync or delete the cash movements waiting to be sent before closing this shift"
		);
	});

	it("closes the session it found once nothing waits: a movement of another session does not hold it", async () => {
		device.movements = { "SHIFT-OF-TODAY": 1 };
		await button().trigger("click");
		await flushPromises();

		expect(said.error).toBeNull();
		expect(closing().text()).toBe("SHIFT-OF-YESTERDAY");
	});

	it("leaves the screen to the closing, and comes back when nothing was closed", async () => {
		const opening = () => wrapper.find("[data-test=opening]");
		await button().trigger("click");
		await flushPromises();
		// The drawer of the closing sits under every window of the till: this one covered the count
		expect(closing().exists()).toBe(true);
		expect(opening().exists()).toBe(false);

		await closing().trigger("keyup.esc");
		expect(closing().exists()).toBe(false);
		expect(opening().text()).toContain("Close & Open New");
	});

	it("asks again after a refusal: once it has left, the closing opens", async () => {
		device.expenses = 1;
		await button().trigger("click");
		await flushPromises();
		device.expenses = 0;
		await button().trigger("click");
		await flushPromises();

		expect(closing().exists()).toBe(true);
	});

	it("sends the sales that wait first, and opens all the same when they do not leave: the closing names them", async () => {
		device.sales = 1;
		vi.useFakeTimers();
		store.syncAllPending.mockImplementation(() => new Promise(() => {}));
		await button().trigger("click");
		await vi.advanceTimersByTimeAsync(4000);
		expect(store.syncAllPending).toHaveBeenCalledTimes(1);
		expect(closing().exists()).toBe(false);
		// Meanwhile a second press asks nothing more
		await button().trigger("click");
		await vi.advanceTimersByTimeAsync(1500);

		expect(store.syncAllPending).toHaveBeenCalledTimes(1);
		expect(closing().exists()).toBe(true);
	});
});
