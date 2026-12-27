/**
 * //// Neoffice — added file (no upstream equivalent). Opening the drawer without a sale asks which one, on a till whose printer has two (asked on
 * //// 2026-12-22): the francs' and the euros'. A till with one drawer is asked nothing more than before.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())

vi.hoisted(() => {
	globalThis.__ = (text) => text
})

vi.mock("frappe-ui", () => ({
	call,
	Button: {
		emits: ["click"],
		props: ["disabled", "loading"],
		template: `<button :disabled="disabled" @click="$emit('click')"><slot /></button>`,
	},
	Dialog: {
		props: ["modelValue"],
		template: `<div v-if="modelValue"><slot name="body-content" /><slot name="actions" /></div>`,
	},
}))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }),
}))

const { default: CashDrawerDialog } = await import("../CashDrawerDialog.vue")

const DRAWERS = [
	{ value: 1, label: "Cash" },
	{ value: 2, label: "Cash in euros" },
]

async function dialog(drawers) {
	const wrapper = mount(CashDrawerDialog, {
		props: {
			modelValue: false,
			posProfile: "Till 1",
			posOpeningShift: "SHIFT-1",
			printerLabel: "Counter",
			...(drawers ? { drawers } : {}),
		},
		global: { mocks: { __: globalThis.__ } },
	})
	await wrapper.setProps({ modelValue: true })
	return wrapper
}

const choices = (wrapper) => wrapper.findAll('[data-field="drawer"] button')
const openIt = async (wrapper) => {
	await wrapper
		.findAll("button")
		.find((button) => button.text() === "Open the drawer")
		.trigger("click")
	await flushPromises()
}

describe("which drawer is opened without a sale", () => {
	beforeEach(() => {
		call.mockReset()
		call.mockResolvedValue({ opening: "OPEN-1", printer: "Counter" })
	})

	it("is not asked on a till with one drawer", async () => {
		const wrapper = await dialog()

		expect(choices(wrapper)).toHaveLength(0)
		await openIt(wrapper)
		expect(call.mock.calls[0][1].drawer_no).toBe(1)
	})

	it("is asked by the money each one holds, the first chosen", async () => {
		const wrapper = await dialog(DRAWERS)

		expect(choices(wrapper).map((button) => button.text())).toEqual([
			"Cash",
			"Cash in euros",
		])
		expect(
			choices(wrapper).map((button) => button.attributes("aria-checked")),
		).toEqual(["true", "false"])
	})

	it("names the reasons too once there are two questions, and only then", async () => {
		const named = (wrapper) =>
			wrapper.findAll("span").some((span) => span.text() === "Reason")

		expect(named(await dialog(DRAWERS))).toBe(true)
		expect(named(await dialog())).toBe(false)
	})

	it("opens the one that is chosen, and starts again on the first the next time", async () => {
		const wrapper = await dialog(DRAWERS)
		await choices(wrapper)[1].trigger("click")
		await openIt(wrapper)
		expect(call.mock.calls[0]).toEqual([
			"cloudprnt.drawer.open_from_till",
			expect.objectContaining({ pos_profile: "Till 1", drawer_no: 2 }),
		])

		await wrapper.setProps({ modelValue: false })
		await wrapper.setProps({ modelValue: true })
		expect(choices(wrapper)[0].attributes("aria-checked")).toBe("true")
	})

	it("opens the only drawer left when the till loses its second one while the window is open", async () => {
		const wrapper = await dialog(DRAWERS)
		await choices(wrapper)[1].trigger("click")
		// The manager puts the setting back to one drawer: the till reads it a moment later
		await wrapper.setProps({ drawers: [] })

		expect(choices(wrapper)).toHaveLength(0)
		await openIt(wrapper)
		expect(call.mock.calls[0][1].drawer_no).toBe(1)
	})
})

//// Neoffice — the printer opens the drawer: without paper it opens nothing, and the window said « Sent » for more than a minute (asked on 2026-12-27)
describe("a drawer that cannot open from here", () => {
	const window = async (trouble) => {
		const wrapper = await dialog()
		await wrapper.setProps({ trouble })
		return wrapper.find("[data-test=drawer-stays-shut]")
	}

	it("says why before anybody presses, and that its key opens it", async () => {
		expect((await window("paper")).text()).toBe("No more paper. The drawer stays shut: open it with its key.")
		expect((await window("drawer")).text()).toBe("The drawer is unplugged: open it with its key.")
	})

	it("says nothing when the printer has all it needs, or little paper left", async () => {
		expect((await window(null)).exists()).toBe(false)
		expect((await window("low")).exists()).toBe(false)
	})
})
