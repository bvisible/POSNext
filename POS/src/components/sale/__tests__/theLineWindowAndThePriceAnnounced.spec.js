/**
 * //// Neoffice — added file (no upstream equivalent). The window of a line sold at the price announced at booking (utils/announcedPrice.js, 28.12.2026): opened and confirmed it changes nothing,
 * //// whatever decimals the discount has, and a price typed there is the price asked, not that price less the discount that made the announced one.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

const said = vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? String(s).replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s)
	return { errors: [] }
})
vi.mock("frappe-ui", () => ({
	Button: { props: ["variant", "disabled"], emits: ["click"], template: "<button :disabled='disabled' @click=\"$emit('click')\"><slot /></button>" },
	FeatherIcon: { template: "<i />" },
	createResource: () => ({ submit: vi.fn() }),
}))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: (message) => said.errors.push(message), showWarning: vi.fn() }),
}))
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({ allowItemDiscount: true, allowUserToEditRate: true, maxDiscountAllowed: 0, enableSalesPersons: false, settings: {} }),
}))
vi.mock("@/stores/posOffers", () => ({ usePOSOffersStore: () => ({ availableOffers: [] }) }))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ currentProfile: null }) }))
vi.mock("@/stores/serialNumber", () => ({ useSerialNumberStore: () => ({ returnSerials: vi.fn() }) }))
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn(async () => ({})) }))
vi.mock("@/utils/stockValidator", () => ({ getItemStock: vi.fn() }))
vi.mock("@/utils/salesPersonsList", () => ({ loadSalesPersonsForProfile: vi.fn(async () => []) }))

const { default: EditItemDialog } = await import("../EditItemDialog.vue")
const { holdAtTheAnnouncedPrice } = await import("@/utils/announcedPrice")

// Listed at 65.00, announced at 52.35: 19.4615… % off
function held(extra = {}) {
	const line = { item_code: "CUT", item_name: "Cut", rate: 65, price_list_rate: 65, announced_price: 52.35, quantity: 1, uom: "Nos", stock_uom: "Nos", discount_percentage: 0, discount_amount: 0, ...extra }
	holdAtTheAnnouncedPrice(line)
	return line
}
const open = (item) =>
	mount(EditItemDialog, {
		props: { modelValue: true, item, currency: "CHF" },
		global: { mocks: { __: globalThis.__ }, stubs: { teleport: true, SelectInput: true } },
	})
const numbers = (wrapper) => wrapper.findAll("input[type=number]")
const rate = (wrapper) => numbers(wrapper).find((input) => input.element.value === "65")
const discount = (wrapper) => numbers(wrapper).find((input) => input.element.value === "19.46")
const confirmed = async (wrapper) => {
	await wrapper.findAll("button").find((button) => button.text() === "Update Item").trigger("click")
	const { rate: price, discount_percentage, discount_amount, discount_source } = wrapper.emitted("update-item")[0][0]
	return [price, discount_percentage, discount_amount, discount_source]
}

describe("the window of a line held at the price announced", () => {
	beforeEach(() => {
		setActivePinia(createPinia())
		said.errors.length = 0
	})

	it("gives the line back as it was, an offer of today on it or not", async () => {
		for (const line of [held(), held({ pricing_rules: "TODAY", discount_percentage: 10 })]) {
			expect(await confirmed(open(line))).toEqual([65, line.discount_percentage, 0, ""])
		}
		expect(said.errors).toEqual([])
	})

	it("takes a price typed as the price asked", async () => {
		const wrapper = open(held())
		await rate(wrapper).setValue(60)

		expect(wrapper.text()).toContain("60.00")
		expect(await confirmed(wrapper)).toEqual([60, 0, 0, ""])
	})

	it("takes a discount typed as the cashier's, on the price it starts from", async () => {
		const wrapper = open(held())
		await discount(wrapper).setValue(5)
		expect(await confirmed(wrapper)).toEqual([65, 5, 0, "manual_discount"])

		const both = open(held())
		await discount(both).setValue(5)
		await rate(both).setValue(60)
		expect(await confirmed(both)).toEqual([60, 5, 0, "manual_discount"])
	})

	it("leaves the discount of a line announced nothing as upstream does when a price is typed", async () => {
		const wrapper = open({ ...held({ announced_price: null }), discount_percentage: 10 })
		await rate(wrapper).setValue(60)
		expect(await confirmed(wrapper)).toEqual([60, 10, 0, "manual_discount"])
	})
})
