/**
 * //// Neoffice — added file (no upstream equivalent). A line the kitchen has, changed since (24.12.2026): an option given afterwards to a drink already sent was shown on the line and in the total, « Validate » stayed
 * //// greyed out, « Tables » left without a word, and the option was neither billed nor made. The cart is mounted for real, with the store of the sale page.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s)
	globalThis.CSS = { ...globalThis.CSS, escape: (value) => value }
})
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({ valid: true })),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
	FeatherIcon: { template: "<i />" },
	Button: { template: "<button><slot /></button>" },
	Dialog: { template: "<div><slot name='body-content' /><slot name='actions' /></div>" },
}))
vi.mock("@/utils/offline/workerClient", () => ({ offlineWorker: new Proxy({}, { get: () => vi.fn(async () => null) }) }))
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn(), showInfo: vi.fn() }),
}))
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false, allowItemDiscount: true, settings: { enable_restaurant_mode: 1 } }),
}))
vi.mock("@/composables/useAuthorization", () => ({ useAuthorization: () => ({ isAuthorizationRequired: () => false }) }))

const { usePOSCartStore } = await import("@/stores/posCart")
const { useOfferedItemsStore } = await import("@/stores/offeredItems")
const { useLeaveTable } = await import("@/composables/useLeaveTable")
const { makeOfferedRow } = await import("@/utils/offeredRows")
const { default: InvoiceCart } = await import("../InvoiceCart.vue")
const { default: SendToKitchenDialog } = await import("../SendToKitchenDialog.vue")

const beer = (more = {}) => ({
	item_code: "BEER",
	item_name: "Beer",
	item_group: "Drinks",
	rate: 5,
	price_list_rate: 5,
	uom: "Unit",
	stock_uom: "Unit",
	conversion_factor: 1,
	item_uoms: [],
	is_stock_item: 0,
	kds_status: "Pending",
	...more,
})
const MINT = JSON.stringify([{ group_name: "Syrup", options: [{ name: "Mint", price_adjustment: 0.5 }] }])

describe("a line changed after it was sent", () => {
	let cart
	let wrapper
	const validate = () => wrapper.get('button[aria-label="Send order"]')
	const mountCart = () => {
		wrapper = mount(InvoiceCart, {
			attachTo: document.body,
			props: { items: cart.invoiceItems },
			global: { mocks: { __: globalThis.__ }, stubs: { EditItemDialog: true } },
		})
	}
	const giveMint = (row, units) => {
		const target = cart.takeUnitsForOptions(row, units)
		cart.updateItemModifiers("BEER", "Unit", MINT, "", 0.5, 0, cart.invoiceItems.indexOf(target))
		return target
	}
	const leaving = () => {
		const leave = vi.fn()
		const table = useLeaveTable({ cartStore: cart, send: vi.fn(async () => true), putBack: vi.fn(), leave })
		table.requestLeave()
		return { asked: table.asking.value, left: leave.mock.calls.length > 0, unsent: table.unsentCount.value, changed: table.changedCount.value }
	}
	beforeEach(() => {
		setActivePinia(createPinia())
		cart = usePOSCartStore()
		cart.setRestaurantTable({ name: "T2" })
		cart.addItem(beer(), 3)
		cart.rememberSentLines()
	})
	afterEach(() => wrapper?.unmount())

	it("asks nothing and sends nothing while the order is as the kitchen has it", () => {
		mountCart()
		expect(validate().attributes("disabled")).toBeDefined()
		expect(leaving()).toEqual({ asked: false, left: true, unsent: 0, changed: 0 })
	})

	it("an option for one of three: « Validate » wakes up and saves, and « Tables » asks first", async () => {
		giveMint(cart.invoiceItems[0], 1)
		mountCart()

		expect(cart.changedSentLines).toHaveLength(2)
		expect(validate().attributes("disabled")).toBeUndefined()
		await validate().trigger("click")
		expect(wrapper.emitted("save-changed-lines")).toHaveLength(1)
		expect(wrapper.emitted("open-kitchen-dialog")).toBeUndefined()
		expect(leaving()).toMatchObject({ asked: true, left: false, unsent: 0, changed: 2 })
	})

	it("an option for the whole line counts as one change, and taking it back leaves none", () => {
		giveMint(cart.invoiceItems[0], 3)
		expect(cart.changedSentLines).toHaveLength(1)

		cart.updateItemModifiers("BEER", "Unit", "[]", "", 0, 0, 0)
		expect(cart.invoiceItems[0].rate).toBe(5)
		expect(cart.changedSentLines).toEqual([])
	})

	it("with a new dish beside it, the send window opens as ever and marks the changed line", async () => {
		giveMint(cart.invoiceItems[0], 1)
		cart.addItem(beer({ item_code: "TART", item_name: "Tart", kds_status: "" }))
		mountCart()
		await validate().trigger("click")
		expect(wrapper.emitted("open-kitchen-dialog")).toHaveLength(1)

		const send = mount(SendToKitchenDialog, { global: { mocks: { __: globalThis.__ } } })
		send.vm.open()
		await send.vm.$nextTick()
		expect(send.findAll("[data-line-changed]")).toHaveLength(2)
		expect(send.get("[data-line-options]").text()).toBe("Mint")
		send.unmount()
	})

	it("its units keep the send they left with: the server is told where they come from", () => {
		giveMint(cart.invoiceItems[0], 1)
		const lines = cart.buildOfferEvaluationPayload({ name: "TILL" }, { keepUndecided: true }).items
		expect(lines.map((line) => [line.qty, line.kds_status, line.split_from_sent])).toEqual([[2, "Pending", 0], [1, "Pending", 1]])
	})

	it("the units say which line of the order they leave: the beer of the second round is not one of the first (25.12.2026)", () => {
		cart.invoiceItems[0].order_rows = ["second-round"]
		giveMint(cart.invoiceItems[0], 2)
		// Before anything is saved, one of the two is offered, then one is set apart for the free one of a loyalty card
		const apart = cart.setUnitsApart(cart.invoiceItems[1], 1)
		const free = makeOfferedRow(apart, 1)
		const lines = cart.buildOfferEvaluationPayload({ name: "TILL" }, { keepUndecided: true }).items
		expect(lines.map((line) => [line.qty, line.split_from_sent, line.split_from_row])).toEqual([[1, 0, undefined], [1, 1, "second-round"], [1, 1, "second-round"]])
		expect(free._split_from_row).toBe("second-round")

		cart.markChangesSent()
		expect(cart.buildOfferEvaluationPayload({ name: "TILL" }, { keepUndecided: true }).items.some((line) => line.split_from_row)).toBe(false)
	})

	it("a discount, a remark, a part offered are changes to save too", async () => {
		await cart.updateItemDetails("BEER", { discount_percentage: 10 }, "Unit", cart.invoiceItems[0])
		expect(cart.changedSentLines).toHaveLength(1)
		cart.markChangesSent()
		expect(cart.changedSentLines).toEqual([])

		cart.updateItemInstructions("BEER", "Unit", "very cold")
		expect(cart.changedSentLines).toHaveLength(1)
		cart.markChangesSent()

		cart.invoiceItems[0].discount_percentage = 0
		cart.recalculateItem(cart.invoiceItems[0])
		expect(await useOfferedItemsStore().offer(cart.invoiceItems[0], 1)).toBe(true)
		expect(cart.invoiceItems).toHaveLength(2)
		expect(cart.changedSentLines).toHaveLength(2)
	})

	it("with only a course held back, the change is saved without sending the course", async () => {
		giveMint(cart.invoiceItems[0], 3)
		cart.addItem(beer({ item_code: "TART", item_name: "Tart", kds_status: "Waiting" }))
		const send = mount(SendToKitchenDialog, { global: { mocks: { __: globalThis.__ } } })
		send.vm.open()
		await send.vm.$nextTick()
		const confirm = send.findAll("button").at(-1)
		expect(confirm.attributes("disabled")).toBeUndefined()
		expect(confirm.text()).toBe("Save Changes")
		await confirm.trigger("click")

		expect(send.emitted("items-sent")).toHaveLength(1)
		expect(cart.invoiceItems.map((line) => line.kds_status)).toEqual(["Pending", "Waiting"])
		send.unmount()
	})

	it("a course held back is in the saved order too: changed, more of it, or taken off, it is asked about and saved", () => {
		const reopened = (change) => {
			cart.invoiceItems.splice(0)
			cart.addItem(beer())
			cart.addItem(beer({ item_code: "TART", item_name: "Tart", kds_status: "Waiting", service_family: "Dessert" }))
			cart.markChangesSent()
			cart.rememberSentLines()
			expect(cart.changedSentLines).toEqual([])
			change(cart.invoiceItems[1])
			return leaving()
		}
		const asked = { asked: true, left: false, unsent: 0, changed: 1 }
		expect(reopened((tart) => cart.updateItemModifiers("TART", "Unit", MINT, "", 0.5, 0, cart.invoiceItems.indexOf(tart)))).toEqual(asked)
		expect(reopened((tart) => cart.updateItemQuantity("TART", 3, "Unit", tart))).toEqual(asked)
		expect(reopened((tart) => cart.setServiceFamily(tart, "Main"))).toEqual(asked)
		expect(reopened((tart) => cart.removeItem(tart))).toEqual(asked)
		expect(reopened(() => {})).toMatchObject({ asked: false, left: true })
	})

	it("one course taken off while another waits: the window saves it with nothing chosen", async () => {
		cart.addItem(beer({ item_code: "TART", item_name: "Tart", kds_status: "Waiting" }))
		cart.addItem(beer({ item_code: "ICE", item_name: "Ice", kds_status: "Waiting" }))
		cart.rememberSentLines()
		cart.removeItem(cart.invoiceItems.find((line) => line.item_code === "ICE"))
		const send = mount(SendToKitchenDialog, { global: { mocks: { __: globalThis.__ } } })
		send.vm.open()
		await send.vm.$nextTick()
		expect(send.findAll("[data-line-changed]")).toHaveLength(0)
		expect(send.findAll("button").at(-1).attributes("disabled")).toBeUndefined()
		send.unmount()
	})

	it("a line never sent is no changed line: it is sent as it is", () => {
		cart.addItem(beer({ item_code: "TART", item_name: "Tart", kds_status: "" }))
		const tart = cart.invoiceItems.find((line) => line.item_code === "TART")
		cart.updateItemModifiers("TART", "Unit", MINT, "", 0.5, 0, cart.invoiceItems.indexOf(tart))
		expect(cart.changedSentLines).toEqual([])
	})
})
