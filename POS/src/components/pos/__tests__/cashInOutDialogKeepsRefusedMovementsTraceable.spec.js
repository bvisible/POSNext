/**
 * //// Neoffice — added file (no upstream equivalent). The till's Cash In/Out dialog (NeoResto lot 1, task 15):
 * //// a movement the server refused (its shift was closed elsewhere while the tablet was offline) is shown with
 * //// its reason and two choices, never sent again; « Without VAT » is offered only where the server allows it
 * //// (an expense paid out whose VAT is split, never an income).
 * @vitest-environment jsdom
 */
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ref } from "vue"

vi.hoisted(() => {
	globalThis.__ = (s, args) =>
		args ? s.replace(/\{(\d+)\}/g, (_m, i) => args[i]) : s
})

const serverCall = vi.fn()
vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	Dialog: {
		props: ["modelValue", "options"],
		template:
			"<section v-if='modelValue' :data-title='options?.title'><slot name='body-content' /><slot name='actions' /></section>",
	},
	FeatherIcon: { template: "<i />" },
	call: (...args) => serverCall(...args),
}))
vi.mock("@/composables/useAuthorization", () => ({
	useAuthorization: () => ({ requireAuthorization: vi.fn() }),
}))
vi.mock("@/composables/useOfflineStatus", () => ({
	useOfflineStatus: () => ({ isOffline: ref(false) }),
}))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({
		showSuccess: vi.fn(),
		showError: (words) => toast.errors.push(words),
		showWarning: vi.fn(),
	}),
}))
vi.mock("@/stores/posSync", () => ({
	usePOSSyncStore: () => ({ updatePendingCount: vi.fn() }),
}))
vi.mock("@/utils/currency", () => ({
	formatCurrencyNumber: (value) => Number(value).toFixed(2),
}))

const toast = vi.hoisted(() => ({ errors: [] }))
const queue = vi.hoisted(() => ({
	refused: [],
	waiting: [],
	deleteOfflineCashMovement: null,
	getRefusedCashMovements: null,
	keepRefusedCashMovementForManager: null,
	setAsideRefusedCashMovement: null,
	resendRefusedCashMovement: null,
	syncOfflineCashMovements: null,
}))
vi.mock("@/utils/offline/cashMovements", () => ({
	cacheCashMovementDialogData: vi.fn(async () => true),
	cashMovementAttachmentProblem: () => null,
	deleteOfflineCashMovement: (...args) => queue.deleteOfflineCashMovement(...args),
	getCashMovementDialogCache: vi.fn(async () => null),
	getCashOutRemaining: () => null,
	getPendingCashMovements: async () => queue.waiting,
	getRefusedCashMovements: (...args) => queue.getRefusedCashMovements(...args),
	isTransientError: () => false,
	keepRefusedCashMovementForManager: (...args) =>
		queue.keepRefusedCashMovementForManager(...args),
	pendingCashTotals: () => ({ in: 0, out: 0 }),
	recordCashMovement: vi.fn(),
	sessionUserId: () => "anna@example.com",
	setAsideRefusedCashMovement: (...args) =>
		queue.setAsideRefusedCashMovement(...args),
	resendRefusedCashMovement: (...args) =>
		queue.resendRefusedCashMovement(...args),
	syncOfflineCashMovements: (...args) =>
		queue.syncOfflineCashMovements(...args),
	// The queue's rows the server's list does not hold (neoffice-maintenance#2072): nothing is booked here
	withoutBookedRows: (rows) => rows,
}))

const { default: CashInOutDialog } = await import("../CashInOutDialog.vue")

const PURCHASE = {
	name: "Goods purchase",
	template_title: "Goods purchase",
	direction: "out",
	account: "4200 Goods",
	vat_applies: true,
	no_vat_allowed: true,
}
const INCOME = {
	name: "Other income",
	template_title: "Other income",
	direction: "in",
	account: "3200 Income",
	vat_applies: true,
	no_vat_allowed: false,
}
const REFUSED_FROM_S1 = {
	id: 7,
	offline_id: "pos_cash_s1",
	user: "anna@example.com",
	refused: true,
	synced: false,
	error: "Shift is not open",
	data: {
		pos_opening_shift: "POS-OPEN-S1",
		template_title: "Goods purchase",
		direction: "out",
		amount: 40,
	},
}

