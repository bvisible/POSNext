/**
 * //// Neoffice — added file (no upstream equivalent). A till that takes another currency may keep that cash in a second drawer wired to the same Star
 * //// printer (asked on 2026-12-22). It is an option: by default the till has one drawer, that cash is in it or in a purse, and nothing changes; a till that
 * //// takes one currency never reads of it. The choice goes into the draft for the screen's Save, and a button tries the drawer before it is saved.
 * //// Which of the printer's two drawers holds that cash is a choice of the screen too, and swaps them (asked on 2026-12-26).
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
	second_drawer_no: 2,
	can_configure: true,
	stations: [],
}
const DRAFT = {
	receipt_printer: "P1",
	auto_print: 0,
	open_drawer: "Cash payments",
	second_drawer_mode: "",
	second_drawer_no: 2,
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
const radios = (wrapper) =>
	block(wrapper).findAll('[data-choice="second-drawer"] [role="radio"]')
const drawers = (wrapper) =>
	block(wrapper).findAll('[data-choice="its-drawer"] [role="radio"]')
const drawerChosen = (wrapper) =>
	drawers(wrapper)
		.filter((radio) => radio.attributes("aria-checked") === "true")
		.map((radio) => radio.text())
const chosen = (wrapper) =>
	radios(wrapper)
		.filter((radio) => radio.attributes("aria-checked") === "true")
		.map((radio) => radio.text())

//// Neoffice — the printer says whether a drawer is plugged into it: the screen said it only when there was one (asked on 2026-12-27)
describe("the drawer of a till", () => {
	const with_ = (printer, draft = DRAFT) => receiptPart({ draft, printing: { ...PRINTING, printers: [{ ...PRINTING.printers[0], ...printer }] } })

	it("is said to be plugged in, or not", async () => {
		expect((await with_({ drawer_connected: 1 })).text()).toContain("A cash drawer is plugged into Counter")
		const without = await with_({ drawer_connected: 0 })
		expect(without.find("[data-test=no-drawer]").text()).toBe("No cash drawer is plugged into Counter")
	})

	it("is a fault once one was plugged in, and a fact where there never was one: many tills have none", async () => {
		const classes = async (seen) => (await with_({ drawer_connected: 0, drawer_seen: seen })).find("[data-test=no-drawer]").classes()
		expect(await classes(1)).toContain("text-amber-700")
		expect(await classes(0)).not.toContain("text-amber-700")
	})

	it("is not missed where the till never opens one, nor on a printer that is off", async () => {
		expect((await with_({ drawer_connected: 0 }, { ...DRAFT, open_drawer: "Never" })).find("[data-test=no-drawer]").exists()).toBe(false)
		expect((await with_({ drawer_connected: 0, online: 0 })).find("[data-test=no-drawer]").exists()).toBe(false)
	})
})

describe("the second cash drawer of a till", () => {
	beforeEach(() => {
		toast.showSuccess.mockReset()
		toast.showError.mockReset()
	})

	it("is not spoken of on a till that takes one currency", async () => {
		expect(block(await receiptPart({ modes: [] })).exists()).toBe(false)
	})

	it("is one drawer until a person says otherwise, and names the money it is about", async () => {
		const wrapper = await receiptPart()

		expect(block(wrapper).text()).toContain(EUROS)
		expect(radios(wrapper).map((radio) => radio.text())).toEqual([
			"One drawer only",
			"Second drawer on the printer",
		])
		expect(chosen(wrapper)).toEqual(["One drawer only"])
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
			"One drawer only",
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

	it("stays with its printer: another printer starts with one drawer, the first one back finds them again", async () => {
		const printing = {
			...PRINTING,
			second_drawer_mode: EUROS,
			second_drawer_no: 1,
		}
		const wrapper = await receiptPart({
			printing,
			draft: { ...DRAFT, second_drawer_mode: EUROS, second_drawer_no: 1 },
		})
		const select = wrapper.find("#cloudprnt-receipt-printer")

		await select.setValue("P2")
		expect(wrapper.emitted("update:modelValue").at(-1)[0]).toMatchObject({
			receipt_printer: "P2",
			second_drawer_mode: "",
			second_drawer_no: 2,
		})

		await select.setValue("P1")
		expect(wrapper.emitted("update:modelValue").at(-1)[0]).toMatchObject({
			receipt_printer: "P1",
			second_drawer_mode: EUROS,
			second_drawer_no: 1,
		})
	})

	it("says which drawer holds that money, the second one at first, and where the other cash is", async () => {
		expect(drawers(await receiptPart())).toEqual([])

		const wrapper = await receiptPart({
			draft: { ...DRAFT, second_drawer_mode: EUROS },
		})
		expect(drawers(wrapper).map((radio) => radio.text())).toEqual([
			"Drawer 1",
			"Drawer 2",
		])
		expect(drawerChosen(wrapper)).toEqual(["Drawer 2"])
		expect(block(wrapper).text()).toContain("The other cash is in drawer 1")
	})

	it("swaps the two drawers, and back", async () => {
		const wrapper = await receiptPart({
			draft: { ...DRAFT, second_drawer_mode: EUROS },
		})
		await drawers(wrapper)[0].trigger("click")
		expect(wrapper.emitted("update:modelValue").at(-1)[0]).toMatchObject({
			second_drawer_mode: EUROS,
			second_drawer_no: 1,
		})

		const swapped = await receiptPart({
			draft: { ...DRAFT, second_drawer_mode: EUROS, second_drawer_no: 1 },
		})
		expect(drawerChosen(swapped)).toEqual(["Drawer 1"])
		expect(block(swapped).text()).toContain("The other cash is in drawer 2")
		await drawers(swapped)[1].trigger("click")
		expect(
			swapped.emitted("update:modelValue").at(-1)[0].second_drawer_no,
		).toBe(2)
	})

	it("does not offer the swap where the printer app cannot keep it, nor to whoever may not set the printers", async () => {
		const { second_drawer_no, ...older } = PRINTING
		const wrapper = await receiptPart({
			printing: older,
			draft: { ...DRAFT, second_drawer_mode: EUROS },
		})
		expect(drawers(wrapper)).toEqual([])

		const reader = await receiptPart({
			printing: { ...PRINTING, can_configure: false },
			draft: { ...DRAFT, second_drawer_mode: EUROS },
		})
		expect(drawers(reader)).toHaveLength(2)
		expect(drawers(reader).every((radio) => radio.element.disabled)).toBe(true)
	})

	it("is tried with a button, on the printer chosen, once the second drawer is chosen", async () => {
		const alone = await receiptPart()
		expect(
			block(alone).find('[data-action="try-second-drawer"]').exists(),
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

	it("tries the drawer the screen names, swapped or not", async () => {
		const wrapper = await receiptPart({
			draft: { ...DRAFT, second_drawer_mode: EUROS, second_drawer_no: 1 },
		})
		const button = block(wrapper).find('[data-action="try-second-drawer"]')
		expect(button.text()).toBe("Open drawer 1 to try it")
		await button.trigger("click")
		await flushPromises()

		expect(call).toHaveBeenLastCalledWith("cloudprnt.api.open_cash_drawer", {
			printer: "P1",
			drawer_no: 1,
		})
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
