/**
 * //// Neoffice — added file (no upstream equivalent). The till keeps the open orders of its tables each time its floor was read (composables/useOrdersForACut, 24.12.2026).
 * @vitest-environment jsdom
 */
import { enableAutoUnmount, mount } from "@vue/test-utils"
import { defineComponent, h, nextTick, reactive } from "vue"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const asked = vi.hoisted(() => [])
const shelf = vi.hoisted(() => ({ stamps: async () => ({ A: "s1" }), keep: vi.fn(async () => {}), heard: vi.fn(async () => {}) }))
const server = vi.hoisted(() => ({ answer: null }))
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method, args) => {
		asked.push([method, args])
		return server.answer(args)
	}),
}))
vi.mock("@/utils/offline/serviceStore", () => ({ ordersShelf: shelf }))
const restaurant = reactive({ isEnabled: true, tables: [] })
const shift = reactive({ profileName: "Till" })
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => restaurant }))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => shift }))

const { useOrdersForACut } = await import("../useOrdersForACut")

enableAutoUnmount(afterEach)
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
		shelf.keep.mockReset().mockResolvedValue()
		server.answer = () => ({ open: {}, orders: {}, more: false })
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

	// Seen on screen on 25.12.2026: the question waits for the floor to be quiet, and left without a till once the session was closed, or once the person had signed out
	it("are not asked for when the till is closed before the wait is over", async () => {
		page()
		restaurant.tables = [{ name: "t1" }]
		await vi.advanceTimersByTimeAsync(1000)
		shift.profileName = undefined
		await vi.advanceTimersByTimeAsync(20000)

		expect(asked).toEqual([])
	})

	it("are not asked for further once the till is closed between two answers", async () => {
		server.answer = () => ({ open: { B: "s2", C: "s3" }, orders: { B: { table: "t1", answer: {} } }, more: true })
		shelf.keep.mockImplementationOnce(async () => {
			shift.profileName = undefined
		})
		page()
		restaurant.tables = [{ name: "t1" }]
		await vi.advanceTimersByTimeAsync(20000)

		expect(asked.map(([, args]) => args.pos_profile)).toEqual(["Till"])
	})

	it("are those of the till that is open: what comes back for the one before is not kept", async () => {
		const answers = { Till: { open: { B: "s2" }, orders: {}, more: false }, Terrace: { open: { T: "s9" }, orders: {}, more: false } }
		server.answer = async ({ pos_profile }) => {
			if (pos_profile === "Till") await new Promise((answered) => setTimeout(answered, 5000))
			return answers[pos_profile]
		}
		page()
		restaurant.tables = [{ name: "t1" }]
		await vi.advanceTimersByTimeAsync(3000)
		shift.profileName = "Terrace"
		await vi.advanceTimersByTimeAsync(20000)

		expect(asked.map(([, args]) => args.pos_profile)).toEqual(["Till", "Terrace"])
		expect(shelf.keep.mock.calls.map(([open]) => open)).toEqual([{ T: "s9" }])
	})

	it("are not kept when the till was closed before the answer", async () => {
		server.answer = async () => {
			await new Promise((answered) => setTimeout(answered, 5000))
			return { open: { B: "s2" }, orders: {}, more: false }
		}
		page()
		restaurant.tables = [{ name: "t1" }]
		await vi.advanceTimersByTimeAsync(3000)
		shift.profileName = undefined
		await vi.advanceTimersByTimeAsync(20000)

		expect(asked).toHaveLength(1)
		expect(shelf.keep).not.toHaveBeenCalled()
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
