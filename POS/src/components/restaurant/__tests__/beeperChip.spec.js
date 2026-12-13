/**
 * //// Neoffice — added file (no upstream equivalent). The beeper chip of the kitchen, pass and takeaway cards (NeoResto, beepers layer 1): a bell and the number, with the number said again in its title for
 * //// whoever hovers it or reads it aloud. It reads the order's `beeper` the way the till does (utils/beeperNumbers): a whole number from 1 to 99, else nothing is drawn at all.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (text, replace) =>
		replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n] ?? "") : text;
});

const { default: BeeperChip } = await import("../BeeperChip.vue");

let wrapper;
const chip = (props, attrs = {}) => {
	wrapper = mount(BeeperChip, { props, attrs, global: { mocks: { __: globalThis.__ } } });
	return wrapper;
};
afterEach(() => wrapper?.unmount());

describe("the beeper chip", () => {
	it("shows a bell and the number", () => {
		chip({ beeper: 12 });

		expect(wrapper.get('[data-test="ticket-beeper-number"]').text()).toBe("12");
		expect(wrapper.find("svg").exists()).toBe(true);
	});

	it("says the number again in its title and its label", () => {
		chip({ beeper: 12 });

		expect(wrapper.attributes("title")).toBe("Beeper 12");
		expect(wrapper.attributes("aria-label")).toBe("Beeper 12");
	});

	it("takes the number as text too, as an order read from the server may hold it", () => {
		chip({ beeper: "7" });

		expect(wrapper.get('[data-test="ticket-beeper-number"]').text()).toBe("7");
	});

	it("draws nothing when there is none or it is no beeper number", () => {
		for (const beeper of [null, undefined, 0, "", "abc", 100, -3, 2.5]) {
			chip({ beeper });
			expect(wrapper.find('[data-test="ticket-beeper"]').exists(), String(beeper)).toBe(
				false
			);
			wrapper.unmount();
		}
	});

	it("wears the classes the card gives it, so that it reads at the card's size", () => {
		chip({ beeper: 4 }, { class: "card-size" });

		expect(wrapper.classes()).toContain("card-size");
	});
});
