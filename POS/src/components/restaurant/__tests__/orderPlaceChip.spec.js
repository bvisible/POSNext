/**
 * //// Neoffice — added file (no upstream equivalent). The sign of an order that is not from the server: validated here and not sent, or read before the network was cut (24.12.2026).
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { reactive, ref } from "vue"

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (_, i) => args[i]) : s)
})
const cart = reactive({ keptOrder: null, readFromTheDevice: null })
const list = ref([])
vi.mock("@/stores/posCart", () => ({ usePOSCartStore: () => cart }))
vi.mock("@/composables/useOrdersToSend", () => ({ useOrdersToSend: () => ({ list }) }))
vi.mock("@/utils/offline/ordersToSend", () => ({ isTooOld: (order) => Boolean(order.old) }))

const { default: OrderPlaceChip } = await import("../OrderPlaceChip.vue")

const AT = new Date(2026, 11, 24, 12, 38).getTime()
let wrapper
const chip = () => {
	wrapper = mount(OrderPlaceChip, { global: { mocks: { __: globalThis.__ } } })
	return wrapper.find("[data-test=order-place]")
}
const words = async () => {
	await wrapper.get("[data-test=order-place]").trigger("click")
	return wrapper.get("[data-test=order-place-words]").text()
}
beforeEach(() => {
	Object.assign(cart, { keptOrder: null, readFromTheDevice: null })
	list.value = []
})
afterEach(() => wrapper?.unmount())

describe("the sign of an order that is not from the server", () => {
	it("is not there for an order of the server", () => {
		expect(chip().exists()).toBe(false)
	})

	it("says that an order validated here was not sent, and at a tap that the kitchen has received nothing", async () => {
		cart.keptOrder = { key: "t4:1", at: AT }
		expect(chip().text()).toBe("Not sent")
		expect(await words()).toContain("Validated at 12:38, on this device only: the kitchen has received nothing.")
	})

	it("does not speak of the kitchen for an order that holds nothing for it: drinks served at the counter (25.12.2026)", async () => {
		const coffee = { order_rows: ["a"], item_code: "coffee", item_name: "Coffee", quantity: 1, kds_status: "Pending", served_there: true }
		cart.keptOrder = { key: "c1:1", at: AT, kitchenHas: {}, cart: { lines: [coffee] } }
		chip()
		expect(await words()).toBe("Validated at 12:38, on this device only. It leaves by itself once the network is back.")
	})

	it("does not say so of one that was sent and whose answer was lost: the kitchen may have it (25.12.2026)", async () => {
		cart.keptOrder = { key: "t4:1", at: AT, tried: true }
		expect(chip().text()).toBe("No answer")
		const said = await words()
		expect(said).toContain("Validated at 12:38, nobody answered: ask the kitchen whether it has it.")
		expect(said).not.toContain("received nothing")
	})

	it("follows what became of it since it was opened: refused, with the reason", async () => {
		cart.keptOrder = { key: "t4:1", at: AT }
		chip()
		list.value = [{ key: "t4:1", at: AT, refused: "Soup is sold out." }]
		await wrapper.vm.$nextTick()
		expect(wrapper.get("[data-test=order-place]").classes()).toContain("text-red-800")
		expect(await words()).toBe("The server refused this order: Soup is sold out. Change it and validate it again.")
	})

	it("says what holds back an order the server would take, and one too old to leave by itself", async () => {
		cart.keptOrder = { key: "t4:1", at: AT, why: "Your session has expired" }
		chip()
		expect(await words()).toContain("Your session has expired")
		wrapper.unmount()

		cart.keptOrder = { key: "t4:1", at: AT, old: true }
		chip()
		expect(await words()).toContain("Validate it again if it is still to be done.")
	})

	it("says since when an order is known that was read before the cut, or that it never was", async () => {
		cart.readFromTheDevice = { at: AT }
		expect(chip().text()).toBe("Read at 12:38")
		wrapper.unmount()

		cart.readFromTheDevice = { at: null }
		expect(chip().text()).toBe("Order not on this device")
		expect(await words()).toContain("What you add joins it")
	})
})
