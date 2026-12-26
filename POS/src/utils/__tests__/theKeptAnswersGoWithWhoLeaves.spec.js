//// Neoffice — what the device keeps of the till for a cut (utils/keptAnswers.js) goes when the person signs out and when the cache is emptied by hand (24.12.2026).
// @vitest-environment jsdom
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

const forget = vi.hoisted(() => vi.fn(async () => {}));
//// Neoffice — what waits to be sent, see its test below
const queues = vi.hoisted(() => Object.fromEntries(["invoice_queue", "payment_queue", "expense_queue", "cash_movement_queue"].map((name) => [name, { clear: vi.fn(async () => {}) }])));
//// Neoffice — the answers, the orders of the tables and those that wait to leave go together (utils/offline/serviceStore.js, 24.12.2026)
vi.mock("@/utils/offline/serviceStore", () => ({ forgetWhatIsKept: forget }));
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn() }));
vi.mock("frappe-ui", () => ({ createResource: () => ({ submit: vi.fn() }) }));
vi.mock("@/utils/offline/offlineReceiptCache", () => ({ clearAllOfflineReceiptPayloads: vi.fn() }));
vi.mock("@/stores/posCart", () => ({ usePOSCartStore: () => ({ clearCart: vi.fn(), posOpeningShift: null, posProfile: null }) }));
vi.mock("@/stores/posUI", () => ({ usePOSUIStore: () => ({ resetAllDialogs: vi.fn() }) }));
vi.mock("@/composables/useSessionLock", () => ({ useSessionLock: () => ({ clearLock: vi.fn(), stopActivityTracking: vi.fn() }) }));
vi.mock("@/composables/useShift", () => ({ shiftState: { value: {} } }));
vi.mock("dexie", () => ({
	default: class {
		version() {
			return { stores: () => {} };
		}
		constructor() {
			for (const table of ["items", "customers", "stock", "item_prices", "payment_methods", "sales_persons"]) this[table] = { clear: async () => {} };
			Object.assign(this, queues); //// Neoffice — see above
		}
		async open() {}
	},
}));

const { cleanupUserSession } = await import("@/utils/sessionCleanup");
const { clearCachedData } = await import("@/utils/offline/db");
const { signOuts } = await import("@/utils/signOuts"); //// Neoffice — see its test below

beforeEach(() => {
	setActivePinia(createPinia());
	forget.mockReset().mockResolvedValue();
});

describe("the answers kept for a cut", () => {
	it("go when the person signs out", async () => {
		await cleanupUserSession();
		expect(forget).toHaveBeenCalledTimes(1);
	});

	//// Neoffice — who signs out leaves nothing behind her to be asked (25.12.2026)
	it("and what the page was reading for her stops before the rest is put away", async () => {
		const before = signOuts();
		let whenForgetting;
		forget.mockImplementation(async () => {
			whenForgetting = signOuts();
		});

		await cleanupUserSession();

		expect(whenForgetting).toBe(before + 1);
	});

	it("go when the cache is emptied by hand", async () => {
		expect((await clearCachedData()).success).toBe(true);
		expect(forget).toHaveBeenCalledTimes(1);
	});

	//// Neoffice — a sale, an expense and a movement that wait are their cashier's to give up, or a till manager's: emptying the cache gives up nobody's (26.12.2026)
	it("go without what waits to be sent when the cache is emptied by hand", async () => {
		await clearCachedData();
		await clearCachedData({ preserveInvoices: true, preserveDrafts: true, preserveSettings: true });
		for (const [name, { clear }] of Object.entries(queues)) expect(clear, name).not.toHaveBeenCalled();
	});

	it("never stop a sign-out when the device cannot forget them", async () => {
		forget.mockRejectedValue(new Error("InvalidStateError"));
		await expect(cleanupUserSession()).resolves.toBeUndefined();
		expect((await clearCachedData()).success).toBe(true);
	});
});
