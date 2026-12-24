/**
 * //// Neoffice — added file (no upstream equivalent). The lines of a restaurant till's cart are compact (NeoResto lot 1; product owner, 05.11.2026: « on voit 3 choses par ticket, c'est pas
 * //// terrible », « la quantité est plus importante visuellement que le texte »): one grid per line whose parts the style places (`data-cart-*`), a thumbnail only for an article that has a
 * //// picture or a colour, two settings of the till to switch the compact lines and the pictures off. jsdom runs no scoped style: the layout is read from the classes and the marks it rides on.
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs"
import { mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const tillSettings = vi.hoisted(() => ({ value: {} }))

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
vi.mock("@/utils/offline/workerClient", () => ({
	offlineWorker: new Proxy({}, { get: () => vi.fn(async () => null) }),
}))
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn(), showInfo: vi.fn() }),
}))
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({
		shouldEnforceStockValidation: () => false,
		get settings() {
			return { enable_restaurant_mode: 1, ...tillSettings.value }
		},
	}),
}))

const { usePOSCartStore } = await import("@/stores/posCart")
const { usePOSSelectionStore } = await import("@/stores/posSelection")
const { default: InvoiceCart } = await import("../InvoiceCart.vue")
const { cartIsCompact, cartLineClasses, cartShowsPictures, lineShowsThumb, settingIsOn } = await import("@/utils/cartLayout")

const dish = (code, more = {}) => ({
	item_code: code,
	item_name: code,
	item_group: "Food",
	rate: 10,
	price_list_rate: 10,
	uom: "Unit",
	stock_uom: "Unit",
	conversion_factor: 1,
	item_uoms: [],
	is_stock_item: 0,
	...more,
})

describe("the rules of the cart's layout", () => {
	it("reads a setting as on unless it was switched off", () => {
		for (const on of [undefined, null, 1, "1", true]) expect(settingIsOn(on)).toBe(true)
		for (const off of [0, "0", false]) expect(settingIsOn(off)).toBe(false)
	})

	it("makes the lines compact only at a restaurant till that did not switch it off", () => {
		expect(cartIsCompact({}, true)).toBe(true)
		expect(cartIsCompact({ cart_compact_lines: 1 }, true)).toBe(true)
		expect(cartIsCompact({ cart_compact_lines: 0 }, true)).toBe(false)
		expect(cartIsCompact({}, false)).toBe(false)
		expect(cartIsCompact(undefined, true)).toBe(true)
	})

	it("shows the pictures unless the till switched them off", () => {
		expect(cartShowsPictures({})).toBe(true)
		expect(cartShowsPictures({ cart_pictures: 0 })).toBe(false)
	})

	it("draws a thumbnail for a picture or a colour when compact, for everything else as it always did, for nothing without pictures", () => {
		const both = { compact: true, pictures: true }
		expect(lineShowsThumb({ image: "/a.jpg" }, both)).toBe(true)
		expect(lineShowsThumb({ custom_color: "#abc" }, both)).toBe(true)
		expect(lineShowsThumb({}, both)).toBe(false)
		expect(lineShowsThumb({}, { compact: false, pictures: true })).toBe(true)
		expect(lineShowsThumb({ image: "/a.jpg" }, { compact: true, pictures: false })).toBe(false)
		expect(lineShowsThumb({ image: "/a.jpg" }, { compact: false, pictures: false })).toBe(false)
	})

	it("gives a card its classes only when compact, and the no-thumbnail one when it has none", () => {
		expect(cartLineClasses({ image: "/a.jpg" }, { compact: true, pictures: true })).toBe("cart-line cart-line--compact")
		expect(cartLineClasses({}, { compact: true, pictures: true })).toBe("cart-line cart-line--compact cart-line--no-thumb")
		expect(cartLineClasses({}, { compact: false, pictures: true })).toBe("")
	})

	it("leaves room at the left of a compact card only while its circle is there (paying a part of the ticket)", () => {
		expect(cartLineClasses({ image: "/a.jpg" }, { compact: true, pictures: true, picking: true })).toBe("cart-line cart-line--compact cart-line--picking")
		expect(cartLineClasses({}, { compact: true, pictures: true, picking: true })).toBe("cart-line cart-line--compact cart-line--no-thumb cart-line--picking")
		expect(cartLineClasses({}, { compact: true, pictures: true, picking: false })).toBe("cart-line cart-line--compact cart-line--no-thumb")
		// a shop's cart keeps the lines it always had: its circle is a flex child that already pushes the text
		expect(cartLineClasses({}, { compact: false, pictures: true, picking: true })).toBe("")
	})
})

describe("the cart of a restaurant till", () => {
	let cart
	let wrapper
	beforeEach(() => {
		tillSettings.value = {}
		setActivePinia(createPinia())
		cart = usePOSCartStore()
		cart.setRestaurantTable({ name: "T1" })
	})
	afterEach(() => wrapper?.unmount())

	const mountCart = () => {
		wrapper = mount(InvoiceCart, {
			attachTo: document.body,
			props: { items: cart.invoiceItems },
			global: { mocks: { __: globalThis.__ }, stubs: { EditItemDialog: true } },
		})
		return wrapper
	}
	const lineOf = (code) => wrapper.findAll("[data-line-key]").find((line) => line.find("h4").text() === code)
	const thumbnail = (line) => line.find("[data-cart-thumb]")

	it("lays a line out as one compact card whose parts are marked", () => {
		cart.addItem(dish("SOUP", { image: "/files/soup.jpg" }))
		mountCart()
		const line = lineOf("SOUP")

		expect(line.classes()).toEqual(expect.arrayContaining(["cart-line", "cart-line--compact"]))
		expect(line.classes()).not.toContain("cart-line--no-thumb")
		for (const mark of ["name", "total", "stepper", "remove", "thumb"]) {
			expect(line.find(`[data-cart-${mark}]`).exists(), mark).toBe(true)
		}
		expect(line.find(".cart-line-body").exists()).toBe(true)
		expect(line.find("[data-cart-stepper]").findAll("button")).toHaveLength(2)
	})

	//// Neoffice — the detail of a reduced price came with no place: the grid put it in the thumbnail's column and it covered the name of the dish (24.12.2026)
	it("gives a row of the grid to every part of a line that is not on the first two, the price's detail and the price's note too", () => {
		cart.addItem(dish("SOUP", { price_note: "The price is not known" }))
		Object.assign(cart.invoiceItems[0], { price_list_rate: 9.5, rate: 9.5, discount_percentage: 10, discount_amount: 0.95, pricing_rules: '["PRLE-1"]', price_note: "The price is not known" })
		mountCart()
		const placed = readFileSync("src/components/sale/cartLines.css", "utf8")
			.replace(/\/\*[\s\S]*?\*\//g, "")
			.split("@container")[0]
			.matchAll(/([^{}]+)\{([^{}]*)\}/g)
		const places = [...placed].filter(([, , rules]) => rules.includes("grid-row")).flatMap(([, selectors]) => selectors.split(",").map((one) => one.trim()))
		const wrappers = ".cart-line-main, .cart-line-head, .cart-line-controls, .cart-line-actions"
		const partsOf = (element) => [...element.children].flatMap((child) => (child.matches(wrappers) ? partsOf(child) : [child]))
		const parts = partsOf(lineOf("SOUP").find(".cart-line-body").element)

		expect(parts.map((part) => part.dataset.testid)).toContain("line-price-breakdown")
		expect(parts.filter((part) => !places.some((place) => part.matches(place))).map((part) => part.outerHTML.slice(0, 120))).toEqual([])
	})

	it("makes room for the circle of a line at the left of its card, and only while the circles are on", async () => {
		cart.addItem(dish("SOUP"))
		cart.addItem(dish("FISH", { image: "/files/fish.jpg" }))
		mountCart()
		expect(lineOf("SOUP").classes()).not.toContain("cart-line--picking")
		expect(lineOf("SOUP").find("[data-cart-pick]").exists()).toBe(false)

		usePOSSelectionStore().enter()
		await wrapper.vm.$nextTick()

		for (const code of ["SOUP", "FISH"]) {
			const line = lineOf(code)
			expect(line.classes(), code).toContain("cart-line--picking")
			// the circle is marked, so that the style takes it out of the grid instead of letting the grid drop it over the name
			expect(line.find("[data-cart-pick]").exists(), code).toBe(true)
			expect(line.find("[data-cart-pick]").attributes("data-test"), code).toBe("pick-line")
		}

		usePOSSelectionStore().exit()
		await wrapper.vm.$nextTick()
		expect(lineOf("SOUP").classes()).not.toContain("cart-line--picking")
	})

	it("keeps the actions of a line in one group that takes no box of its own until the line is compact", () => {
		cart.addItem(dish("SOUP"))
		mountCart()

		const actions = lineOf("SOUP").find(".cart-line-actions")
		expect(actions.exists()).toBe(true)
		expect(actions.classes()).toContain("contents")
	})

	it("marks the note button of a table's line and hides « 1 × price » only for a quantity of one", () => {
		cart.addItem(dish("ONE"))
		cart.addItem(dish("TWO"))
		cart.addItem(dish("TWO"))
		mountCart()

		expect(lineOf("ONE").find("[data-cart-notes]").exists()).toBe(true)
		expect(lineOf("ONE").find(".cart-line-single").exists()).toBe(true)
		expect(lineOf("TWO").find(".cart-line-single").exists()).toBe(false)
	})

	it("flags the cart as compact and marks the parts of its head, so that the customer is one slim line and the actions one row", () => {
		cart.addItem(dish("SOUP"))
		mountCart()

		expect(wrapper.find(".cart--compact").exists()).toBe(true)
		for (const mark of ["head", "top", "top-bar", "top-title", "top-actions", "top-deals"]) {
			expect(wrapper.find(`[data-cart-${mark}]`).exists(), mark).toBe(true)
		}
		// the offers and the coupon stay buttons of the row, in their own group
		expect(wrapper.find("[data-cart-top-deals]").findAll("button").length).toBeGreaterThanOrEqual(2)
	})

	it("leaves the head of the cart as it was when the till switched the compact lines off", () => {
		tillSettings.value = { cart_compact_lines: 0 }
		cart.addItem(dish("SOUP"))
		mountCart()

		expect(wrapper.find(".cart--compact").exists()).toBe(false)
	})

	it("draws a thumbnail only for a dish with a photo or a colour", () => {
		cart.addItem(dish("PLAIN"))
		cart.addItem(dish("PHOTO", { image: "/files/photo.jpg" }))
		cart.addItem(dish("COLOURED", { custom_color: "#E9C5A4" }))
		mountCart()

		expect(thumbnail(lineOf("PLAIN")).exists()).toBe(false)
		expect(lineOf("PLAIN").classes()).toContain("cart-line--no-thumb")
		expect(thumbnail(lineOf("PHOTO")).exists()).toBe(true)
		expect(thumbnail(lineOf("COLOURED")).exists()).toBe(true)
	})

	it("draws the lines as they always were when the till switched the compact lines off", () => {
		tillSettings.value = { cart_compact_lines: 0 }
		cart.addItem(dish("PLAIN"))
		cart.addItem(dish("PHOTO", { image: "/files/photo.jpg" }))
		mountCart()

		expect(lineOf("PLAIN").classes()).not.toContain("cart-line--compact")
		expect(lineOf("PLAIN").classes()).not.toContain("cart-line")
		expect(thumbnail(lineOf("PLAIN")).exists()).toBe(true)
		expect(thumbnail(lineOf("PLAIN")).classes()).toContain("max-sm:hidden")
		expect(thumbnail(lineOf("PHOTO")).classes()).not.toContain("max-sm:hidden")
	})

	it("draws no thumbnail at all when the till switched the pictures off, compact or not", () => {
		for (const compact of [1, 0]) {
			tillSettings.value = { cart_pictures: 0, cart_compact_lines: compact }
			cart.clearCart?.()
			cart.addItem(dish(`PHOTO${compact}`, { image: "/files/photo.jpg" }))
			mountCart()

			expect(thumbnail(lineOf(`PHOTO${compact}`)).exists(), `compact ${compact}`).toBe(false)
			wrapper.unmount()
		}
	})
})
