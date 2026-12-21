/**
 * //// Neoffice — added file (no upstream equivalent). Asked on 2026-12-21 on a tablet: with the cash block on its keypad, the field of
 * //// « Part » (« To collect ») opened the tablet's own keyboard. The keypad types there too, while that field is the one in use; the tablet's
 * //// keyboard stays closed; leaving the field gives the keys back to « Received ».
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defineComponent, h, nextTick, ref } from "vue";
import { cashPad } from "@/utils/cashPad";
import { applyPadKey } from "@/utils/cashTender";
import CashPartChoice from "../CashPartChoice.vue";
import CashTender from "../CashTender.vue";

const __ = (s) => s;
const KEY = "pos_next_cash_entry";

// What the payment window does with the two components: the amount of the part is the window's, in a text
const Window = defineComponent({
	setup() {
		const part = ref("");
		return () =>
			h("div", [
				h(CashPartChoice, { modelValue: part.value, "onUpdate:modelValue": (v) => (part.value = v), remaining: 7660, due: 7660, currency: "CHF" }),
				h(CashTender, { due: 7660 }),
				h("output", { "data-test": "part-text" }, part.value),
			]);
	},
});

let wrapper;
const open = async (entry) => {
	if (entry) localStorage.setItem(KEY, entry);
	wrapper = mount(Window, { attachTo: document.body, global: { mocks: { __ } } });
	await nextTick();
};
const otherChip = () => wrapper.find("[data-test=cash-part-other]");
const partField = () => wrapper.find("[data-test=cash-part-input]");
const received = () => wrapper.find("[data-test=cash-received]");
const keys = async (...list) => {
	for (const k of list) await wrapper.find(`[data-key="${k}"]`).trigger("click");
};
const partText = () => wrapper.find("[data-test=part-text]").text();

beforeEach(() => localStorage.clear());
afterEach(() => wrapper?.unmount());

describe("a key of the keypad", () => {
	it("adds a digit, takes one point (alone it reads 0.) and two decimals, and deletes the last character", () => {
		expect(applyPadKey("", "5")).toBe("5");
		expect(applyPadKey("5", ".")).toBe("5.");
		expect(applyPadKey("", ".")).toBe("0.");
		expect(applyPadKey("5.", ".")).toBe("5.");
		expect(applyPadKey("5.5", "5")).toBe("5.55");
		expect(applyPadKey("5.55", "1")).toBe("5.55");
		expect(applyPadKey("12", "back")).toBe("1");
		expect(applyPadKey("", "back")).toBe("");
	});
});

describe("the field of « Part » with the keypad on", () => {
	it("does not open the tablet's keyboard, where the tray leaves it as it was", async () => {
		await open("pad");
		await otherChip().trigger("click");
		await nextTick();
		expect(partField().attributes("inputmode")).toBe("none");
		wrapper.unmount();
		localStorage.clear();
		await open(null);
		await otherChip().trigger("click");
		await nextTick();
		expect(partField().attributes("inputmode")).toBe("decimal");
	});

	it("is typed on the keypad while it is the field in use, and the figure follows the keys", async () => {
		await open("pad");
		await otherChip().trigger("click");
		await nextTick();
		expect(document.activeElement).toBe(partField().element);
		await keys("2", "0");
		expect(partText()).toBe("20");
		expect(partField().element.value).toBe("20");
		await keys(".", "5", "5", "5");
		expect(partText()).toBe("20.55");
		await keys("back", "back");
		expect(partText()).toBe("20.");
		// the received field was not typed in meanwhile
		expect(received().element.value).toBe("76.60");
	});

	it("gives the keys back to « Received » once another field is in use", async () => {
		await open("pad");
		await otherChip().trigger("click");
		await nextTick();
		await keys("2", "0");
		received().element.focus();
		await nextTick();
		expect(cashPad.partKey).toBe(null);
		await keys("5", "0");
		expect(received().element.value).toBe("50");
		expect(partText()).toBe("20");
	});

	it("does not take the focus when a key is pressed, so the field stays in use", async () => {
		await open("pad");
		await otherChip().trigger("click");
		await nextTick();
		const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
		wrapper.find('[data-key="7"]').element.dispatchEvent(down);
		expect(down.defaultPrevented).toBe(true);
		expect(document.activeElement).toBe(partField().element);
	});
});

describe("the keypad off", () => {
	it("leaves the keys alone: the field of « Part » is typed on the tablet's keyboard, and « Received » has no keys to press", async () => {
		await open(null);
		await otherChip().trigger("click");
		await nextTick();
		expect(cashPad.partKey).toBe(null);
		expect(wrapper.find("[data-test=cash-pad]").exists()).toBe(false);
	});
});

describe("when the window closes", () => {
	it("no field keeps the keys and the keypad is said off", async () => {
		await open("pad");
		await otherChip().trigger("click");
		await nextTick();
		expect(cashPad.partKey).not.toBe(null);
		expect(cashPad.entry).toBe("pad");
		wrapper.unmount();
		wrapper = null;
		expect(cashPad.partKey).toBe(null);
		expect(cashPad.entry).toBe("notes");
	});
});
