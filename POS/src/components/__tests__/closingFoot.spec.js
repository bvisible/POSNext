/**
 * //// Neoffice — added file (no upstream equivalent). The buttons of the closing drawer's card (20.12.2026): real buttons, the big
 * //// closing one first and in the colour of the count, then the X ticket, the tickets and the way out under it.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (s, args) =>
		args ? String(s).replace(/\{(\d+)\}/g, (m, i) => args[i] ?? m) : s;
});

const { default: ClosingFoot } = await import("../ClosingFoot.vue");

function foot(props = {}) {
	return mount(ClosingFoot, {
		props: {
			primaryLabel: "Close Shift",
			tone: "idle",
			primaryDisabled: true,
			wayOutLabel: "Cancel",
			showTickets: true,
			recapLabel: "X ticket",
			...props,
		},
		global: { mocks: { __: globalThis.__ } },
	});
}
const $ = (wrapper, hook) => wrapper.find(`[${hook}]`);

describe("the buttons of the closing card", () => {
	it("are real buttons, the closing one under the others in the markup so the card shows it first", () => {
		const wrapper = foot();
		const buttons = wrapper.findAll("button");
		expect(buttons.map((b) => b.attributes("type"))).toEqual([
			"button",
			"button",
			"button",
			"button",
		]);
		// the card reverses the order: way out, tickets, X ticket, then the main one last in the markup
		expect(buttons.map((b) => b.text().replace(/Esc$/, "").trim())).toEqual([
			"Cancel",
			"View and correct the tickets",
			"X ticket",
			"Close Shift",
		]);
	});

	it("shows the closing button grey and refused until everything is counted", () => {
		const wrapper = foot();
		expect($(wrapper, "data-primary").attributes("disabled")).toBeDefined();
		expect($(wrapper, "data-primary").classes()).toContain("bg-gray-200");
	});

	it("turns it green when the count balances and red when it does not", async () => {
		const wrapper = foot({ tone: "balanced", primaryDisabled: false });
		expect($(wrapper, "data-primary").classes()).toContain("bg-green-600");
		expect($(wrapper, "data-primary").attributes("disabled")).toBeUndefined();
		await wrapper.setProps({ tone: "gap" });
		expect($(wrapper, "data-primary").classes()).toContain("bg-red-600");
		await wrapper.setProps({ tone: "ink" });
		expect($(wrapper, "data-primary").classes()).toContain("bg-gray-900");
	});

	it("tells each press to the closing, and the way out shows its key", async () => {
		const wrapper = foot({ tone: "balanced", primaryDisabled: false });
		await $(wrapper, "data-primary").trigger("click");
		await $(wrapper, "data-tickets").trigger("click");
		await $(wrapper, "data-recap").trigger("click");
		await $(wrapper, "data-way-out").trigger("click");
		expect(
			Object.keys(wrapper.emitted())
				.filter((name) => name !== "click")
				.sort()
		).toEqual(["primary", "recap", "tickets", "way-out"]);
		expect($(wrapper, "data-way-out").find("kbd").text()).toBe("Esc");
	});

	it("leaves out the tickets and the recap when the till has none, and the closing button when there is nothing to close", () => {
		const wrapper = foot({ showTickets: false, recapLabel: "", showPrimary: false });
		expect($(wrapper, "data-tickets").exists()).toBe(false);
		expect($(wrapper, "data-recap").exists()).toBe(false);
		expect($(wrapper, "data-primary").exists()).toBe(false);
		expect($(wrapper, "data-way-out").exists()).toBe(true);
	});

	it("says under the closing button why it is grey, green or red: what is missing, what is done, the variance", async () => {
		const wrapper = foot({ hint: "Please enter all closing amounts", hintTone: "warn" });
		expect($(wrapper, "data-hint").text()).toBe("Please enter all closing amounts");
		expect($(wrapper, "data-hint").classes()).toContain("text-yellow-600");
		await wrapper.setProps({ hint: "✓ Shift closed successfully", hintTone: "ok" });
		expect($(wrapper, "data-hint").classes()).toContain("text-green-600");
		await wrapper.setProps({ hint: "Net variance CHF -2.90", hintTone: "bad" });
		expect($(wrapper, "data-hint").classes()).toContain("text-red-600");
		await wrapper.setProps({ hint: "2 amounts left to enter", hintTone: "muted" });
		expect($(wrapper, "data-hint").classes()).toContain("text-gray-500");
	});

	it("refuses every button but the way out's own while the closing is in progress", () => {
		const wrapper = foot({
			tone: "balanced",
			primaryDisabled: true,
			primaryLoading: true,
			busy: true,
		});
		expect($(wrapper, "data-way-out").attributes("disabled")).toBeDefined();
		expect($(wrapper, "data-tickets").attributes("disabled")).toBeDefined();
		expect($(wrapper, "data-recap").attributes("disabled")).toBeDefined();
		expect($(wrapper, "data-primary").attributes("aria-busy")).toBe("true");
	});

	it("goes to the missing amount when it is pressed grey, and only then (22.12.2026)", async () => {
		const wrapper = foot();
		await $(wrapper, "data-primary-box").trigger("click");
		expect(wrapper.emitted("missing")).toHaveLength(1);
		expect(wrapper.emitted("primary")).toBeUndefined();
		// a disabled button hears no press: it lets it through to the box around it
		expect($(wrapper, "data-primary").classes()).toContain("pointer-events-none");

		await wrapper.setProps({ tone: "balanced", primaryDisabled: false });
		await $(wrapper, "data-primary").trigger("click");
		expect(wrapper.emitted("missing")).toHaveLength(1);
		expect(wrapper.emitted("primary")).toHaveLength(1);

		await wrapper.setProps({ primaryDisabled: true, primaryLoading: true });
		await $(wrapper, "data-primary-box").trigger("click");
		expect(wrapper.emitted("missing")).toHaveLength(1);
	});
});
