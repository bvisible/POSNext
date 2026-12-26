/**
 * //// Neoffice — added file (no upstream equivalent). The window of the expenses, when one a colleague wrote down without the network still waits on the device (26.12.2026): the till manager reads whose
 * //// it is and sends it from there; another cashier reads no name. It used to stand under the name of whoever was signed in, with « Delete » alone.
 * @vitest-environment jsdom
 */
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { nextTick, reactive, ref } from "vue";

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (_m, i) => args[i]) : s);
});
const page = vi.hoisted(() => ({ waiting: [], sent: [], answer: null, said: [], roster: null, largest: 0 }));
const rights = vi.hoisted(() => ({}));
const cutOff = ref(false);

vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	Dialog: { template: "<section />" },
	FeatherIcon: { template: "<i />" },
	LoadingIndicator: { template: "<i />" },
	createResource: ({ url }) => {
		const resource = reactive({ data: null, loading: false });
		resource.submit = resource.reload = async () => {
			if (!url.endsWith("get_expense_dialog_data")) return;
			resource.data = {
				expense_accounts: [{ name: "Cleaning" }],
				payment_methods: [{ mode_of_payment: "Cash" }],
				expenses: [],
				maximum_expense_amount: 100,
				shift_expense_total: 0,
				max_file_size: page.largest,
			};
		};
		return resource;
	},
}));
vi.mock("@/components/common/AutocompleteSelect.vue", () => ({ default: { template: "<i />" } }));
vi.mock("@/composables/useAuthorization", () => ({ useAuthorization: () => ({}) }));
vi.mock("@/composables/useOfflineStatus", () => ({
	useOfflineStatus: () => ({ isOffline: cutOff }),
}));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({
		showSuccess: (words) => page.said.push(words),
		showError: vi.fn(),
		showWarning: vi.fn(),
	}),
}));
vi.mock("@/data/user", () => ({ userData: { getDisplayName: () => "Maud" } }));
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ companyCurrency: "CHF" }) }));
vi.mock("@/stores/posSync", () => ({
	usePOSSyncStore: () => ({
		loadPendingExpenses: async () => [...page.waiting],
		sendExpense: async (id) => {
			page.sent.push(id);
			return page.answer(id);
		},
	}),
}));
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({ can: rights }) }));
vi.mock("@/utils/apiWrapper", () => ({ call: (...args) => page.roster(...args) }));
vi.mock("@/utils/currency", () => ({
	DEFAULT_CURRENCY: "CHF",
	formatCurrency: (value) => Number(value).toFixed(2),
}));
vi.mock("@/utils/errorHandler", () => ({ parseError: (error) => error }));
vi.mock("@/utils/offline", () => ({
	cacheExpenseDialogData: async () => true,
	generateOfflineExpenseId: () => "expense-new",
	getExpenseDialogCache: async () => null,
}));
vi.mock("@/utils/offline/cashMovements", () => ({
	getPendingCashMovements: async () => [],
	sessionUserId: () => "maud@example.test",
}));
vi.mock("@/utils/offline/sync", () => ({ getPendingExpenses: async () => page.waiting }));
vi.mock("@/utils/translation", () => ({ translationVersion: ref(0) }));

const { default: ExpenseDialog } = await import("../ExpenseDialog.vue");

const waits = (id, user, amount, more) => ({
	id,
	offline_id: `expense-${id}`,
	user,
	data: { pos_opening_shift: `SHIFT-${user}`, pos_profile: "Till", expense_account: "Cleaning", amount },
	...more,
});
const theWindow = async () => {
	const wrapper = mount(ExpenseDialog, {
		props: { modelValue: false, posProfile: "Till", posOpeningShift: "SHIFT-MAUD" },
		global: { mocks: { __: globalThis.__ } },
	});
	await wrapper.setProps({ modelValue: true });
	await flushPromises();
	return wrapper;
};
const lines = (wrapper) => wrapper.findAll("tbody tr").map((line) => line.text());
const sends = (wrapper) => wrapper.findAll("tbody button").filter((b) => b.text() === "Send");

enableAutoUnmount(afterEach);
beforeEach(() => {
	cutOff.value = false;
	rights.manage_till_settings = true;
	Object.assign(page, {
		waiting: [waits(1, "ana@example.test", 15), waits(2, "maud@example.test", 9)],
		sent: [],
		said: [],
		largest: 0,
		answer: async (id) => {
			page.waiting = page.waiting.filter((row) => row.id !== id);
			return { success: 1, failed: 0, errors: [] };
		},
		roster: vi.fn(async () => ({
			message: [{ opening_shift: "SHIFT-ANA", user: "ana@example.test", full_name: "Ana" }],
		})),
	});
});

