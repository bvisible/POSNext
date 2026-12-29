/**
 * //// Neoffice — added file (no upstream equivalent). What a customer chose to pay with when she booked online goes on the sale by itself, through the window of the codes: the
 * //// same check and the same discount as a code the cashier types, the window closed; a refusal is answered to the page and nothing goes on the sale (24.12.2026).
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { nextTick, reactive, ref, watch } from "vue"
import CouponDialog from "../CouponDialog.vue"

const server = vi.hoisted(() => {
	globalThis.__ = (s) => s
	return { answer: null, call: null }
})

vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	Dialog: { template: "<div><slot name='body-content' /><slot /></div>" },
	Input: { template: "<input />" },
	createResource: () => ({ reload: vi.fn() }),
}))
vi.mock("@/utils/apiWrapper", () => ({ call: (...args) => server.call(...args) }))
vi.mock("@/utils/promoApi", () => ({
	isPromotionsAppInstalled: () => false,
	promoApi: { getActiveCoupons: () => "x", validateCoupon: () => "validate" },
}))
vi.mock("@/stores/posCart", () => ({ usePOSCartStore: () => ({ buildCouponItemsPayload: () => [] }) }))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn() }),
}))
vi.mock("@/composables/useInvoice", () => ({
	useInvoice: () => ({
		calculateDiscountAmount: (d, base) => (d.percentage > 0 ? (base * d.percentage) / 100 : d.amount || 0),
	}),
}))

function closedWindow() {
	return mount(CouponDialog, {
		props: {
			modelValue: false,
			customer: "LEA",
			company: "Shop",
			subtotal: 48,
			netTotal: 48,
			grandTotal: 48,
			dueBeforeDiscount: 48,
		},
		global: { mocks: { __: globalThis.__ } },
	})
}

describe("a code chosen online", () => {
	beforeEach(() => {
		server.call = vi.fn(async () => server.answer)
	})

	it("is checked with the customer of the sale and goes on it, the window staying closed", async () => {
		server.answer = {
			valid: true,
			coupon: { coupon_code: "RENTREE", discount_type: "Percentage", discount_percentage: 10, apply_on: "Grand Total" },
		}
		const wrapper = closedWindow()

		expect(await wrapper.vm.applyCode("RENTREE")).toBe("")
		const asked = server.call.mock.calls.find(([method]) => method === "validate")
		expect(asked[1]).toMatchObject({ coupon_code: "RENTREE", customer: "LEA" })
		expect(wrapper.emitted("discount-applied")[0][0]).toMatchObject({ code: "RENTREE", amount: 4.8 })
		expect(wrapper.emitted("update:modelValue")).toBeUndefined()
	})

	it("says why when it no longer counts, and leaves the sale as it was", async () => {
		server.answer = { valid: false, message: "This code has ended." }
		const wrapper = closedWindow()

		expect(await wrapper.vm.applyCode("ANCIEN")).toBe("This code has ended.")
		expect(wrapper.emitted("discount-applied")).toBeUndefined()
	})
})

describe("the page of the till", () => {
	const page = readFileSync(resolve(__dirname, "../../../pages/POSSale.vue"), "utf8")
	const body = page.match(/async function payAsChosenOnline\(choice\) \{[\s\S]*?\n\}/)[0]
	const wait = page.match(/const waitsForTheSite = ref\(null\);\nwatch\([\s\S]*?\n\);/)[0]
	const till = ({ coupon = "", pack = "", isOffline = false } = {}) => {
		const doors = {
			applyCode: vi.fn(async () => coupon),
			usePackage: vi.fn(async () => pack),
			warned: vi.fn(),
			offline: reactive({ isOffline }),
			// As useAppointment writes it: a fixture named `name` hid that the page read a field that does not exist (28.12.2026)
			cart: { appointment: { booking: "BK-1" } },
		}
		doors.pay = new Function(
			"nextTick",
			"invoiceCartRef",
			"couponDialogRef",
			"showWarning",
			"ref",
			"watch",
			"offlineStore",
			"cartStore",
			`${body}; ${wait}; return payAsChosenOnline`,
		)(async () => {}, { value: doors }, { value: doors }, doors.warned, ref, watch, doors.offline, doors.cart)
		return doors
	}
	const play = async (choice, answers) => {
		const doors = till(answers)
		await doors.pay(choice)
		return doors
	}

	it("uses the package on its line, or puts the code or the gift card on the sale", async () => {
		const packed = await play({ kind: "Package of sessions", package: "CPK-1", title: "5 cuts" })
		expect(packed.usePackage).toHaveBeenCalledWith("CPK-1")
		expect(packed.applyCode).not.toHaveBeenCalled()

		const carded = await play({ kind: "Gift card", code: "GC-1" })
		expect(carded.applyCode).toHaveBeenCalledWith("GC-1")
		expect(carded.usePackage).not.toHaveBeenCalled()
		expect(carded.warned).not.toHaveBeenCalled()
	})

	it("says what no longer counts, and does nothing for a customer who chose nothing", async () => {
		const refused = await play({ kind: "Package of sessions", package: "CPK-1", title: "5 cuts" }, { pack: "No session left" })
		expect(refused.warned).toHaveBeenCalledWith("5 cuts: No session left")

		const nothing = await play(null)
		expect(nothing.applyCode).not.toHaveBeenCalled()
		expect(nothing.usePackage).not.toHaveBeenCalled()
	})

	it("waits for the site while the till is cut off from it, then goes on the same appointment, once", async () => {
		const doors = await play({ kind: "Package of sessions", package: "CPK-1", title: "5 cuts" }, { isOffline: true })
		expect(doors.usePackage).not.toHaveBeenCalled()
		expect(doors.warned.mock.calls[0][0]).toMatch(/^5 cuts: The till is offline/)

		doors.offline.isOffline = false
		await nextTick()
		await nextTick()
		expect(doors.usePackage).toHaveBeenCalledTimes(1)
		doors.offline.isOffline = true
		await nextTick()
		doors.offline.isOffline = false
		await nextTick()
		await nextTick()
		expect(doors.usePackage).toHaveBeenCalledTimes(1)
	})

	it("is forgotten once another appointment is in the cart, or none", async () => {
		const doors = await play({ kind: "Promotional", code: "RENTREE" }, { isOffline: true })
		doors.cart.appointment = { booking: "BK-2" }
		doors.offline.isOffline = false
		await nextTick()
		await nextTick()
		expect(doors.applyCode).not.toHaveBeenCalled()
	})
})
