/**
 * //// Neoffice — added file (no upstream equivalent). The camera inside the installed app reads the code shown at the till (asked on 28.12.2026: « ouvrir l'appareil de photo depuis là et lancer la connexion au lieu
 * //// d'aller sur l'appareil de photo »): nothing is typed, another code says so and the camera stays open, a code the site refused is not sent twice.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { handOver, startReader, reader } = vi.hoisted(() => ({ handOver: vi.fn(), startReader: vi.fn(), reader: { stop: vi.fn(), read: null } }))
vi.hoisted(() => {
	globalThis.__ = (text) => text
})
vi.mock("@/utils/barcodeReader", () => ({ startReader }))
vi.mock("@/utils/signOutOwed", () => ({ sendTheSignOut: vi.fn(), forgetTheSignOut: vi.fn() }))
vi.mock("@/utils/tillCode", async (importOriginal) => ({ ...(await importOriginal()), handOver }))
const { default: CodeScanner } = await import("../CodeScanner.vue")

const code = (letter) => `https://bistro.example/pos/pair#${letter.repeat(43)}`
let wrapper
const open = async () => {
	wrapper = mount(CodeScanner, { global: { mocks: { __: globalThis.__ }, stubs: { Teleport: true } } })
	await flushPromises()
}
const said = () => wrapper.get("[data-test=scanner-says]").text()
const read = async (text) => {
	reader.read(text)
	await flushPromises()
}

beforeEach(() => {
	handOver.mockReset()
	reader.stop.mockReset()
	startReader.mockReset().mockImplementation(async (video, onCode) => {
		reader.read = onCode
		return { stop: reader.stop }
	})
})
afterEach(() => wrapper?.unmount())

describe("the scanner of the till's code", () => {
	it("opens the camera for the till's code alone, and says what to aim at", async () => {
		await open()
		expect(startReader.mock.calls[0][0].tagName).toBe("VIDEO")
		expect(startReader.mock.calls[0][2]).toEqual({ qr: true })
		expect(said()).toBe("Aim at the code of the till")
		expect(wrapper.find("input").exists()).toBe(false)
	})

	it("hands the code over, closes the camera and tells what it opened", async () => {
		handOver.mockResolvedValue({ state: "opened", redirect: "/pos?mode=restaurant", user: "lea@bistro.example" })
		await open()
		await read(code("a"))
		expect(handOver).toHaveBeenCalledWith("a".repeat(43))
		expect(reader.stop).toHaveBeenCalled()
		expect(wrapper.emitted("opened")).toEqual([[{ state: "opened", redirect: "/pos?mode=restaurant", user: "lea@bistro.example" }]])
	})

	it("says that another code is not the till's, sends nothing and goes on looking", async () => {
		await open()
		await read("https://bistro.example/pos/order/T4")
		expect(handOver).not.toHaveBeenCalled()
		expect(said()).toBe("This is not a code of the till. At the till, choose a screen or a waiter first.")
		expect(reader.stop).not.toHaveBeenCalled()
	})

	it("says why the site refused a code, does not send it again, and takes the next one", async () => {
		handOver.mockResolvedValueOnce({ state: "refused", message: "This code has expired." })
		await open()
		await read(code("a"))
		expect(said()).toBe("This code has expired.")
		await read(code("a"))
		expect(handOver).toHaveBeenCalledTimes(1)

		handOver.mockResolvedValueOnce({ state: "opened", redirect: "/pos/kds" })
		await read(code("b"))
		expect(wrapper.emitted("opened")).toHaveLength(1)
	})

	it.each([
		["a reason of its own: the hours of the account", { state: "failed", message: "Login not allowed at this time" }, "Login not allowed at this time"],
		["too many attempts", { state: "busy", message: "" }, "Wait a few minutes, then scan a new code shown at the till."],
	])("does not send again, every two seconds, a code the site answered no to: %s", async (_why, answer, words) => {
		handOver.mockResolvedValue(answer)
		await open()
		await read(code("a"))
		await read(code("a"))
		await read(code("a"))
		expect(handOver).toHaveBeenCalledTimes(1)
		expect(said()).toBe(words)
	})

	it("tries the same code again after a cut: the site never saw it", async () => {
		handOver.mockResolvedValueOnce({ state: "failed", message: "" })
		await open()
		await read(code("a"))
		expect(said()).toBe("Check the connection, then scan the code again.")
		handOver.mockResolvedValueOnce({ state: "opened", redirect: "/pos/kds" })
		await read(code("a"))
		expect(wrapper.emitted("opened")).toHaveLength(1)
	})

	it("sends one code at a time", async () => {
		let answer
		handOver.mockImplementation(() => new Promise((resolve) => (answer = resolve)))
		await open()
		await read(code("a"))
		await read(code("b"))
		expect(handOver).toHaveBeenCalledTimes(1)
		expect(said()).toBe("Opening the screen…")
		answer({ state: "opened", redirect: "/pos/kds" })
		await flushPromises()
		expect(wrapper.emitted("opened")).toHaveLength(1)
	})

	it("says that the camera did not open, and offers the way out", async () => {
		startReader.mockRejectedValue(new DOMException("no", "NotAllowedError"))
		await open()
		expect(said()).toBe("The camera did not open. Allow it for this app, or sign in with a password.")
		await wrapper.get("[data-test=scanner-close]").trigger("click")
		expect(wrapper.emitted("close")).toHaveLength(1)
	})

	it("closes the camera when it is left, even while it was still opening", async () => {
		await open()
		wrapper.unmount()
		expect(reader.stop).toHaveBeenCalledTimes(1)

		let opened
		startReader.mockImplementation(() => new Promise((resolve) => (opened = resolve)))
		await open()
		wrapper.unmount()
		opened({ stop: reader.stop })
		await flushPromises()
		expect(reader.stop).toHaveBeenCalledTimes(2)
	})

	it("opens the camera again when the app comes back to the front: the device had taken it away", async () => {
		await open()
		document.dispatchEvent(new Event("visibilitychange"))
		await flushPromises()
		expect(reader.stop).toHaveBeenCalledTimes(1)
		expect(startReader).toHaveBeenCalledTimes(2)
	})

	it("is left by Escape too", async () => {
		await open()
		window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
		expect(wrapper.emitted("close")).toHaveLength(1)
	})
})