it("says whose it is, and sends it from its own line", async () => {
	const wrapper = await theWindow();
	const [ofAna, ofMaud] = lines(wrapper);
	expect(ofAna).toMatch(/Ana.*15\.00/s);
	expect(ofAna).not.toContain("Maud");
	expect(ofMaud).toMatch(/Maud.*9\.00/s);
	// Her own leaves by itself
	expect(sends(wrapper)).toHaveLength(1);

	await sends(wrapper)[0].trigger("click");
	await flushPromises();
	expect(page.sent).toEqual([1]);
	expect(page.said).toEqual([expect.stringContaining("Ana")]);
	expect(lines(wrapper)).toHaveLength(1);
	expect(sends(wrapper)).toHaveLength(0);
});

it("says why when the site refuses it, and keeps it", async () => {
	page.answer = async () => ({
		success: 0,
		failed: 1,
		errors: [{ error: new Error("The shift must be open") }],
	});
	const wrapper = await theWindow();
	await sends(wrapper)[0].trigger("click");
	await flushPromises();
	expect(wrapper.text()).toContain("The shift must be open");
	expect(page.said).toEqual([]);
	expect(lines(wrapper)).toHaveLength(2);
	expect(sends(wrapper)[0].element.disabled).toBe(false);
});

it("sends the receipts that are left of one that is booked", async () => {
	page.waiting = [waits(1, "ana@example.test", 15, { server_journal_entry: "JE-1" })];
	const wrapper = await theWindow();
	await sends(wrapper)[0].trigger("click");
	expect(page.sent).toEqual([1]);
});

it("sends nothing in a cut", async () => {
	const wrapper = await theWindow();
	cutOff.value = true;
	await nextTick();
	expect(sends(wrapper)[0].element.disabled).toBe(true);
});

it("names the account when the site does not say the name", async () => {
	page.roster = vi.fn(async () => Promise.reject(new Error("down")));
	expect(lines(await theWindow())[0]).toContain("ana@example.test");
});

it("tells another cashier neither whose it is nor that it is hers, and lets her send nothing", async () => {
	rights.manage_till_settings = false;
	const wrapper = await theWindow();
	const [ofAna, ofMaud] = lines(wrapper);
	expect(ofAna).toContain("Another cashier");
	expect(ofAna).not.toMatch(/ana@|Maud/);
	expect(ofMaud).toContain("Maud");
	expect(sends(wrapper)).toHaveLength(0);
	expect(page.roster).not.toHaveBeenCalled();
});

it("says the largest receipt when the site has a limit, and no number when it has none", async () => {
	const said = async (largest, cut = false) => {
		page.largest = largest;
		const wrapper = await theWindow();
		cutOff.value = cut;
		await nextTick();
		return [wrapper.text(), wrapper.find("button[title^='Optional.']").attributes("title")];
	};
	const [hint, help] = await said(5 * 1024 * 1024);
	expect(hint).toContain("JPG, PNG or PDF, maximum 5 MB");
	expect(help).toContain("Max 5 MB each");

	// What every site of the fleet has: 10^13 bytes
	const [free, title] = await said(10_000_000_000_000);
	expect(free).toContain("JPG, PNG or PDF");
	expect(`${free} ${title}`).not.toMatch(/maximum|\d MB/i);
	expect(title).toBe("Optional. JPG, PNG, GIF, PDF, TXT, CSV, or Office docs. Attached after submit.");
	const [, inACut] = await said(10_000_000_000_000, true);
	expect(inACut).toBe("Optional. JPG, PNG, GIF, PDF, TXT, CSV, or Office docs. Files sync after reconnect.");
});

it("keeps the state of a line on one line", async () => {
	const wrapper = await theWindow();
	const states = wrapper.findAll("tbody span").filter((state) => state.text() === "Pending");
	expect(states).toHaveLength(2);
	for (const state of states) expect(state.classes()).toContain("whitespace-nowrap");
});

// Seen on osiris on 26.12.2026: the pale ground of a waiting line has no dark value of its own (`bg-amber-50/40`), so it was a mid grey under grey words, and under the pointer it turned plain cream
it("gives a waiting line a dark ground in the dark theme, at rest and under the pointer", async () => {
	const waiting = (await theWindow()).findAll("tbody tr").filter((line) => line.text().includes("Pending"));
	expect(waiting).toHaveLength(2);
	for (const line of waiting) expect(line.classes()).toEqual(expect.arrayContaining([expect.stringMatching(/^dark:bg-/), expect.stringMatching(/^dark:hover:bg-/)]));
});
