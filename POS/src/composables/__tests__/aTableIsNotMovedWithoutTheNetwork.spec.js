/**
 * //// Neoffice — added file (no upstream equivalent). « Move » in a cut: the waiter is told at once, not after he chose the table (24.12.2026).
 */
import { beforeEach, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s) => s
})
const network = vi.hoisted(() => ({ isOffline: false }))
const said = vi.hoisted(() => [])
const cart = vi.hoisted(() => ({ currentDraftId: "SINV-1", restaurantTable: { name: "t4" }, isTakeaway: false, hasUnsentChanges: false }))
vi.mock("@/utils/offline/offlineState", () => ({ offlineState: network }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showError: (text) => said.push(text), showSuccess: vi.fn(), showWarning: (text) => said.push(text) }) }))
vi.mock("@/stores/posCart", () => ({ usePOSCartStore: () => cart }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({ fetchFromNetwork: vi.fn() }) }))
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn() }))

const { useMoveTable } = await import("../useMoveTable")

beforeEach(() => {
	said.length = 0
	network.isOffline = false
})

it("asks for the other table while the server is there", () => {
	const move = useMoveTable()
	move.ask()
	expect(move.asking.value).toBe(true)
	expect(said).toEqual([])
})

it("says that the site cannot be reached, and asks for no table, in a cut", () => {
	network.isOffline = true
	const move = useMoveTable()
	move.ask()
	expect(move.asking.value).toBe(false)
	expect(said).toEqual(["The till could not reach the site."])
})
