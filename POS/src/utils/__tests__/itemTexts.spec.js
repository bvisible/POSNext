//// Neoffice — added file (no upstream equivalent). The description of an item as a screen sends it (asked on 19.12.2026).
import { describe, expect, it } from "vitest";
import { changedTexts, textsOf, withoutTexts } from "../itemTexts";

describe("the description of an item", () => {
	it("is always text", () => {
		expect(textsOf()).toEqual({ description: "" });
		expect(textsOf({ description: null })).toEqual({ description: "" });
		expect(textsOf({ description: "Soup" })).toEqual({ description: "Soup" });
	});

	it("is sent only when the person changed it", () => {
		const original = textsOf({ description: "Soup" });
		expect(changedTexts({ ...original }, original)).toEqual({});
		expect(changedTexts({ description: "Soup of the day" }, original)).toEqual({
			description: "Soup of the day",
		});
	});

	it("can be emptied: an empty text is a change when there was one", () => {
		const original = textsOf({ description: "Soup" });
		expect(changedTexts({ description: "" }, original)).toEqual({ description: "" });
	});

	it("is taken out of a form, to be sent apart", () => {
		const form = { item_name: "Soup", price: 5, description: "d" };
		expect(withoutTexts(form)).toEqual({ item_name: "Soup", price: 5 });
		expect(form.description).toBe("d");
	});
});
