/**
 * //// Neoffice — added file (no upstream equivalent). The desk's window that orders from the card, and from a recipe (22.12.2026, pos_next/public/js/card_order.js), run as the desk
 * //// loads it, with the desk stood in for: what is chosen on the card, what is written and on which list, and what a name typed by a person may not do to the page.
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const SOURCE = readFileSync(resolve(__dirname, "../../../../../pos_next/public/js/card_order.js"), "utf8");
const API = "pos_next.api.card_order.";

let calls;
let dialog;
let desk;

class Dialog {
	constructor(options) {
		Object.assign(this, options);
		this.button = { disabled: false, text: "" };
		const wrapper = document.createElement("div");
		document.body.append(wrapper);
		this.fields_dict = { body: { $wrapper: [wrapper] } };
		dialog = this;
	}
	get_primary_btn() {
		const button = this.button;
		const jq = {
			prop: (_name, value) => {
				button.disabled = value;
				return jq;
			},
			text: (value) => {
				button.text = value;
				return jq;
			},
		};
		return jq;
	}
	set_steps(steps, current) {
		this.at = current;
	}
	set_back(fn) {
		this.back = fn;
	}
	set_aside(fn) {
		this.aside = fn;
	}
	refresh_aside() {
		this.rail = this.aside();
	}
	show() {}
	hide() {
		this.hidden = true;
	}
}

const overview = {
	card: "CARD-1",
	card_name: "Carte du midi",
	currency: "CHF",
	sold_days: 7,
	sections: [
		{
			label: "Boissons",
			items: [
				{ item: "TEA", item_name: "Thé vert", stock_uom: "Nos", how: "supply", pack: { supplier: "Grossiste", uom: "Boîte", price: 12 }, sold: 9 },
				{ item: "COFFEE", item_name: "<img src=x onerror=alert(1)>", stock_uom: "Nos", how: "none", pack: null, sold: null },
			],
		},
		{ label: "Plats", items: [{ item: "LASAGNE", item_name: "Lasagnes", stock_uom: "Nos", how: "recipe", recipe: "RECIPE-1", pack: null, sold: 0 }] },
	],
	suppliers: [{ name: "SUP-1", supplier_name: "Torréfacteur" }],
	can_order: true,
	can_set_supply: true,
	can_set_price: true,
};
const plan = {
	lines: [{ item: "TEA", item_name: "Thé vert", qty: 2, unit: "Boîte", pack: { supplier: "Grossiste" }, from: [], estimated: 24 }],
	groups: [{ supplier: "Grossiste", supplier_name: "Grossiste", lines: 1, total: 24, partial: false, mode: "Phone" }],
	left_out: [],
	estimated_total: 24,
	estimated_partial: false,
	currency: "CHF",
};

function open(options) {
	new Function("frappe", "pos_next", "__", "format_currency", `${SOURCE}`)(
		desk,
		globalThis.pos_next,
		(text, replace) => (replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n] ?? "") : text),
		(value, currency) => `${currency} ${value.toFixed(2)}`
	);
	globalThis.pos_next.card_order.open(options);
	return flushPromises();
}
const box = () => dialog.fields_dict.body.$wrapper[0];
const find = (selector) => box().querySelector(selector);
const type = (element, value, event = "input") => {
	element.value = value;
	element.dispatchEvent(new Event(event, { bubbles: true }));
};
const called = (method) => calls.filter((entry) => entry.method === API + method);

beforeEach(() => {
	document.body.innerHTML = "";
	calls = [];
	globalThis.pos_next = { card_order: {} };
	desk = {
		provide: () => {},
		boot: { sysdefaults: { currency: "CHF" } },
		utils: { escape_html: (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;") },
		ui: { Dialog },
		call: async ({ method, args }) => {
			calls.push({ method, args });
			const answers = {
				get_card_order_overview: overview,
				get_card_order_plan: plan,
				add_card_order_to_shopping_list: { list: "SHL-1", articles: 1, free: 0 },
				set_supply_pack: {},
			};
			return { message: answers[method.replace(API, "")] };
		},
		db: { get_list: vi.fn(async () => [{ name: "CARD-1", card_name: "Carte du midi" }]) },
		show_alert: vi.fn(),
		set_route: vi.fn(),
	};
});

describe("the desk orders from the card", () => {
	it("chooses on the card, shows the lines, then writes them to the list on screen", async () => {
		const done = vi.fn();
		await open({ list_name: "SHL-9", done });
		expect(called("get_card_order_overview")[0].args).toEqual({ card: "CARD-1" });
		expect(dialog.button).toEqual({ disabled: true, text: "See what to buy" });
		find('[data-act="more"][data-item="TEA"]').click();
		find('[data-act="more"][data-item="TEA"]').click();
		type(find('[data-qty="LASAGNE"]'), "20");
		expect(dialog.button.disabled).toBe(false);
		dialog.primary_action();
		await flushPromises();
		const rows = [
			{ item: "TEA", qty: 2 },
			{ item: "LASAGNE", qty: 20 },
		];
		expect(called("get_card_order_plan")[0].args.rows).toEqual(rows);
		expect(dialog.at).toBe(1);
		expect(box().textContent).toContain("Grossiste");
		expect(called("add_card_order_to_shopping_list")).toHaveLength(0);
		await dialog.primary_action();
		expect(called("add_card_order_to_shopping_list")[0].args).toEqual({ rows, list_name: "SHL-9" });
		expect(dialog.hidden).toBe(true);
		expect(done).toHaveBeenCalledWith({ list: "SHL-1", articles: 1, free: 0 });
		expect(desk.set_route).not.toHaveBeenCalled();
	});

	it("comes back to the card with what was typed", async () => {
		await open({ card: "CARD-1" });
		type(find('[data-qty="TEA"]'), "1,5");
		dialog.primary_action();
		await flushPromises();
		dialog.back();
		expect(find('[data-qty="TEA"]').value).toBe("1,5");
		expect(dialog.neo_is_dirty()).toBe(true);
	});

	it("writes a name as words, whatever it holds", async () => {
		await open({ card: "CARD-1" });
		expect(find("img")).toBeNull();
		expect(box().textContent).toContain("<img src=x onerror=alert(1)>");
	});

	it("says where an article is bought once, then reads the card again", async () => {
		await open({ card: "CARD-1" });
		find('[data-act="supply"]').click();
		find('[data-act="supply-save"]').click();
		expect(called("set_supply_pack")).toHaveLength(0);
		expect(find('[data-slot="problem"]').textContent).not.toBe("");
		find('[data-f="supplier"]').value = "SUP-1";
		find('[data-f="pack_name"]').value = "Sac 1 kg";
		find('[data-f="content"]').value = "120";
		find('[data-act="supply-save"]').click();
		await flushPromises();
		expect(called("set_supply_pack")[0].args).toEqual({ item: "COFFEE", supplier: "SUP-1", pack_name: "Sac 1 kg", content: 120, price: null });
		expect(called("get_card_order_overview")).toHaveLength(2);
	});

	it("refuses a price that is not a number, and keeps one quantity for an article shown twice", async () => {
		const twice = { ...overview, sections: [...overview.sections, { label: "Froid", items: [overview.sections[0].items[0]] }] };
		const real = desk.call;
		desk.call = async (asked) => (asked.method.endsWith("overview") ? { message: twice } : real(asked));
		await open({ card: "CARD-1" });
		const both = () => [...box().querySelectorAll('[data-qty="TEA"]')].map((input) => input.value);
		type(box().querySelectorAll('[data-qty="TEA"]')[1], "4");
		expect(both()).toEqual(["4", "4"]);
		find('[data-act="less"][data-item="TEA"]').click();
		expect(both()).toEqual(["3", "3"]);
		find('[data-act="supply"]').click();
		find('[data-f="supplier"]').value = "SUP-1";
		find('[data-f="pack_name"]').value = "Sac 1 kg";
		find('[data-f="content"]').value = "120";
		find('[data-f="price"]').value = "abc";
		find('[data-act="supply-save"]').click();
		expect(called("set_supply_pack")).toHaveLength(0);
		expect(find('[data-slot="problem"]').textContent).toContain("number");
	});

	it("says that the lines could not be worked out, instead of waiting for ever", async () => {
		const real = desk.call;
		desk.call = async (asked) => {
			if (asked.method.endsWith("plan")) throw new Error("refused");
			return real(asked);
		};
		await open({ card: "CARD-1" });
		type(find('[data-qty="LASAGNE"]'), "1001");
		dialog.primary_action();
		await flushPromises();
		expect(box().textContent).toContain("could not be worked out");
		expect(dialog.button.disabled).toBe(true);
	});

	it("orders what a recipe needs, for the portions typed, and goes to the list", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		await open({ recipe: "RECIPE-1", title: "Lasagnes", portions: 4 });
		expect(called("get_card_order_overview")).toHaveLength(0);
		expect(called("get_card_order_plan")[0].args.rows).toEqual([{ recipe: "RECIPE-1", qty: 4 }]);
		type(find("[data-portions]"), "30");
		vi.advanceTimersByTime(300);
		vi.useRealTimers();
		await flushPromises();
		expect(called("get_card_order_plan").at(-1).args.rows).toEqual([{ recipe: "RECIPE-1", qty: 30 }]);
		await dialog.primary_action();
		expect(desk.set_route).toHaveBeenCalledWith("neoresto-shopping");
	});
});

describe("the three screens that open the window", () => {
	const DESK = resolve(__dirname, "../../../../../pos_next/pos_next");
	it.each(["doctype/restaurant_card/restaurant_card.js", "doctype/restaurant_recipe/restaurant_recipe.js", "page/neoresto_shopping/neoresto_shopping.js"])(
		"%s loads it by its bare address",
		(file) => {
			// Frappe reads the kind of a file after the last « ? »: with a « ?v=1 » of ours it finds none, throws, and the desk stays frozen (seen on 22.12.2026). It adds its own version.
			const asked = [...readFileSync(resolve(DESK, file), "utf8").matchAll(/frappe\.require\("([^"]+)"/g)].map((found) => found[1]);
			expect(asked).toEqual(["/assets/pos_next/js/card_order.js"]);
		}
	);
});
