/**
 * //// Neoffice — added file (no upstream equivalent). The search of the open card and its grid / list switch (NeoResto lot 1, 03.11.2026): what is typed goes out as `update:query`,
 * //// the switch says `update:view`, and the one that is on is pressed. They sit at the end of the row of the card buttons.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (s) => s;
});

vi.mock("../CardPickerMenu.vue", () => ({
	default: { name: "CardPickerMenu", template: "<div />" },
}));

const { default: CardSearchBar } = await import("../CardSearchBar.vue");
const { default: CardFamilyChips } = await import("../CardFamilyChips.vue");

let wrapper;
afterEach(() => wrapper?.unmount());

function bar(props = {}) {
	wrapper = mount(CardSearchBar, {
		props: { query: "", view: "grid", ...props },
		global: { mocks: { __: globalThis.__ } },
	});
	return wrapper;
}

const toggle = () => wrapper.find('[data-test="card-search-toggle"]');
const field = () => wrapper.find('[data-test="card-search-input"]');

async function openSearch() {
	await toggle().trigger("click");
	return field();
}

describe("the search of the card", () => {
	it("is a magnifier at rest, with no field taking the room of the families", () => {
		bar();

		expect(toggle().exists()).toBe(true);
		expect(field().exists()).toBe(false);
		// As wide as what it holds, never the share of the row the field had
		expect(wrapper.get('[data-test="card-search-bar"]').classes()).toContain("flex-none");
		expect(wrapper.get('[data-test="card-search-bar"]').classes()).not.toContain("flex-1");
	});

	it("opens into its field when the pointer is on it, and goes back when the pointer leaves", async () => {
		bar();

		await wrapper.get('[data-test="card-search"]').trigger("mouseenter");
		expect(field().exists()).toBe(true);
		// The magnifier does not move out from under the pointer that opened the field
		expect(toggle().exists()).toBe(true);

		await wrapper.get('[data-test="card-search"]').trigger("mouseleave");
		expect(field().exists()).toBe(false);
	});

	it("puts the cursor in the field on a click, also when the pointer's arrival opened it just before", async () => {
		wrapper = mount(CardSearchBar, {
			props: { query: "", view: "grid" },
			global: { mocks: { __: globalThis.__ } },
			attachTo: document.body,
		});
		await wrapper.get('[data-test="card-search"]').trigger("mouseenter");
		expect(document.activeElement).not.toBe(field().element);

		await toggle().trigger("click");
		await wrapper.vm.$nextTick();

		expect(document.activeElement).toBe(field().element);
	});

	it("opens over the row, not in it: the field is drawn on top of the families, at the right of its slot", async () => {
		bar();

		await openSearch();

		const opened = wrapper.get('[data-test="card-search-open"]');
		expect(opened.classes()).toEqual(expect.arrayContaining(["absolute", "end-0", "z-20"]));
	});

	it("says what is typed", async () => {
		bar();
		const input = await openSearch();

		await input.setValue("soup");

		expect(wrapper.emitted("update:query")).toEqual([["soup"]]);
	});

	it("shows the text it was given once it is opened", async () => {
		bar({ query: "pizza" });

		expect((await openSearch()).element.value).toBe("pizza");
	});

	it("stays open while the person types, even when the pointer leaves", async () => {
		bar();
		const input = await openSearch();
		await input.trigger("focus");

		await wrapper.get('[data-test="card-search"]').trigger("mouseleave");

		expect(field().exists()).toBe(true);
	});

	it("goes back to the magnifier out of the field, and the magnifier says that a search is on", async () => {
		bar({ query: "pizza" });
		const input = await openSearch();
		await input.trigger("focus");

		await input.trigger("blur");

		expect(field().exists()).toBe(false);
		expect(toggle().classes()).toContain("border-amber-500");
		expect(toggle().attributes("title")).toBe("pizza");
		expect(wrapper.emitted("update:query")).toBeUndefined();
	});

	it("has the plain magnifier when nothing is typed", () => {
		bar();

		expect(toggle().classes()).not.toContain("border-amber-500");
	});

	it("empties with its cross, which shows only where there is text", async () => {
		bar();
		await openSearch();
		expect(wrapper.find('[data-test="card-search-clear"]').exists()).toBe(false);
		await wrapper.setProps({ query: "tea" });

		await wrapper.get('[data-test="card-search-clear"]').trigger("click");

		expect(wrapper.emitted("update:query")).toEqual([[""]]);
	});

	it("is emptied and closed by Escape", async () => {
		bar({ query: "tea" });
		const input = await openSearch();

		await input.trigger("keydown", { key: "Escape" });

		expect(wrapper.emitted("update:query")).toEqual([[""]]);
	});

	it("presses the layout that is on, and says the other when it is clicked", async () => {
		bar({ view: "list" });
		expect(wrapper.get('[data-view="list"]').attributes("aria-pressed")).toBe("true");
		expect(wrapper.get('[data-view="grid"]').attributes("aria-pressed")).toBe("false");

		await wrapper.get('[data-view="grid"]').trigger("click");

		expect(wrapper.emitted("update:view")).toEqual([["grid"]]);
	});
});

describe("the row of the families", () => {
	const mountRow = (slots = {}, props = {}) =>
		mount(CardFamilyChips, {
			props: { families: ["Starters", "Mains"], selected: null, ...props },
			slots,
			global: { mocks: { __: globalThis.__ } },
		});

	it("carries the search at its end, in the same line, wrapping under the families where the pane is narrow", () => {
		const row = mountRow({ aside: '<div data-test="the-search" />' });

		expect(
			row.get('[data-test="card-chips-aside"]').find('[data-test="the-search"]').exists()
		).toBe(true);
		expect(row.find("[data-card-chips] > div").classes()).toContain("flex-wrap");
		row.unmount();
	});

	it("keeps the search on a card that has no family at all: the row holds nothing else", () => {
		const row = mountRow({ aside: '<div data-test="the-search" />' }, { families: [] });

		expect(row.find('[data-chip="all"]').exists()).toBe(false);
		expect(row.find('[data-test="the-search"]').exists()).toBe(true);
		row.unmount();
	});

	it("is not drawn at all with no family and nothing to put at its end", () => {
		const row = mountRow({}, { families: [] });

		expect(row.find("[data-card-chips]").exists()).toBe(false);
		row.unmount();
	});

	it("gives the families the room: the end of the row is as wide as what it holds and stands at the right", () => {
		const row = mountRow({ aside: '<div data-test="the-search" />' });

		const aside = row.get('[data-test="card-chips-aside"]').classes();
		expect(aside).toEqual(expect.arrayContaining(["flex-none", "ms-auto"]));
		expect(aside.some((name) => name.startsWith("flex-[1_1"))).toBe(false);
		row.unmount();
	});

	it("holds no empty group where nothing is put at its end", () => {
		const row = mountRow();

		expect(row.find('[data-test="card-chips-aside"]').exists()).toBe(false);
		row.unmount();
	});
});
