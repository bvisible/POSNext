/**
 * //// Neoffice — added file (no upstream equivalent). What the offer to install the till says (boards of 28.12.2026, approved the same day): the icon, « Install the till », one real button where the
 * //// browser can do it, the three gestures on an iPhone and an iPad, and « Later ». The window over the till and the page a scanned code opens show this same content.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { beforeEach, describe, expect, it, vi } from "vitest"

const pwa = vi.hoisted(() => ({ promptInstall: null, snooze: null, stage: null }))
vi.hoisted(() => {
	globalThis.__ = (text) => text
})
vi.mock("@/composables/usePWAInstall", async () => {
	const { ref } = await import("vue")
	pwa.stage = ref(null)
	pwa.promptInstall = vi.fn()
	pwa.snooze = vi.fn()
	return { usePWAInstall: () => ({ promptInstall: pwa.promptInstall, snooze: pwa.snooze, stage: pwa.stage }) }
})
const { default: InstallInvite } = await import("../InstallInvite.vue")

const draw = (way) => mount(InstallInvite, { props: { way }, global: { mocks: { __: globalThis.__ } } })
const press = async (wrapper, name) => {
	await wrapper.get(`[data-test=${name}]`).trigger("click")
	await flushPromises()
}

beforeEach(() => {
	pwa.stage.value = null
	pwa.promptInstall.mockReset().mockImplementation(async () => {
		pwa.stage.value = "accepted"
		return true
	})
	pwa.snooze.mockReset()
})

describe("the offer to install the till", () => {
	it("is one real button that opens the browser's window, and « Later »", async () => {
		const wrapper = draw("asks")
		expect(wrapper.text()).toContain("Install the till")
		expect(wrapper.text()).toContain("An icon on the screen, without tabs.")
		expect(wrapper.findAll("[data-test=install-gesture]")).toHaveLength(0)

		await press(wrapper, "install-now")
		expect(pwa.promptInstall).toHaveBeenCalledTimes(1)
	})

	it("says where the till is once the person agreed, and lets him go on in the browser", async () => {
		const wrapper = draw("asks")
		await press(wrapper, "install-now")

		expect(wrapper.find("[data-test=install-now]").exists()).toBe(false)
		expect(wrapper.text()).toContain("The till is being installed…")
		pwa.stage.value = "installed"
		await flushPromises()
		expect(wrapper.text()).toContain("The till is installed")
		expect(wrapper.text()).toContain("Open it with its icon.")
		expect(wrapper.emitted("done")).toBeUndefined()

		await press(wrapper, "install-go-on")
		expect(wrapper.emitted("done")).toHaveLength(1)
	})

	it("goes away when the person turns the browser's window down", async () => {
		pwa.promptInstall.mockImplementation(async () => false)
		const wrapper = draw("asks")
		await press(wrapper, "install-now")
		expect(wrapper.emitted("later")).toHaveLength(1)
	})

	it("shows the three gestures on an iPhone or an iPad, where no button can do it", () => {
		const wrapper = draw("gestures")
		expect(wrapper.find("[data-test=install-now]").exists()).toBe(false)
		expect(wrapper.findAll("[data-test=install-gesture] b").map((label) => label.text())).toEqual(["Share", "Add to Home Screen", "Add"])
		expect(wrapper.findAll("[data-test=install-gesture]")[1].text()).toContain("under « View More »")
		expect(wrapper.find("[data-test=install-later]").exists()).toBe(true)
	})

	it("says where to look in the menu of a browser that sent nothing", () => {
		const wrapper = draw("menu")
		expect(wrapper.find("[data-test=install-now]").exists()).toBe(false)
		expect(wrapper.text()).toContain("In your browser's menu, choose « Install app » or « Add to home screen ».")
	})

	it("« Later » is kept, and said", async () => {
		const wrapper = draw("gestures")
		await press(wrapper, "install-later")
		expect(pwa.snooze).toHaveBeenCalledTimes(1)
		expect(wrapper.emitted("later")).toHaveLength(1)
	})
})