async function openDialog() {
	const wrapper = mount(CashInOutDialog, {
		props: {
			modelValue: false,
			posProfile: "Till 1",
			company: "Co",
			posOpeningShift: "POS-OPEN-S2",
		},
		global: { mocks: { __: globalThis.__ } },
	})
	await wrapper.setProps({ modelValue: true })
	await flushPromises()
	return wrapper
}

const button = (wrapper, text) =>
	wrapper.findAll("button").find((b) => b.text() === text)

// One left mounted would go on listening to the page
enableAutoUnmount(afterEach)

beforeEach(() => {
	serverCall.mockReset()
	serverCall.mockResolvedValue({
		pos_profile: "Till 1",
		shift_open: true,
		templates: [PURCHASE, INCOME],
		unusable: [],
		movements: [],
		out_limit: 0,
		out_total: 0,
		is_till_manager: false,
		user: "anna@example.com",
	})
	toast.errors = []
	queue.refused = [REFUSED_FROM_S1]
	queue.waiting = []
	queue.deleteOfflineCashMovement = vi.fn(async () => true)
	queue.getRefusedCashMovements = vi.fn(async () => queue.refused)
	queue.keepRefusedCashMovementForManager = vi.fn(async () => true)
	queue.setAsideRefusedCashMovement = vi.fn(async () => ({ comment: "CMT-1" }))
	queue.resendRefusedCashMovement = vi.fn(async () => true)
	queue.syncOfflineCashMovements = vi.fn(async () => ({ success: 1 }))
})

