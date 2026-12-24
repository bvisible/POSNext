/**
 * //// Neoffice — added file (no upstream equivalent). One amount to count at the closing (22.12.2026): the field asks for a figure in words
 * //// (« To enter ») instead of a grey 0.00, wears orange until it is filled, then green when it is right and red when it is not, and the cash
 * //// says that the opening float is inside the expected amount. A count that misses exactly the float is told so: it is the mistake people make.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	globalThis.__ = (s, args) =>
		args ? String(s).replace(/\{(\d+)\}/g, (m, i) => args[i] ?? m) : s;
});
vi.mock("../../composables/useFormatters", () => ({
	useFormatters: () => ({ formatCurrency: (value) => Number(value).toFixed(2) }),
}));

const { default: CountRow } = await import("../CountRow.vue");
const { focusNextToEnter } = await import("../../utils/countFields");

const CASH = { mode_of_payment: "Espèce", opening_amount: 500, expected_amount: 659.9 };
const CARD = { mode_of_payment: "Carte de crédit", opening_amount: 0, expected_amount: 582.6 };
const row = (props) =>
	mount(CountRow, {
		props: { payment: CASH, isCash: true, ...props },
		global: { mocks: { __: globalThis.__ } },
	});
const status = (wrapper) => wrapper.find("[data-mode-status]");

describe("one amount to count at the closing", () => {
	it("asks for the amount in words, never with a grey 0.00", () => {
		const field = row({ state: "todo" }).find("input");
		expect(field.attributes("placeholder")).toBe("To enter");
		expect(field.element.value).toBe("");
	});

	it("is orange until it is filled, the next one to fill stronger than the others", () => {
		expect(row({ state: "next" }).classes()).toContain("border-amber-500");
		expect(row({ state: "todo" }).classes()).toContain("border-dashed");
		expect(status(row({ state: "todo" })).exists()).toBe(false);
	});

	it("is green when the count is right, and red with the amount in words when it is short or over", () => {
		const right = row({ state: "balanced", value: "659.90", difference: 0 });
		expect(right.classes()).toContain("bg-green-50");
		expect(status(right).text()).toBe("✓ Right");

		const short = row({ state: "short", value: "657.90", difference: -2 });
		expect(short.classes()).toContain("bg-red-50");
		expect(status(short).text()).toBe("Short by 2.00");

		const over = row({ state: "over", value: "661.90", difference: 2 });
		expect(over.classes()).toContain("bg-red-50");
		expect(status(over).text()).toBe("Over by 2.00");
	});

	it("takes no amount under zero for the cash, and takes one for a card terminal that gave money back", async () => {
		const minus = () => new KeyboardEvent("keydown", { key: "-", cancelable: true });
		const cash = row({ state: "next" });
		const typed = minus();
		cash.find("input").element.dispatchEvent(typed);
		expect(typed.defaultPrevented).toBe(true);
		await cash.find("input").setValue("-5");
		expect(cash.emitted("count")).toEqual([[""]]);
		expect(cash.find("input").element.value).toBe("");

		const card = row({ state: "next", isCash: false, payment: CARD });
		const free = minus();
		card.find("input").element.dispatchEvent(free);
		expect(free.defaultPrevented).toBe(false);
		await card.find("input").setValue("-5");
		expect(card.emitted("count")).toEqual([["-5"]]);
	});

	it("tells the float of every drawer opened with money, not only of the one the change is given from", () => {
		const second = { mode_of_payment: "Drawer 2", opening_amount: 50, expected_amount: 90.4 };
		const wrapper = row({ state: "todo", isCash: false, payment: second });

		expect(wrapper.text()).toContain("Count the whole drawer, opening float included");
		expect(wrapper.find("[data-float-sum]").text().replace(/\s+/g, " ")).toBe(
			"Opening float 50.00 + cash received 40.40 = cash expected 90.40"
		);
		expect(row({ isCash: false, payment: CARD }).find("[data-float-sum]").exists()).toBe(
			false
		);
	});

	it("says that the expected cash holds the opening float, on one line", () => {
		const wrapper = row({ state: "todo" });
		expect(wrapper.text()).toContain("Count the whole drawer, opening float included");
		expect(wrapper.find("[data-float-sum]").text().replace(/\s+/g, " ")).toBe(
			"Opening float 500.00 + cash received 159.90 = cash expected 659.90"
		);
	});

	it("says what left the drawer when more went out than came in", () => {
		const wrapper = row({ payment: { ...CASH, expected_amount: 450 }, state: "todo" });
		expect(wrapper.find("[data-float-sum]").text().replace(/\s+/g, " ")).toBe(
			"Opening float 500.00 − cash taken out 50.00 = cash expected 450.00"
		);
	});

	it("draws no sum where there is no float: cash opened at zero, or a card", () => {
		const empty = row({ payment: { ...CASH, opening_amount: 0 }, state: "todo" });
		expect(empty.find("[data-float-sum]").exists()).toBe(false);
		expect(empty.text()).toContain("All the cash in the drawer");

		const card = row({ payment: CARD, isCash: false, state: "todo" });
		expect(card.find("[data-float-sum]").exists()).toBe(false);
		expect(card.text()).toContain("Expected 582.60");
		expect(card.text()).toContain("The total of the terminal");
	});

	it("names the money of the tips under a drawer held in another one", () => {
		const euros = { ...CASH, currency: "EUR", symbol: "€" };
		const line = row({ payment: euros, home: "CHF", tips: 7.55, state: "todo" }).find(
			"[data-tips]"
		);
		expect(line.text().replace(/\u00a0/g, " ")).toBe("of which tips 7.55 CHF");
		const francs = row({ home: "CHF", tips: 7.55, state: "todo" }).find("[data-tips]");
		expect(francs.text()).toBe("of which tips 7.55");
	});

	it("says the tips the amount holds, in the drawer or on the card, without a line more", () => {
		const said = (wrapper) => wrapper.find("[data-tips]").text();
		const cash = row({ tips: 12.5, state: "todo" });
		expect(said(cash)).toBe("of which tips 12.50");
		expect(cash.find("[data-float-sum]").text()).not.toContain("tips");
		expect(cash.text()).toContain("Count the whole drawer, opening float included");

		const card = row({ payment: CARD, isCash: false, tips: 22, state: "todo" });
		expect(said(card)).toBe("of which tips 22.00");
		expect(card.text()).toContain("Expected 582.60");
		// The words that name the terminal give their place to the tips
		expect(card.text()).not.toContain("The total of the terminal");
	});

	it("says nothing of the tips when there are none, nor to a till that counts blind", () => {
		expect(row({ tips: 0, state: "todo" }).find("[data-tips]").exists()).toBe(false);
		const blind = row({ tips: 12.5, blind: true, state: "typed", value: "1" });
		expect(blind.text()).not.toContain("12.50");
	});

	it("recognises a count that forgot the float, and only that one", () => {
		const forgot = row({ state: "short", value: "159.90", difference: -500 });
		expect(forgot.find("[data-float-forgotten]").text()).toContain("500.00");
		expect(
			row({ state: "short", value: "157.90", difference: -502 })
				.find("[data-float-forgotten]")
				.exists()
		).toBe(false);
		expect(
			row({ state: "todo", difference: -500 }).find("[data-float-forgotten]").exists()
		).toBe(false);
	});

	it("tells a till that counts blind nothing of what it hides: no expected amount, no float, no verdict, no colour", () => {
		const blind = row({ blind: true, state: "typed", value: "159.90", difference: -500 });
		for (const said of ["659.90", "500.00", "Short", "Right"])
			expect(blind.text()).not.toContain(said);
		expect(blind.find("[data-float-forgotten]").exists()).toBe(false);
		expect(blind.classes().join(" ")).not.toMatch(/red|green/);
		expect(blind.text()).toContain("Count the whole drawer, opening float included");
	});

	it("gives what is typed to its closing, keystroke after keystroke", async () => {
		const wrapper = row({ state: "todo" });
		const field = wrapper.find("input");
		field.element.value = "12";
		await field.trigger("input");
		expect(wrapper.emitted("count")).toEqual([["12"]]);
	});

	it("draws the cash and the card of a till that speaks French with their own icons", () => {
		expect(row({}).find("[data-mode-icon]").text()).toBe("💵");
		expect(row({ payment: CARD, isCash: false }).find("[data-mode-icon]").text()).toBe("💳");
	});

	it("speaks of a terminal for a card only, not for a gift card nor a sale on credit", () => {
		const said = (mode) =>
			row({ payment: { ...CARD, mode_of_payment: mode }, isCash: false }).text();
		for (const mode of ["Credit Card", "Carte de débit", "Terminal Wallee"]) {
			expect(said(mode)).toContain("The total of the terminal");
		}
		for (const mode of ["Carte cadeau", "Gift Card", "On Credit", "TWINT", "Virement"]) {
			expect(said(mode)).not.toContain("terminal");
		}
	});
});

describe("going to the amount still to enter", () => {
	const list = (values) => {
		const root = document.createElement("div");
		root.innerHTML = values.map((v) => `<input data-count-field value="${v}">`).join("");
		document.body.replaceChildren(root);
		return [root, [...root.querySelectorAll("input")]];
	};

	it("goes to the first empty one, or to the next empty one after the field just filled", () => {
		const [root, fields] = list(["", "5", ""]);
		expect(focusNextToEnter(root)).toBe(true);
		expect(document.activeElement).toBe(fields[0]);
		focusNextToEnter(root, fields[1]);
		expect(document.activeElement).toBe(fields[2]);
	});

	it("comes back to the top when nothing is left below, and says when nothing is left at all", () => {
		const [root, fields] = list(["", "5"]);
		focusNextToEnter(root, fields[1]);
		expect(document.activeElement).toBe(fields[0]);
		expect(focusNextToEnter(list(["1", "2"])[0])).toBe(false);
	});
});
