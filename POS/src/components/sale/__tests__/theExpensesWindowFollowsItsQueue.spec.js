/**
 * //// Neoffice — added file (no upstream equivalent). The window of the expenses while the till sends by itself those made without the network (25.12.2026, stores/posSync.js): its list follows, the
 * //// expense being typed stays, and one the server refused does not pass for one that will leave.
 * @vitest-environment jsdom
 */
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { nextTick, reactive, ref } from "vue";

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (_m, i) => args[i]) : s);
});
const page = vi.hoisted(() => ({ waiting: [], recorded: [], reads: 0, answer: null, kept: null }));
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
			page.reads++;
			resource.loading = true;
			try {
				await page.answer;
			} catch (error) {
				resource.loading = false;
				throw error;
			}
			resource.data = {
				expense_accounts: [{ name: "Cleaning" }],
				payment_methods: [{ mode_of_payment: "Cash" }],
				expenses: [...page.recorded],
				maximum_expense_amount: 100,
				shift_expense_total: page.recorded.reduce(
					(sum, expense) => sum + expense.amount,
					0
				),
			};
			resource.loading = false;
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
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn() }),
}));
vi.mock("@/data/user", () => ({ userData: { getDisplayName: () => "Anna" } }));
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ companyCurrency: "CHF" }) }));
vi.mock("@/stores/posSync", () => ({
	usePOSSyncStore: () => ({ loadPendingExpenses: async () => [...page.waiting] }),
}));
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({ can: {} }) }));
vi.mock("@/utils/currency", () => ({
	DEFAULT_CURRENCY: "CHF",
	formatCurrency: (value) => Number(value).toFixed(2),
}));
vi.mock("@/utils/errorHandler", () => ({ parseError: (error) => error }));
vi.mock("@/utils/offline", () => ({
	cacheExpenseDialogData: async (_till, _shift, payload) => Boolean((page.kept = payload)),
	generateOfflineExpenseId: () => "expense-new",
	getExpenseDialogCache: async () => page.kept,
}));
vi.mock("@/utils/translation", () => ({ translationVersion: ref(0) }));

const { default: ExpenseDialog } = await import("../ExpenseDialog.vue");

const waits = (more) => ({
	id: 1,
	offline_id: "expense-1",
	user: "anna@example.test",
	data: {
		pos_opening_shift: "SHIFT-1",
		expense_account: "Cleaning",
		amount: 12,
		remarks: "Soap",
	},
	...more,
});
const theQueueWasSent = async () => {
	window.dispatchEvent(new CustomEvent("offlineExpensesSynced", { detail: { success: 1 } }));
	await flushPromises();
};
const theWindow = async () => {
	const wrapper = mount(ExpenseDialog, {
		props: { modelValue: false, posProfile: "Till", posOpeningShift: "SHIFT-1" },
		global: { mocks: { __: globalThis.__ } },
	});
	await wrapper.setProps({ modelValue: true });
	await flushPromises();
	return wrapper;
};

// One left mounted would go on listening to the page
enableAutoUnmount(afterEach);
beforeEach(() => {
	Object.assign(page, { waiting: [waits()], recorded: [], reads: 0, answer: null, kept: null });
	cutOff.value = false;
	document.cookie = "user_id=anna%40example.test; path=/";
});

it("shows as recorded the expense that left, and leaves alone the one being typed", async () => {
	const wrapper = await theWindow();
	expect(wrapper.text()).toContain("Pending");
	const amount = wrapper.find("input[type=number]");
	await amount.setValue("7.50");

	page.waiting = [];
	page.recorded = [{ journal_entry: "JE-1", expense_account: "Cleaning", amount: 12 }];
	let theServerAnswers;
	page.answer = new Promise((resolve) => (theServerAnswers = resolve));
	await theQueueWasSent();
	// Neither a spinner in its place nor another field
	expect(wrapper.find("input[type=number]").element).toBe(amount.element);

	theServerAnswers();
	await flushPromises();
	expect(wrapper.text()).toContain("Recorded");
	expect(wrapper.text()).not.toContain("Pending");
	expect(wrapper.find("input[type=number]").element).toBe(amount.element);
	expect(amount.element.value).toBe("7.50");
});

