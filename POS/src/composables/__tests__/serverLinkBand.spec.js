//// Neoffice — added file (no upstream equivalent). The red band of a service screen that no longer hears the server (Daniel, 15.12.2026: « un bandeau rouge pour dire connexion impossible au serveur »).
// A screen shows what it last read; out of touch, it must say so and keep saying so, until a reading answers.
// @vitest-environment jsdom
import { mount } from "@vue/test-utils"
import { defineComponent, h, ref } from "vue"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (text, args = []) =>
		(args || []).reduce((out, arg, at) => out.replace(`{${at}}`, arg), text)
})
const network = vi.hoisted(() => ({ offline: { value: false } }))
vi.mock("@/composables/useTheNetwork", async () => {
	const { ref } = await import("vue")
	network.offline = ref(false)
	return { useTheNetwork: () => network.offline }
})

const { useServerLink, READING_IS_LATE_MS } = await import("../useServerLink")
const ServerLinkBand = (
	await import("@/components/restaurant/ServerLinkBand.vue")
).default

let clockNow = 1_000_000
let hidden = false

// A screen as the kitchen's: the link, and the band drawn from it
function screen() {
	let link
	const wrapper = mount(
		defineComponent({
			setup() {
				link = useServerLink({ clock: () => clockNow, isHidden: () => hidden })
				return () =>
					h(ServerLinkBand, {
						lost: link.lost.value,
						lastReadAt: link.lastReadAt.value,
					})
			},
		}),
		// `__` is the app's global translation function, which a template reads from the instance
		{ global: { mocks: { __: globalThis.__ } } },
	)
	return {
		link,
		wrapper,
		band: () => wrapper.find("[data-test='server-link-band']"),
	}
}

const pass = async (ms) => {
	clockNow += ms
	vi.advanceTimersByTime(ms)
}

beforeEach(() => {
	vi.useFakeTimers()
	clockNow = 1_000_000
	hidden = false
	network.offline.value = false
})
afterEach(() => vi.useRealTimers())

describe("the band of a screen that no longer hears the server", () => {
	it("is not there while the readings answer", async () => {
		const { link, band } = screen()
		link.read()
		await pass(10_000)
		link.read()
		expect(band().exists()).toBe(false)
	})

	it("is not there before the first reading: a screen that has not read yet is loading, not cut", async () => {
		const { band } = screen()
		await pass(READING_IS_LATE_MS * 2)
		expect(band().exists()).toBe(false)
	})

	it("goes up at a failed reading, says it in words with the time of the last good one, and stays until a reading answers", async () => {
		const { link, band } = screen()
		link.read()
		await pass(5000)
		link.fail()
		await pass(0)
		expect(band().exists()).toBe(true)
		expect(band().text()).toContain("Cannot reach the server")
		expect(band().text()).toContain("New orders are not shown.")
		expect(band().text()).toContain("Last update at")
		// still there ten minutes later, whatever else happens on the page
		await pass(600_000)
		expect(band().exists()).toBe(true)
		link.read()
		await pass(0)
		expect(band().exists()).toBe(false)
	})

	it("says so when it has never read anything", async () => {
		const { link, band } = screen()
		link.fail()
		await pass(0)
		expect(band().text()).toContain("Nothing has been read yet.")
	})

	it("goes up when the browser says it is offline, before the next reading, and down when it is back", async () => {
		const { link, band } = screen()
		link.read()
		network.offline.value = true
		await pass(0)
		expect(band().exists()).toBe(true)
		network.offline.value = false
		await pass(0)
		expect(band().exists()).toBe(false)
	})

	it("goes up when no reading has answered for a long while, though none has failed: a request that hangs", async () => {
		const { link, band } = screen()
		link.read()
		await pass(READING_IS_LATE_MS - 1000)
		expect(band().exists()).toBe(false)
		await pass(2000)
		expect(band().exists()).toBe(true)
		link.read()
		await pass(0)
		expect(band().exists()).toBe(false)
	})

	it("does not judge a page nobody looks at: its timers sleep, and the age of its last reading says nothing", async () => {
		const { link, band } = screen()
		link.read()
		hidden = true
		await pass(READING_IS_LATE_MS * 3)
		expect(band().exists()).toBe(false)
		hidden = false
		await pass(1000)
		// looked at again, still no reading: now it is late
		expect(band().exists()).toBe(true)
	})
})
