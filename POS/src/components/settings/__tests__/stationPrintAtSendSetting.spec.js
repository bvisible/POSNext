/**
 * //// Neoffice — added file (no upstream equivalent). The Printing tab lets a station print nothing by itself and keep its printer for the copy button of its
 * //// screen (asked 18.12.2026: « imprimer de la cuisine, mais sans sortir les tickets par défaut »). A checkbox under each station, ticked when the station says
 * //// nothing (a ticket comes out at each send, as before); it needs a printer, a paper-only station always prints, and the choice goes into the draft for Save.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())

vi.hoisted(() => {
	globalThis.__ = (s) => s
})

vi.mock("frappe-ui", () => ({ call }))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }),
}))

const { default: CloudPrntTillSettings } = await import("../CloudPrntTillSettings.vue")
const { useCloudPrntStore } = await import("@/stores/cloudPrnt")

const PRINTING = {
	printers: [{ name: "P1", label: "Pass printer", online: true }],
	receipt_printer: null,
	auto_print: 0,
	open_drawer: "Cash payments",
	can_configure: true,
	stations: [
		{
			station: "Kitchen",
			station_name: "Kitchen",
			printer: "P1",
			paper_only: 0,
			text_size: "Medium",
			print_at_send: 0,
		},
		{ station: "Bar", station_name: "Bar", printer: null, paper_only: 0, text_size: "Medium" },
		{
			station: "Pizza",
			station_name: "Pizza",
			printer: "P1",
			paper_only: 0,
			text_size: "Medium",
			print_at_send: 1,
		},
		{
			station: "Pass",
			station_name: "Pass",
			printer: "P1",
			paper_only: 1,
			text_size: "Medium",
			print_at_send: 0,
		},
	],
}
const DRAFT = {
	receipt_printer: null,
	auto_print: 0,
	open_drawer: "Cash payments",
	stations: {},
	paper_only: {},
	text_size: {},
	ticket_per_family: {},
	print_at_send: {},
}

async function stationsPart(draft = DRAFT) {
	setActivePinia(createPinia())
	call.mockReset()
	call.mockResolvedValue(PRINTING)
	await useCloudPrntStore().load("Till 1")
	const wrapper = mount(CloudPrntTillSettings, {
		props: { part: "stations", modelValue: draft, definitions: {} },
		global: { mocks: { __: globalThis.__ } },
	})
	await flushPromises()
	return wrapper
}

const boxes = (wrapper) => wrapper.findAll('[data-setting="station_print_at_send"] input[type="checkbox"]')

describe("a station that prints at each send, or only on request", () => {
	it("is a checkbox under each station, named in words", async () => {
		const wrapper = await stationsPart()

		expect(boxes(wrapper)).toHaveLength(4)
		expect(wrapper.text()).toContain("Print a ticket at each send")
	})

	it("is what the station says today, and ticked for a station that says nothing", async () => {
		const wrapper = await stationsPart()

		// Kitchen: off; Bar: no printer; Pizza: on; Pass: paper only, it always prints
		expect(boxes(wrapper).map((box) => box.element.checked)).toEqual([false, false, true, true])
	})

	it("cannot be chosen for a station that has no printer, nor for one that works on paper alone", async () => {
		const wrapper = await stationsPart()

		expect(boxes(wrapper)[1].element.disabled).toBe(true)
		expect(boxes(wrapper)[3].element.disabled).toBe(true)
		expect(boxes(wrapper)[0].element.disabled).toBe(false)
	})

	it("puts the choice into the draft for the screen's Save", async () => {
		const wrapper = await stationsPart()

		await boxes(wrapper)[0].setValue(true)

		expect(wrapper.emitted("update:modelValue").at(-1)[0].print_at_send).toEqual({
			Kitchen: 1,
		})
	})

	it("keeps the choices of the other stations when one is changed, and says 0 for a box that is unticked", async () => {
		const wrapper = await stationsPart({ ...DRAFT, print_at_send: { Kitchen: 1 } })

		await boxes(wrapper)[2].setValue(false)

		expect(wrapper.emitted("update:modelValue").at(-1)[0].print_at_send).toEqual({
			Kitchen: 1,
			Pizza: 0,
		})
	})

	it("keeps its explanation behind a bulb, not as a permanent line", async () => {
		const wrapper = await stationsPart()

		expect(wrapper.text()).not.toContain("Unticked: nothing comes out by itself")
	})
})