it("says of one the server refused that it is refused, and of one it failed on that it is sent again", async () => {
	page.waiting = [waits({ error: "Internal Server Error" })];
	const wrapper = await theWindow();
	expect(wrapper.text()).toContain("Not booked yet, sent again later: Internal Server Error");
	expect(wrapper.text()).toContain("Pending");

	page.waiting = [waits({ error: "Over the limit", refused: true })];
	await theQueueWasSent();
	expect(wrapper.text()).toContain("Over the limit");
	expect(wrapper.text()).toContain("Refused");
	expect(wrapper.text()).not.toMatch(/Pending|sent again/);

	// Booked: its receipt alone is refused
	page.waiting = [waits({ error: "No such file", refused: true, server_journal_entry: "JE-1" })];
	await theQueueWasSent();
	expect(wrapper.text()).toContain("No such file");
	expect(wrapper.text()).not.toMatch(/Refused|sent again/);
});

it("reads nothing while it is shut, nor once it is gone", async () => {
	const wrapper = await theWindow();
	await wrapper.setProps({ modelValue: false });
	await theQueueWasSent();
	expect(page.reads).toBe(1);

	await wrapper.setProps({ modelValue: true });
	await flushPromises();
	wrapper.unmount();
	await theQueueWasSent();
	expect(page.reads).toBe(2);
});

const itLeaves = () =>
	Object.assign(page, {
		waiting: [],
		recorded: [{ journal_entry: "JE-1", expense_account: "Cleaning", amount: 12 }],
	});
const theNetwork = async (isThere) => {
	cutOff.value = !isThere;
	await nextTick();
	await flushPromises();
};

// Seen on the screen on 25.12.2026: a slow server had the till hold itself offline just as the expense was booked. The line that waited went away, and none came in its place.
it("shows it as recorded once the site is heard again, when the till held itself offline as it left", async () => {
	const wrapper = await theWindow();
	const amount = wrapper.find("input[type=number]");
	await amount.setValue("7.50");
	await theNetwork(false);
	itLeaves();
	page.kept = { ...page.kept, shift_expense_total: 12 }; // what the queue writes down as it sends (utils/offline/sync.js)
	await theQueueWasSent();
	expect(page.reads).toBe(1);
	// Until then what is left to spend counts it, or the next expense is let through and the server refuses it
	expect(wrapper.text()).toContain("88.00");

	await theNetwork(true);
	expect(wrapper.text()).toContain("Recorded");
	expect(amount.element.value).toBe("7.50");

	// Read once: the next cuts have nothing to read again
	await theNetwork(false);
	await theNetwork(true);
	expect(page.reads).toBe(2);
});

it("still shows it when the network is cut after it left", async () => {
	const wrapper = await theWindow();
	itLeaves();
	await theQueueWasSent();
	await theNetwork(false);
	expect(wrapper.text()).toContain("Recorded");
	expect(wrapper.text()).toContain("88.00");
});

it("reads again at the next return of the network what it could not read", async () => {
	const wrapper = await theWindow();
	itLeaves();
	page.answer = Promise.reject(new TypeError("Failed to fetch"));
	page.answer.catch(() => {});
	await theQueueWasSent();
	expect(wrapper.text()).not.toMatch(/Recorded|Failed to fetch/);

	page.answer = null;
	await theNetwork(false);
	await theNetwork(true);
	expect(wrapper.text()).toContain("Recorded");
});

it("reads once more when another expense leaves while it reads", async () => {
	const wrapper = await theWindow();
	let theServerAnswers;
	page.answer = new Promise((resolve) => (theServerAnswers = resolve));
	await theQueueWasSent();
	await theQueueWasSent();
	expect(page.reads).toBe(2);

	itLeaves();
	theServerAnswers();
	await flushPromises();
	expect(page.reads).toBe(3);
	expect(wrapper.text()).toContain("Recorded");
});