describe("the Cash In/Out dialog", () => {
	it("shows a refused movement of another shift with its reason, never as waiting to be sent", async () => {
		const wrapper = await openDialog()
		expect(queue.getRefusedCashMovements).toHaveBeenCalledWith({
			user: "anna@example.com",
			withKeptForManager: false,
		})
		const text = wrapper.text()
		expect(text).toContain("Refused: Shift is not open")
		expect(text).toContain("Shift POS-OPEN-S1")
		expect(text).not.toContain("Waiting to be sent")
	})

	it("keeps it for the manager, or discards it only with a reason", async () => {
		const wrapper = await openDialog()
		await button(wrapper, "Keep for the manager").trigger("click")
		expect(queue.keepRefusedCashMovementForManager).toHaveBeenCalledWith(7)

		await button(wrapper, "Discard").trigger("click")
		expect(
			wrapper.find("[data-title='Discard this refused movement?']").exists(),
		).toBe(true)
		const confirm = () =>
			wrapper
				.findAll("[data-title='Discard this refused movement?'] button")
				.find((b) => b.text() === "Discard")
		expect(confirm().attributes("disabled")).toBeDefined()
		await wrapper
			.find("#cash-movement-set-aside-reason")
			.setValue("Paid back to the supplier")
		await confirm().trigger("click")
		await flushPromises()
		expect(queue.setAsideRefusedCashMovement).toHaveBeenCalledWith(
			7,
			"Paid back to the supplier",
		)
	})

	it("sends a refused movement again, its three choices being touch-sized buttons", async () => {
		const wrapper = await openDialog()
		for (const label of ["Send again", "Keep for the manager", "Discard"]) {
			expect(button(wrapper, label).classes()).toContain("min-h-[44px]")
		}
		await button(wrapper, "Send again").trigger("click")
		await flushPromises()
		expect(queue.resendRefusedCashMovement).toHaveBeenCalledWith(7)
		expect(queue.syncOfflineCashMovements).toHaveBeenCalledTimes(1)
		// A person asked: the try counts, unlike those the till makes by itself (25.12.2026)
		expect(queue.syncOfflineCashMovements).toHaveBeenCalledWith({
			askedByAPerson: true,
		})
	})

	// Put back in her queue it would have waited for her: the manager sends it, in her session (26.12.2026)
	it("sends a colleague's refused movement at once for a till manager, and says why when it is refused again", async () => {
		serverCall.mockResolvedValue({ shift_open: true, templates: [], movements: [], is_till_manager: true })
		queue.refused = [{ ...REFUSED_FROM_S1, user: "ben@example.com" }]
		queue.syncOfflineCashMovements = vi.fn(async () => ({
			success: 0,
			errors: [{ error: { messages: ["Shift is not open"] } }],
		}))
		const wrapper = await openDialog()
		await button(wrapper, "Send again").trigger("click")
		await flushPromises()

		expect(queue.syncOfflineCashMovements.mock.calls).toEqual([[{ only: [7] }]])
		expect(queue.resendRefusedCashMovement).not.toHaveBeenCalled()
		expect(toast.errors).toEqual(["Shift is not open"])
	})

	// The till sends what waits by itself (25.12.2026): the form being filled in must not give way to a spinner
	// Its cashier's to delete, or a till manager's (product owner, 26.12.2026)
	it("offers the deletion of a waiting movement to its cashier and to a till manager, and says to another who can", async () => {
		document.cookie = "user_id=anna%40example.com; path=/"
		const waits = (id, user) => ({ ...REFUSED_FROM_S1, id, user, refused: false })
		queue.refused = []
		queue.waiting = [waits(1, "anna@example.com"), waits(2, "ben@example.com")]
		const wrapper = await openDialog()
		const bins = () => wrapper.findAll("button[aria-label=Delete]")
		expect(bins()).toHaveLength(1)
		expect(wrapper.text()).toContain("Only the cashier who made this cash movement or a till manager can delete it.")
		await bins()[0].trigger("click")
		expect(queue.deleteOfflineCashMovement).toHaveBeenCalledWith(1, { byAManager: false })
		wrapper.unmount()

		serverCall.mockResolvedValue({ shift_open: true, templates: [], movements: [], is_till_manager: true })
		const hers = await openDialog()
		expect(hers.findAll("button[aria-label=Delete]")).toHaveLength(2)
		await hers.findAll("button[aria-label=Delete]")[1].trigger("click")
		expect(queue.deleteOfflineCashMovement).toHaveBeenLastCalledWith(2, { byAManager: true })
	})

	it("keeps the movement being typed in place while it reads its list again", async () => {
		const wrapper = await openDialog()
		await button(wrapper, "Goods purchase4200 GoodsOut").trigger("click")
		const note = wrapper.find("#cash-movement-note").element
		serverCall.mockImplementation(() => new Promise(() => {}))
		serverCall.mockClear()

		window.dispatchEvent(new CustomEvent("offlineCashMovementsSynced"))
		await flushPromises()

		expect(serverCall).toHaveBeenCalledTimes(1)
		expect(wrapper.find("#cash-movement-note").element).toBe(note)
	})

	it("lets a till manager see every cashier's refused movements and those kept for them", async () => {
		serverCall.mockResolvedValueOnce({
			shift_open: true,
			templates: [],
			unusable: [],
			movements: [],
			is_till_manager: true,
		})
		await openDialog()
		expect(queue.getRefusedCashMovements).toHaveBeenCalledWith({
			user: null,
			withKeptForManager: true,
		})
	})

	it("offers « Without VAT » on a purchase whose VAT is split, never on an income", async () => {
		const wrapper = await openDialog()
		const pick = async (title) => {
			const card = wrapper
				.findAll("button")
				.find((b) => b.text().startsWith(title))
			await card.trigger("click")
		}
		await pick("Other income")
		expect(wrapper.find("[role='switch']").exists()).toBe(false)
		await pick("Goods purchase")
		expect(wrapper.find("[role='switch']").exists()).toBe(true)
		expect(wrapper.text()).toContain("no input VAT is claimed")
	})
})
