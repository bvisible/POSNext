/**
 * //// Neoffice — added file (no upstream equivalent). The agenda of a till that takes appointments is the first entry of the rail, with its name written (23.12.2026): it was an icon
 * //// without a word among ten others, and the cashier of a salon did not find it.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (_, i) => args[i]) : s)
})
vi.mock("frappe-ui", () => ({ FeatherIcon: { template: "<i />" } }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({ can: {}, isEnabled: false }) }))
vi.mock("@/stores/posSettings", () => ({ usePOSSettingsStore: () => ({ settings: {} }) }))

const { default: ManagementSlider } = await import("../ManagementSlider.vue")

describe("the agenda on the rail of the till", () => {
	let wrapper
	afterEach(() => wrapper?.unmount())
	const rail = (props) => {
		wrapper = mount(ManagementSlider, { props, global: { mocks: { __: globalThis.__ } } })
		return wrapper
	}

	it("is the first entry, with its name and what waits to be collected", async () => {
		const first = rail({ appointmentsEnabled: true, appointmentsToCollect: 3 }).findAll("button")[0]
		expect(first.attributes("data-test")).toBe("rail-appointments")
		expect(first.text()).toContain("Agenda")
		expect(first.get('[data-test="rail-appointments-count"]').text()).toBe("3")

		await first.trigger("click")
		expect(wrapper.emitted("menu-clicked")).toEqual([["appointments"]])
	})

	it("is not there on a till that takes no appointment", () => {
		expect(rail({ appointmentsEnabled: false }).find('[data-test="rail-appointments"]').exists()).toBe(false)
	})
})
