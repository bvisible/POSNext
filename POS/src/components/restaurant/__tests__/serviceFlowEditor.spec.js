/**
 * //// Neoffice — added file (no upstream equivalent). « Stations and flows » (21.12.2026, several named flows on 22.12.2026): the flows are tabs, one is drawn from left to right, tried over the draft,
 * //// and written by the ink button alone; the stations of the restaurant are made, switched and removed under it. The server is mocked.
 * //// 25.12.2026: the steps of a station and the station its dishes go on to are drawn in the flow, nowhere else (asked on 21.12: "one place where the flows are kept").
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => ({ showError: vi.fn(), showSuccess: vi.fn() }));
const store = vi.hoisted(() => ({ ofTheRestaurant: () => ({ restaurant: "Chez Test" }), fetchStationItemsMap: vi.fn(), fetchRestaurantSettings: vi.fn() }));
vi.hoisted(() => {
	globalThis.__ = (text, args) => (Array.isArray(args) ? text.replace(/\{(\d+)\}/g, (_, at) => args[at]) : text);
});
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn() }));
vi.mock("@/composables/useToast", () => ({ useToast: () => toast }));
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => store }));
vi.mock("@/components/restaurant/OpenTabletDialog.vue", () => ({
	default: { name: "OpenTabletDialog", props: ["modelValue", "start"], template: "<div data-tablet-dialog />" },
}));

const { call } = await import("@/utils/apiWrapper");
const { default: ServiceFlowEditor } = await import("../ServiceFlowEditor.vue");

const USUAL = ["Pending", "Preparing", "Ready"];
const ONE_TAP = ["Pending", "Ready"];
const station = (name, more = {}) => ({ name, label: name, type: "Kitchen", color: "#F97316", active: 1, dishes: 2, families: [], steps: USUAL, ...more });
const row = (name, ready, via = null, steps = USUAL, served_at_counter = 0) => ({ station: name, ready, via, steps, served_at_counter });
const flowOf = (name, more = {}) => ({ name, flow_name: name, is_default: 0, is_active: 1, order_type: "Any", tills: [], areas: [], stations: [], default_station: null, ...more });
const SCREEN = () => ({
	flows: [
		flowOf("Service", { is_default: 1, stations: [row("Kitchen", "Runner"), row("Bar", "Till", null, ONE_TAP)] }),
		flowOf("Terrace", { areas: ["R2"], stations: [row("Bar", "Till", null, ONE_TAP)] }),
	],
	stations: [station("Kitchen"), station("Bar", { type: "Bar", families: ["Drinks"], dishes: 0 }), station("Pass", { type: "Pass", dishes: 0 })],
	rooms: [{ name: "R1", label: "Hall" }, { name: "R2", label: "Garden" }],
	tills: [{ name: "T1", label: "Till 1" }, { name: "T2", label: "Till 2" }],
	problems: [{ code: "prepares_nothing", flow: "Terrace", station: "Bar", text: "Bar prepares nothing" }],
});

let wrapper;
let screen;
let answers;
const at = (selector) => wrapper.find(selector);
const all = (selector) => wrapper.findAll(selector);
const sent = (method) => call.mock.calls.filter(([name]) => name === `pos_next.api.service_flow.${method}`).map(([, params]) => params);
async function open() {
	wrapper = mount(ServiceFlowEditor, { props: { modelValue: true }, global: { mocks: { __: globalThis.__ } }, attachTo: document.body });
	await flushPromises();
}
beforeEach(() => {
	screen = SCREEN();
	answers = {};
	vi.clearAllMocks();
	call.mockImplementation(async (method, params) => {
		const name = method.split(".").pop();
		if (name === "get_list") return [{ name: "BURGER", item_name: "Burger" }];
		if (answers[name]) return answers[name](params);
		return screen;
	});
	vi.stubGlobal("confirm", vi.fn(() => true));
});
afterEach(() => {
	wrapper?.unmount();
	vi.unstubAllGlobals();
});

describe("a flow drawn from left to right", () => {
	it("opens on the default flow: every order no other takes, its stations in order, nothing to save", async () => {
		await open();

		expect(all("[data-flow-tab]").map((tab) => tab.text())).toEqual(["Service", "Terrace"]);
		expect(at("[data-flow-orders]").text()).toContain("Every order no other flow takes.");
		expect(all("[data-flow-station]").map((row) => row.attributes("data-station"))).toEqual(["Kitchen", "Bar"]);
		expect(at("[data-flow-active]").exists()).toBe(false);
		expect(at("[data-flow-delete]").exists()).toBe(false);
		expect(at("[data-flow-save]").attributes("disabled")).toBeDefined();
		expect(sent("get_service_flow")).toEqual([{ restaurant: "Chez Test" }]);
	});

	it("says of another flow its rooms, its tills and what does not hold together", async () => {
		await open();
		expect(at("[data-flow-problems]").exists()).toBe(false);
		await all("[data-flow-tab]")[1].trigger("click");

		expect(at('[data-room="R2"]').attributes("aria-pressed")).toBe("true");
		expect(at('[data-room="R1"]').attributes("aria-pressed")).toBe("false");
		expect(at("[data-flow-problems]").text()).toBe("Bar prepares nothing");
	});

	it("writes nothing until the ink button, then the flow whole, and the till reads its stations again", async () => {
		answers.save_service_flow = () => ({ ...screen, saved: "Service" });
		await open();
		await at('[data-station="Kitchen"] [data-ready="Pass"]').trigger("click");
		await all("[data-station-down]")[0].trigger("click");
		await at("[data-flow-fallback]").setValue("Bar");
		expect(sent("save_service_flow")).toEqual([]);
		expect(all("[data-flow-tab]")[1].attributes("disabled")).toBeDefined();

		await at("[data-flow-save]").trigger("click");
		await flushPromises();
		const flow = JSON.parse(sent("save_service_flow")[0].flow);
		expect(flow.stations).toEqual([
			row("Bar", "Till", null, ONE_TAP),
			row("Kitchen", "Pass", "Pass"),
		]);
		expect(flow).toMatchObject({ name: "Service", default_station: "Bar" });
		expect(store.fetchStationItemsMap).toHaveBeenCalled();
		// Whether the restaurant has a pass screen follows its flows
		expect(store.fetchRestaurantSettings).toHaveBeenCalled();
	});

	it("puts a station in and takes one out, with its part as the station of the rest", async () => {
		await open();
		await all("[data-flow-tab]")[1].trigger("click");
		await at("[data-flow-fallback]").setValue("Bar");
		await at("[data-station-place]").setValue("Kitchen");
		expect(all("[data-flow-station]").map((row) => row.attributes("data-station"))).toEqual(["Bar", "Kitchen"]);
		expect(at("[data-station-place]").exists()).toBe(false);

		await all("[data-station-off]")[0].trigger("click");
		expect(all("[data-flow-station]").map((row) => row.attributes("data-station"))).toEqual(["Kitchen"]);
		expect(at("[data-flow-fallback]").element.selectedIndex).toBe(0);
	});

	it("a station put in where nobody has a runner is left to the till, in a new flow too", async () => {
		screen.flows = [flowOf("Service", { is_default: 1, stations: [row("Kitchen", "Till")] })];
		await open();
		await at("[data-station-place]").setValue("Bar");
		expect(at('[data-station="Bar"] [data-ready="Till"]').attributes("aria-checked")).toBe("true");

		await at('[data-station="Bar"] [data-station-off]').trigger("click");
		await at("[data-flow-new]").trigger("click");
		await at("[data-station-place]").setValue("Bar");
		expect(at('[data-station="Bar"] [data-ready="Till"]').attributes("aria-checked")).toBe("true");
	});

	it("a new flow says which orders take it before it can be saved", async () => {
		await open();
		await at("[data-flow-new]").trigger("click");
		await at("[data-flow-name]").setValue("Away");
		expect(at("[data-flow-problem]").text()).toContain("Say which orders take this flow");
		expect(at("[data-flow-save]").attributes("disabled")).toBeDefined();

		await at('[data-kind="Takeaway"]').trigger("click");
		expect(at("[data-flow-problem]").exists()).toBe(false);
		expect(at("[data-flow-save]").attributes("disabled")).toBeUndefined();
		expect(at("[data-flow-rooms]").text()).toContain("The counter");
	});

	it("a copy takes the stations, not the orders", async () => {
		await open();
		await all("[data-flow-tab]")[1].trigger("click");
		await at("[data-flow-copy]").trigger("click");

		expect(at("[data-flow-name]").element.value).toBe("Terrace (copy)");
		expect(all("[data-flow-station]")).toHaveLength(1);
		expect(at('[data-room="R2"]').attributes("aria-pressed")).toBe("false");
	});

	it("says what the server refused and keeps what was drawn", async () => {
		answers.save_service_flow = () => {
			throw { messages: ["The flow Away already takes these very orders."] };
		};
		await open();
		await all("[data-flow-tab]")[1].trigger("click");
		// A room with a long name stays in its card, its whole name on hover (seen on 25.12.2026: it ran over the edge)
		expect(at('[data-room="R1"]').attributes("title")).toBe("Hall");
		expect(at('[data-room="R1"] .truncate').text()).toBe("Hall");
		await at('[data-room="R1"]').trigger("click");
		await at("[data-flow-save]").trigger("click");
		await flushPromises();

		expect(toast.showError).toHaveBeenCalledWith("The flow Away already takes these very orders.");
		expect(at('[data-room="R1"]').attributes("aria-pressed")).toBe("true");
	});

	it("asks before it closes over changes", async () => {
		confirm.mockReturnValue(false);
		await open();
		await at("[data-flow-name]").setValue("Evening");
		await at("[data-flow-close]").trigger("click");
		expect(wrapper.emitted("update:modelValue")).toBeUndefined();
		await at("[data-flow-cancel]").trigger("click");
		await at("[data-flow-close]").trigger("click");
		expect(wrapper.emitted("update:modelValue")).toEqual([[false]]);
	});
});

describe("the steps of a station, and the one its dishes go on to", () => {
	const card = (name) => at(`[data-flow-station][data-station="${name}"]`);
	const cards = () => all("[data-flow-station]").map((one) => one.attributes("data-station"));
	const wayOf = () => JSON.parse(sent("save_service_flow").at(-1).flow).stations.map(({ station: name, ready, via, steps }) => [name, ready, via, steps.slice(1, -1).join("+")].map((one) => one || "-").join(" "));
	const save = async () => {
		await at("[data-flow-save]").trigger("click");
		await flushPromises();
		return wayOf();
	};
	beforeEach(() => {
		screen.stations.push(station("Plating", { type: "Other", dishes: 0, steps: ONE_TAP }), station("Pizza", { paper_only: 1 }));
		answers.save_service_flow = () => ({ ...screen, saved: "Service" });
	});

	it("are drawn in the flow, and nowhere else: no list of workflows, no box on the station's card", async () => {
		await open();
		const steps = (name) => card(name).findAll("[data-step-end], [data-step]").map((one) => one.text());

		expect(steps("Kitchen")).toEqual(["To do", "Preparing", "Ready"]);
		expect(steps("Bar")).toEqual(["To do", "Ready"]);
		expect(card("Bar").find("[data-one-tap]").text()).toBe("One tap");
		expect(at("[data-open-steps]").exists()).toBe(false);
		expect(at("[data-station-one-tap]").exists()).toBe(false);
	});

	it("a step added is a change of the flow, sent with it", async () => {
		await open();
		await card("Kitchen").find("[data-step-add]").trigger("click");
		await card("Kitchen").find("[data-step-name]").setValue("Check");
		expect(await save()).toEqual(["Kitchen Runner - Preparing+Check", "Bar Till - -"]);
	});

	it("another station takes the dishes over: it stands under the first one, with the way they had", async () => {
		await open();
		await card("Kitchen").find('[data-ready="Station"]').trigger("click");
		expect(card("Kitchen").findAll("[data-next-station]").map((one) => one.attributes("data-name"))).toEqual(["Bar", "Plating"]);
		expect(cards()).toEqual(["Kitchen", "Bar"]);

		await card("Kitchen").find('[data-next-station][data-name="Plating"]').trigger("click");
		expect(cards()).toEqual(["Kitchen", "Plating", "Bar"]);
		expect(at("[data-next-chooser]").exists()).toBe(false);
		expect(card("Kitchen").find('[data-ready="Station"]').attributes("aria-checked")).toBe("true");
		expect(at("[data-flow-next] [data-station-next]").element.value).toBe("Plating");
		expect(card("Plating").text()).toContain("Receives from Kitchen");
		// It has no place of its own to be moved to: it follows the one above
		expect(card("Plating").find("[data-station-up]").exists()).toBe(false);
		expect(await save()).toEqual(["Kitchen Station Plating Preparing", "Plating Runner - -", "Bar Till - -"]);
	});

	it("one made on the spot is put in the middle, and what was drawn before stays", async () => {
		screen.flows[0].stations = [row("Kitchen", "Station", "Plating"), row("Plating", "Till", null, ONE_TAP), row("Bar", "Till", null, ONE_TAP)];
		answers.create_service_flow_station = ({ station_name }) => ({ ...screen, stations: [...screen.stations, station("ST-9", { label: station_name, type: "Other", dishes: 0 })], created: "ST-9" });
		await open();
		await at("[data-flow-name]").setValue("Evening");
		await at("[data-flow-insert]").trigger("click");
		// Asked between the two stations, under the button: a second click of the habit lands on the button again, on no station
		expect(card("Kitchen").find("[data-next-chooser]").exists()).toBe(false);
		expect(at("[data-flow-next] + [data-next-chooser]").exists()).toBe(true);
		await at("[data-flow-insert]").trigger("click");
		expect(all("[data-next-station]").map((one) => one.attributes("data-name"))).toEqual(["Bar"]);
		await at("[data-next-name]").setValue(" Check ");
		await at("[data-next-form]").trigger("submit");
		await flushPromises();

		expect(sent("create_service_flow_station")).toEqual([{ restaurant: "Chez Test", station_name: "Check", station_type: "Other", placed: 0 }]);
		expect(at("[data-flow-name]").element.value).toBe("Evening");
		expect(all("[data-flow-next]").map((one) => one.get("[data-station-next]").element.value)).toEqual(["ST-9", "Plating"]);
		expect(await save()).toEqual(["Kitchen Station ST-9 Preparing", "ST-9 Station Plating Preparing", "Plating Till - -", "Bar Till - -"]);
	});

	it("refused, the station is not made and nothing of the flow moves", async () => {
		answers.create_service_flow_station = () => {
			throw { messages: ["A station called Bar already exists."] };
		};
		await open();
		await card("Kitchen").find('[data-ready="Station"]').trigger("click");
		await card("Kitchen").find("[data-next-name]").setValue("Bar");
		await card("Kitchen").find("[data-next-form]").trigger("submit");
		await flushPromises();

		expect(toast.showError).toHaveBeenCalledWith("A station called Bar already exists.");
		expect(at("[data-next-name]").element.value).toBe("Bar");
		expect(cards()).toEqual(["Kitchen", "Bar"]);
		expect(at("[data-flow-save]").attributes("disabled")).toBeDefined();
	});

	it("taken out, the station gives its way back to the one before it", async () => {
		screen.flows[0].stations = [row("Kitchen", "Station", "Plating"), row("Plating", "Till", null, ONE_TAP)];
		await open();
		await card("Plating").find("[data-station-off]").trigger("click");
		expect(at("[data-flow-next]").exists()).toBe(false);
		expect(await save()).toEqual(["Kitchen Till - Preparing"]);
	});

	it("two stations hand on to one, and the next one is changed where it is said", async () => {
		screen.flows[0].stations = [row("Kitchen", "Station", "Plating"), row("Plating", "Till", null, ONE_TAP), row("Bar", "Station", "Plating", ONE_TAP)];
		await open();
		expect(card("Plating").text()).toContain("Receives from Kitchen, Bar");
		const next = all("[data-flow-next]")[0].get("[data-station-next]");
		expect(next.element.value).toBe("Plating");
		await next.setValue("Bar");
		expect(await save()).toEqual(["Kitchen Station Bar Preparing", "Plating Till - -", "Bar Station Plating -"]);
	});

	it("a station that works on paper has no steps to draw, and hands on to nobody", async () => {
		screen.flows[0].stations = [row("Pizza", "Till")];
		await open();
		expect(card("Pizza").find("[data-steps]").exists()).toBe(false);
		expect(card("Pizza").text()).toContain("On paper");
		expect(card("Pizza").find('[data-ready="Station"]').attributes("disabled")).toBeDefined();
	});

	it("an older server says no steps: none are drawn, the rest works as before", async () => {
		screen.flows[0].stations = [{ station: "Kitchen", ready: "Runner", via: null }];
		await open();
		expect(card("Kitchen").find("[data-steps]").exists()).toBe(false);
		expect(at("[data-flow-save]").attributes("disabled")).toBeDefined();
		await card("Kitchen").find('[data-ready="Till"]').trigger("click");
		await at("[data-flow-save]").trigger("click");
		await flushPromises();
		expect(JSON.parse(sent("save_service_flow")[0].flow).stations).toEqual([{ station: "Kitchen", ready: "Till", via: null, steps: null }]);
	});
});

describe("the Escape key", () => {
	const press = (target = document.body) => target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));

	it("closes the window wherever the focus is: a button that greys once pressed gives it back to the page (25.12.2026)", async () => {
		await open();
		press();
		expect(wrapper.emitted("update:modelValue")).toEqual([[false]]);

		await at("[data-flow-name]").trigger("keydown", { key: "Escape" });
		expect(wrapper.emitted("update:modelValue")).toHaveLength(2);

		const closed = wrapper.emitted("update:modelValue");
		wrapper.unmount();
		press();
		expect(closed).toHaveLength(2);
	});

	it("is left to the window opened above it", async () => {
		await open();
		await at("[data-station-screen]").trigger("click");
		press();
		expect(wrapper.emitted("update:modelValue")).toBeUndefined();
	});
});

describe("at the counter, a station whose dishes are served on the spot", () => {
	const box = (name) => at(`[data-flow-station][data-station="${name}"] [data-served-at-counter]`);
	const COUNTERS = [{ name: "C1", label: "Counter" }, { name: "C2", label: "Buvette" }];

	it("is a box of its card, off until somebody ticks it, saved with the flow", async () => {
		screen.counters = COUNTERS.slice(0, 1);
		await open();
		expect([box("Kitchen").element.checked, box("Bar").element.checked]).toEqual([false, false]);
		expect(box("Bar").element.closest("label").title).toBe("Counter: a sale typed there does not come to this station. Whoever rings it up prepares it and hands it over.");

		await box("Bar").setValue(true);
		await at("[data-flow-save]").trigger("click");
		await flushPromises();

		expect(JSON.parse(sent("save_service_flow")[0].flow).stations.map((one) => one.served_at_counter)).toEqual([0, 1]);
	});

	it("names every counter of the restaurant, and is not drawn where there is none", async () => {
		screen.counters = COUNTERS;
		await open();
		expect(box("Bar").element.closest("label").title).toContain("Counter, Buvette:");
		wrapper.unmount();

		screen.counters = [];
		await open();
		expect(box("Bar").exists()).toBe(false);
		wrapper.unmount();

		// A site not updated yet names no counter
		delete screen.counters;
		await open();
		expect(box("Bar").exists()).toBe(false);
	});

	it("is not drawn on a station that only takes over what another one began: nothing is typed for it", async () => {
		screen.counters = COUNTERS;
		screen.stations.push(station("Plating", { dishes: 0 }));
		screen.flows[0].stations = [row("Kitchen", "Station", "Plating"), row("Plating", "Runner"), row("Bar", "Till")];
		await open();
		expect([box("Kitchen").exists(), box("Plating").exists()]).toEqual([true, false]);

		// Unless the dishes nobody prepares go to it
		await at("[data-flow-fallback]").setValue("Plating");
		expect(box("Plating").exists()).toBe(true);
	});

	it("is tried: a dish typed at a counter", async () => {
		screen.counters = COUNTERS;
		answers.try_service_flow = () => ({ flow: "Service", steps: [{ title: "Served on the spot", text: "Whoever rings it up" }], warning: null });
		await open();
		expect(all("[data-trial-room] option").map((option) => option.text())).toEqual(["No table", "Counter", "Buvette", "Hall", "Garden", "Takeaway"]);

		await at("[data-trial-item]").setValue("BURGER");
		await at("[data-trial-room]").setValue(all("[data-trial-room] option")[2].element.value);
		await at("[data-trial-run]").trigger("click");
		await flushPromises();

		expect(sent("try_service_flow")[0]).toMatchObject({ item: "BURGER", table: "C2", area: undefined, takeaway: 0 });
		expect(all("[data-trial-step]").map((step) => step.text())).toEqual(["Served on the spot"]);
	});
});

describe("the trial", () => {
	it("walks a dish over the flow being drawn, taken away or in a room", async () => {
		answers.try_service_flow = () => ({ flow: "Service", warning: null, steps: [{ title: "Kitchen", text: "" }, { title: "Runner", text: "" }] });
		await open();
		await at("[data-flow-name]").setValue("Evening");
		await at("[data-trial-item]").setValue("BURGER");
		await at("[data-trial-room]").setValue("@takeaway");
		await at("[data-trial-run]").trigger("click");
		await flushPromises();

		const asked = sent("try_service_flow")[0];
		expect(asked).toMatchObject({ item: "BURGER", takeaway: 1, area: undefined });
		expect(JSON.parse(asked.flow).flow_name).toBe("Evening");
		expect(all("[data-trial-step]").map((step) => step.text())).toEqual(["Kitchen", "→Runner"]);
		expect(sent("save_service_flow")).toEqual([]);
	});

	it("offers the dishes of the cards, each once, by name", async () => {
		const row = (item, item_name) => ({ item_type: "Item", item, item_name });
		store.activeCards = [{ items: [row("TART", "Tart"), { item_type: "Category", label: "Mains" }] }, { items: [row("BURGER", "Burger"), row("TART", "Tart")] }];
		await open();
		expect(all("[data-trial-item] option").map((option) => option.text())).toEqual(["Pick a dish", "Burger", "Tart"]);
		delete store.activeCards;
	});

	it("says when the dish would be sent nowhere", async () => {
		answers.try_service_flow = () => ({ flow: "Terrace", steps: [], warning: "A station prepares Burger, but not here" });
		await open();
		await at("[data-trial-item]").setValue("BURGER");
		await at("[data-trial-room]").setValue("R2");
		await at("[data-trial-run]").trigger("click");
		await flushPromises();

		expect(sent("try_service_flow")[0]).toMatchObject({ area: "R2", takeaway: 0 });
		expect(at("[data-trial-warning]").text()).toBe("A station prepares Burger, but not here");
	});
});

describe("the stations of the restaurant", () => {
	it("one is added, one put out of service, one removed", async () => {
		await open();
		await at("[data-station-name]").setValue("Grill");
		await at("[data-station-form]").trigger("submit");
		await flushPromises();
		expect(sent("create_service_flow_station")[0]).toMatchObject({ station_name: "Grill", station_type: "Kitchen" });

		await all("[data-station-active]")[1].setValue(false);
		await flushPromises();
		expect(sent("set_service_flow_station")[0]).toMatchObject({ name: "Bar", active: 0 });

		await all("[data-station-delete]")[0].trigger("click");
		await flushPromises();
		expect(sent("delete_service_flow_station")[0]).toMatchObject({ name: "Kitchen" });
	});

	it("a station nobody gave a colour wears the same one in the flow and in the list", async () => {
		screen.stations[0].color = "";
		await open();
		const worn = (card) => card.find("[aria-hidden=true][style]").attributes("style");
		expect(worn(all("[data-station-card]")[0])).toBe(worn(all("[data-flow-station]")[0]));
	});

	it("opens the kitchen's screen of a station, the runner's of a pass", async () => {
		await open();
		await all("[data-station-screen]")[2].trigger("click");
		expect(wrapper.findComponent({ name: "OpenTabletDialog" }).props("start")).toEqual({ screen: "Runner", station: "Pass" });
	});
});

// 27.12.2026: a salad of the card stood in a family no station has: it left with no ticket, and nothing on this screen said so
describe("the dishes of the card no station prepares", () => {
	const DISHES = [{ item: "SALAD", label: "Salad" }, { item: "CAKE", label: "Cake" }];
	const box = () => at("[data-stationless]");
	const choices = () => all("[data-stationless-dish] select");

	it("says nothing when every dish has its station", async () => {
		await open();
		expect(box().exists()).toBe(false);

		wrapper.unmount();
		screen.without_station = [];
		await open();
		expect(box().exists()).toBe(false);
	});

	it("names them in one line, the first five and how many more, all of them on hover", async () => {
		screen.without_station = [..."ABCDEFG"].map((letter) => ({ item: letter, label: `Dish ${letter}` }));
		await open();

		const line = box().find("summary");
		expect(line.text()).toContain("Dish A, Dish B, Dish C, Dish D, Dish E, +2 more");
		expect(line.text()).not.toContain("Dish F");
		expect(line.attributes("title")).toBe("Dish A, Dish B, Dish C, Dish D, Dish E, Dish F, Dish G");
	});

	it("gives a dish its station on the spot: a station in service that prepares, never a pass; the till reads its stations again", async () => {
		screen.without_station = DISHES;
		screen.stations.push(station("Cellar", { active: 0 }));
		answers.give_service_flow_dish = () => ({ ...screen, without_station: [DISHES[1]] });
		await open();
		expect(choices()[0].findAll("option").map((option) => option.element.value)).toEqual(["", "Kitchen", "Bar"]);

		await choices()[0].setValue("Kitchen");
		await flushPromises();

		expect(sent("give_service_flow_dish")).toEqual([{ restaurant: "Chez Test", item: "SALAD", station: "Kitchen" }]);
		expect(all("[data-stationless-dish]").map((dish) => dish.find("span").text())).toEqual(["Cake"]);
		expect(store.fetchStationItemsMap).toHaveBeenCalled();
	});

	it("keeps the flow being drawn, and comes back to no station when the site refuses", async () => {
		screen.without_station = DISHES;
		answers.give_service_flow_dish = () => Promise.reject(new Error("no"));
		await open();
		await at("[data-flow-name]").setValue("Lunch");

		await choices()[1].setValue("Bar");
		await flushPromises();

		expect(toast.showError).toHaveBeenCalled();
		expect(choices()[1].element.value).toBe("");
		expect(at("[data-flow-name]").element.value).toBe("Lunch");
		expect(store.fetchStationItemsMap).not.toHaveBeenCalled();
	});

	it("says nothing in a flow that has a station for them, nor in one that prepares nothing", async () => {
		screen.without_station = DISHES;
		await open();
		expect(box().exists()).toBe(true);

		await at("[data-flow-fallback]").setValue("Bar");
		expect(box().exists()).toBe(false);

		await at("[data-flow-fallback]").setValue("");
		expect(box().exists()).toBe(true);
		for (const _station of ["Kitchen", "Bar"]) await all("[data-station-off]")[0].trigger("click");
		expect(box().exists()).toBe(false);
	});
});
