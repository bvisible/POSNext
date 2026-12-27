/**
 * //// Neoffice — added file (no upstream equivalent). The foot of the cart at a table, asked on 24.12.2026: the printer's button was the smallest thing on the screen (40 × 36 px) and
 * //// touched « Pay », so a big finger on a tablet paid instead of printing; and the total was the palest line of the cart, under a quantity and a subtotal written in black. The
 * //// printer is as tall as « Pay » (48 px), stands away from it, says nothing (an icon is enough) and grows with the panel between two bounds; the amount to pay is in ink, and the
 * //// biggest figure of the cart. jsdom lays nothing out: the sizes are read from the classes they ride on, and seen on screen by scripts/e2e of neoffice-devops.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s, args) =>
		args ? s.replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s
	// jsdom has no CSS.escape, which the cart calls to scroll to the line it flashes
	globalThis.CSS = { ...globalThis.CSS, escape: (value) => value }
})
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({ valid: true })),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
	FeatherIcon: { template: "<i />" },
	Button: { template: "<button><slot /></button>" },
	Dialog: {
		template: "<div><slot name='body-content' /><slot name='actions' /></div>",
	},
}))
vi.mock("@/utils/offline/workerClient", () => ({
	offlineWorker: new Proxy({}, { get: () => vi.fn(async () => null) }),
}))
vi.mock("@/utils/offline", () => ({
	isOffline: () => false,
	getCachedItem: vi.fn(),
}))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({
		showSuccess: vi.fn(),
		showError: vi.fn(),
		showWarning: vi.fn(),
		showInfo: vi.fn(),
	}),
}))
// A restaurant till: the kitchen buttons of the cart are shown
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({
		shouldEnforceStockValidation: () => false,
		settings: { enable_restaurant_mode: 1 },
	}),
}))

const { usePOSCartStore } = await import("@/stores/posCart")
const { setGroupFamilies } = await import("@/utils/serviceFamilies")
const { default: InvoiceCart } = await import("../InvoiceCart.vue")

const dish = (code, rate) => ({
	item_code: code,
	item_name: code,
	item_group: "Soups",
	rate,
	price_list_rate: rate,
	uom: "Unit",
	stock_uom: "Unit",
	conversion_factor: 1,
	item_uoms: [],
	is_stock_item: 0,
})

describe("the foot of the cart at a table", () => {
	let cart
	let wrapper
	beforeEach(() => {
		setActivePinia(createPinia())
		cart = usePOSCartStore()
		cart.setRestaurantTable({ name: "T2" })
		cart.addItem(dish("SOUP", 12))
	})
	afterEach(() => wrapper?.unmount())

	const mountCart = (props = {}) => {
		wrapper = mount(InvoiceCart, {
			attachTo: document.body,
			props: { items: cart.invoiceItems, grandTotal: 12, ...props },
			global: { mocks: { __: globalThis.__ }, stubs: { EditItemDialog: true } },
		})
		return wrapper
	}
	const labelled = (label) => wrapper.find(`button[aria-label="${label}"]`)
	const printer = () => labelled("Print provisional ticket")
	const kitchenTicket = () => labelled("Print the kitchen ticket again")
	// As wide as a share of the row, never under a finger nor beyond a button that would look like « Pay »
	const FOLLOWS_THE_PANEL = "w-[clamp(3.5rem,15%,6rem)]"

	it("makes every button of the row as tall as a finger is wide, the printer's as « Pay »'s", () => {
		mountCart()
		const row = wrapper.find("[data-foot-of-a-table]")
		expect(row.classes()).toEqual(expect.arrayContaining(["[&>button]:min-h-[48px]", "[&>button]:text-sm"]))
		for (const button of [printer(), labelled("Send order"), labelled("Proceed to payment")])
			expect(button.element.parentElement).toBe(row.element)
	})

	it("widens the printer with the panel, between two bounds", () => {
		mountCart()
		expect(printer().classes()).toEqual(expect.arrayContaining([FOLLOWS_THE_PANEL, "shrink-0"]))
	})

	it("keeps the printer away from « Pay », so that a big finger does not pay instead of printing", () => {
		mountCart()
		expect(printer().classes()).toContain("ms-2.5")
	})

	it("says nothing in the printer's button: an icon, and its name for who cannot see it", () => {
		mountCart()
		expect(printer().text()).toBe("")
		expect(printer().find("svg").exists()).toBe(true)
		// the button sizes its icon, whatever the ticket's state draws: the printer, a spinner, a tick, a warning
		expect(printer().classes()).toEqual(expect.arrayContaining(["[&_svg]:w-6", "[&_svg]:h-6"]))
	})

	it("gives the kitchen ticket's button the same size, and one space only before the two", () => {
		mountCart({ kitchenTicket: { available: true, phase: "idle", text: "" } })
		expect(kitchenTicket().classes()).toEqual(expect.arrayContaining([FOLLOWS_THE_PANEL, "ms-2.5"]))
		expect(printer().classes()).not.toContain("ms-2.5")
	})

	it("says on a line of its own what a paper waits for: the bubble of its button lay over the total, for as long as the roll was missing (27.12.2026)", async () => {
		const { ticketState } = await import("@/utils/provisionalTicket")
		const line = () => wrapper.find("[data-paper-waits]")
		const bubble = () => wrapper.find("[data-provisional-ticket-state], [data-kitchen-ticket-state]")
		const says = async (phase, text) => {
			Object.assign(ticketState, { phase, text })
			await wrapper.vm.$nextTick()
		}
		mountCart()
		try {
			await says("printing", "Printing…")
			expect([line().exists(), bubble().text()]).toEqual([false, "Printing…"])
			await says("offline", "No more paper: the ticket will come out once the roll is changed")
			expect([line().text(), bubble().exists()]).toEqual(["No more paper: the ticket will come out once the roll is changed", false])
			// Between the total and the buttons, which stay under the finger
			expect(line().element.nextElementSibling).toBe(wrapper.find("[data-foot-of-a-table]").element)
		} finally {
			await says("idle", "")
		}
		expect(line().exists()).toBe(false)
		await wrapper.setProps({ kitchenTicket: { available: true, phase: "offline", text: "Printer offline" } })
		expect([line().text(), bubble().exists()]).toEqual(["Printer offline", false])
	})

	it("writes the amount to pay in ink, the biggest figure of the cart", () => {
		mountCart()
		const amount = wrapper.find("[data-grand-total]")
		expect(amount.text()).toMatch(/12/)
		expect(amount.classes()).toEqual(
			expect.arrayContaining(["text-gray-900", "font-extrabold", "tabular-nums", "text-[24px]", "sm:text-[28px]"]),
		)
		expect(amount.classes()).not.toContain("text-blue-600")
		// and its name as bold as the lines above; a `sm:text-*` size would bring a weight of its own (frappe-ui's preset) and undo it
		const label = wrapper.find("[data-grand-total-label]").classes()
		expect(label).toEqual(expect.arrayContaining(["font-extrabold", "text-gray-900"]))
		expect(label.some((name) => /^sm:text-(xs|sm|base|lg|xl)/.test(name))).toBe(false)
	})
})
