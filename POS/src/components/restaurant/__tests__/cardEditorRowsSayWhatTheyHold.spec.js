/**
 * //// Neoffice — added file (no upstream equivalent). The list of the card editor says what each row holds without a click (NeoResto lot 1, product owner, 03.11.2026: « sans aucun clic, on ne
 * //// voit pas grand-chose »): the dish's picture (else its colour and initial), its name and its code, its family, its price (the card's, else the global one in grey), its colour as an
 * //// edge; and a heading may be a sub-category, one level under the category above it, which the save keeps.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { beforeEach, describe, expect, it, vi } from "vitest"

const call = vi.hoisted(() => vi.fn())

vi.hoisted(() => {
	globalThis.__ = (msgid, args) =>
		Array.isArray(args) ? msgid.replace(/\{(\d+)\}/g, (_match, index) => args[Number(index)]) : msgid
})

vi.mock("frappe-ui", () => ({
	Button: { template: "<button><slot /></button>" },
	Dialog: { props: ["modelValue"], template: '<div v-if="modelValue"><slot name="body-content" /></div>' },
	Input: { template: "<input />" },
}))
vi.mock("@/utils/apiWrapper", () => ({ call }))
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }) }))
//// Neoffice — the editor reads the till's profile for the price of a dish (asked on 20.12.2026)
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till" }) }))
vi.mock("@/stores/restaurant", () => ({
	useRestaurantStore: () => ({ tillRestaurant: "The Bistro", ofTheRestaurant: () => ({ restaurant: "The Bistro" }) }),
}))

const { default: CardEditor } = await import("../CardEditor.vue")

const ROWS = [
	{ item_type: "Category", label: "Drinks" },
	{ item_type: "Category", label: "Wines", is_subcategory: 1 },
	{ item_type: "Item", item: "RED-1", item_name: "", price: 0, disabled: 0 },
	{ item_type: "Item", item: "WHITE-1", price: 7.5, disabled: 0 },
	{ item_type: "Category", label: "Starters" },
	{ item_type: "Item", item: "SOUP-1", price: 0, disabled: 0 },
]
const EXTRA = {
	"RED-1": {
		item_name: "Gamay",
		image: "",
		custom_color: "",
		service_color: "#C1372C",
		item_group: "Red wines",
		default_price: 6.5,
		description: "A glass",
		badges: [],
		spice_level: 0,
	},
	"WHITE-1": {
		item_name: "Chasselas",
		image: "/files/white.png",
		custom_color: "#E0980F",
		service_color: "#D9B84A",
		item_group: "White wines",
		default_price: 6,
		badges: [],
		spice_level: 0,
	},
	"SOUP-1": {
		item_name: "Soup of the day",
		image: "",
		custom_color: "",
		service_color: "",
		item_group: "Starters",
		default_price: 9.5,
		badges: [],
		spice_level: 0,
	},
}

let saved

async function editor(answers = {}) {
	saved = null
	call.mockReset()
	call.mockImplementation(async (method, args) => {
		if (answers[method]) return answers[method](args)
		if (method === "pos_next.api.restaurant.get_restaurant_cards") return [{ name: "Lunch", card_name: "Lunch", is_active: 1, is_permanent: 0 }]
		if (method === "frappe.client.get" && args.doctype === "Restaurant Card") return { name: "Lunch", card_name: "Lunch", is_active: 1, items: ROWS.map((row, at) => ({ name: `row-${at}`, ...row })) }
		if (method === "pos_next.api.restaurant.get_card_items_extra") return EXTRA
		if (method === "pos_next.api.restaurant.get_card_items_stock") return {}
		if (method === "frappe.client.save") saved = args.doc
		return null
	})
	const wrapper = mount(CardEditor, {
		props: { modelValue: true },
		global: { stubs: { ProductManagement: true, ItemEditPanel: true, MenuDesignerDialog: true }, mocks: { __: globalThis.__ } },
	})
	await flushPromises()
	await wrapper.vm.loadCardDetail("Lunch")
	await flushPromises()
	return wrapper
}

const rowOf = (wrapper, text) => wrapper.findAll("[data-card-row]").find((row) => row.text().includes(text))

describe("a row of the card editor", () => {
	beforeEach(() => {})

	it("says the name of the dish and its code, not the code alone", async () => {
		const wrapper = await editor()
		const gamay = rowOf(wrapper, "Gamay")

		expect(gamay.get("[data-row-name]").text()).toBe("Gamay")
		expect(gamay.text()).toContain("RED-1")
	})

	it("says the family of the dish", async () => {
		const wrapper = await editor()

		expect(rowOf(wrapper, "Gamay").get("[data-row-group]").text()).toBe("Red wines")
	})

	it("says the card's price, else the global price in grey", async () => {
		const wrapper = await editor()

		expect(rowOf(wrapper, "Chasselas").get("[data-row-price]").text()).toBe("7.50")
		const gamay = rowOf(wrapper, "Gamay").get("[data-row-price]")
		expect(gamay.text()).toContain("6.50")
		expect(gamay.text()).toContain("Global")
		expect(gamay.find(".text-gray-400").exists()).toBe(true)
	})

	it("shows the picture of the dish, else its initial on its colour", async () => {
		const wrapper = await editor()

		expect(rowOf(wrapper, "Chasselas").get("[data-row-image]").attributes("src")).toBe("/files/white.png")
		const gamay = rowOf(wrapper, "Gamay")
		expect(gamay.find("[data-row-image]").exists()).toBe(false)
		expect(gamay.get("[data-row-initial]").text()).toBe("G")
	})

	it("carries the colour of the dish as an edge: its own, else its family's, else none", async () => {
		const wrapper = await editor()

		expect(rowOf(wrapper, "Chasselas").attributes("style")).toContain("border-left: 4px solid rgb(224, 152, 15)")
		expect(rowOf(wrapper, "Gamay").attributes("style")).toContain("border-left: 4px solid rgb(193, 55, 44)")
		expect(rowOf(wrapper, "Soup of the day").attributes("style")).toBeUndefined()
	})
})

describe("a sub-category in the card editor", () => {
	it("is a heading one level under the category above it, with its items one level deeper", async () => {
		const wrapper = await editor()

		expect(rowOf(wrapper, "Wines").get("[data-row-in]").text()).toBe("In Drinks")
		expect(rowOf(wrapper, "Wines").classes()).toContain("ml-4")
		expect(rowOf(wrapper, "Gamay").classes()).toContain("ml-8")
		expect(rowOf(wrapper, "Soup of the day").classes()).toContain("ml-4")
		expect(rowOf(wrapper, "Drinks").find("[data-row-in]").exists()).toBe(false)
		expect(wrapper.text()).not.toMatch(/sub-categor/i)
	})

	//// Neoffice — one button, and the window asks first where the category goes (asked on 23.12.2026: « on n'a pas besoin de deux manières de créer au sommet »)
	it("is made by the one « Category » button, which asks first where it goes", async () => {
		const wrapper = await editor()
		expect(wrapper.find("[data-add-subcategory]").exists()).toBe(false)

		await wrapper.get("[data-add-category]").trigger("click")
		expect(wrapper.vm.newCategoryParent).toBe(-1)
		expect(wrapper.vm.placesOfNewCategory).toEqual([
			{ at: -1, text: "Directly on the card" },
			{ at: 0, text: "In Drinks" },
			{ at: 4, text: "In Starters" },
		])

		wrapper.vm.choosePlace(0)
		wrapper.vm.newCategoryName = "Beers"
		wrapper.vm.addCategory()

		const items = wrapper.vm.cardDetail.items
		const at = items.findIndex((row) => row.label === "Beers")
		expect(items[at]).toMatchObject({ item_type: "Category", is_subcategory: true })
		expect(items[at + 1].label).toBe("Starters")
	})

	it("is kept by the save", async () => {
		const wrapper = await editor()

		await wrapper.vm.saveCard()

		const rows = saved.items
		expect(rows.find((row) => row.label === "Wines").is_subcategory).toBe(1)
		expect(rows.find((row) => row.label === "Drinks").is_subcategory).toBe(0)
		expect(rows.find((row) => row.item === "RED-1").is_subcategory).toBe(0)
	})
})

//// Neoffice — the colour of a heading, and a heading started from an item group of the ERP (asked on 20.12.2026: « il manque encore la couleur », « il faut proposer le max »)
describe("a heading made in the card editor", () => {
	const FAMILIES = [
		{ name: "Plats", parent: "", own: 1, total: 4, color: "#C1372C" },
		{ name: "Viandes", parent: "Plats", own: 2, total: 2, color: "" },
		{ name: "Pizzas", parent: "Plats", own: 1, total: 1, color: "#E0980F" },
	]
	const FAMILY_ITEMS = {
		own: [{ name: "BREAD-1", item_name: "Bread", standard_rate: 4 }],
		children: [
			{ name: "Viandes", color: "", items: [{ name: "STEAK-1", item_name: "Steak", standard_rate: 32 }, { name: "RED-1", item_name: "Gamay", standard_rate: 6.5 }] },
			{ name: "Pizzas", color: "#E0980F", items: [{ name: "PIZZA-1", item_name: "Margherita", standard_rate: 18 }] },
		],
	}
	const answers = {
		"pos_next.api.restaurant.get_card_families": () => FAMILIES,
		"pos_next.api.restaurant.get_family_items": () => FAMILY_ITEMS,
	}

	it("keeps the colour it was given, as #RRGGBB", async () => {
		const wrapper = await editor()

		wrapper.vm.openCategoryDialog()
		wrapper.vm.newCategoryName = "Cheese"
		wrapper.vm.newCategoryColor = "#2F7D6D"
		wrapper.vm.addCategory()

		expect(wrapper.vm.cardDetail.items.at(-1)).toMatchObject({ item_type: "Category", label: "Cheese", color: "#2F7D6D" })
	})

	it("opens plain each time: no colour, no group chosen, the name empty", async () => {
		const wrapper = await editor(answers)

		wrapper.vm.openCategoryDialog()
		wrapper.vm.newCategoryColor = "#2F7D6D"
		wrapper.vm.newCategoryName = "Cheese"
		wrapper.vm.choosePlace(0)
		wrapper.vm.openCategoryDialog()

		expect(wrapper.vm.newCategoryParent).toBe(-1)
		expect(wrapper.vm.newCategoryColor).toBe("")
		expect(wrapper.vm.newCategoryName).toBe("")
		expect(wrapper.vm.newCategoryFamily).toBe("")
	})

	it("offers the item groups of the ERP that hold articles for sale, each under its parent with its count", async () => {
		const wrapper = await editor(answers)

		wrapper.vm.openCategoryDialog()
		await flushPromises()

		expect(wrapper.vm.familyOptions.map((family) => [family.name, family.total, family.indent.length])).toEqual([
			["Plats", 4, 0],
			["Pizzas", 1, 2],
			["Viandes", 2, 2],
		])
	})

	it("takes the name and the colour of the group chosen, and its articles are listed before anything is made", async () => {
		const wrapper = await editor(answers)

		wrapper.vm.openCategoryDialog()
		await flushPromises()
		wrapper.vm.newCategoryFamily = "Plats"
		await flushPromises()

		expect(wrapper.vm.newCategoryName).toBe("Plats")
		expect(wrapper.vm.newCategoryColor).toBe("#C1372C")
		// The Gamay is already on the card: left out, and the window counts it apart
		expect(wrapper.vm.familyPlan.total).toBe(3)
		expect(wrapper.vm.familyPlan.already).toBe(1)
	})

	it("brings its articles and makes its sub-groups sub-categories, under the new category, without the articles already on the card", async () => {
		const wrapper = await editor(answers)

		wrapper.vm.openCategoryDialog()
		await flushPromises()
		wrapper.vm.newCategoryFamily = "Plats"
		await flushPromises()
		wrapper.vm.addCategory()

		const rows = wrapper.vm.cardDetail.items.slice(6)
		expect(rows.map((row) => (row.item_type === "Category" ? `[${row.is_subcategory ? "-" : ""}${row.label}]${row.color || ""}` : row.item))).toEqual([
			"[Plats]#C1372C",
			"BREAD-1",
			"[-Viandes]",
			"STEAK-1",
			"[-Pizzas]#E0980F",
			"PIZZA-1",
		])
	})

	it("folds the sub-groups in when asked not to make sub-categories, and brings nothing when asked not to bring the articles", async () => {
		const wrapper = await editor(answers)

		wrapper.vm.openCategoryDialog()
		await flushPromises()
		wrapper.vm.newCategoryFamily = "Plats"
		await flushPromises()
		wrapper.vm.makeSubs = false
		wrapper.vm.addCategory()
		expect(wrapper.vm.cardDetail.items.slice(6).map((row) => row.item || row.label)).toEqual(["Plats", "BREAD-1", "STEAK-1", "PIZZA-1"])

		const again = await editor(answers)
		again.vm.openCategoryDialog()
		await flushPromises()
		again.vm.newCategoryFamily = "Plats"
		await flushPromises()
		again.vm.takeFamilyDishes = false
		again.vm.addCategory()
		expect(again.vm.cardDetail.items.slice(6).map((row) => row.label)).toEqual(["Plats"])
	})

	it("makes a sub-category without sub-categories of its own: a card has two levels", async () => {
		const wrapper = await editor(answers)

		wrapper.vm.openCategoryDialog()
		await flushPromises()
		wrapper.vm.choosePlace(0)
		wrapper.vm.newCategoryFamily = "Plats"
		await flushPromises()

		expect(wrapper.vm.canMakeSubs).toBe(false)
		expect(wrapper.vm.familyPlan.subs).toEqual([])
	})

	//// Neoffice — « Digestifs », a group under « Boissons », went to the end of the card because the level was left on « Category » (23.12.2026)
	it("goes into the category of the group's own parent when the card has it, until another place is chosen", async () => {
		const groups = [{ name: "drinks", parent: "", total: 3, color: "" }, { name: "Spirits", parent: "drinks", total: 2, color: "" }, { name: "Digestives", parent: "Spirits", total: 2, color: "" }, ...FAMILIES]
		const wrapper = await editor({ ...answers, "pos_next.api.restaurant.get_card_families": () => groups })
		const pick = async (name) => {
			wrapper.vm.newCategoryFamily = name
			await flushPromises()
			return wrapper.vm.newCategoryParent
		}

		wrapper.vm.openCategoryDialog()
		await flushPromises()
		expect(await pick("Digestives")).toBe(0)
		expect(await pick("Viandes")).toBe(-1)
		wrapper.vm.choosePlace(4)
		expect(await pick("Digestives")).toBe(4)
	})

	it("offers a group by its name alone, without a number in brackets", async () => {
		const wrapper = await editor(answers)
		await wrapper.get("[data-add-category]").trigger("click")
		await flushPromises()

		expect(wrapper.findAll("[data-new-heading-family] option").map((option) => option.text().trim())).toEqual(["None, I type the name", "Plats", "Pizzas", "Viandes"])
	})

	it("is made as before when the groups cannot be read", async () => {
		const wrapper = await editor({ "pos_next.api.restaurant.get_card_families": () => { throw new Error("no") } })

		wrapper.vm.openCategoryDialog()
		await flushPromises()
		wrapper.vm.newCategoryName = "Cheese"
		wrapper.vm.addCategory()

		expect(wrapper.vm.familyOptions).toEqual([])
		expect(wrapper.vm.cardDetail.items.at(-1).label).toBe("Cheese")
	})
})

//// Neoffice — the panel of a heading is a drawer (asked on 20.12.2026: « il faut faire ça beaucoup plus grand […] qu'on sache où on est », « faire plutôt sur le tiroir »)
describe("the drawer of a heading", () => {
	const open = async (wrapper, label) => {
		await rowOf(wrapper, label).get("[data-heading-edit]").trigger("click")
		await flushPromises()
	}
	const labels = (wrapper) => wrapper.vm.cardDetail.items.map((row) => (row.item_type === "Category" ? `[${row.is_subcategory ? "-" : ""}${row.label}]` : row.item)).join(" ")

	it("opens from the pencil of the heading, docked at the right over a veil", async () => {
		const wrapper = await editor()
		expect(wrapper.find("[data-test='heading-drawer']").exists()).toBe(false)

		await open(wrapper, "Wines")

		const drawer = wrapper.get("[data-test='heading-drawer']")
		expect(drawer.classes()).toEqual(expect.arrayContaining(["fixed", "inset-0", "justify-end"]))
		expect(wrapper.get("[data-heading-drawer-shell]").attributes("style")).toContain("clamp(860px, 67vw, 960px)")
	})

	it("says where a category that is in another one stands: that one before its name, and a way back to it", async () => {
		const wrapper = await editor()

		await open(wrapper, "Wines")

		expect(wrapper.get("[data-heading-parent]").text()).toBe("Drinks")
		expect(wrapper.get("[data-heading-title]").text()).toBe("Wines")
		expect(wrapper.get("[data-heading-eyebrow]").text()).toContain("Category")

		await wrapper.get("[data-heading-parent]").trigger("click")
		expect(wrapper.get("[data-heading-title]").text()).toBe("Drinks")
		expect(wrapper.find("[data-heading-parent]").exists()).toBe(false)
		expect(wrapper.get("[data-heading-eyebrow]").text()).toContain("Category")
	})

	it("shows the structure of the card, the heading open marked, and goes to another one by a click", async () => {
		const wrapper = await editor()

		await open(wrapper, "Wines")
		const rows = wrapper.findAll("[data-tree-row]")

		expect(rows.map((row) => [row.get(".truncate").text(), row.findAll("span").at(-1).text()])).toEqual([["Drinks", "2"], ["Wines", "2"], ["Starters", "1"]])
		expect(rows.map((row) => row.attributes("data-tree-current") !== undefined)).toEqual([false, true, false])
		expect(rows[1].element.parentElement.classList.contains("ps-5")).toBe(true)

		await rows[2].trigger("click")
		expect(wrapper.get("[data-heading-title]").text()).toBe("Starters")
		expect(wrapper.findAll("[data-tree-row]").map((row) => row.attributes("data-tree-current") !== undefined)).toEqual([false, false, true])
	})

	it("lists the items the heading holds, and the sub-categories a category holds", async () => {
		const wrapper = await editor()

		await open(wrapper, "Drinks")
		expect(wrapper.findAll("[data-heading-dish]")).toHaveLength(0)
		expect(wrapper.findAll("[data-heading-sub]").map((sub) => [sub.get(".truncate").text(), sub.findAll("span").at(-1).text()])).toEqual([["Wines", "2"]])

		await wrapper.get("[data-heading-sub]").trigger("click")
		expect(wrapper.findAll("[data-heading-dish]").map((dish) => dish.get("[data-heading-dish-open]").text())).toEqual(["Gamay", "Chasselas"])
	})

	it("renames the heading as it is typed, and refuses an empty name or one the card already has", async () => {
		const wrapper = await editor()
		await open(wrapper, "Starters")

		await wrapper.get("[data-heading-name]").setValue("Hot starters")
		expect(wrapper.vm.cardDetail.items.find((row) => row.label === "Hot starters")).toBeTruthy()
		expect(wrapper.find("[data-heading-problem]").exists()).toBe(false)

		await wrapper.get("[data-heading-name]").setValue("")
		expect(wrapper.get("[data-heading-problem]").exists()).toBe(true)
		expect(wrapper.vm.cardDetail.items.find((row) => row.label === "Hot starters")).toBeTruthy()

		await wrapper.get("[data-heading-name]").setValue("drinks")
		expect(wrapper.get("[data-heading-problem]").text()).toContain("already has")
		expect(wrapper.vm.cardDetail.items.find((row) => row.label === "Hot starters")).toBeTruthy()
	})

	it("goes, with its items, where the one choice says: on the card, or in a category", async () => {
		const wrapper = await editor()
		await open(wrapper, "Wines")
		const place = () => wrapper.get("[data-heading-place]")
		const at = (label) => String(wrapper.vm.cardDetail.items.findIndex((row) => row.label === label))

		expect(place().findAll("option").map((option) => option.text())).toEqual(["Directly on the card", "In Drinks", "In Starters"])
		expect(place().element.value).toBe(at("Drinks"))

		await place().setValue(at("Starters"))
		expect(labels(wrapper)).toBe("[Drinks] [Starters] SOUP-1 [-Wines] RED-1 WHITE-1")
		expect(wrapper.get("[data-heading-parent]").text()).toBe("Starters")
		expect(wrapper.get("[data-heading-title]").text()).toBe("Wines")

		await place().setValue("-1")
		expect(labels(wrapper)).toBe("[Drinks] [Starters] SOUP-1 [Wines] RED-1 WHITE-1")
		expect(wrapper.find("[data-heading-parent]").exists()).toBe(false)

		// A category goes into another one too, never into itself
		expect(place().findAll("option").map((option) => option.text())).toEqual(["Directly on the card", "In Drinks", "In Starters"])
	})

	it("stays where it is when a category of the same name is already there, and says so", async () => {
		const wrapper = await editor()
		wrapper.vm.cardDetail.items.push({ item_type: "Category", label: "wines", is_subcategory: true })
		await open(wrapper, "Wines")
		const before = labels(wrapper)

		await wrapper.get("[data-heading-place]").setValue(String(wrapper.vm.cardDetail.items.findIndex((row) => row.label === "Starters")))

		expect(wrapper.get("[data-heading-problem]").text()).toContain("already has")
		expect(labels(wrapper)).toBe(before)
	})

	it("gives the heading a colour, shown in the structure and kept by the save; none is the default", async () => {
		const wrapper = await editor()
		await open(wrapper, "Wines")
		expect(wrapper.find("[data-color-clear]").exists()).toBe(false)

		await wrapper.get("[data-heading-color] [data-swatch]").trigger("click")
		const colour = wrapper.get("[data-heading-color] [data-swatch]").attributes("data-color")
		expect(wrapper.findAll("[data-tree-row]")[1].get("span").attributes("style")).toContain("background-color")

		// Giving it up leaves the heading with none
		await wrapper.get("[data-color-clear]").trigger("click")
		expect(wrapper.vm.cardDetail.items.find((row) => row.label === "Wines").color).toBe("")
		await wrapper.get("[data-heading-color] [data-swatch]").trigger("click")
		await wrapper.vm.saveCard()

		expect(saved.items.find((row) => row.label === "Wines").color).toBe(colour)
		expect(saved.items.find((row) => row.label === "Drinks").color).toBe("")
		expect(saved.items.find((row) => row.item === "RED-1").color).toBe("")
	})

	it("moves one of its items to another heading from the item's own choice", async () => {
		const wrapper = await editor()
		await open(wrapper, "Wines")
		const starters = wrapper.vm.cardDetail.items.findIndex((row) => row.label === "Starters")

		await wrapper.findAll("[data-heading-dish-move]")[0].setValue(String(starters))

		expect(labels(wrapper)).toBe("[Drinks] [-Wines] WHITE-1 [Starters] SOUP-1 RED-1")
		expect(wrapper.findAll("[data-heading-dish]")).toHaveLength(1)
	})

	it("opens one of its items in the item's drawer, which takes its place", async () => {
		const wrapper = await editor()
		await open(wrapper, "Wines")

		await wrapper.findAll("[data-heading-dish-open]")[0].trigger("click")
		await flushPromises()

		expect(wrapper.find("[data-test='heading-drawer']").exists()).toBe(false)
		expect(wrapper.find("[data-test='item-drawer']").exists()).toBe(true)
	})

	it("takes the heading off keeping its items, or with them, saying how many", async () => {
		const wrapper = await editor()
		await open(wrapper, "Wines")
		expect(wrapper.get("[data-heading-remove]").text()).toContain("keep its 2 items")
		expect(wrapper.get("[data-heading-remove-all]").text()).toContain("and its 2 items")

		await wrapper.get("[data-heading-remove]").trigger("click")
		expect(labels(wrapper)).toBe("[Drinks] RED-1 WHITE-1 [Starters] SOUP-1")
		expect(wrapper.find("[data-test='heading-drawer']").exists()).toBe(false)

		await open(wrapper, "Starters")
		await wrapper.get("[data-heading-remove-all]").trigger("click")
		expect(labels(wrapper)).toBe("[Drinks] RED-1 WHITE-1")
	})

	it("closes with Esc and with the way out, leaving what was changed in the card", async () => {
		const wrapper = await editor()
		await open(wrapper, "Starters")
		await wrapper.get("[data-heading-name]").setValue("Hot starters")

		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
		await flushPromises()
		expect(wrapper.find("[data-test='heading-drawer']").exists()).toBe(false)
		expect(wrapper.vm.cardDetail.items.some((row) => row.label === "Hot starters")).toBe(true)

		await open(wrapper, "Hot starters")
		await wrapper.get("[data-heading-done]").trigger("click")
		await flushPromises()
		expect(wrapper.find("[data-test='heading-drawer']").exists()).toBe(false)
	})
})

//// Neoffice — what the independent test found in the window that adds a heading (20.12.2026): a name of 300 characters, and « entrées » beside « Entrées »
describe("the name of a new heading", () => {
	it("is cut to 140 characters, the length the card stores", async () => {
		const wrapper = await editor()

		wrapper.vm.openCategoryDialog()
		wrapper.vm.newCategoryName = "x".repeat(300)
		wrapper.vm.addCategory()

		expect(wrapper.vm.cardDetail.items.at(-1).label).toHaveLength(140)
	})

	it("is refused when the card already has it, capitals aside, and says so before « Add »", async () => {
		const wrapper = await editor()

		wrapper.vm.openCategoryDialog()
		wrapper.vm.newCategoryName = "drinks"
		expect(wrapper.vm.newCategoryProblem).toContain("already has")
		const before = wrapper.vm.cardDetail.items.length
		wrapper.vm.addCategory()

		expect(wrapper.vm.cardDetail.items).toHaveLength(before)
		wrapper.vm.newCategoryName = "Snacks"
		expect(wrapper.vm.newCategoryProblem).toBe("")
	})

	it("may repeat the name of a sub-category that stands under another category", async () => {
		const wrapper = await editor()

		wrapper.vm.openCategoryDialog()
		wrapper.vm.newCategoryParent = wrapper.vm.topCategories.find((heading) => heading.label === "Starters").at
		wrapper.vm.newCategoryName = "Wines"
		expect(wrapper.vm.newCategoryProblem).toBe("")

		wrapper.vm.newCategoryParent = wrapper.vm.topCategories.find((heading) => heading.label === "Drinks").at
		expect(wrapper.vm.newCategoryProblem).toContain("already has")
	})

	it("is held to 140 characters in the drawer too", async () => {
		const wrapper = await editor()
		await rowOf(wrapper, "Starters").get("[data-heading-edit]").trigger("click")
		await flushPromises()

		expect(wrapper.get("[data-heading-name]").attributes("maxlength")).toBe("140")
		await wrapper.get("[data-heading-name]").setValue("y".repeat(200))
		expect(wrapper.vm.cardDetail.items.some((row) => row.label === "y".repeat(140))).toBe(true)
	})
})

//// Neoffice — what is saved from the sheet of a dish was in the database and not on the till, which showed the old colour until the editor was closed (asked on 23.12.2026)
describe("a dish changed from the card editor", () => {
	it("is told to the till as soon as its sheet has saved it", async () => {
		const wrapper = await editor()
		wrapper.vm.selectItemForBadges(wrapper.vm.cardDetail.items[2], 2)
		await flushPromises()
		expect(wrapper.emitted("cards-updated")).toBeUndefined()

		wrapper.getComponent({ name: "ItemEditPanel" }).vm.$emit("saved", { cardPrice: 6.5, disabled: false })
		await flushPromises()

		expect(wrapper.emitted("cards-updated")).toHaveLength(1)
	})

	it("is told to the till as soon as its own page has saved it", async () => {
		const wrapper = await editor()

		wrapper.vm.onArticleSaved({ name: "RED-1", item_name: "Gamay", price: 7, created: false })

		expect(wrapper.emitted("cards-updated")).toHaveLength(1)
	})
})

//// Neoffice — the save wrote each row anew from the few fields the editor knows: the text a card prints in place of a price (« Market price », typed at the desk) was lost at the first save (23.12.2026)
describe("a card saved by the editor", () => {
	it("keeps what a row holds and the editor does not show", async () => {
		const rows = ROWS.map((row, at) => ({ ...row, name: `row-${at}`, idx: at + 1 }))
		rows[3].custom_price_text = "Market price"
		const wrapper = await editor({ "frappe.client.get": () => ({ name: "Lunch", card_name: "Lunch", is_active: 1, items: rows.map((row) => ({ ...row })) }) })
		wrapper.vm.cardDetail.items.splice(2, 1)

		await wrapper.vm.saveCard()

		const white = saved.items.find((row) => row.item === "WHITE-1")
		expect(white).toMatchObject({ name: "row-3", custom_price_text: "Market price", price: 7.5, idx: 3, sort_order: 2 })
		expect(saved.items).toHaveLength(ROWS.length - 1)
	})
})

//// Neoffice — the colour given to a category, and the category given to a dish, waited for the save of the whole card: « Done » closed the category's sheet and nothing said so (23.12.2026)
describe("what waits for the save of the card", () => {
	const openHeading = async (wrapper, label) => {
		await rowOf(wrapper, label).get("[data-heading-edit]").trigger("click")
		await flushPromises()
	}
	const done = (wrapper) => wrapper.get("[data-heading-done]")

	it("is said beside the button that saves it, and only while it waits", async () => {
		const wrapper = await editor()
		expect(wrapper.find("[data-card-unsaved]").exists()).toBe(false)

		wrapper.vm.cardDetail.items[1].color = "#EF4444"
		await flushPromises()
		expect(wrapper.get("[data-card-unsaved]").text()).toBe("Unsaved changes")

		await wrapper.vm.saveCard()
		await flushPromises()
		expect(wrapper.find("[data-card-unsaved]").exists()).toBe(false)
	})

	it("is saved from the sheet of the category, whose button says so once something changed", async () => {
		const wrapper = await editor()
		await openHeading(wrapper, "Wines")
		expect(done(wrapper).text()).toContain("Done")

		await wrapper.get("[data-heading-color] [data-swatch]").trigger("click")
		expect(done(wrapper).text()).toContain("Save")
		const colour = wrapper.vm.cardDetail.items[1].color
		await done(wrapper).trigger("click")
		await flushPromises()

		expect(saved.items[1]).toMatchObject({ label: "Wines", color: colour })
		expect(colour).toMatch(/^#/)
		expect(wrapper.find("[data-test='heading-drawer']").exists()).toBe(false)
	})

	it("keeps the sheet of the category open when the server refuses the card", async () => {
		const wrapper = await editor({ "frappe.client.save": () => { throw new Error("no") } })
		await openHeading(wrapper, "Wines")
		await wrapper.get("[data-heading-color] [data-swatch]").trigger("click")
		await done(wrapper).trigger("click")
		await flushPromises()

		expect(wrapper.find("[data-test='heading-drawer']").exists()).toBe(true)
		expect(wrapper.find("[data-card-unsaved]").exists()).toBe(true)
	})

	it("is saved with the sheet of a dish that was given another category", async () => {
		const wrapper = await editor()
		wrapper.vm.selectItemForBadges(wrapper.vm.cardDetail.items[2], 2)
		await flushPromises()
		const panel = () => wrapper.getComponent({ name: "ItemEditPanel" })
		expect(panel().props("placeChanged")).toBe(false)

		panel().vm.$emit("move-to", 4)
		await flushPromises()
		expect(panel().props("placeChanged")).toBe(true)
		panel().vm.$emit("saved", { cardPrice: 6.5, disabled: false })
		await flushPromises()

		const at = (name) => saved.items.findIndex((row) => row.item === name || row.label === name)
		expect(at("RED-1")).toBeGreaterThan(at("Starters"))
		expect(saved.items[at("RED-1")].price).toBe(6.5)
	})

	//// Neoffice — the save wrote the prices read when the editor was opened over the ones changed since on the articles (asked on 30.12.2026)
	it("keeps a price changed in the ERP while it was open", async () => {
		const wrapper = await editor()
		const dish = wrapper.vm.cardDetail.items.find((row) => row.item === "RED-1")
		const before = dish.price
		const read = call.getMockImplementation()
		call.mockImplementation(async (method, args) => {
			const answer = await read(method, args)
			if (method === "frappe.client.get" && args.doctype === "Restaurant Card") for (const row of answer.items) if (row.item === "RED-1") row.price = before + 1
			return answer
		})

		await wrapper.vm.saveCard()
		await flushPromises()

		expect(saved.items.find((row) => row.item === "RED-1").price).toBe(before + 1)
	})

	it("is saved with the sheet of a dish just put on it, then left alone by the next save of that sheet", async () => {
		const cards = []
		const wrapper = await editor({ "frappe.client.save": ({ doc }) => (cards.push(doc), { ...doc, items: doc.items.map((row, at) => ({ ...row, name: row.name || `made-${at}` })) }) })
		const panel = () => wrapper.getComponent({ name: "ItemEditPanel" })
		const store = async () => {
			panel().vm.$emit("saved", { cardPrice: 9, disabled: false })
			await flushPromises()
		}
		wrapper.vm.onArticleSaved({ name: "TART-1", item_name: "Nut tart", price: 9, created: true })
		await flushPromises()
		expect(panel().props("placeChanged")).toBe(true)
		await store()
		expect(cards).toHaveLength(1)
		expect(cards[0].items.some((row) => row.item === "TART-1" && row.price === 9)).toBe(true)

		const at = wrapper.vm.cardDetail.items.findIndex((row) => row.item === "TART-1")
		wrapper.vm.selectItemForBadges(wrapper.vm.cardDetail.items[at], at)
		await flushPromises()
		expect(panel().props("placeChanged")).toBe(false)
		await store()
		expect(cards).toHaveLength(1)
	})

	it("is left alone by the sheet of a dish that stayed where it was", async () => {
		const wrapper = await editor()
		wrapper.vm.cardDetail.items[1].color = "#EF4444"
		wrapper.vm.selectItemForBadges(wrapper.vm.cardDetail.items[2], 2)
		await flushPromises()

		wrapper.getComponent({ name: "ItemEditPanel" }).vm.$emit("saved", { cardPrice: 6.5, disabled: false })
		await flushPromises()

		expect(saved).toBe(null)
		expect(wrapper.vm.cardDetail.items[1].color).toBe("#EF4444")
	})
})
