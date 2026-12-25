/**
 * //// Neoffice — added file (no upstream equivalent). The window of the options (asked on 25.12.2026: « on voit pas très bien à quel groupe d'articles, etc. on attribue ces options, c'est pas très
 * //// lisible »): one row per group of options, with its choices and every dish it is offered on, by the name the dish has now; the row opens where it stands, on a copy, and its dishes are ticked
 * //// under their group of articles. It takes the place of the cards of 05.11.2026, which told three article codes, then « +5 ». The server is mocked.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const toast = vi.hoisted(() => ({ showError: vi.fn(), showSuccess: vi.fn() }))
vi.hoisted(() => {
	globalThis.__ = (text, args) => (Array.isArray(args) ? text.replace(/\{(\d+)\}/g, (_, at) => args[at]) : text)
})
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn() }))
vi.mock("@/composables/useToast", () => ({ useToast: () => toast }))

const { call } = await import("@/utils/apiWrapper")
const { default: ProductOptionsEditor } = await import("../ProductOptionsEditor.vue")

const choice = (option_name, price_adjustment = 0, quantity_value = 0, is_default = 0) => ({ option_name, price_adjustment, quantity_value, is_default })
const groupOf = (name, more = {}) => ({ name, group_name: name, selection_type: "Single", required: 0, ask_when_ordering: 1, max_selections: 1, options: [], applicable_items: [], applicable_item_names: {}, applicable_item_groups: [], ...more })
const GROUPS = () => [
	groupOf("Egg", { required: 1, options: [choice("1 egg", 2, 1), choice("2 eggs", 4, 2)], applicable_items: ["R-1", "T-1"], applicable_item_names: { "R-1": "Rösti", "T-1": "Cheese toast" } }),
	groupOf("Sauces", { selection_type: "Multiple", options: [choice("Ketchup"), choice("Pepper", 1.5)], applicable_item_groups: ["Snacks"] }),
	groupOf("Cooking", { ask_when_ordering: 0, options: [choice("Rare"), choice("Medium", 0, 0, 1)] }),
]
const DISHES = () => [
	{ name: "S-1", item_name: "Soup", item_group: "Starters" },
	{ name: "T-1", item_name: "Cheese toast", item_group: "Mains" },
	{ name: "R-1", item_name: "Rösti", item_group: "Mains" },
	{ name: "R-2", item_name: "Rœsti with ham", item_group: "Mains" },
	{ name: "H-1", item_name: "Hot dog", item_group: "Snacks" },
	{ name: "H-2", item_name: "Chips", item_group: "Snacks" },
]

let wrapper
let groups
let dishes
let answers
const at = (selector) => wrapper.find(selector)
const all = (selector) => wrapper.findAll(selector)
const rowOf = (name) => at(`[data-option-group="${name}"]`)
const familyOf = (name) => at(`[data-family="${name}"]`)
const texts = (found) => found.map((one) => one.text().replace(/\s+/g, " "))
const sent = (method) => call.mock.calls.filter(([name]) => name === `pos_next.api.restaurant.${method}`).map(([, params]) => params)
const written = (params) => ({ ...params, options: JSON.parse(params.options), applicable_items: JSON.parse(params.applicable_items), applicable_item_groups: JSON.parse(params.applicable_item_groups) })
const press = async (selector) => {
	await at(selector).trigger("click")
	await flushPromises()
}
async function open(name) {
	wrapper = mount(ProductOptionsEditor, { props: { modelValue: true }, global: { mocks: { __: globalThis.__ } }, attachTo: document.body })
	await flushPromises()
	if (name) await rowOf(name).get("[data-edit-group]").trigger("click")
}
const escape = async () => {
	document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
	await flushPromises()
}

beforeEach(() => {
	groups = GROUPS()
	dishes = DISHES()
	answers = {}
	vi.clearAllMocks()
	window.confirm = vi.fn(() => true)
	call.mockImplementation(async (method, params) => {
		const name = method.split(".").pop()
		if (answers[name]) return answers[name](params)
		if (name === "get_all_product_option_groups") return structuredClone(groups)
		if (name === "get_option_dishes") return structuredClone(dishes)
		if (name === "search_items_for_options" || name === "find_item_groups") return []
		return { status: "success", name: params?.name || params?.group_name }
	})
})
afterEach(() => {
	vi.useRealTimers()
	wrapper?.unmount()
	wrapper = undefined
	document.body.innerHTML = ""
})

describe("the row of a group", () => {
	it("says how one chooses in it, and when it is not asked for at the order", async () => {
		groups[1].max_selections = 3
		await open()

		expect(["Egg", "Sauces", "Cooking"].map((name) => texts([rowOf(name).get("[data-group-rule]")])[0])).toEqual(["One choice · required", "Several choices · 3 at most", "One choice · added afterwards"])
	})

	it("stands among the others by its name, and does not move when it is saved", async () => {
		await open()
		expect(all("[data-option-group]").map((row) => row.attributes("data-option-group"))).toEqual(["Cooking", "Egg", "Sauces"])
	})

	it("tells its choices, each with its supplement, and what it counts only when that is news", async () => {
		await open()

		expect(texts(rowOf("Egg").findAll("[data-option-chip]"))).toEqual(["1 egg +2.00", "2 eggs +4.00 counts 2 dishes"])
		expect(texts(rowOf("Sauces").findAll("[data-option-chip]"))).toEqual(["Ketchup", "Pepper +1.50"])
		expect(texts(rowOf("Cooking").findAll("[data-option-chip]"))).toEqual(["Rare", "Medium default"])
	})

	it("names every dish it is offered on, by the name it has now, and none behind a number", async () => {
		const many = Array.from({ length: 9 }, (_, at) => `D-${at}`)
		Object.assign(groups[0], { applicable_items: many, applicable_item_names: Object.fromEntries(many.map((code, at) => [code, `Dish ${9 - at}`])) })
		await open()

		expect(texts(rowOf("Egg").findAll("[data-offered-dish]"))).toEqual(Array.from({ length: 9 }, (_, at) => `Dish ${at + 1}`))
	})

	it("says a whole group of articles once, and not its dishes again", async () => {
		Object.assign(groups[1], { applicable_items: ["H-1", "S-1"], applicable_item_names: { "H-1": "Hot dog", "S-1": "Soup" } })
		await open()

		expect(texts(rowOf("Sauces").findAll("[data-offered-family]"))).toEqual(['All of "Snacks"'])
		expect(texts(rowOf("Sauces").findAll("[data-offered-dish]"))).toEqual(["Soup"])
	})

	it("says so when it is offered on no dish", async () => {
		await open()

		expect(rowOf("Cooking").get("[data-offered-nowhere]").text()).toBe("On no dish")
		expect(rowOf("Egg").find("[data-offered-nowhere]").exists()).toBe(false)
	})
})

describe("a group opened to be changed", () => {
	it("opens where its row stands, the others staying in sight", async () => {
		await open("Egg")

		expect(rowOf("Egg").get("[data-group-name]").element.value).toBe("Egg")
		expect(rowOf("Sauces").find("[data-group-name]").exists()).toBe(false)
		expect(all("[data-option-group]").map((row) => row.attributes("data-option-group"))).toEqual(["Cooking", "Egg", "Sauces"])
	})

	it("gives back what it was with « Cancel », and sends nothing", async () => {
		await open("Egg")
		await at("[data-group-name]").setValue("Eggs")
		await at("[data-choice-name]").setValue("One egg")
		await press("[data-group-cancel]")

		expect(texts(rowOf("Egg").findAll("[data-option-chip]"))[0]).toBe("1 egg +2.00")
		expect(sent("save_product_option_group")).toEqual([])
	})

	it("is saved in one go, told to the till, read again, and closed", async () => {
		await open("Egg")
		await at("[data-group-name]").setValue("Eggs")
		await at("[data-several-choices]").trigger("click")
		await all("[data-choice-price]")[1].setValue("4,50")
		await all("[data-choice-counts]")[1].setValue("")
		await at('[data-dish="R-2"]').trigger("click")
		await at('[data-dish="T-1"]').trigger("click")
		groups[0].group_name = "Eggs"
		await press("[data-group-save]")

		expect(sent("save_product_option_group").map(written)).toEqual([
			{
				name: "Egg",
				group_name: "Eggs",
				selection_type: "Multiple",
				required: 1,
				ask_when_ordering: 1,
				options: [choice("1 egg", 2, 1), choice("2 eggs", 4.5, 0)],
				applicable_items: ["R-1", "R-2"],
				applicable_item_groups: [],
			},
		])
		expect(wrapper.emitted("options-updated")).toHaveLength(1)
		expect(toast.showSuccess).toHaveBeenCalledWith("Options saved")
		expect(sent("get_all_product_option_groups")).toHaveLength(2)
		expect(at("[data-group-name]").exists()).toBe(false)
		expect(rowOf("Egg").get("h3").text()).toBe("Eggs")
	})

	it("stays open with what was typed when the server refuses, and says why in its words", async () => {
		answers.save_product_option_group = async () => {
			throw Object.assign(new Error("no"), { messages: ["An option group is already called Sauces."] })
		}
		await open("Egg")
		await at("[data-group-name]").setValue("Sauces")
		await press("[data-group-save]")

		expect(toast.showError).toHaveBeenCalledWith("An option group is already called Sauces.")
		expect(at("[data-group-name]").element.value).toBe("Sauces")
		expect(at("[data-group-save]").element.disabled).toBe(false)
		expect(wrapper.emitted("options-updated")).toBeUndefined()
	})

	it("can be saved only when something is changed and nothing is wrong, and says what is wrong", async () => {
		await open("Egg")
		const button = () => at("[data-group-save]").element
		expect(button().disabled).toBe(true)

		await at("[data-group-name]").setValue(" ")
		expect([button().disabled, at("[data-group-problem]").text()]).toEqual([true, "Give the group a name."])
		await at("[data-group-name]").setValue("Eggs")
		expect([button().disabled, at("[data-group-problem]").exists()]).toEqual([false, false])
		await all("[data-choice-price]")[0].setValue("two")
		expect([button().disabled, at("[data-group-problem]").text()]).toEqual([true, "A supplement or a number is not written in figures."])
	})

	it("takes a choice more, and one less", async () => {
		await open("Sauces")
		await at("[data-choice-add]").trigger("click")
		await all("[data-choice-name]")[2].setValue("Mustard")
		await all("[data-choice-off]")[0].trigger("click")
		await press("[data-group-save]")

		expect(written(sent("save_product_option_group")[0]).options.map((option) => option.option_name)).toEqual(["Pepper", "Mustard"])
	})

	it("goes on to the next choice with Enter, and to one more after the last", async () => {
		await open("Sauces")
		const names = () => all("[data-choice-name]")
		await names()[0].trigger("keydown", { key: "Enter" })
		expect(document.activeElement).toBe(names()[1].element)
		await names()[1].trigger("keydown", { key: "Enter" })
		expect([names().length, document.activeElement === names()[2]?.element]).toEqual([3, true])
	})

	it("shows a supplement to the centime once it is left", async () => {
		await open("Egg")
		const price = all("[data-choice-price]")[0]
		await price.setValue("2,5")
		expect(price.element.value).toBe("2,5")
		await price.trigger("blur")
		expect(price.element.value).toBe("2.50")
	})

	it("is asked for at the order or added afterwards; a required one is always asked for", async () => {
		await open("Cooking")
		const asked = () => at("[data-ask-when-ordering]").element
		expect([asked().checked, asked().disabled]).toEqual([false, false])

		await at("[data-group-required]").setValue(true)
		expect([asked().checked, asked().disabled]).toEqual([true, true])
		await at("[data-group-required]").setValue(false)
		expect([asked().checked, asked().disabled]).toEqual([false, false])
	})

	it("explains itself behind its bulbs, never with a sentence on the form", async () => {
		await open("Egg")
		const bulbs = rowOf("Egg").findAll(".help-bulb")
		expect(bulbs.map((bulb) => bulb.attributes("title")).join(" ")).toMatch(/pencil[\s\S]*wine/)
		expect(rowOf("Egg").text()).not.toContain("pencil")

		await bulbs[0].trigger("click")
		expect(rowOf("Egg").text()).toContain("pencil")
	})
})

describe("while a group has changes", () => {
	it("the other groups wait, and say why", async () => {
		await open("Egg")
		const waiting = () => [rowOf("Sauces").get("[data-edit-group]"), at("[data-new-group]")].map((button) => [button.element.disabled, button.attributes("title") || ""])
		expect(waiting()).toEqual([[false, ""], [false, ""]])

		await at("[data-group-name]").setValue("Eggs")
		expect(waiting()).toEqual([[true, "Save or cancel your changes first"], [true, "Save or cancel your changes first"]])
	})

	it("closing the window asks first; without a change it does not", async () => {
		await open("Egg")
		await at("[data-group-name]").setValue("Eggs")
		window.confirm = vi.fn(() => false)
		await press("[data-options-close]")
		expect(window.confirm).toHaveBeenCalledWith("Close without saving your changes?")
		expect(wrapper.emitted("update:modelValue")).toBeUndefined()

		await press("[data-group-cancel]")
		await press("[data-options-close]")
		expect(window.confirm).toHaveBeenCalledTimes(1)
		expect(wrapper.emitted("update:modelValue")).toEqual([[false]])
	})

	it("Escape goes back one step: the search, then the group, then the window", async () => {
		await open("Egg")
		await at("[data-dish-search]").setValue("soup")
		await at("[data-dish-search]").trigger("keydown", { key: "Escape" })
		expect([at("[data-dish-search]").element.value, at("[data-group-name]").exists()]).toEqual(["", true])

		await escape()
		expect([at("[data-group-name]").exists(), wrapper.emitted("update:modelValue")]).toEqual([false, undefined])
		await escape()
		expect(wrapper.emitted("update:modelValue")).toEqual([[false]])
	})
})

describe("the dishes a group is offered on", () => {
	const shown = () => all("[data-family]").map((family) => [family.attributes("data-family"), family.findAll("[data-dish]").length])
	const chosen = () => all('[data-dish][aria-pressed="true"]').map((dish) => dish.attributes("data-dish"))

	it("stand under their group of articles: those it has first and unfolded, the others folded, in the card's order", async () => {
		await open("Egg")

		expect(shown()).toEqual([["Mains", 3], ["Starters", 0], ["Snacks", 0]])
		// By name, « œ » read as « oe »
		expect(texts(familyOf("Mains").findAll("[data-dish]"))).toEqual(["Cheese toast", "Rœsti with ham", "Rösti"])
		expect(chosen()).toEqual(["T-1", "R-1"])
		expect(at("[data-dishes-count]").text()).toBe("2 dishes")

		await familyOf("Starters").get("[data-family-fold]").trigger("click")
		expect(shown()).toEqual([["Mains", 3], ["Starters", 1], ["Snacks", 0]])
	})

	it("are given and taken back by a touch, the list staying as it was", async () => {
		await open("Egg")
		await familyOf("Snacks").get("[data-family-fold]").trigger("click")
		await at('[data-dish="H-1"]').trigger("click")
		await at('[data-dish="T-1"]').trigger("click")

		expect(chosen()).toEqual(["R-1", "H-1"])
		expect(shown().map(([name]) => name)).toEqual(["Mains", "Starters", "Snacks"])
	})

	it("come all at once with « The whole group », sent as the group and not one by one", async () => {
		await open("Egg")
		await familyOf("Mains").get("[data-whole-family]").setValue(true)
		expect(chosen()).toEqual(["T-1", "R-2", "R-1"])
		await press("[data-group-save]")

		expect(written(sent("save_product_option_group")[0])).toMatchObject({ applicable_items: [], applicable_item_groups: ["Mains"] })
	})

	it("less one, once one of a whole group is touched: the others stay, one by one", async () => {
		await open("Sauces")
		await familyOf("Snacks").get("[data-family-fold]").trigger("click")
		expect(chosen()).toEqual(["H-2", "H-1"])
		await at('[data-dish="H-2"]').trigger("click")

		expect([chosen(), familyOf("Snacks").get("[data-whole-family]").element.checked]).toEqual([["H-1"], false])
		await press("[data-group-save]")
		expect(written(sent("save_product_option_group")[0])).toMatchObject({ applicable_items: ["H-1"], applicable_item_groups: [] })
	})

	it("are found in every way a name is written, a folded group unfolding on what is found", async () => {
		await open("Cooking")
		await at("[data-dish-search]").setValue("rosti")
		expect(texts(all("[data-dish]"))).toEqual(["Rœsti with ham", "Rösti"])

		// The name of a group of articles brings all its dishes
		await at("[data-dish-search]").setValue("snack")
		expect(texts(all("[data-dish]"))).toEqual(["Chips", "Hot dog"])

		await at("[data-dish-search]").setValue("nothing such")
		expect([all("[data-dish]").length, at("[data-no-dish]").text()]).toEqual([0, "No dish found"])
	})

	it("may be an article off the card: the site finds it, and it stays in the list once it is taken", async () => {
		vi.useFakeTimers()
		answers.search_items_for_options = async ({ query }) => (query === "apron" ? [{ name: "A-1", item_name: "Apron", item_group: "Shop" }] : [])
		await open("Cooking")
		await at("[data-dish-search]").setValue("apron")
		await vi.advanceTimersByTimeAsync(400)
		expect(sent("search_items_for_options")).toEqual([{ query: "apron" }])
		await at('[data-dish="A-1"]').trigger("click")

		await at("[data-dish-search]").setValue("")
		expect(shown()[0]).toEqual(["Shop", 1])
		await press("[data-group-save]")
		expect(written(sent("save_product_option_group")[0]).applicable_items).toEqual(["A-1"])
	})

	it("may be a whole group of articles of which the card has no dish", async () => {
		vi.useFakeTimers()
		answers.find_item_groups = async () => [{ name: "Gifts" }]
		await open("Cooking")
		await at("[data-dish-search]").setValue("gif")
		await vi.advanceTimersByTimeAsync(400)
		await familyOf("Gifts").get("[data-whole-family]").setValue(true)
		await at("[data-dish-search]").setValue("")

		expect(shown()[0]).toEqual(["Gifts", 0])
		await press("[data-group-save]")
		expect(written(sent("save_product_option_group")[0]).applicable_item_groups).toEqual(["Gifts"])
	})

	it("does not offer a group of articles that only holds other groups: the till would never ask for the options", async () => {
		vi.useFakeTimers()
		answers.find_item_groups = async () => [{ name: "Drinks", is_group: 1 }, { name: "Dressings", is_group: 0 }]
		await open("Cooking")
		await at("[data-dish-search]").setValue("dr")
		await vi.advanceTimersByTimeAsync(400)

		expect(shown()).toEqual([["Dressings", 0]])
	})

	it("are those it has, at least, when the site could not list them", async () => {
		answers.get_option_dishes = async () => {
			throw new Error("no such method")
		}
		await open("Egg")

		expect(texts(all("[data-dish]"))).toEqual(["Cheese toast", "Rösti"])
		expect(chosen()).toEqual(["T-1", "R-1"])
	})
})

describe("a new group", () => {
	it("opens empty at the top, and nothing is written before it is saved", async () => {
		await open()
		await at("[data-new-group]").trigger("click")

		expect(at("[data-new-group-form] [data-group-name]").element.value).toBe("")
		expect(wrapper.html().indexOf("data-new-group-form")).toBeLessThan(wrapper.html().indexOf("data-option-group"))
		expect(sent("create_product_option_group")).toEqual([])
		await press("[data-group-cancel]")
		expect([at("[data-new-group-form]").exists(), sent("create_product_option_group")]).toEqual([false, []])
	})

	it("is made at once with its choices and its dishes", async () => {
		await open()
		await at("[data-new-group]").trigger("click")
		await at("[data-group-name]").setValue("Syrup")
		await at("[data-ask-when-ordering]").setValue(false)
		await at("[data-choice-name]").setValue("Grenadine")
		await familyOf("Starters").get("[data-family-fold]").trigger("click")
		await at('[data-dish="S-1"]').trigger("click")
		await press("[data-group-save]")

		expect(sent("create_product_option_group").map(written)).toEqual([
			{ group_name: "Syrup", selection_type: "Single", required: 0, ask_when_ordering: 0, options: [choice("Grenadine")], applicable_items: ["S-1"], applicable_item_groups: [] },
		])
		expect(toast.showSuccess).toHaveBeenCalledWith("Option group created")
		expect(wrapper.emitted("options-updated")).toHaveLength(1)
		expect(at("[data-new-group-form]").exists()).toBe(false)
	})

	it("needs a choice: a group with nothing to choose would open an empty window at the order", async () => {
		await open()
		await at("[data-new-group]").trigger("click")
		await at("[data-group-name]").setValue("Syrup")

		expect([at("[data-group-save]").element.disabled, at("[data-group-problem]").text()]).toEqual([true, "Add at least one choice."])
	})

	it("is asked for in words when there is none yet", async () => {
		groups = []
		await open()

		expect(at("[data-no-group]").text()).toBe("No option group yet.")
	})
})

describe("deleting a group", () => {
	it("asks to be confirmed first: nothing is sent by the first press, and it can be taken back", async () => {
		await open("Sauces")
		await press("[data-delete-group]")
		expect(sent("delete_product_option_group")).toEqual([])

		await press("[data-cancel-delete]")
		expect([at("[data-delete-group]").exists(), sent("delete_product_option_group")]).toEqual([true, []])
	})

	it("asks one thing at a time: while it asks, neither « Save » nor a second « Cancel » is in the foot", async () => {
		await open("Sauces")
		await press("[data-delete-group]")
		expect([at("[data-group-save]").exists(), at("[data-group-cancel]").exists()]).toEqual([false, false])

		await press("[data-cancel-delete]")
		expect([at("[data-group-save]").exists(), at("[data-group-cancel]").exists()]).toEqual([true, true])
	})

	it("is taken back by Escape too, the group staying open", async () => {
		await open("Sauces")
		await press("[data-delete-group]")
		await escape()
		expect([at("[data-confirm-delete]").exists(), at("[data-group-name]").exists()]).toEqual([false, true])

		await escape()
		expect(at("[data-group-name]").exists()).toBe(false)
	})

	it("is done on the confirmation, told to the till, and the list is read again", async () => {
		await open("Sauces")
		await press("[data-delete-group]")
		groups.splice(1, 1)
		await press("[data-confirm-delete]")

		expect(sent("delete_product_option_group")).toEqual([{ name: "Sauces" }])
		expect(toast.showSuccess).toHaveBeenCalledWith("Option group deleted")
		expect(wrapper.emitted("options-updated")).toHaveLength(1)
		expect(all("[data-option-group]").map((row) => row.attributes("data-option-group"))).toEqual(["Cooking", "Egg"])
	})

	it("says why the server refused, in its words, and keeps the group open", async () => {
		answers.delete_product_option_group = async () => {
			throw Object.assign(new Error("no"), { messages: ["Not allowed."] })
		}
		await open("Sauces")
		await press("[data-delete-group]")
		await press("[data-confirm-delete]")

		expect(toast.showError).toHaveBeenCalledWith("Not allowed.")
		expect(at("[data-group-name]").exists()).toBe(true)
	})
})
