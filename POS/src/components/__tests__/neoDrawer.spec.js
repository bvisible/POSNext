/**
 * //// Neoffice — added file (no upstream equivalent). The till's wide drawer (20.12.2026), the window every wide screen of the till docks in: it sits
 * //// at the right, the height of the screen, with the room the screen leaves at the left only; its head says what it is about (eyebrow, title,
 * //// steps), what one works on scrolls under it, and a card at the right says what the window is about and holds the foot with the ink action.
 * //// Under 1 400 px of screen the card folds to a strip and the foot becomes a bar under the work; the choice is kept.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";

vi.hoisted(() => {
	globalThis.__ = (s, args) =>
		args ? String(s).replace(/\{(\d+)\}/g, (m, i) => args[i] ?? m) : s;
});

const { default: NeoDrawer } = await import("../NeoDrawer.vue");

const mounted = [];
function open(props = {}, slots = {}) {
	const wrapper = mount(NeoDrawer, {
		attachTo: document.body,
		props: { modelValue: true, title: "Session tickets", ...props },
		slots: {
			default: "<p data-body>the work</p>",
			card: "<p data-card-text>7 tickets</p>",
			foot: '<button data-foot-action type="button">Close</button>',
			...slots,
		},
		global: { mocks: { __: globalThis.__ } },
	});
	mounted.push(wrapper);
	return wrapper;
}
const $ = (selector) => document.body.querySelector(selector);

function setScreen(width) {
	Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
}

beforeEach(() => {
	localStorage.clear();
	setScreen(1440);
});
afterEach(() => {
	while (mounted.length) mounted.pop().unmount();
	document.body.innerHTML = "";
});

describe("the till's wide drawer", () => {
	it("says what it is about in its head: the eyebrow, then the title", async () => {
		open({ eyebrow: "Closing · Till 1" });
		await nextTick();
		expect($("[data-neo-drawer]")).toBeTruthy();
		expect($("[data-drawer-eyebrow]").textContent).toBe("Closing · Till 1");
		expect($("[data-drawer-title]").textContent).toBe("Session tickets");
		expect($("[data-body]").textContent).toBe("the work");
	});

	it("is the screen less 5 %, docked at the right, with its left corners rounded", async () => {
		open();
		await nextTick();
		const drawer = $("[data-neo-drawer]");
		expect(drawer.className).toContain("right-0");
		expect(drawer.className).toContain("inset-y-0");
		expect(drawer.className).toContain("rounded-l-[20px]");
		expect(drawer.className).toContain("w-[95vw]");
	});

	it("shows the steps with the one in hand marked, and a way back once there is one", async () => {
		const wrapper = open({
			steps: [
				{ key: "count", label: "Count" },
				{ key: "tickets", label: "Tickets" },
			],
			step: "tickets",
			canGoBack: true,
		});
		await nextTick();
		const steps = [...document.body.querySelectorAll("[data-drawer-step]")];
		expect(steps.map((step) => step.textContent.replace(/\s+/g, " ").trim())).toEqual([
			"A Count",
			"B Tickets",
		]);
		expect(steps[0].getAttribute("aria-current")).toBeNull();
		expect(steps[1].getAttribute("aria-current")).toBe("step");
		$("[data-drawer-back]").click();
		expect(wrapper.emitted("back")).toHaveLength(1);
	});

	it("shows neither steps nor a way back when it has none", async () => {
		open();
		await nextTick();
		expect(document.body.querySelector("[data-drawer-step]")).toBeNull();
		expect($("[data-drawer-back]")).toBeNull();
	});

	it("holds the card at the right with the foot at its bottom, and the cross", async () => {
		open();
		await nextTick();
		const card = $("[data-drawer-card]");
		expect(card.querySelector("[data-card-text]").textContent).toBe("7 tickets");
		expect(card.querySelector("[data-drawer-foot] [data-foot-action]")).toBeTruthy();
		expect(card.querySelector("[data-drawer-close]")).toBeTruthy();
	});

	it("closes on the cross", async () => {
		const wrapper = open();
		await nextTick();
		$("[data-drawer-close]").click();
		expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([false]);
	});

	it("closes on Escape", async () => {
		const wrapper = open();
		await nextTick();
		$("[data-neo-drawer]").dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
		);
		await nextTick();
		expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([false]);
	});

	it("sits under the till's own dialogs (z 400+), so a window opened from it shows above it", async () => {
		open();
		await nextTick();
		expect($("[data-neo-drawer]").className).toContain("z-[300]");
		expect(document.body.querySelector(".neo-drawer-veil").className).toContain("z-[300]");
	});

	it("goes one step back on Escape when it has a step to go back to, instead of closing", async () => {
		const wrapper = open({ canGoBack: true });
		await nextTick();
		$("[data-neo-drawer]").dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
		);
		await nextTick();
		expect(wrapper.emitted("back")).toHaveLength(1);
		expect(wrapper.emitted("update:modelValue")).toBeUndefined();
	});

	it("draws nothing while closed", async () => {
		open({ modelValue: false });
		await nextTick();
		expect($("[data-neo-drawer]")).toBeNull();
	});
});

describe("the card folds to a strip on a narrow screen", () => {
	it("stays open at 1 440 px and folds by itself under 1 400 px", async () => {
		open();
		await nextTick();
		expect($("[data-drawer-card]")).toBeTruthy();
		expect($("[data-drawer-strip]")).toBeNull();

		setScreen(1280);
		open();
		await nextTick();
		expect(document.body.querySelectorAll("[data-drawer-strip]")).toHaveLength(1);
	});

	it("reads the screen again each time it opens: a drawer mounted wide and opened after the tablet was turned folds", async () => {
		const wrapper = open({ modelValue: false });
		await nextTick();
		setScreen(1280);
		await wrapper.setProps({ modelValue: true });
		await nextTick();
		expect($("[data-drawer-card]")).toBeNull();
		expect(document.body.querySelectorAll("[data-drawer-strip]")).toHaveLength(1);

		// And back to a wide screen: it opens unfolded again, since nobody chose anything
		await wrapper.setProps({ modelValue: false });
		await nextTick();
		setScreen(1440);
		await wrapper.setProps({ modelValue: true });
		await nextTick();
		expect($("[data-drawer-card]")).toBeTruthy();
		expect($("[data-drawer-strip]")).toBeNull();
	});

	it("moves the foot to a bar under the work when folded, and keeps the cross on the strip", async () => {
		setScreen(1280);
		open();
		await nextTick();
		expect($("[data-drawer-card]")).toBeNull();
		const bar = $("[data-drawer-bar]");
		expect(bar.querySelector("[data-foot-action]")).toBeTruthy();
		expect($("[data-drawer-strip] [data-drawer-close]")).toBeTruthy();
		// What the card said stays out of sight, not in two places
		expect(document.body.querySelector("[data-card-text]")).toBeNull();
	});

	it("gives a card with a head the whole width under the cross", async () => {
		open({}, { "card-head": "<p data-card-head>Customer</p>" });
		await nextTick();
		expect($("[data-drawer-card-head] [data-card-head]")).toBeTruthy();
		expect($("[data-card-text]").parentElement.className).not.toContain("pe-6");
	});

	it("never folds where the card is what the window is opened for, and leaves the page in view when it is narrow", async () => {
		setScreen(1024);
		open({ cardStays: true, narrow: true });
		await nextTick();
		expect($("[data-drawer-card]")).toBeTruthy();
		expect($("[data-drawer-strip]")).toBeNull();
		expect($("[data-drawer-fold]")).toBeNull();
		expect($("[data-neo-drawer]").className).toContain("1000px");
	});

	// Validated on 28.12.2026 on a board of every device: a summary keeps its narrow card, a card one reads and acts on takes 40 %
	it("gives a card that is read 40 % of the drawer, and a summary its 320 px", async () => {
		open({ cardStays: true, cardReads: true });
		await nextTick();
		expect($("[data-drawer-card]").className).toContain("w-[clamp(20rem,40%,38rem)]");
		mounted.pop().unmount();
		open();
		await nextTick();
		expect($("[data-drawer-card]").className).toMatch(/(^| )w-80( |$)/);
	});

	it("shows one thing at a time where a card that is read has no room: its foot under the work, no strip, whatever was chosen for the others", async () => {
		localStorage.setItem("pos_drawer_card_folded", "0");
		setScreen(820);
		open({ cardStays: false, cardReads: true });
		await nextTick();
		expect($("[data-drawer-bar] [data-foot-action]")).toBeTruthy();
		expect($("[data-drawer-card]")).toBeNull();
		expect($("[data-drawer-strip]")).toBeNull();
	});

	it("unfolds on the arrow, at any size, and keeps the choice for the next drawer", async () => {
		setScreen(1280);
		open();
		await nextTick();
		$("[data-drawer-fold]").click();
		await nextTick();
		expect($("[data-drawer-card]")).toBeTruthy();
		expect(localStorage.getItem("pos_drawer_card_folded")).toBe("0");

		// A wider screen does not undo what the person chose
		mounted.pop().unmount();
		setScreen(1440);
		open();
		await nextTick();
		expect($("[data-drawer-card]")).toBeTruthy();

		$("[data-drawer-fold]").click();
		await nextTick();
		expect($("[data-drawer-strip]")).toBeTruthy();
		expect(localStorage.getItem("pos_drawer_card_folded")).toBe("1");
	});
});
