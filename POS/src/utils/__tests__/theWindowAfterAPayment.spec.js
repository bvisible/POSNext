/**
 * //// Neoffice — added file (no upstream equivalent). What the window after a payment says: the invoice that is booked, or the sale this device keeps until the network is back. Upstream said
 * //// « Invoice pos_offline_6c69fddf-… created successfully » for a sale no server knows yet, and offered to mail it (24.12.2026).
 */
import { readFileSync } from "node:fs"
import { beforeAll, describe, expect, it, vi } from "vitest"

vi.mock("@/utils/printInvoice", async () => {
	const { begunOnline } = await import("@/utils/submitRequestId")
	return { isLocalOnlyInvoiceName: (name) => /^(OFFLINE-|pos_offline_)/.test(name) || begunOnline(name) }
})

const { afterThePayment } = await import("@/utils/afterThePayment")
const page = readFileSync(new URL("../../pages/POSSale.vue", import.meta.url), "utf8")

beforeAll(() => {
	globalThis.__ = (text, args = []) => args.reduce((said, arg, index) => said.replace(`{${index}}`, arg), text)
})

describe("the window after a payment", () => {
	it("names the invoice that is booked, which can be mailed", () => {
		expect(afterThePayment("FA-2026-00001")).toEqual({
			title: "Invoice Created Successfully",
			said: "Invoice FA-2026-00001 created successfully!",
			canBeMailed: true,
		})
	})

	it.each(["pos_offline_6c69fddf-f333", "pos_online_bc1f26ae-02c8", "OFFLINE-1735058940000"])(
		"says that the sale %s stays on this device, without its key, and mails nothing",
		(key) => {
			const window = afterThePayment(key)
			expect(window.title).toBe("Sale kept on this device")
			expect(window.said).toBe("It is sent by itself once the network is back.")
			expect(window.canBeMailed).toBe(false)
			expect(JSON.stringify(window)).not.toContain(key)
		}
	)

	it("is what the page shows: its title, its words, and the button that mails", () => {
		expect(page).toContain("afterThePayment(uiStore.lastInvoiceName)")
		expect(page).toContain("{{ paidWindow.title }}")
		expect(page).toContain("{{ paidWindow.said }}")
		expect(page).toMatch(/v-if="paidWindow\.canBeMailed"[^>]*@click="showEmailInvoiceDialog = true"/)
	})

	it.each(["uiStore.showSuccessDialog", "uiStore.showErrorDialog"])("the buttons of the window %s are as high as a finger, on a phone too (25.12.2026)", (model) => {
		const from = page.indexOf(`v-model="${model}"`)
		expect(from).toBeGreaterThan(0)
		const buttons = page.slice(from, page.indexOf("</Dialog>", from)).match(/<Button\b[^>]*>/g)
		expect(buttons.length).toBeGreaterThan(1)
		expect(buttons.filter((tag) => !tag.includes("min-h-[48px]"))).toEqual([])
	})

	it("no message of the page gives a waiter the key of a sale kept here", () => {
		expect(page).not.toMatch(/Invoice \{0\} saved offline/)
	})
})
