/**
 * //// Neoffice — added file (no upstream equivalent). The pass delivers each order with its own lines: a table can
 * //// hold two drafts, and the server delivers only lines of the invoice it is given (NeoResto lot 1, task 3).
 * //// Delivering a table's group sends one call per invoice; until then the group went out under its first order's
 * //// invoice with every order's lines, which the server now refuses whole.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn(async () => ({ status: "success" })))

vi.hoisted(() => {
	globalThis.__ = (s) => s
})

vi.mock("frappe-ui", () => ({ Button: { template: "<button @click=\"$emit('click')\"><slot /></button>" } }))
vi.mock("@/utils/apiWrapper", () => ({ call }))
const showError = vi.hoisted(() => vi.fn())
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError }) }))
const keep = vi.hoisted(() => vi.fn())
vi.mock("@/composables/useKeptPresses", () => ({ useKeptPresses: () => ({ keep }) }))

const { default: RunnerOrderCard } = await import("../RunnerOrderCard.vue")
const { undoNow } = (await import("@/composables/useUndoToast")).useUndoToast()

// A kitchen station's card: table T1 holds two orders, table T2 one
const STATION_CARD = {
	key: "kitchen",
	title: "Kitchen",
	subtitle: "4 items",
	stationColor: "#d68a59",
	creation: "2026-10-30 12:00:00",
	modified: "2026-10-30 12:00:00",
	items: [],
	tableGroups: [
		{
			tableName: "T1",
			invoiceName: "SINV-1",
			items: [
				{ name: "line-1a", item_name: "Soup", qty: 1, _invoiceName: "SINV-1" },
				{ name: "line-2a", item_name: "Steak", qty: 1, _invoiceName: "SINV-2" },
				{ name: "line-1b", item_name: "Bread", qty: 1, _invoiceName: "SINV-1" },
			],
		},
		{
			tableName: "T2",
			invoiceName: "SINV-3",
			items: [{ name: "line-3a", item_name: "Salad", qty: 1, _invoiceName: "SINV-3" }],
		},
	],
}

function delivered() {
	return call.mock.calls
		.filter(([method]) => method === "pos_next.api.restaurant.mark_items_delivered")
		.map(([, params]) => [params.invoice_name, JSON.parse(params.item_names)])
		.sort(([a], [b]) => a.localeCompare(b))
}

describe("the pass delivers each order with its own lines", () => {
	beforeEach(() => {
		call.mockClear()
	})

	it("delivers a table's group invoice by invoice", async () => {
		const wrapper = mount(RunnerOrderCard, {
			props: { card: STATION_CARD, viewMode: "station" },
			global: { mocks: { __: globalThis.__ } },
		})
		// The first table group's own "Deliver" (since task 38a-2 the card's main "Deliver" is the first button of the card, in the action row at the top)
		await wrapper.get('[data-test="group-deliver"]').trigger("click")
		await flushPromises()

		expect(delivered()).toEqual([
			["SINV-1", ["line-1a", "line-1b"]],
			["SINV-2", ["line-2a"]],
		])
	})

	it("delivers a whole station card invoice by invoice", async () => {
		const wrapper = mount(RunnerOrderCard, {
			props: { card: STATION_CARD, viewMode: "station" },
			global: { mocks: { __: globalThis.__ } },
		})
		await wrapper.vm.markDelivered()
		await flushPromises()

		expect(delivered()).toEqual([
			["SINV-1", ["line-1a", "line-1b"]],
			["SINV-2", ["line-2a"]],
			["SINV-3", ["line-3a"]],
		])
	})

	it("delivers a line that names no invoice with its group's", async () => {
		const wrapper = mount(RunnerOrderCard, {
			props: { card: STATION_CARD, viewMode: "station" },
			global: { mocks: { __: globalThis.__ } },
		})
		await wrapper.vm.deliverTableGroup({ tableName: "T9", invoiceName: "SINV-9", items: [{ name: "line-9" }] })
		await flushPromises()

		expect(delivered()).toEqual([["SINV-9", ["line-9"]]])
	})

	//// Neoffice — nobody answers (24.12.2026; composables/useKeptPresses.js)
	it("keeps each order's delivery on the tablet in a cut, and takes them all back together", async () => {
		const takeBack = vi.fn(() => true)
		keep.mockReturnValue(takeBack)
		call.mockRejectedValue(new TypeError("Failed to fetch"))
		const group = { ...STATION_CARD.tableGroups[0], items: STATION_CARD.tableGroups[0].items.map((item) => ({ ...item, item_code: item.item_name, kds_status: "Ready" })) }
		const wrapper = mount(RunnerOrderCard, {
			props: { card: { ...STATION_CARD, tableGroups: [group] }, viewMode: "station" },
			global: { mocks: { __: globalThis.__ } },
		})
		await wrapper.get('[data-test="group-deliver"]').trigger("click")
		await flushPromises()

		expect(keep.mock.calls.map(([press]) => press)).toEqual([
			{ order: "SINV-1", rows: ["line-1a", "line-1b"], status: "Delivered", carried: { "line-1a": 1, "line-1b": 1, "line-2a": 1 } },
			{ order: "SINV-2", rows: ["line-2a"], status: "Delivered", carried: { "line-1a": 1, "line-1b": 1, "line-2a": 1 } },
		])
		expect(wrapper.emitted("delivered")).toHaveLength(1)
		expect(showError).not.toHaveBeenCalled()

		call.mockClear()
		expect(await undoNow()).toBe(true)
		expect(takeBack).toHaveBeenCalledTimes(2)
		expect(call).not.toHaveBeenCalled()
	})
})
