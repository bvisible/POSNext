/**
 * //// Neoffice — added file (no upstream equivalent). A waiter's phone that sleeps or loses its network misses the signals of the floor
 * //// (asked on 20.12.2026: « les pads ne se rafraîchissent pas »). Two things made it permanent: the connection gave up after 3 (or 5)
 * //// attempts and never came back, and the floor read again only on a signal. Now the connection keeps trying, and the floor reads again
 * //// when it comes back, when the page is looked at again and at a slow pace, as the kitchen's screens do (followLiveReading).
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const here = path.dirname(new URL(import.meta.url).pathname)
const src = (file) => readFileSync(path.join(here, "..", "..", "..", file), "utf8")

describe("the connection that brings the signals", () => {
	it("never gives up while the page is open", () => {
		expect(src("socket.js")).toMatch(/reconnectionAttempts:\s*Infinity/)
		expect(src("realtime.js")).toMatch(/reconnectionAttempts:\s*Infinity/)
	})
})

describe("the floor", () => {
	const floor = src("components/pos/FloorPlanEditor.vue")

	it("reads again when the connection comes back, when looked at again, and at a slow pace", () => {
		expect(floor).toContain("followLiveReading({ socket: floorSocket")
		expect(floor).toContain("read: readTheFloorAgain")
		expect(floor).toContain("restaurantStore.fetchTables()")
	})

	it("lets go of its own listeners only: a bare off() removed those of every screen of the page", () => {
		for (const event of ["table_update", "kds_update", "takeaway_update"]) {
			expect(floor).not.toContain(`floorSocket.off("${event}")`)
		}
		expect(floor).toContain('floorSocket.off("kds_update", onKdsUpdate)')
		expect(floor).toContain("stopFollowingTheFloor?.()")
	})
})
