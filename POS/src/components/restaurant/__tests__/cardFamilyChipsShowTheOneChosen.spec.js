/**
 * //// Neoffice — added file (no upstream equivalent). The row of families keeps the one chosen in sight (asked on 18.12.2026: a card that
 * //// opens on a group chosen by its manager showed that group with its button off the edge of the row, behind the menu buttons). When the
 * //// chosen family is out of the visible part of the row, the row slides just far enough to show it; a family already in sight leaves it alone.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";

vi.hoisted(() => {
	globalThis.__ = (s) => s;
});

vi.mock("../CardPickerMenu.vue", () => ({
	default: { name: "CardPickerMenu", template: "<div />" },
}));

const { default: CardFamilyChips } = await import("../CardFamilyChips.vue");

// jsdom lays nothing out: the row is 200 px wide at 0, and each family sits where this table puts it
const ROW = { left: 0, right: 200 };
const PLACE = {
	"Menu du jour": { left: 0, right: 80 },
	Entrées: { left: 90, right: 170 },
	Plats: { left: 180, right: 260 },
	Desserts: { left: 320, right: 420 },
	All: { left: -100, right: -20 },
};

let wrapper;
let rects;
beforeEach(() => {
	rects = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function () {
		const box = this.hasAttribute("data-chips-row")
			? ROW
			: PLACE[this.textContent.trim()] || { left: 0, right: 0 };
		return { ...box, top: 0, bottom: 30, width: box.right - box.left, height: 30 };
	});
});
afterEach(() => {
	wrapper?.unmount();
	rects.mockRestore();
});

function chips(props = {}) {
	wrapper = mount(CardFamilyChips, {
		props: {
			families: ["Menu du jour", "Entrées", "Plats", "Desserts"],
			selected: null,
			...props,
		},
		global: { mocks: { __: globalThis.__ } },
	});
	return wrapper;
}
const row = () => wrapper.get("[data-chips-row]").element;

describe("the row of families", () => {
	it("slides to show a chosen family that is off its right edge", async () => {
		chips({ selected: "Desserts" });
		await nextTick();
		expect(row().scrollLeft).toBe(220);
	});

	it("slides again when another family, off the edge, is chosen", async () => {
		chips({ selected: "Entrées" });
		await nextTick();
		expect(row().scrollLeft).toBe(0);
		await wrapper.setProps({ selected: "Plats" });
		await nextTick();
		expect(row().scrollLeft).toBe(60);
	});

	it("leaves the row alone when the chosen family is already in sight", async () => {
		chips({ selected: "Entrées" });
		await nextTick();
		expect(row().scrollLeft).toBe(0);
	});

	it("slides back to show a chosen family that is off its left edge", async () => {
		PLACE["Menu du jour"] = { left: -100, right: -20 };
		try {
			chips({ selected: null });
			row().scrollLeft = 500;
			await wrapper.setProps({ selected: "Menu du jour" });
			await nextTick();
			expect(row().scrollLeft).toBe(400);
		} finally {
			PLACE["Menu du jour"] = { left: 0, right: 80 };
		}
	});

	it("does nothing for « All », which has no chosen family to show", async () => {
		chips({ selected: null });
		await nextTick();
		expect(row().scrollLeft).toBe(0);
	});
});
