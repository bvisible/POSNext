//// Neoffice — added file (no upstream equivalent). The payment window and the change the cash block says to give back (asked on 2026-12-21,
//// partial payment at a restaurant table: 30.00 handed over for 23.50, the 6.50 that goes back was taken for a tip by the till's detection).
//// The window is too large to mount in a test: its source is read, as the other specs of the window do. The rules themselves are tested in
//// utils (tillTips.spec.js, cashTender spec) and the block in theCashBlockOpensOnWhatIsDueAndSaysTheChange.spec.js.
import { describe, expect, it } from "vitest"
import dialogSource from "../PaymentDialog.vue?raw"

describe("the payment window and the change the cash block says to give back", () => {
	it("takes the tip of an overpayment from the one rule, which knows what the block said", () => {
		expect(dialogSource).toContain('import { tipOfTheChange, tipRules } from "@/utils/tillTips";')
		expect(dialogSource).toMatch(/tipAmount\.value = tipOfTheChange\(\{\s+change: newChange,\s+available: tipsAvailable\.value,\s+autoDetect: tipsAutoDetect\.value,\s+statedTip: cashStatedTip\.value,\s+\/\/\/\/[^\n]*\s+paidAhead: [^\n]+\s+\}\);/)
		// the old reading, whose detection turned any surplus into a tip, is gone
		expect(dialogSource).not.toMatch(/if \(tipsAvailable\.value && tipsAutoDetect\.value && newChange > 0\) \{\s+tipAmount\.value = newChange;/)
	})

	it("says what the block said of the surplus before the payment goes in, and takes it back when the payment did not go in", () => {
		const add = dialogSource.slice(dialogSource.indexOf("async function cashTenderAdd("), dialogSource.indexOf("async function cashTenderEnter("))
		expect(add).toContain("if (entry.received === null && !netOnly) cashStatedTip.value = tipsAvailable.value ? tipCents / 100 : 0;")
		expect(add.indexOf("cashStatedTip.value = tipsAvailable.value")).toBeLessThan(add.indexOf("await addCustomPayment(method, cents / 100);"))
		expect(add).toContain("settleCashBlock(paidBefore);")
		//// Neoffice — and the block counts the next money from the start once the payment is in (2026-12-23)
		expect(add).toMatch(/if \(totalPaid\.value > paidBefore\) cashBlock\.value\?\.restart\(\);\s+else cashStatedTip\.value = null;/)
	})

	it("hands the block what it needs: the till takes tips, and the tip it kept comes back with « Add » and « Collect »", () => {
		//// Neoffice — and not for a part paid in another currency, whose change goes back whole (asked on 2026-12-21)
		expect(dialogSource).toContain(':tips="cashBlockTakesTips"')
		expect(dialogSource).toContain("() => tipsAvailable.value && !(foreignCash.value && (cashPartIsAPart.value || booksNoSurplus.value))")
		expect(dialogSource).toContain("async function cashTenderAdd(receivedCents, tipCents = 0, back = null) {")
		expect(dialogSource).toContain("async function cashTenderEnter(receivedCents, tipCents = 0, back = null) {")
		expect(dialogSource).toContain("await cashTenderAdd(receivedCents, tipCents, back);")
	})

	it("starts every opening of the window without anything said, and forgets it when the change is gone", () => {
		expect(dialogSource).toMatch(/tipAmount\.value = 0;\s+cashStatedTip\.value = null;\s+deactivateSplit\(\);/)
		expect(dialogSource).toContain("if (!(newChange > 0)) cashStatedTip.value = null;")
	})

	it("completes the sale at once when the block said what stays as a tip: the cashier has answered", () => {
		expect(dialogSource).toMatch(/const tipProposed =\s+changeAmount\.value > 0 && allowsOverpayment\.value && showTipDetection\.value && cashStatedTip\.value === null;/)
	})
})
