/**
 * //// Neoffice — added file (no upstream equivalent). The orders the kitchen has not received, to show to the cook in a cut and to settle afterwards (24.12.2026).
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s, args) => (Array.isArray(args) ? s.replace(/\{(\d+)\}/g, (_, i) => args[i]) : s)
})
vi.mock("@/components/NeoDrawer.vue", () => ({ default: { props: ["title"], template: "<div><h2>{{ title }}</h2><slot /><slot name='foot' /></div>" } }))
vi.mock("@/composables/useOrdersToSend", () => ({ nameOf: (order) => order.label, whyItCannotGo: () => "The kitchen may have it." }))
vi.mock("@/utils/offline/ordersToSend", () => ({ isTooOld: (order) => Boolean(order.old) }))

const { default: OrdersToSendDialog } = await import("../OrdersToSendDialog.vue")

const line = (row, item_name, more = {}) => ({ order_rows: [row], item_code: item_name, item_name, quantity: 1, kds_status: "Pending", ...more })
const order = (more = {}) => ({
	key: "t4:1",
	label: "T4",
	at: new Date(2026, 11, 24, 12, 38).getTime(),
	kitchenHas: {},
	cart: { lines: [line("a", "Soup", { quantity: 2, posa_special_instructions: "no salt" })] },
	...more,
})

let wrapper
const show = (props) => {
	wrapper = mount(OrdersToSendDialog, { props: { modelValue: true, orders: [order()], ...props }, global: { mocks: { __: globalThis.__ } } })
	return wrapper
}
const at = (name) => wrapper.find(`[data-test=${name}]`)
afterEach(() => wrapper?.unmount())

describe("the orders the kitchen has not received", () => {
	it("are read as they are to be cooked: the table, since when, each dish with its number and what goes with it", () => {
		show()
		expect(at("order-to-send").text()).toContain("T4")
		expect(at("order-to-send").text()).toContain("12:38")
		expect(at("dish-to-tell").text().replace(/\s+/g, " ")).toBe("2 × Soup no salt")
	})

	it("tell apart a course held back, a change, and a dish no longer wanted", () => {
		show({
			orders: [
				order({
					kitchenHas: { b: { name: "Beer", qty: 1, extras: [] }, c: { name: "Cola", qty: 1, extras: [] } },
					cart: { lines: [line("t", "Tart", { kds_status: "Waiting" }), line("b", "Beer", { posa_special_instructions: "no ice" })] },
				}),
			],
		})
		const told = wrapper.findAll("[data-test=dish-to-tell]").map((dish) => dish.text().replace(/\s+/g, " "))
		expect(told).toEqual(["1 × Tart Waiting", "1 × Beer Changed no ice", "1 × Cola Taken off"])
	})

	it("are only read while the network is cut, and sent from here once it is back", async () => {
		show({ offline: true })
		expect(at("send-order").exists()).toBe(false)

		await wrapper.setProps({ offline: false })
		await at("send-order").trigger("click")
		expect(wrapper.emitted("send")).toEqual([[order()]])
	})

	it("say why one stays: refused, held back by the server, or too old to leave by itself", async () => {
		show({ orders: [order({ refused: "Soup is sold out" })] })
		expect(at("why-it-stays").text()).toBe("Soup is sold out")
		await wrapper.setProps({ orders: [order({ why: "Your session has expired" })] })
		expect(at("why-it-stays").text()).toBe("Your session has expired")
		await wrapper.setProps({ orders: [order({ old: true })] })
		expect(at("why-it-stays").text()).toContain("only if it is still to be done")
		await wrapper.setProps({ orders: [order()] })
		expect(at("why-it-stays").exists()).toBe(false)
	})

	it("say of one that was sent and that nobody answered that the kitchen is to be asked, before it is told to cook it (25.12.2026)", async () => {
		show({ offline: true, orders: [order({ tried: true })] })
		expect(wrapper.get("h2").text()).toBe("Orders kept on this device")
		expect(at("why-it-stays").text()).toBe("Nobody answered when it was sent: ask the kitchen whether it has it.")
		await wrapper.setProps({ orders: [], paid: [order({ tried: true, sale: "pos_offline_1" })] })
		expect(at("why-it-stays").text()).toContain("ask the kitchen")
	})

	it("do not speak of the kitchen when they hold nothing for it: drinks served at the counter (25.12.2026)", async () => {
		const drinks = order({ tried: true, cart: { lines: [line("a", "Coffee", { served_there: true })] } })
		show({ orders: [drinks], paid: [order({ key: "paid", sale: "pos_offline_1", cart: drinks.cart })] })
		expect(wrapper.findAll("[data-test=order-to-send]")).toHaveLength(1)
		expect(at("dish-to-tell").exists()).toBe(false)
		expect(at("why-it-stays").exists()).toBe(false)

		await wrapper.setProps({ orders: [order({ cart: drinks.cart })] })
		await at("drop-order").trigger("click")
		expect(at("order-to-send").text()).toContain("Remove this order?")
		expect(at("order-to-send").text()).not.toContain("kitchen")
	})

	it("are opened, not sent, once their table was paid or cancelled at another device: the site would refuse them at every press (25.12.2026)", async () => {
		show({ orders: [order({ refused: "Paid meanwhile.", closed: true })] })
		expect(at("why-it-stays").text()).toBe("Paid meanwhile.")
		expect(at("send-order").exists()).toBe(false)
		expect(at("open-order").classes()).toContain("bg-gray-900")
		expect(at("drop-order").exists()).toBe(true)

		await wrapper.setProps({ orders: [order({ refused: "Soup is sold out" })] })
		expect(at("send-order").classes()).toContain("bg-gray-900")
		expect(at("open-order").classes()).not.toContain("bg-gray-900")
	})

	it("open from here, a takeaway too", async () => {
		show()
		await at("open-order").trigger("click")
		expect(wrapper.emitted("open")).toEqual([[order()]])
	})

	it("are not thrown away at one tap", async () => {
		show()
		await at("drop-order").trigger("click")
		expect(wrapper.emitted("drop")).toBeUndefined()
		await at("keep-order").trigger("click")
		expect(at("drop-order-for-good").exists()).toBe(false)

		await at("drop-order").trigger("click")
		await at("drop-order-for-good").trigger("click")
		expect(wrapper.emitted("drop")).toEqual([[order()]])
	})

	it("are not said to be unknown to the kitchen when one was sent and nobody answered: in the cut it stays, afterwards the site is asked", async () => {
		show({ offline: true, orders: [order({ tried: true })] })
		await at("drop-order").trigger("click")
		expect(at("order-to-send").text()).toContain("The kitchen may have it.")
		expect(at("order-to-send").text()).not.toContain("will never receive")
		expect(at("drop-order-for-good").exists()).toBe(false)
		expect(at("keep-order").exists()).toBe(true)

		await wrapper.setProps({ offline: false })
		expect(at("order-to-send").text()).toContain("Remove this order?")
		expect(at("order-to-send").text()).not.toContain("will never receive")
		await at("drop-order-for-good").trigger("click")
		expect(wrapper.emitted("drop")).toEqual([[order({ tried: true })]])
	})

	it("hold nothing back of an order that is paid: paying asks for every dish of it", () => {
		show({ orders: [], paid: [order({ key: "paid:1", sale: "pos_offline_1", cart: { lines: [line("t", "Tart", { kds_status: "Waiting" })] } })] })
		expect(at("dish-to-tell").text().replace(/\s+/g, " ")).toBe("1 × Tart")
	})

	it("tell the cook of one already paid too, with nothing to do about it here: it leaves with its sale", async () => {
		const paid = order({ key: "paid:1", sale: "pos_offline_1", label: "T7", at: order().at + 60000 })
		show({ offline: true, orders: [], paid: [paid, order({ key: "paid:2", sale: "pos_offline_2", cart: { lines: [] } })] })

		const cards = wrapper.findAll("[data-test=order-to-send]")
		expect(cards).toHaveLength(1)
		expect(cards[0].find("h3").text()).toBe("T7")
		expect(at("already-paid").text()).toBe("Paid")
		expect(at("dish-to-tell").text().replace(/\s+/g, " ")).toBe("2 × Soup no salt")
		expect(cards[0].find("button").exists()).toBe(false)

		await wrapper.setProps({ orders: [order()] })
		expect(wrapper.findAll("[data-test=order-to-send] h3").map((title) => title.text())).toEqual(["T4", "T7"])
		await wrapper.setProps({ orders: [], paid: [] })
		expect(wrapper.emitted("update:modelValue")).toEqual([[false]])
	})

	it("lead to the sales that wait too, and close by themselves when nothing is left", async () => {
		show({ sales: 2 })
		await at("see-the-sales").trigger("click")
		expect(wrapper.emitted("sales")).toHaveLength(1)

		await wrapper.setProps({ sales: 0 })
		expect(at("see-the-sales").exists()).toBe(false)
		await wrapper.setProps({ orders: [] })
		expect(wrapper.emitted("update:modelValue")).toEqual([[false]])
	})
})
