/**
 * //// Neoffice — added file (no upstream equivalent). What waits at the stations that open over the till, read once for the whole till (Daniel, 17.12.2026).
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())
const follow = vi.hoisted(() => vi.fn())
vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/socket", () => ({ initSocket: () => null }))
vi.mock("@/utils/followLiveReading", () => ({ followLiveReading: follow }))
vi.mock("../restaurant", () => ({ useRestaurantStore: () => ({ ofTheRestaurant: () => ({ restaurant: "The Bistro" }) }) }))

const { useStationWatchStore } = await import("../stationWatch")

const ORDERS = [
	{ name: "A", items: [{ preparation_station: "BAR", kds_status: "Pending" }] },
	{ name: "B", items: [{ preparation_station: "BAR", kds_status: "Pending" }, { preparation_station: "KIT", kds_status: "Pending" }] },
	{ name: "C", items: [{ preparation_station: "BAR", kds_status: "Preparing" }] },
]
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

let store
let stopFollowing
beforeEach(() => {
	setActivePinia(createPinia())
	call.mockReset()
	call.mockResolvedValue(ORDERS)
	stopFollowing = vi.fn()
	follow.mockReset()
	follow.mockReturnValue(stopFollowing)
	store = useStationWatchStore()
})

describe("the stations watched from the till", () => {
	it("reads the orders of the till's restaurant once and counts what waits at each station", async () => {
		store.watch(["BAR", "KIT"])
		await flush()

		expect(call).toHaveBeenCalledTimes(1)
		expect(call.mock.calls[0][0]).toBe("pos_next.api.restaurant.get_kds_orders")
		expect(call.mock.calls[0][1]).toMatchObject({ restaurant: "The Bistro" })
		expect(store.waiting).toEqual({ BAR: 2, KIT: 1 })
	})

	it("follows the server's signals while it watches, and stops following when it stops", () => {
		store.watch(["BAR"])
		expect(follow).toHaveBeenCalledTimes(1)
		expect(follow.mock.calls[0][0].events).toEqual(["kds_update"])

		store.stop()
		expect(stopFollowing).toHaveBeenCalledTimes(1)
		expect(store.waiting).toEqual({})
	})

	it("watching the same stations again changes nothing, another list starts over", async () => {
		store.watch(["BAR"])
		store.watch(["BAR"])
		expect(follow).toHaveBeenCalledTimes(1)

		store.watch(["BAR", "KIT"])
		await flush()
		expect(stopFollowing).toHaveBeenCalledTimes(1)
		expect(follow).toHaveBeenCalledTimes(2)
	})

	it("reads nothing when no station is watched", () => {
		store.watch([])

		expect(call).not.toHaveBeenCalled()
		expect(follow).not.toHaveBeenCalled()
	})

	it("keeps the last count when a reading fails", async () => {
		store.watch(["BAR"])
		await flush()
		call.mockRejectedValue(new Error("down"))
		await store.read()

		expect(store.waiting).toEqual({ BAR: 2 })
	})

	it("opens and closes the panel of a station, and counts again when it closes", async () => {
		store.watch(["BAR"])
		await flush()
		call.mockClear()

		store.openPanel("BAR")
		expect(store.panel).toBe("BAR")

		vi.useFakeTimers()
		store.closePanel()
		expect(store.panel).toBe(null)
		expect(call).toHaveBeenCalledTimes(1)
		await vi.advanceTimersByTimeAsync(1600)
		expect(call).toHaveBeenCalledTimes(2)
		vi.useRealTimers()
	})
})
