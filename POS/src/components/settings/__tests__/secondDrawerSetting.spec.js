/**
 * //// Neoffice — added file (no upstream equivalent). A till that takes another currency may keep that cash in a second drawer wired to the same Star
 * //// printer (asked on 2026-12-22). It is an option: by default that cash is kept by hand (a purse, a drawer with a key) and nothing changes; a till that
 * //// takes one currency never reads of it. The choice goes into the draft for the screen's Save, and a button tries the drawer before it is saved.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => ({ showSuccess: vi.fn(), showError: vi.fn() }))

vi.hoisted(() => {
	globalThis.__ = (text, values) =>
		(values || []).reduce(
			(said, value, index) => said.replace(`{${index}}`, value),
			text,
		)
})

vi.mock("frappe-ui", () => ({ call }))
vi.mock("@/composables/useToast", () => ({ useToast: () => toast }))

const { default: CloudPrntTillSettings } = await import(
	"../CloudPrntTillSettings.vue"
)
const { useCloudPrntStore } = await import("@/stores/cloudPrnt")

const EUROS = "Cash in euros"
const PRINTING = {
	printers: [
		{ name: "P1", label: "Counter", online: true },
		{ name: "P2", label: "Bar", online: true },
	],
	receipt_printer: "P1",
	auto_print: 0,
	open_drawer: "Cash payments",
	second_drawer_mode: null,
	can_configure: true,
	stations: [],
}
const DRAFT = {
	receipt_printer: "P1",
	auto_print: 0,
	open_drawer: "Cash payments",
	second_drawer_mode: "",
	stations: {},
}
const DEFINITIONS = {
	second_drawer: {
		label: "Second cash drawer",
		help: "Two drawers, one printer",
	},
}

async function receiptPart({
	draft = DRAFT,
	modes = [EUROS],
	printing = PRINTING,
} = {}) {
	setActivePinia(createPinia())
	call.mockReset()
	call.mockResolvedValue(printing)
	await useCloudPrntStore().load("Till 1")
	const wrapper = mount(CloudPrntTillSettings, {
		props: {
			part: "receipt",
			modelValue: draft,
			definitions: DEFINITIONS,
			choices: {
				second_drawer: modes.map((mode) => ({ value: mode, label: mode })),
			},
		},
		global: { mocks: { __: globalThis.__ } },
	})
	await flushPromises()
	return wrapper
}

const block = (wrapper) => wrapper.find('[data-setting="second_drawer"]')
const radios = (wrapper) => block(wrapper).findAll('[role="radio"]')
const chosen = (wrapper) =>
	radios(wrapper)
		.filter((radio) => radio.attributes("aria-checked") === "true")
		.map((radio) => radio.text())

describe("the second cash drawer of a till", () => {
	beforeEach(() => {
		toast.showSuccess.mockReset()
		toast.showError.mockReset()
	})

	it("is not spoken of on a till that takes one currency", async () => {
		expect(block(await receiptPart({ modes: [] })).exists()).toBe(false)
	})

	it("is kept by hand until a person says otherwise, and names the money it is about", async () => {
		const wrapper = await receiptPart()

		expect(block(wrapper).text()).toContain(EUROS)
		expect(radios(wrapper).map((radio) => radio.text())).toEqual([
			"By hand",
			"Second drawer on the printer",
		])
		expect(chosen(wrapper)).toEqual(["By hand"])
	})

	it("puts the choice into the draft for the screen's Save, and takes it back", async () => {
		const wrapper = await receiptPart()
		await radios(wrapper)[1].trigger("click")
		expect(
			wrapper.emitted("update:modelValue").at(-1)[0].second_drawer_mode,
		).toBe(EUROS)

		const set = await receiptPart({
			draft: { ...DRAFT, second_drawer_mode: EUROS },
		})
		expect(chosen(set)).toEqual(["Second drawer on the printer"])
		await radios(set)[0].trigger("click")
		expect(set.emitted("update:modelValue").at(-1)[0].second_drawer_mode).toBe(
			"",
		)
	})

	it("offers each money by its name when the till takes several", async () => {
		const wrapper = await receiptPart({ modes: [EUROS, "Cash in dollars"] })

		expect(radios(wrapper).map((radio) => radio.text())).toEqual([
			"By hand",
			EUROS,
			"Cash in dollars",
		])
	})

	it("still shows what is set once the till no longer takes that currency", async () => {
		const wrapper = await receiptPart({
			modes: [],
			draft: { ...DRAFT, second_drawer_mode: EUROS },
		})

		expect(chosen(wrapper)).toEqual(["Second drawer on the printer"])
	})

	it("cannot be chosen without a printer, nor by whoever may not set the printers", async () => {
		const without = await receiptPart({
			draft: { ...DRAFT, receipt_printer: null },
		})
		expect(radios(without).every((radio) => radio.element.disabled)).toBe(true)

		const reader = await receiptPart({
			printing: { ...PRINTING, can_configure: false },
		})
		expect(radios(reader).every((radio) => radio.element.disabled)).toBe(true)
	})

	it("stays with its printer: another printer starts by hand, the first one back finds it again", async () => {
		const printing = { ...PRINTING, second_drawer_mode: EUROS }
		const wrapper = await receiptPart({
			printing,
			draft: { ...DRAFT, second_drawer_mode: EUROS },
		})
		const select = wrapper.find("#cloudprnt-receipt-printer")

		await select.setValue("P2")
		expect(wrapper.emitted("update:modelValue").at(-1)[0]).toMatchObject({
			receipt_printer: "P2",
			second_drawer_mode: "",
		})

		await select.setValue("P1")
		expect(wrapper.emitted("update:modelValue").at(-1)[0]).toMatchObject({
			receipt_printer: "P1",
			second_drawer_mode: EUROS,
		})
	})

	it("is tried with a button, on the printer chosen, once the second drawer is chosen", async () => {
		const byHand = await receiptPart()
		expect(
			block(byHand).find('[data-action="try-second-drawer"]').exists(),
		).toBe(false)

		const wrapper = await receiptPart({
			draft: { ...DRAFT, second_drawer_mode: EUROS },
		})
		call.mockResolvedValue({ message: "Cash drawer opening sent to Counter" })
		await block(wrapper)
			.find('[data-action="try-second-drawer"]')
			.trigger("click")
		await flushPromises()

		expect(call).toHaveBeenLastCalledWith("cloudprnt.api.open_cash_drawer", {
			printer: "P1",
			drawer_no: 2,
		})
		expect(toast.showSuccess).toHaveBeenCalledWith(
			"Cash drawer opening sent to Counter",
		)
	})

	it("asks to save a printer just chosen before its second drawer is tried", async () => {
		const wrapper = await receiptPart({
			draft: { ...DRAFT, receipt_printer: "P2", second_drawer_mode: EUROS },
		})
		await block(wrapper)
			.find('[data-action="try-second-drawer"]')
			.trigger("click")
		await flushPromises()

		expect(call).not.toHaveBeenCalledWith(
			"cloudprnt.api.open_cash_drawer",
			expect.anything(),
		)
		expect(toast.showError).toHaveBeenCalledWith(
			"Save this printer first: the second drawer is tried on the printer of the till.",
		)
	})

	it("says why the drawer could not be tried", async () => {
		const wrapper = await receiptPart({
			draft: { ...DRAFT, second_drawer_mode: EUROS },
		})
		call.mockRejectedValue({ messages: ["Open a till session first"] })
		await block(wrapper)
			.find('[data-action="try-second-drawer"]')
			.trigger("click")
		await flushPromises()

		expect(toast.showError).toHaveBeenCalledWith("Open a till session first")
	})

	it("keeps its explanation behind a bulb", async () => {
		const wrapper = await receiptPart()

		expect(wrapper.text()).not.toContain("Two drawers, one printer")
		expect(block(wrapper).find(".help-bulb").attributes("title")).toBe(
			"Two drawers, one printer",
		)
	})
})
