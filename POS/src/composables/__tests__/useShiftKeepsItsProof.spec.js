/**
 * //// Neoffice — added file (no upstream equivalent). What proves the session a till has open (pos_next/api/shifts.py, offline_proof) is kept with that session, on the device too: a sale made
 * //// without the network carries it, and a colleague who signs in afterwards on the same tablet can send it (24.12.2026).
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("frappe-ui", () => ({ createResource: (options) => ({ ...options, fetch: vi.fn(), submit: vi.fn() }) }))
vi.mock("@/utils/cashRounding", () => ({ ensureCashRounding: vi.fn() }))

const { shiftState, useShift } = await import("@/composables/useShift")
const { usePOSShiftStore } = await import("@/stores/posShift")

const OPEN = { pos_opening_shift: { name: "SHIFT-1" }, pos_profile: { name: "Till" }, company: { name: "The Bistro Ltd" }, offline_proof: "proof-1" }

beforeEach(() => {
	setActivePinia(createPinia())
	localStorage.clear()
	shiftState.value = { isOpen: false }
})

describe("the proof of the session", () => {
	it("is known once the session is, whether it was open already or is opened here", () => {
		useShift().checkOpeningShift.onSuccess(OPEN)
		expect(usePOSShiftStore().offlineProof).toBe("proof-1")

		useShift().createOpeningShift.onSuccess({ ...OPEN, offline_proof: "proof-2" })
		expect(usePOSShiftStore().offlineProof).toBe("proof-2")
	})

	it("comes back with it when the page is loaded without the network", () => {
		useShift().checkOpeningShift.onSuccess(OPEN)
		shiftState.value = { isOpen: false }
		vi.spyOn(console, "error").mockImplementation(() => {})

		useShift().checkOpeningShift.onError(new TypeError("Failed to fetch"))

		expect(usePOSShiftStore().currentShift.name).toBe("SHIFT-1")
		expect(usePOSShiftStore().offlineProof).toBe("proof-1")
	})

	it("ends with it, and is nothing on a site that gives none", () => {
		useShift().checkOpeningShift.onSuccess(OPEN)
		useShift().submitClosingShift.onSuccess()
		expect(usePOSShiftStore().offlineProof).toBeNull()

		const { offline_proof: _none, ...older } = OPEN
		useShift().checkOpeningShift.onSuccess(older)
		expect(usePOSShiftStore().offlineProof).toBeNull()
	})
})
