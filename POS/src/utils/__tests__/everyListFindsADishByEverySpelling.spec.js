/**
 * //// Neoffice — added file (no upstream equivalent). Every list of the till that is narrowed by words finds a dish in every way it is written (asked on 25.12.2026:
 * //// « roe », typed on the way to « Rœsti », found nothing of it, « il faut que ça fonctionne un peu partout »). The rule and its examples are in `spellings.spec.js`;
 * //// here, that each list asks it. The fields of the screens: `components/__tests__/everySearchFieldFindsADishByEverySpelling.spec.js`.
 */
import { createPinia, setActivePinia } from "pinia";
import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";

vi.hoisted(() => {
	globalThis.__ = (text) => text;
});

const { visibleGroups } = await import("../cardGroups");
const { dishesInPlaceOf } = await import("../menuChange");
const { sectionsShown } = await import("../cardOrder");
const { useInvoiceFilters } = await import("@/composables/useInvoiceFilters");
const { useInvoiceFiltersStore } = await import("@/stores/invoiceFilters");

const DISHES = ["Croûte fromage", "Rœsti fromage", "Crème brûlée", "Rösti nature", "Roesti jambon"];
const EVERY_ROESTI = ["Rœsti fromage", "Rösti nature", "Roesti jambon"];
const TYPED = [
	["roe", EVERY_ROESTI],
	["rosti", EVERY_ROESTI],
	["Rœsti", EVERY_ROESTI],
	["fromage roe", ["Rœsti fromage"]],
	["creme", ["Crème brûlée"]],
	["pizza", []],
	["", DISHES],
];

const invoicesOf = () => DISHES.map((item_name, index) => ({ name: `INV-${index}`, items: [{ item_code: `C-${index}`, item_name }] }));
const theirDish = (invoice) => invoice.items[0].item_name;
function filterFor(product) {
	setActivePinia(createPinia());
	useInvoiceFiltersStore().product = product;
}

const LISTS = {
	"the card on the till": (typed) =>
		visibleGroups([{ category: "Plats", items: DISHES.map((item_name) => ({ item_name })) }], { query: typed })
			.flatMap((group) => group.items)
			.map((item) => item.item_name),
	"the dishes offered in place of one of a menu": (typed) =>
		dishesInPlaceOf(
			DISHES.map((item_name) => ({ item: item_name, item_name, category: "Plats" })),
			{ query: typed }
		)
			.flatMap((group) => group.dishes)
			.map((dish) => dish.item_name),
	"the articles ordered from the card": (typed) =>
		sectionsShown([{ label: "Plats", items: DISHES.map((item_name) => ({ item_name, how: "supply" })) }], { text: typed })
			.flatMap((section) => section.items)
			.map((item) => item.item_name),
	"the invoices that hold a product": (typed) => {
		filterFor(typed);
		return useInvoiceFilters(ref(invoicesOf())).filteredInvoices.value.map(theirDish);
	},
	"an invoice asked whether it holds a product": (typed) => {
		filterFor(typed);
		const { matchesFilters } = useInvoiceFilters(ref([]));
		return invoicesOf().filter(matchesFilters).map(theirDish);
	},
};

describe.each(Object.entries(LISTS))("%s", (_list, found) => {
	it.each(TYPED)("is narrowed by « %s »", (typed, dishes) => {
		expect(found(typed)).toEqual(dishes);
	});
});

describe("the articles ordered from the card", () => {
	it("are found by their supplier and their heading too, in any order", () => {
		const sections = [
			{ label: "Bières", items: [{ item_name: "Pression", how: "supply", pack: { supplier: "Brasserie Käser" } }] },
			{ label: "Vins", items: [{ item_name: "Fendant", how: "supply", pack: { supplier: "Cave du Coin" } }] },
		];
		expect(sectionsShown(sections, { text: "kaeser biere" }).map((section) => section.label)).toEqual(["Bières"]);
	});
});

describe("an invoice", () => {
	it("holds a product whose words are all on one of its lines, not one here and one there", () => {
		filterFor("rosti jambon");
		const { matchesFilters } = useInvoiceFilters(ref([]));
		expect(matchesFilters({ items: [{ item_name: "Rœsti fromage" }, { item_name: "Croûte jambon" }] })).toBe(false);
		expect(matchesFilters({ items: [{ item_name: "Rœsti fromage jambon" }] })).toBe(true);
	});

	it("without its lines is left out of a search for a product", () => {
		filterFor("rosti");
		const { filteredInvoices, matchesFilters } = useInvoiceFilters(ref([{ name: "INV-1" }]));
		expect(filteredInvoices.value).toEqual([]);
		expect(matchesFilters({ name: "INV-1" })).toBe(false);
	});
});
