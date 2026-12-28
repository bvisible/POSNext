/**
 * //// Neoffice — added file (no upstream equivalent). The tasks between colleagues at the till (composables/useTasks.js): their line stands in the
 * //// rail and in the user menu of an account whose page carries the door of the drawer, says how many wait, opens it, and while it is open the
 * //// till's sale shortcuts are silent. An account without tasks sees nothing.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s) => s
})

vi.mock("frappe-ui", () => ({ FeatherIcon: { template: "<i />" } }))
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => ({}) }))
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({ settings: {} }),
}))
vi.mock("@/composables/useLocale", () => ({
	useLocale: () => ({
		locale: { value: "fr" },
		supportedLocales: {},
		changeLocale: vi.fn(),
	}),
}))

let counts
let mounted = []

async function till({ door = true } = {}) {
	vi.resetModules()
	document.head.innerHTML = door
		? '<script type="text/plain" data-over src="/assets/neoffice_theme/js/tasks/door.js?v=1"></script>'
		: ""
	const { default: ManagementSlider } = await import(
		"@/components/pos/ManagementSlider.vue"
	)
	const { default: UserMenu } = await import("@/components/common/UserMenu.vue")
	const { useDialogState } = await import("@/composables/useDialogState")
	const global = { mocks: { __: (s) => s } }
	const rail = mount(ManagementSlider, { global })
	const menu = mount(UserMenu, { global, props: { userName: "Marie Rochat" } })
	mounted = [rail, menu]
	await menu.find("button").trigger("click")
	await flushPromises()
	return { rail, menu, state: useDialogState() }
}

beforeEach(() => {
	counts = { waiting: 3, now: 1 }
	window.neoTasks = { open: vi.fn() }
	globalThis.fetch = vi.fn(async () => ({
		ok: true,
		json: async () => ({ message: counts }),
	}))
})

afterEach(() => {
	mounted.forEach((one) => one.unmount())
	window.neoTasks = undefined
	document.head.innerHTML = ""
})

describe("the tasks between colleagues at the till", () => {
	it("stand in the rail and in the user menu, with all that waits: the number of the desk's own menu", async () => {
		const { rail, menu } = await till()
		expect(rail.find('[data-test="rail-tasks-count"]').text()).toBe("3")
		expect(menu.find('[data-test="menu-tasks"]').text()).toMatch(/Tasks\s*3/)
	})

	it("say what calls today where the theme does not count all that waits yet", async () => {
		counts = { now: 2 }
		const { rail } = await till()
		expect(rail.find('[data-test="rail-tasks-count"]').text()).toBe("2")
	})

	it("open the one drawer from both", async () => {
		const { rail, menu } = await till()
		await rail.find('[data-test="rail-tasks"]').trigger("click")
		await menu.find('[data-test="menu-tasks"]').trigger("click")
		expect(window.neoTasks.open).toHaveBeenCalledTimes(2)
	})

	it("are counted again when a task moves, and keep their number when the server is away", async () => {
		const { rail } = await till()
		counts = { waiting: 1, now: 0 }
		window.dispatchEvent(new CustomEvent("neo:tasks-changed"))
		await flushPromises()
		expect(rail.find('[data-test="rail-tasks-count"]').text()).toBe("1")
		globalThis.fetch = vi.fn(async () => {
			throw new TypeError("offline")
		})
		window.dispatchEvent(new CustomEvent("neo:tasks-changed"))
		await flushPromises()
		expect(rail.find('[data-test="rail-tasks-count"]').text()).toBe("1")
	})

	it("count as a window of the till while the drawer is open: no sale shortcut answers", async () => {
		const { state } = await till()
		expect(state.isAnyDialogOpen.value).toBe(false)
		window.dispatchEvent(
			new CustomEvent("neo:tasks-size", { detail: { size: "panel" } }),
		)
		expect(state.isAnyDialogOpen.value).toBe(true)
		window.dispatchEvent(
			new CustomEvent("neo:tasks-size", { detail: { size: "closed" } }),
		)
		expect(state.isAnyDialogOpen.value).toBe(false)
	})

	it("are not shown to an account that has none, and nothing is asked of the server", async () => {
		const { rail, menu } = await till({ door: false })
		expect(rail.find('[data-test="rail-tasks"]').exists()).toBe(false)
		expect(menu.find('[data-test="menu-tasks"]').exists()).toBe(false)
		expect(globalThis.fetch).not.toHaveBeenCalled()
	})
})
