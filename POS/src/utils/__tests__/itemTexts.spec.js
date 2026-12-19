//// Neoffice — added file (no upstream equivalent). The texts of an item as a screen sends them (asked on 19.12.2026).
import { describe, expect, it } from "vitest";
import { changedTexts, textsOf, withoutTexts } from "../itemTexts";

describe("the texts of an item", () => {
	it("are always the three, as text", () => {
		expect(textsOf()).toEqual({
			description: "",
			short_description: "",
			long_description: "",
		});
		expect(textsOf({ description: "Soup", long_description: null })).toEqual({
			description: "Soup",
			short_description: "",
			long_description: "",
		});
	});

	it("are sent only when the person changed them", () => {
		const original = textsOf({
			description: "Soup",
			short_description: "S",
			long_description: "L",
		});
		expect(changedTexts({ ...original }, original, true)).toEqual({});
		expect(
			changedTexts({ ...original, description: "Soup of the day" }, original, true)
		).toEqual({
			description: "Soup of the day",
		});
	});

	it("can be emptied: an empty text is a change when there was one", () => {
		const original = textsOf({ description: "Soup", long_description: "L" });
		expect(
			changedTexts({ description: "Soup", long_description: "" }, original, true)
		).toEqual({
			long_description: "",
		});
	});

	it("leave the web shop's two alone on a site that has none", () => {
		const original = textsOf({ description: "Soup" });
		const form = { description: "Soup 2", short_description: "x", long_description: "y" };
		expect(changedTexts(form, original, false)).toEqual({ description: "Soup 2" });
	});

	it("are taken out of a form, to be sent apart", () => {
		const form = {
			item_name: "Soup",
			price: 5,
			description: "d",
			short_description: "s",
			long_description: "l",
		};
		expect(withoutTexts(form)).toEqual({ item_name: "Soup", price: 5 });
		expect(form.description).toBe("d");
	});
});
