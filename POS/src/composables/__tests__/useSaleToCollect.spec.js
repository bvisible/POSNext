//// Neoffice — added file (no upstream equivalent). A sale two tills may hold (the appointment of a salon, the cart of a customer's phone) is asked of the site before any money moves
//// (composables/useSaleToCollect.js, 28.12.2026).
import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { reactive } from "vue"

vi.hoisted(() => {
	globalThis.__ = (s, args) => s.replace(/{(\d+)}/g, (_, n) => args?.[n] ?? _)
})
const fx = vi.hoisted(() => ({ cart: null, call: null, takeBack: null, offline: { isOffline: false } }))
vi.mock("@/stores/posCart", () => ({ usePOSCartStore: () => fx.cart }))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Salon till" }) }))
vi.mock("@/utils/apiWrapper", () => ({ call: (...args) => fx.call(...args) }))
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: fx.offline }))
vi.mock("@/composables/useShopCart", () => ({ useShopCart: () => ({ takeBack: (...args) => fx.takeBack(...args) }) }))

const { alreadyCollected, isAlreadyCollectedError, useSaleToCollect } = await import("../useSaleToCollect")
const source = (path) => readFileSync(new URL(path, import.meta.url), "utf8")

const COLLECTED = "This sale was already collected by Lea (14:05): invoice FA-1."

describe("a sale another till may have collected", () => {
	beforeEach(() => {
		fx.cart = reactive({
			appointment: { booking: "BKG-1" },
			shopCart: null,
			shopCartInvoice: "FA-1",
			guestPaidAmount: 0,
			collectedUnbookedTotal: 0,
			begunCheckout: () => null,
			$patch: (values) => Object.assign(fx.cart, values),
		})
		fx.call = vi.fn(async () => ({ state: "open", paid_amount: 0 }))
		fx.takeBack = vi.fn(async () => ({ guestPaidAmount: 40 }))
		fx.offline.isOffline = false
	})

	it("is asked by its name, and goes on when it is still to collect", async () => {
		expect(await useSaleToCollect().check()).toEqual({ why: "", paidSince: false })
		expect(fx.call).toHaveBeenCalledWith("pos_next.api.invoices.sale_to_collect", { name: "FA-1", pos_profile: "Salon till" })
	})

	it("is not collected again, and the site says by whom it was", async () => {
		fx.call = vi.fn(async () => ({ state: "collected", why: COLLECTED }))
		expect(await useSaleToCollect().check()).toEqual({ why: COLLECTED, paidSince: false, gone: false })
	})

	it("is not said collected when a colleague cancelled it", async () => {
		const why = "This sale no longer exists: it was cancelled or made again meanwhile."
		fx.call = vi.fn(async () => ({ state: "gone", why }))
		const { gone, ...said } = await useSaleToCollect().check()
		expect(said).toEqual({ why, paidSince: false })
		expect(alreadyCollected(fx.cart, why, gone).title).toBe("This appointment can no longer be collected")
		fx.cart.appointment = null
		expect(alreadyCollected(fx.cart, why, gone).title).toBe("This sale can no longer be collected")
		// The page hands it over
		expect(source("../../pages/POSSale.vue")).toMatch(/alreadyCollected\(cartStore, why, gone\)/)
	})

	it("is asked for a phone's cart too, never for any other sale", async () => {
		fx.cart.appointment = null
		await useSaleToCollect().check()
		expect(fx.call).not.toHaveBeenCalled()

		fx.cart.shopCart = { code: "K7Q-24M", invoice: "FA-1" }
		await useSaleToCollect().check()
		expect(fx.call).toHaveBeenCalledTimes(1)
	})

	it("counts what the customer has paid on her phone since the cart was taken over", async () => {
		Object.assign(fx.cart, { appointment: null, shopCart: { code: "K7Q-24M", invoice: "FA-1" } })
		fx.call = vi.fn(async () => ({ state: "open", paid_amount: 40 }))

		expect(await useSaleToCollect().check()).toEqual({ why: "", paidSince: true })
		expect(fx.takeBack).toHaveBeenCalledWith(expect.objectContaining({ code: "K7Q-24M", invoice: "FA-1", paid_amount: 0 }))
		expect(fx.cart.guestPaidAmount).toBe(40)

		// Known now: the next try goes on
		expect(await useSaleToCollect().check()).toEqual({ why: "", paidSince: false })
	})

	it("waits for nobody: no network, no answer, or a payment sent again as it was", async () => {
		fx.offline.isOffline = true
		expect((await useSaleToCollect().check()).why).toBe("")
		fx.offline.isOffline = false
		fx.cart.begunCheckout = () => ({ key: "k" })
		expect((await useSaleToCollect().check()).why).toBe("")
		expect(fx.call).not.toHaveBeenCalled()

		fx.cart.begunCheckout = () => null
		fx.call = vi.fn(() => new Promise(() => {}))
		expect((await useSaleToCollect({ waitAtMost: 20 }).check()).why).toBe("")
		fx.call = vi.fn(async () => Promise.reject(new Error("502")))
		expect((await useSaleToCollect().check()).why).toBe("")
	})

	it("says what happened and what to do of the cart, and that nothing was collected only when it is so", () => {
		expect(alreadyCollected(fx.cart, COLLECTED)).toEqual({
			title: "Appointment already collected",
			message: `${COLLECTED} Nothing was collected here. Empty this cart. An article you added to it is sold on its own.`,
		})
		fx.cart.collectedUnbookedTotal = 20
		expect(alreadyCollected(fx.cart, COLLECTED).message).not.toContain("Nothing was collected here.")
		expect(isAlreadyCollectedError({ exc_type: "SaleAlreadyCollectedError" })).toBe(true)
		expect(isAlreadyCollectedError({ exc_type: "ValidationError" })).toBe(false)
	})

	it("is asked before the payment window opens, and again before a terminal charges", () => {
		const page = source("../../pages/POSSale.vue")
		const opens = page.slice(page.indexOf("async function openThePaymentWindow"), page.indexOf("async function openThePaymentWindow") + 2600)
		expect(opens).toMatch(/await saleToCollect\.check\(\)/)
		expect(opens.indexOf("saleToCollect.check()")).toBeLessThan(opens.indexOf("showPaymentDialog"))
		expect(page).toMatch(/isAlreadyCollectedError\(error\)/)

		const payment = source("../../components/sale/PaymentDialog.vue")
		const starts = payment.slice(payment.indexOf("async function onTerminalStart"), payment.indexOf("async function onTerminalStart") + 3500)
		expect(starts.indexOf("saleToCollect.check()")).toBeGreaterThan(0)
		expect(starts.indexOf("saleToCollect.check()")).toBeLessThan(starts.indexOf("startTerminalIntent"))
	})
})
