/**
 * //// Neoffice — added file (no upstream equivalent). Ordering from the card, at the till (22.12.2026): the articles found, what each is counted in, the article nobody said where to
 * //// buy, the lines by supplier before anything is written, the one write, and the same window opened on one dish from its recipe. The server is mocked.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";

vi.hoisted(() => {
	globalThis.__ = (text, replace) =>
		replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n] ?? "") : text;
});

const calls = [];
const answers = {};
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method, params) => {
		calls.push({ method, params });
		const answer = answers[method];
		if (answer instanceof Error) throw answer;
		return typeof answer === "function" ? answer(params) : answer;
	}),
}));
const toast = { showSuccess: vi.fn(), showError: vi.fn() };
vi.mock("@/composables/useToast", () => ({ useToast: () => toast }));
vi.mock("@/utils/errorHandler", () => ({ parseError: (error) => ({ message: error.message }) }));

const { default: CardOrderDialog } = await import("../CardOrderDialog.vue");
const { linesBySupplier, priceOf, quantityOf, reasonOf, rowsAsked, sectionsShown } = await import("@/utils/cardOrder");

const API = "pos_next.api.card_order.";
const TEA = {
	item: "TEA",
	item_name: "Thé vert",
	stock_uom: "Nos",
	how: "supply",
	pack: { supplier: "Cash et carry", uom: "Boîte de 100", content: 100, price: 12 },
	sold: 41,
};
const LASAGNE = { item: "LASAGNE", item_name: "Lasagnes", stock_uom: "Nos", how: "recipe", pack: null, sold: 0 };
const COFFEE = { item: "COFFEE", item_name: "Café", stock_uom: "Nos", how: "none", pack: null, sold: 230 };
const overview = (more = {}) => ({
	card: "CARD-1",
	card_name: "Carte du midi",
	currency: "CHF",
	sold_days: 7,
	sections: [
		{ label: "Boissons chaudes", sub: false, items: [COFFEE, TEA] },
		{ label: "Plats", sub: false, items: [LASAGNE] },
	],
	suppliers: [{ name: "SUP-1", supplier_name: "Torréfacteur" }],
	can_order: true,
	can_set_supply: true,
	can_set_price: true,
	...more,
});
const plan = (more = {}) => ({
	lines: [
		{ item: "TEA", item_name: "Thé vert", qty: 2, unit: "Boîte de 100", pack: { supplier: "Cash et carry", uom: "Boîte de 100" }, from: [], estimated: 24 },
		{ item: "BEEF", item_name: "Viande hachée", qty: 3, unit: "kg", pack: { supplier: "Boucherie" }, from: ["Lasagnes × 20"], estimated: 60 },
		{ item: null, item_name: null, text: "Laurier", qty: 4, unit: null, pack: null, from: ["Lasagnes × 20"] },
	],
	groups: [
		{ supplier: "Boucherie", supplier_name: "Boucherie", lines: 1, total: 60, partial: false, mode: "Phone" },
		{ supplier: "Cash et carry", supplier_name: "Cash et carry", lines: 1, total: 24, partial: false, mode: "On site" },
		{ supplier: "", supplier_name: "", lines: 1, total: 0, partial: true, mode: null },
	],
	left_out: [{ dish: "Lasagnes", ingredient: "Sel", why: "to_complete" }],
	not_orderable: [],
	estimated_total: 84,
	estimated_partial: true,
	currency: "CHF",
	...more,
});

const RecipeStub = defineComponent({
	name: "RecipeSheetDialog",
	props: ["dish"],
	emits: ["close", "changed"],
	template: "<div data-recipe-window />",
});

let wrapper;
async function open(props = { card: "CARD-1", cardName: "Carte du midi" }) {
	wrapper = mount(CardOrderDialog, {
		props,
		global: { mocks: { __: globalThis.__ }, stubs: { RecipeSheetDialog: RecipeStub } },
		attachTo: document.body,
	});
	await flushPromises();
	return wrapper;
}
const get = (name) => wrapper.get(`[data-test="${name}"]`);
const all = (name) => wrapper.findAll(`[data-test="${name}"]`);
const article = (code) => wrapper.get(`[data-test="order-article"][data-item="${code}"]`);
const inArticle = (code, name) => article(code).find(`[data-test="${name}"]`);
const called = (method) => calls.filter((entry) => entry.method === API + method);
const later = () => new Promise((resolve) => setTimeout(resolve, 300));

beforeEach(() => {
	calls.length = 0;
	for (const key of Object.keys(answers)) delete answers[key];
	toast.showSuccess.mockClear();
	toast.showError.mockClear();
	answers[API + "get_card_order_overview"] = () => overview();
	answers[API + "get_card_order_plan"] = () => plan();
	answers[API + "add_card_order_to_shopping_list"] = { list: "SHL-1", articles: 2, free: 1 };
	answers[API + "set_supply_pack"] = {};
});
afterEach(() => {
	wrapper?.unmount();
	vi.unstubAllGlobals();
});

describe("the rules of the window", () => {
	it("finds an article by its name without its accents, by its heading and by its supplier", () => {
		const found = (filter) => sectionsShown(overview().sections, filter).flatMap((s) => s.items.map((i) => i.item));
		expect(found({})).toEqual(["COFFEE", "TEA", "LASAGNE"]);
		expect(found({ text: "the vert" })).toEqual(["TEA"]);
		expect(found({ text: "carry" })).toEqual(["TEA"]);
		expect(found({ heading: "1" })).toEqual(["LASAGNE"]);
		expect(found({ way: "none" })).toEqual(["COFFEE"]);
		expect(found({ text: "pizza" })).toEqual([]);
	});

	it("reads a quantity with a comma, and nothing from what is not one", () => {
		expect([quantityOf("1,5"), quantityOf(""), quantityOf("abc"), quantityOf(-3)]).toEqual([1.5, 0, 0, 0]);
		expect(rowsAsked({ TEA: "2", COFFEE: "", LASAGNE: "0" })).toEqual([{ item: "TEA", qty: 2 }]);
	});

	it("puts every line under its supplier, a line with none under the last", () => {
		const groups = linesBySupplier(plan());
		expect(groups.map((g) => g.rows.map((r) => r.item_name || r.text))).toEqual([["Viande hachée"], ["Thé vert"], ["Laurier"]]);
	});

	it("says why an ingredient is left off", () => {
		expect(reasonOf({ why: "unit", unit: "bunch", article_unit: "Kg" })).toBe("bunch cannot be counted in Kg");
		expect(reasonOf({ why: "to_complete" })).toBe("no quantity");
	});
});

describe("ordering from the card", () => {
	it("shows the card's articles by heading, with their packaging and what sold, and proposes no quantity", async () => {
		await open();
		expect(called("get_card_order_overview")[0].params).toEqual({ card: "CARD-1" });
		expect(all("order-section")).toHaveLength(2);
		expect(inArticle("TEA", "order-how").text()).toContain("Boîte de 100 · Cash et carry");
		expect(inArticle("TEA", "order-sold").text()).toBe("41 sold in 7 days");
		expect(inArticle("LASAGNE", "order-sold").exists()).toBe(false);
		for (const input of all("order-quantity")) expect(input.element.value).toBe("");
		expect(get("order-go").element.disabled).toBe(true);
	});

	it("gives no quantity to an article nobody said where to buy, only the two ways to say it", async () => {
		await open();
		expect(inArticle("COFFEE", "order-quantity").exists()).toBe(false);
		expect(inArticle("COFFEE", "order-say-supplier").exists()).toBe(true);
		await inArticle("COFFEE", "order-write-recipe").trigger("click");
		expect(wrapper.getComponent(RecipeStub).props("dish")).toBe("COFFEE");
		wrapper.getComponent(RecipeStub).vm.$emit("changed");
		await flushPromises();
		expect(called("get_card_order_overview")).toHaveLength(2);
	});

	it("saves where an article is bought once every field that counts is filled, then reads the card again", async () => {
		await open();
		await inArticle("COFFEE", "order-say-supplier").trigger("click");
		expect(get("supply-save").element.disabled).toBe(true);
		await get("supply-supplier").setValue("SUP-1");
		await get("supply-pack").setValue("Sac 1 kg");
		await get("supply-content").setValue("120");
		await get("supply-save").trigger("click");
		await flushPromises();
		expect(called("set_supply_pack")[0].params).toEqual({
			item: "COFFEE",
			supplier: "SUP-1",
			pack_name: "Sac 1 kg",
			content: 120,
			price: null,
		});
		expect(called("get_card_order_overview")).toHaveLength(2);
		expect(all("supply-form")).toHaveLength(0);
	});

	it("keeps the form and says the server's reason when the packaging is refused", async () => {
		answers[API + "set_supply_pack"] = new Error("Nos is the unit the article is counted in");
		await open();
		await inArticle("COFFEE", "order-say-supplier").trigger("click");
		await get("supply-supplier").setValue("SUP-1");
		await get("supply-pack").setValue("Nos");
		await get("supply-content").setValue("1");
		await get("supply-save").trigger("click");
		await flushPromises();
		expect(get("supply-problem").text()).toContain("counted in");
	});

	it("refuses a price that is not a number, instead of saving a price of nothing", async () => {
		expect([priceOf(""), priceOf("25,50"), priceOf("0"), priceOf("abc"), priceOf("-3")]).toEqual([null, 25.5, 0, NaN, NaN]);
		await open();
		await inArticle("COFFEE", "order-say-supplier").trigger("click");
		await get("supply-supplier").setValue("SUP-1");
		await get("supply-pack").setValue("Sac 1 kg");
		await get("supply-content").setValue("120");
		await get("supply-price").setValue("abc");
		await get("supply-save").trigger("click");
		await flushPromises();
		expect(called("set_supply_pack")).toHaveLength(0);
		expect(get("supply-problem").text()).toContain("number");
	});

	it("says who names the suppliers to a person who may not, and asks no price of who may not write one", async () => {
		answers[API + "get_card_order_overview"] = () => overview({ can_set_supply: false });
		await open();
		expect(all("order-who-says")).toHaveLength(1);
		wrapper.unmount();
		answers[API + "get_card_order_overview"] = () => overview({ can_set_price: false });
		await open();
		await inArticle("COFFEE", "order-say-supplier").trigger("click");
		expect(all("supply-price")).toHaveLength(0);
	});

	it("comes back to the card after a refusal, with the articles to change", async () => {
		answers[API + "get_card_order_plan"] = new Error("say the number of portions (between 1 and 1000)");
		await open();
		await inArticle("LASAGNE", "order-quantity").setValue("1001");
		await get("order-go").trigger("click");
		await flushPromises();
		expect(get("order-failed").text()).toContain("1000");
		await get("order-back").trigger("click");
		expect(all("order-failed")).toHaveLength(0);
		expect(inArticle("LASAGNE", "order-quantity").element.value).toBe("1001");
		expect(get("order-go").element.disabled).toBe(false);
	});

	it("says that a card is empty, not that nothing fits", async () => {
		answers[API + "get_card_order_overview"] = () => overview({ sections: [] });
		await open();
		expect(get("order-nothing").text()).toBe("This card has no article yet.");
	});

	it("shows the lines by supplier before anything is written, then writes what was chosen", async () => {
		await open();
		await inArticle("TEA", "order-more").trigger("click");
		await inArticle("TEA", "order-more").trigger("click");
		await inArticle("LASAGNE", "order-quantity").setValue("20");
		expect(get("order-foot").text()).toBe("2 articles chosen");
		await get("order-go").trigger("click");
		await flushPromises();
		const rows = JSON.parse(called("get_card_order_plan")[0].params.rows);
		expect(rows).toEqual([
			{ item: "TEA", qty: 2 },
			{ item: "LASAGNE", qty: 20 },
		]);
		expect(all("order-supplier").map((s) => s.get("h3").text().split(" ")[0])).toEqual(["Boucherie", "Cash", "No"]);
		expect(all("order-line").map((line) => line.findAll("span")[line.findAll("span").length - 2].text())).toEqual(["3 kg", "2 × Boîte de 100", "4"]);
		expect(get("order-left-out").text()).toContain("Lasagnes · Sel (no quantity)");
		expect(called("add_card_order_to_shopping_list")).toHaveLength(0);
		await get("order-go").trigger("click");
		await flushPromises();
		expect(JSON.parse(called("add_card_order_to_shopping_list")[0].params.rows)).toEqual(rows);
		expect(get("order-done").text()).toContain("3 lines are on the shopping list.");
		expect(wrapper.emitted("added")).toHaveLength(1);
	});

	it("comes back to the card with the quantities as they were", async () => {
		await open();
		await inArticle("TEA", "order-more").trigger("click");
		await get("order-go").trigger("click");
		await flushPromises();
		await get("order-back").trigger("click");
		expect(inArticle("TEA", "order-quantity").element.value).toBe("1");
	});

	it("asks before a choice is lost, and closes at once when nothing was chosen", async () => {
		const confirm = vi.fn(() => false);
		vi.stubGlobal("confirm", confirm);
		await open();
		await inArticle("TEA", "order-more").trigger("click");
		await get("order-close").trigger("click");
		expect(confirm).toHaveBeenCalledTimes(1);
		expect(wrapper.emitted("close")).toBeUndefined();
		await inArticle("TEA", "order-less").trigger("click");
		await get("order-close").trigger("click");
		expect(confirm).toHaveBeenCalledTimes(1);
		expect(wrapper.emitted("close")).toHaveLength(1);
	});

	it("lets whoever may not write the list read the card and go no further", async () => {
		answers[API + "get_card_order_overview"] = () => overview({ can_order: false, can_set_supply: false });
		await open();
		await inArticle("TEA", "order-more").trigger("click");
		expect(get("order-go").element.disabled).toBe(true);
		expect(all("order-say-supplier")).toHaveLength(0);
	});

	it("says that the card could not be read, and tries again", async () => {
		answers[API + "get_card_order_overview"] = new Error("Not permitted");
		await open();
		expect(get("order-failed").text()).toContain("Not permitted");
		answers[API + "get_card_order_overview"] = () => overview();
		await get("order-failed").get("button").trigger("click");
		await flushPromises();
		expect(all("order-article")).toHaveLength(3);
	});
});

describe("ordering what one dish needs", () => {
	it("works the lines out at once for the portions given, and again when they change", async () => {
		await open({ dish: "LASAGNE", dishName: "Lasagnes", portions: 8 });
		expect(called("get_card_order_overview")).toHaveLength(0);
		expect(JSON.parse(called("get_card_order_plan")[0].params.rows)).toEqual([{ item: "LASAGNE", qty: 8 }]);
		expect(all("order-back")).toHaveLength(0);
		await get("order-portions").setValue("30");
		await later();
		await flushPromises();
		expect(JSON.parse(called("get_card_order_plan").at(-1).params.rows)).toEqual([{ item: "LASAGNE", qty: 30 }]);
	});

	it("has nothing to add when no portion is asked", async () => {
		await open({ dish: "LASAGNE", dishName: "Lasagnes", portions: 8 });
		await get("order-portions").setValue("");
		await later();
		await flushPromises();
		expect(get("order-go").element.disabled).toBe(true);
		expect(all("order-line")).toHaveLength(0);
	});
});
