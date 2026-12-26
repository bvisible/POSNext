/**
 * //// Neoffice — added file (no upstream equivalent). The window of the sales kept on this device says which table a sale is of, and why the server refused it (24.12.2026).
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { afterEach, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s, args) => (Array.isArray(args) ? s.replace(/\{(\d+)\}/g, (_, i) => args[i]) : s)
})
vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot name='prefix' /><slot /></button>" },
	Dialog: { props: ["modelValue"], template: "<div v-if='modelValue'><slot name='body-content' /><slot name='actions' /></div>" },
}))

vi.mock("@/utils/offline/waitingForColleagues", () => ({ namesOf: async (rows) => Object.fromEntries(rows.map(({ user }) => [user, "Ana Martin"])) }))

const { default: OfflineInvoicesDialog } = await import("../OfflineInvoicesDialog.vue")

const sale = (id, more = {}) => ({ id, offline_id: `pos_offline_${id}`, timestamp: Date.now(), retry_count: 0, data: { customer: "Walk-in", items: [{}], grand_total: 9.5, ...more.data }, ...more.row })

let wrapper
let isOffline = false
let byAManager = false
async function show(...pendingInvoices) {
	wrapper = mount(OfflineInvoicesDialog, {
		props: { modelValue: false, isOffline, byAManager, pendingInvoices, tables: [{ name: "lqs1", table_name: "T4" }] },
		global: { mocks: { __: globalThis.__ } },
	})
	await wrapper.setProps({ modelValue: true })
	await new Promise((resolve) => setTimeout(resolve))
	return wrapper.findAll("h4").map((title) => title.text())
}
const why = () => wrapper.findAll("[data-test=why-refused]").map((line) => line.text())
afterEach(() => wrapper?.unmount())

it("names the table of a sale, or its number to take away, before the customer", async () => {
	expect(await show(sale(1, { data: { restaurant_table: "lqs1" } }), sale(2, { data: { takeaway_number: "T-031" } }), sale(3))).toEqual(["T4 · Walk-in", "T-031 · Walk-in", "Walk-in"])
	expect(why()).toEqual([])
})

it("says of a sale without a number yet that it is taken away, and nothing of a table it does not know", async () => {
	expect(await show(sale(1, { data: { takeaway_number: "T-???" } }), sale(2, { data: { restaurant_table: "gone" } }))).toEqual(["Takeaway · Walk-in", "Walk-in"])
})

it("says why the server refused one, and no longer how many times beside it", async () => {
	await show(sale(1), sale(2, { row: { retry_count: 3, error: "The order this sale pays was already paid or cancelled." } }), sale(3, { row: { retry_count: 2 } }))

	expect(why()).toEqual(["The order this sale pays was already paid or cancelled."])
	expect(wrapper.text().match(/\d failed/g)).toEqual(["2 failed"])
})

it("promises that they leave once the network is back while it is cut, not when it is there", async () => {
	const promise = "These invoices will be submitted when you're back online"
	await show(sale(1))
	expect(wrapper.text()).not.toContain(promise)
	wrapper.unmount()

	isOffline = true
	await show(sale(1))
	expect(wrapper.text()).toContain(promise)
	isOffline = false
})

// The cash of a sale is in the drawer: it is its cashier's to change or to delete, or a till manager's (26.12.2026). Everybody reads it, prints it and sends it
it("offers to change a sale and to delete it to its cashier and to a till manager, and says to the others who can, once", async () => {
	document.cookie = "user_id=bea%40example.com; path=/"
	const three = [sale(1, { row: { user: "ana@example.com" } }), sale(2, { row: { user: "bea@example.com" } }), sale(3)]
	const offered = () => ["Edit Invoice", "Delete", "View Details", "Print receipt"].map((title) => wrapper.findAll(`button[title="${title}"]`).length)
	const whose = () => wrapper.findAll("[data-test=whose-it-is]").map((line) => line.text())
	await show(...three)
	expect(offered()).toEqual([1, 1, 3, 3])
	expect(wrapper.text()).toContain("Sync All")
	expect(whose()).toEqual(["Only the cashier who made this sale or a till manager can change it or delete it.", "This sale does not say who made it: only a till manager can change it or delete it."])
	expect(wrapper.text()).not.toContain("Ana Martin")
	expect(wrapper.text()).not.toContain("ana@example.com")
	wrapper.unmount()

	byAManager = true
	await show(...three)
	expect(offered()).toEqual([3, 3, 3, 3])
	expect(whose()).toEqual([])
	expect(wrapper.text().match(/Sale made by .*? Martin/g)).toEqual(["Sale made by Ana Martin"])
	byAManager = false
})
