/**
 * //// Neoffice — added file (no upstream equivalent). The till keeps the open orders of its tables each time its floor was read (composables/useOrdersForACut, 24.12.2026).
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { defineComponent, h, nextTick, reactive } from "vue"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const asked = vi.hoisted(() => [])
const shelf = vi.hoisted(() => ({ stamps: async () => ({ A: "s1" }), keep: vi.fn(async () => {}) }))
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method, args) => {
		asked.push([method, args])
		return { open: {}, orders: {}, more: false }
	}),
}))
vi.mock("@/utils/offline/serviceStore", () => ({ ordersShelf: shelf }))
const restaurant = reactive({ isEnabled: true, tables: [] })
const shift = reactive({ profileName: "Till" })
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => restaurant }))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => shift }))

const { useOrdersForACut } = await import("../useOrdersForACut")

const page = () =>
	mount(
		defineComponent({
			setup() {
				useOrdersForACut()
				return () => h("div")
			},
		}),
	)

describe("the open orders kept for a cut", () => {
	beforeEach(() => {
		vi.useFakeTimers()
		asked.length = 0
		Object.assign(restaurant, { isEnabled: true, tables: [] })
		shift.profileName = "Till"
	})
	afterEach(() => vi.useRealTimers())

	it("are asked for once the floor was read, for this till, with what the device has", async () => {
		const till = page()
		restaurant.tables = [{ name: "t1" }]
		await nextTick()
		restaurant.tables = [{ name: "t1", status: "Occupied" }]
		await vi.advanceTimersByTimeAsync(3000)

		expect(asked).toEqual([["pos_next.api.restaurant.get_orders_for_a_cut", { pos_profile: "Till", known: { A: "s1" } }]])
		// With the moment it was asked: what this till saved since then is newer
		expect(shelf.keep).toHaveBeenCalledWith({}, {}, expect.any(Number))
		till.unmount()
	})

	it("are not asked for in a shop, nor before a till is open", async () => {
		const till = page()
		restaurant.isEnabled = false
		restaurant.tables = [{ name: "t1" }]
		await vi.advanceTimersByTimeAsync(20000)
		restaurant.isEnabled = true
		shift.profileName = null
		restaurant.tables = [{ name: "t2" }]
		await vi.advanceTimersByTimeAsync(20000)

		expect(asked).toEqual([])
		till.unmount()
	})

	it("are not asked for any more once the page is left", async () => {
		const till = page()
		restaurant.tables = [{ name: "t1" }]
		await nextTick()
		till.unmount()
		await vi.advanceTimersByTimeAsync(20000)

		expect(asked).toEqual([])
	})
})
