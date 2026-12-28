/**
 * //// Neoffice — added file (no upstream equivalent). « Allow returns » and « Enable customer display » do what they say at the
 * //// till (bvisible/neoffice-maintenance#3063, decision of 01.12.2026): unticked, the till shows no return (the « Return
 * //// Invoice » entry of the menu, the tile of the empty cart, « Create Return » in the history) and no button of the customer
 * //// display; ticked, they are there as before. A till whose settings are not read yet allows returns, as the server's default.
 * //// The cart and the header are mounted for real; POSSale.vue is too large to mount here, so what it hands them and the
 * //// guard of its menu are read from its source, as theTillNamesItsTabOnceAShiftIsOpen.spec.js does.
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
	globalThis.__ = (s, args) => (args ? s.replace(/{(\d+)}/g, (_, n) => args[n] ?? _) : s)
	globalThis.CSS = { ...globalThis.CSS, escape: (value) => value }
})
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({ valid: true })),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
	FeatherIcon: { template: "<i />" },
	Button: { template: "<button><slot /></button>" },
	Dialog: { template: "<div><slot name='body-content' /><slot name='actions' /></div>" },
}))
vi.mock("@/utils/offline/workerClient", () => ({
	offlineWorker: new Proxy({}, { get: () => vi.fn(async () => null) }),
}))
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }))
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn(), showWarning: vi.fn(), showInfo: vi.fn() }),
}))
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ currentShift: null }) }))
vi.mock("@/components/common/ActionButton.vue", () => ({ default: { template: "<button><slot /></button>" } }))
vi.mock("@/components/common/StatusBadge.vue", () => ({ default: { template: "<span />" } }))
vi.mock("@/components/common/UserMenu.vue", () => ({ default: { template: "<div />" } }))
vi.mock("@/components/common/LanguageSwitcher.vue", () => ({ default: { template: "<div />" } }))

const { default: InvoiceCart } = await import("../InvoiceCart.vue")
const { default: POSHeader } = await import("../../pos/POSHeader.vue")

const source = (relative) => readFileSync(path.resolve(__dirname, relative), "utf8")

describe("« Allow returns » at the till", () => {
	let wrapper
	beforeEach(() => setActivePinia(createPinia()))
	afterEach(() => wrapper?.unmount())

	const returnTile = (allowReturn) => {
		wrapper = mount(InvoiceCart, {
			props: { items: [], ...(allowReturn === undefined ? {} : { allowReturn }) },
			global: { mocks: { __: globalThis.__ }, stubs: { EditItemDialog: true, WhoServesBar: true } },
		})
		return wrapper.findAll("button").filter((button) => button.text().includes("Return Invoice"))
	}

	it("draws no return tile in the empty cart of a till that allows no return", () => {
		expect(returnTile(false)).toHaveLength(0)
	})

	it("draws the return tile where the till allows returns, and by default", () => {
		expect(returnTile(true)).toHaveLength(1)
		wrapper.unmount()
		expect(returnTile(undefined)).toHaveLength(1)
	})

	it("offers « Create Return » in the history only where the till allows returns", () => {
		const history = source("../InvoiceHistoryDialog.vue")
		expect(history).toMatch(/allowReturn:\s*{\s*type: Boolean,\s*default: true,\s*}/)
		expect(history).toMatch(/function canCreateReturn\(invoice\) {[^}]*return props\.allowReturn && /)
	})

	it("is handed by the page to the cart and the history, guards the menu entry and its opening", () => {
		const page = source("../../../pages/POSSale.vue")
		expect(page).toMatch(/v-if="canAccessShiftActions && settingsStore\.allowReturn"\s*@click="openReturnDialog"/)
		// the cart, the history, and the tickets to refund
		expect(page.match(/:allow-return="settingsStore\.allowReturn"/g)).toHaveLength(3)
		expect(page).toMatch(/function openReturnDialog\(\) {[^}]*!settingsStore\.allowReturn/)
	})

	it("is allowed by a till whose settings are not read yet, and follows them once read", async () => {
		const { usePOSSettingsStore } = await import("@/stores/posSettings")
		const store = usePOSSettingsStore()
		expect(store.allowReturn).toBe(true)
		store.settings.allow_return = 0
		expect(store.allowReturn).toBe(false)
		store.settings.allow_return = 1
		expect(store.allowReturn).toBe(true)
	})
})

describe("« Enable customer display » at the till", () => {
	let wrapper
	afterEach(() => wrapper?.unmount())

	const displayButton = (customerDisplayEnabled) => {
		wrapper = mount(POSHeader, {
			props: {
				currentTime: "10:00",
				userName: "Cashier",
				...(customerDisplayEnabled === undefined ? {} : { customerDisplayEnabled }),
			},
			global: { mocks: { __: globalThis.__ } },
		})
		return wrapper.find('[data-test="customer-display-open"]')
	}

	it("draws the button of the customer display only where the till switches it on", () => {
		expect(displayButton(false).exists()).toBe(false)
		wrapper.unmount()
		expect(displayButton(undefined).exists()).toBe(false)
		wrapper.unmount()
		expect(displayButton(true).exists()).toBe(true)
	})

	it("is handed the till's switch by the page", () => {
		expect(source("../../../pages/POSSale.vue")).toMatch(
			/:customer-display-enabled="posSettingsStore\.enableCustomerDisplay"/,
		)
	})
})
