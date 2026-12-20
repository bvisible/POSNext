/**
 * //// Neoffice — added file (no upstream equivalent). « Move the order of T3 to… » (asked on 20.12.2026): the tables of the restaurant to pick from, the free ones first,
 * //// a seated table that says what the order becomes there (« T7.1 »), a table being cleaned shown but not offered, the table the order is at left out. The header's « Move »
 * //// button exists only for a table whose order exists, and the composable refuses to move an order with lines not sent.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (text, args) => (args ? text.replace(/\{(\d+)\}/g, (_, at) => args[at]) : text)
})

const shown = vi.hoisted(() => ({ errors: [], successes: [] }))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showError: (m) => shown.errors.push(m), showSuccess: (m) => shown.successes.push(m) }),
}))
const apiCalls = vi.hoisted(() => [])
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method, args) => {
		apiCalls.push([method, args])
		return { label: "T7.1" }
	}),
}))

const cart = vi.hoisted(() => ({}))
vi.mock("@/stores/posCart", () => ({ usePOSCartStore: () => cart }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({ fetchFromNetwork: vi.fn() }) }))

const { default: MoveTableDialog } = await import("../MoveTableDialog.vue")
const { useMoveTable } = await import("@/composables/useMoveTable")

const TABLES = [
	{ name: "t3", table_name: "T3", status: "Occupied", order_summary: { notes_count: 1 } },
	{ name: "t7", table_name: "T7", status: "Occupied", order_summary: { notes_count: 1 } },
	{ name: "t2", table_name: "T2", status: "Empty", notes_count: 0 },
	{ name: "t5", table_name: "T5", status: "Occupied" },
	{ name: "t9", table_name: "T9", status: "Cleaning", notes_count: 0 },
]
let wrapper
afterEach(() => {
	wrapper?.unmount()
	wrapper = undefined
	document.body.innerHTML = ""
	shown.errors.length = shown.successes.length = apiCalls.length = 0
})

describe("the choice of the table an order moves to", () => {
	const show = (props = {}) => {
		wrapper = mount(MoveTableDialog, { props: { from: "t3", label: "T3", tables: TABLES, ...props }, global: { mocks: { __: globalThis.__ } }, attachTo: document.body })
		return wrapper
	}
	const part = (name) => wrapper.find(`[data-test="${name}"]`)

	it("names the table the order is at, and leaves that table out", () => {
		show()
		expect(part("move-table-title").text()).toBe("Move the order of T3 to…")
		expect(part("move-to-t3").exists()).toBe(false)
	})

	it("offers the free tables first, then the seated ones, and says what the order becomes on a seated table", () => {
		show()
		const order = wrapper.findAll("[data-test^='move-to-']").map((b) => b.attributes("data-test"))
		expect(order).toEqual(["move-to-t2", "move-to-t9", "move-to-t5", "move-to-t7"])
		expect(part("move-to-t2").text()).toContain("Free")
		expect(part("move-to-t7").text()).toContain("Becomes T7.1")
		// Seated with no summary yet: never shown as free
		expect(part("move-to-t5").text()).not.toContain("Free table")
	})

	it("shows a table being cleaned but does not offer it", async () => {
		show()
		expect(part("move-to-t9").attributes("disabled")).toBeDefined()
		await part("move-to-t9").trigger("click")
		expect(wrapper.emitted("pick")).toBeUndefined()
	})

	it("says which table was picked, and that nothing moved when it is cancelled", async () => {
		show()
		await part("move-to-t7").trigger("click")
		expect(wrapper.emitted("pick")).toEqual([["t7"]])
		await part("move-table-cancel").trigger("click")
		expect(wrapper.emitted("cancel")).toHaveLength(1)
	})
})

describe("the move of an order", () => {
	function cartAt(table, draft, unsent = false) {
		Object.assign(cart, {
			restaurantTable: table,
			currentDraftId: draft,
			hasUnsentChanges: unsent,
			isTakeaway: false,
			markChangesSent: vi.fn(),
			clearCart: vi.fn(),
		})
		return cart
	}

	it("is offered only for a table whose order exists", () => {
		cartAt({ name: "t3" }, null)
		expect(useMoveTable().canMove.value).toBe(false)
		cartAt({ name: "t3" }, "SINV-1")
		expect(useMoveTable().canMove.value).toBe(true)
	})

	it("refuses to move an order that holds lines not sent, and says why", () => {
		cartAt({ name: "t3" }, "SINV-1", true)
		const move = useMoveTable()
		move.ask()
		expect(move.asking.value).toBe(false)
		expect(shown.errors[0]).toBe("Send the new lines to the kitchen first, then move the order.")
	})

	it("moves the order on the server, says so, and leaves the table", async () => {
		const cart = cartAt({ name: "t3" }, "SINV-1")
		const move = useMoveTable()
		move.ask()
		expect(move.asking.value).toBe(true)

		await move.pick("t7")

		expect(apiCalls).toEqual([["pos_next.api.restaurant.move_order_to_table", { invoice: "SINV-1", table: "t7" }]])
		expect(shown.successes[0]).toBe("Order moved to T7.1. The kitchen is told.")
		expect(cart.clearCart).toHaveBeenCalled()
		expect(move.asking.value).toBe(false)
	})
})
