/**
 * //// Neoffice — added file (no upstream equivalent). The allergens, diets and qualities of the item panel and of the card editor are written in the language of the till
 * //// (product owner, 13.12.2026: « allergènes… à traduire »): the name of a seeded badge comes from the catalogue under the context of the public menu, and a badge the restaurant made
 * //// itself stays as it was typed.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { BADGE_CONTEXT, badgeLabel } from "../badgeLabel";

const FRENCH = {
	"Celery:Menu Badge": "Céleri",
	"Tree Nuts:Menu Badge": "Fruits à coque",
	Celery: "Céleri (sans contexte)",
};

beforeEach(() => {
	globalThis.__ = (msg, _replace, ctx) => FRENCH[ctx ? `${msg}:${ctx}` : msg] || msg;
});

describe("the name of a badge", () => {
	it("is read under the context of the public menu", () => {
		expect(BADGE_CONTEXT).toBe("Menu Badge");
		expect(badgeLabel({ badge_name: "Celery" })).toBe("Céleri");
		expect(badgeLabel({ badge_name: "Tree Nuts" })).toBe("Fruits à coque");
	});

	it("stays as typed for a badge the restaurant made itself", () => {
		expect(badgeLabel({ badge_name: "Gluten-free bun" })).toBe("Gluten-free bun");
	});

	it("is empty for a badge with no name", () => {
		expect(badgeLabel({})).toBe("");
		expect(badgeLabel(undefined)).toBe("");
	});
});
