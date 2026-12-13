/**
 * //// Neoffice — added file (no upstream equivalent). « Which beeper? » (NeoResto, beepers layer 1): the dialog that asks which beeper was handed to the guest, by itself on an order opened empty and from the
 * //// header's pastille afterwards, and the pastille itself. The restaurant's numbers are buttons: the free ones can be pressed, the ones another order holds are greyed and refused, the order's own one is marked.
 * //// « Confirm » is the ink button; the other answer is « Later » when the question came by itself and « Cancel » when it came from the header, where « Beeper returned » also takes the beeper back.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (text, replace) =>
		replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n] ?? "") : text;
});
vi.mock("frappe-ui", () => ({
	FeatherIcon: { props: ["name"], template: '<i :data-icon="name" />' },
}));

const { default: BeeperDialog } = await import("../BeeperDialog.vue");
const { default: TableHeaderBar } = await import("../TableHeaderBar.vue");

const CHOICES = [
	{ number: 1, state: "free" },
	{ number: 2, state: "taken" },
	{ number: 3, state: "free" },
	{ number: 4, state: "mine" },
];

let wrapper;
function dialog(props = {}) {
	wrapper = mount(BeeperDialog, {
		props: { choices: CHOICES, mode: "change", ...props },
		global: { mocks: { __: globalThis.__ } },
		attachTo: document.body,
	});
	return wrapper;
}
const button = (number) => wrapper.find(`[data-test="beeper-${number}"]`);
const root = () => wrapper.get('[data-test="beeper-dialog"]');
const confirmButton = () => wrapper.find('[data-test="beeper-confirm"]');

afterEach(() => {
	wrapper?.unmount();
	wrapper = undefined;
});

describe("the beeper dialog", () => {
	it("is named by the question and by the table it is about", () => {
		dialog({ table: "Table 5" });

		expect(wrapper.find('[data-test="beeper-title"]').text()).toBe("Which beeper?");
		expect(wrapper.find('[data-test="beeper-table"]').text()).toBe("Table 5");
		expect(root().attributes("role")).toBe("dialog");
	});

	it("lists every number of the restaurant", () => {
		dialog();

		expect([1, 2, 3, 4].every((number) => button(number).exists())).toBe(true);
	});

	it("greys the numbers another order holds and refuses their press", async () => {
		dialog();

		expect(button(2).attributes("disabled")).toBeDefined();
		expect(button(2).attributes("title")).toBe("With another order");
		await button(2).trigger("click");
		expect(confirmButton().attributes("disabled")).toBeDefined();
	});

	it("starts on the order's own number and offers « Confirm » only once a number is chosen", async () => {
		dialog({ current: 4 });
		expect(button(4).attributes("aria-pressed")).toBe("true");
		expect(confirmButton().attributes("disabled")).toBeUndefined();

		wrapper.unmount();
		dialog();
		expect(confirmButton().attributes("disabled")).toBeDefined();
		await button(3).trigger("click");
		expect(confirmButton().attributes("disabled")).toBeUndefined();
	});

	it("sends the chosen number when « Confirm » is pressed", async () => {
		dialog();

		await button(3).trigger("click");
		await confirmButton().trigger("click");

		expect(wrapper.emitted("confirm")).toEqual([[3]]);
	});

	it("offers « Later » when the question came by itself, and « Cancel » when it came from the header", async () => {
		dialog({ mode: "open" });
		expect(wrapper.find('[data-test="beeper-later"]').exists()).toBe(true);
		expect(wrapper.find('[data-test="beeper-cancel"]').exists()).toBe(false);
		await wrapper.find('[data-test="beeper-later"]').trigger("click");
		expect(wrapper.emitted("later")).toHaveLength(1);

		wrapper.unmount();
		dialog({ mode: "change" });
		expect(wrapper.find('[data-test="beeper-cancel"]').exists()).toBe(true);
		await wrapper.find('[data-test="beeper-cancel"]').trigger("click");
		expect(wrapper.emitted("cancel")).toHaveLength(1);
	});

	it("treats a tap beside the dialog and Escape as the other answer of the mode", async () => {
		dialog({ mode: "open" });
		await root().trigger("click");
		expect(wrapper.emitted("later")).toHaveLength(1);

		wrapper.unmount();
		dialog({ mode: "change" });
		await root().trigger("keydown.esc");
		expect(wrapper.emitted("cancel")).toHaveLength(1);
	});

	it("offers « Beeper returned » only to an order that holds a beeper", async () => {
		dialog({ current: null });
		expect(wrapper.find('[data-test="beeper-give-back"]').exists()).toBe(false);

		wrapper.unmount();
		dialog({ current: 4 });
		await wrapper.find('[data-test="beeper-give-back"]').trigger("click");
		expect(wrapper.emitted("give-back")).toHaveLength(1);
	});

	it("says so when every beeper is with an order, and keeps its own number when it holds one", () => {
		dialog({
			choices: [
				{ number: 1, state: "taken" },
				{ number: 2, state: "taken" },
			],
		});
		expect(wrapper.find('[data-test="beeper-none-free"]').exists()).toBe(true);

		wrapper.unmount();
		dialog({
			choices: [
				{ number: 1, state: "taken" },
				{ number: 2, state: "mine" },
			],
			current: 2,
		});
		expect(wrapper.find('[data-test="beeper-none-free"]').exists()).toBe(false);
	});

	it("waits for the server: every button is off while a save is on its way", () => {
		dialog({ busy: true, current: 4 });

		expect(button(1).attributes("disabled")).toBeDefined();
		expect(confirmButton().attributes("disabled")).toBeDefined();
	});
});

describe("the beeper pastille of the header bar", () => {
	function bar(props = {}) {
		wrapper = mount(TableHeaderBar, {
			props: {
				title: "T1",
				itemCount: 3,
				kdsStatus: "Pending",
				kdsStatusLabel: "Pending",
				...props,
			},
			global: { mocks: { __: globalThis.__ } },
			attachTo: document.body,
		});
		return wrapper;
	}
	const chip = () => wrapper.find('[data-test="beeper-chip"]');

	it("is not there when the restaurant hands out no beeper", () => {
		bar({ showBeeper: false });

		expect(chip().exists()).toBe(false);
	});

	it("shows the number with a bell when a beeper was given", () => {
		bar({ showBeeper: true, beeper: 12 });

		expect(chip().find('[data-test="beeper-chip-value"]').text()).toBe("12");
		expect(chip().find('[data-icon="bell"]').exists()).toBe(true);
		expect(chip().attributes("title")).toBe("Change the beeper");
	});

	it("shows a dash while none was given, and says what a press does", () => {
		bar({ showBeeper: true, beeper: null });

		expect(chip().find('[data-test="beeper-chip-empty"]').exists()).toBe(true);
		expect(chip().attributes("title")).toBe("Give a beeper");
	});

	it("is on a takeaway ticket too: the counter has beepers as well", () => {
		bar({ showBeeper: true, beeper: 5, isTakeaway: true });

		expect(chip().exists()).toBe(true);
	});

	it("asks the number when it is pressed", async () => {
		bar({ showBeeper: true });

		await chip().trigger("click");

		expect(wrapper.emitted("beeper")).toHaveLength(1);
	});

	it("shows a number that is no beeper as none", () => {
		bar({ showBeeper: true, beeper: 0 });

		expect(chip().find('[data-test="beeper-chip-empty"]').exists()).toBe(true);
	});
});
