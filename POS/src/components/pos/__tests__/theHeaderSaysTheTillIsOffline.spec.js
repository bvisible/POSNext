/**
 * //// Neoffice — added file (no upstream equivalent). A till that is cut off says so in words (asked on 24.12.2026, after ten minutes without the Internet in a restaurant). The only sign was the
 * //// antenna of the header, crossed out, among six other pictures: nobody saw it, and a till that no longer answered was taken for a broken one.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/\{(\d+)\}/g, (_, i) => args[i]) : s)
})
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ currentShift: null }) }))
vi.mock("@/components/common/ActionButton.vue", () => ({ default: { template: "<button><slot /></button>" } }))
vi.mock("@/components/common/StatusBadge.vue", () => ({ default: { template: "<span />" } }))
vi.mock("@/components/common/UserMenu.vue", () => ({ default: { template: "<div />" } }))
vi.mock("@/components/common/LanguageSwitcher.vue", () => ({ default: { template: "<div />" } }))

const { default: POSHeader } = await import("../POSHeader.vue")

let wrapper
const header = (props = {}) => {
	wrapper = mount(POSHeader, {
		props: { currentTime: "10:00", userName: "Cashier", ...props },
		global: { mocks: { __: globalThis.__ } },
		attachTo: document.body,
	})
	return wrapper
}
const pill = () => wrapper.find("[data-test=offline-pill]")
const words = () => wrapper.find("[data-test=offline-words]")
afterEach(() => {
	wrapper?.unmount()
	vi.useRealTimers()
})

describe("the header of a till", () => {
	it("keeps its antenna while the network is there", () => {
		header({ pendingInvoicesCount: 2 })
		expect(pill().exists()).toBe(false)
		expect(wrapper.find("[aria-label='Online mode active']").exists()).toBe(true)
	})

	it("says « Offline » in words when the till is cut off, with what waits to be sent", async () => {
		header({ isOffline: true, pendingInvoicesCount: 2 })
		expect(pill().text()).toContain("Offline")
		expect(wrapper.find("[data-test=offline-waiting]").text()).toBe("2")
		await wrapper.setProps({ pendingInvoicesCount: 0 })
		expect(wrapper.find("[data-test=offline-waiting]").exists()).toBe(false)
	})

	it("explains itself at a tap, and only then: since when, and that what was sold leaves by itself", async () => {
		vi.useFakeTimers()
		vi.setSystemTime(new Date(2026, 11, 23, 12, 38))
		header()
		await wrapper.setProps({ isOffline: true, pendingInvoicesCount: 1 })
		expect(words().exists()).toBe(false)
		await pill().trigger("click")
		expect(words().text()).toContain("Offline since 12:38")
		expect(words().text()).toContain("sent by themselves when the network is back")
		expect(pill().attributes("aria-expanded")).toBe("true")
		await pill().trigger("click")
		expect(words().exists()).toBe(false)
	})

	it("shows what waits from there, and closes at a tap elsewhere or when the network is back", async () => {
		header({ isOffline: true, pendingInvoicesCount: 1 })
		await pill().trigger("click")
		await wrapper.find("[data-test=offline-show]").trigger("click")
		expect(wrapper.emitted("sync-click")).toHaveLength(1)
		expect(words().exists()).toBe(false)

		await pill().trigger("click")
		document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }))
		await wrapper.vm.$nextTick()
		expect(words().exists()).toBe(false)

		await pill().trigger("click")
		await wrapper.setProps({ isOffline: false })
		expect(pill().exists()).toBe(false)
		expect(words().exists()).toBe(false)
	})

	it("offers nothing to show when nothing waits", async () => {
		header({ isOffline: true })
		await pill().trigger("click")
		expect(wrapper.find("[data-test=offline-show]").exists()).toBe(false)
	})
})
