/**
 * //// Neoffice — added file (no upstream equivalent). A price in its field reads to the centime and stays as typed while somebody writes (asked on 23.12.2026: « 17.5 » and « 1.8 » on the article page).
 */
import { ref } from "vue"
import { describe, expect, it } from "vitest"
import { priceText, usePriceText } from "../priceText"

describe("the text of a price", () => {
	it("has the decimals of its currency, and is whole when it is finer than them", () => {
		expect(priceText(17.5, "CHF")).toBe("17.50")
		expect(priceText("7", "CHF")).toBe("7.00")
		expect(priceText(0.125, "CHF")).toBe("0.125")
		expect(priceText(500, "JPY")).toBe("500")
		expect(priceText(3.5, "")).toBe("3.50")
	})

	it("is empty where there is no price", () => {
		expect([null, undefined, "", "abc"].map((value) => priceText(value, "CHF"))).toEqual(["", "", "", ""])
	})

	it("stays as typed while somebody writes, gives a number, and reads to the centime once the field is left", () => {
		const price = ref(17.5)
		const field = usePriceText(() => price.value, (value) => (price.value = value), () => "CHF")

		field.start()
		field.type("18.")
		expect([field.text, price.value]).toEqual(["18.", 18])
		field.type("18,5")
		expect([field.text, price.value]).toEqual(["18,5", 18.5])
		field.stop()
		expect(field.text).toBe("18.50")
		field.type("")
		expect(price.value).toBe("")
	})

	it("follows a price changed elsewhere, by a percentage for one", () => {
		const price = ref(10)
		const field = usePriceText(() => price.value, () => {}, () => "CHF")
		price.value = 11.5
		expect(field.text).toBe("11.50")
	})
})
