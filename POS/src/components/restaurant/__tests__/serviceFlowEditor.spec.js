/**
 * //// Neoffice — added file (no upstream equivalent). « Stations and flows » (21.12.2026, several named flows on 22.12.2026): the flows are tabs, one is drawn from left to right, tried over the draft,
 * //// and written by the ink button alone; the stations of the restaurant are made, switched and removed under it. The server is mocked.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => ({ showError: vi.fn(), showSuccess: vi.fn() }));
const store = vi.hoisted(() => ({ ofTheRestaurant: () => ({ restaurant: "Chez Test" }), fetchStationItemsMap: vi.fn() }));
vi.hoisted(() => {
	globalThis.__ = (text, args) => (Array.isArray(args) ? text.replace(/\{(\d+)\}/g, (_, at) => args[at]) : text);
});
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn() }));
vi.mock("@/composables/useToast", () => ({ useToast: () => toast }));
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => store }));
vi.mock("@/components/restaurant/WorkflowEditor.vue", () => ({ default: { template: "<div data-steps-editor />" } }));
vi.mock("@/components/restaurant/OpenTabletDialog.vue", () => ({
	default: { name: "OpenTabletDialog", props: ["modelValue", "start"], template: "<div data-tablet-dialog />" },
}));

const { call } = await import("@/utils/apiWrapper");
const { default: ServiceFlowEditor } = await import("../ServiceFlowEditor.vue");

const station = (name, more = {}) => ({ name, label: name, type: "Kitchen", color: "#F97316", active: 1, dishes: 2, families: [], steps: [], ...more });
const flowOf = (name, more = {}) => ({ name, flow_name: name, is_default: 0, is_active: 1, order_type: "Any", tills: [], areas: [], stations: [], default_station: null, ...more });
const SCREEN = () => ({
	flows: [
		flowOf("Service", { is_default: 1, stations: [{ station: "Kitchen", ready: "Runner", via: null }, { station: "Bar", ready: "Till", via: null }] }),
		flowOf("Terrace", { areas: ["R2"], stations: [{ station: "Bar", ready: "Till", via: null }] }),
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
			{ station: "Bar", ready: "Till", via: null },
			{ station: "Kitchen", ready: "Pass", via: "Pass" },
		]);
		expect(flow).toMatchObject({ name: "Service", default_station: "Bar" });
		expect(store.fetchStationItemsMap).toHaveBeenCalled();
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

	//// The bar hands a drink over in one tap: the choice is the station's, on its card, and what the till's screens ask follows (asked on 24.12.2026)
	it("one hands its dishes over in one tap, or with the 'in preparation' tap between", async () => {
		screen.stations[0].one_tap = 0;
		screen.stations[1].one_tap = 1;
		await open();
		const box = (name) => at(`[data-station-card][data-station="${name}"] [data-station-one-tap]`);
		expect(box("Kitchen").element.checked).toBe(false);
		expect(box("Bar").element.checked).toBe(true);

		await box("Kitchen").setValue(true);
		await flushPromises();
		await box("Bar").setValue(false);
		await flushPromises();
		expect(sent("set_service_flow_station")).toEqual([
			{ restaurant: "Chez Test", name: "Kitchen", one_tap: 1 },
			{ restaurant: "Chez Test", name: "Bar", one_tap: 0 },
		]);
	});

	it("no tap is asked of a pass, nor of a station that works on paper: neither has tickets on a screen", async () => {
		screen.stations[1].paper_only = 1;
		await open();
		expect(all("[data-station-one-tap]")).toHaveLength(1);
		expect(at('[data-station-card][data-station="Kitchen"] [data-station-one-tap]').exists()).toBe(true);
	});

	it("opens the kitchen's screen of a station, the runner's of a pass", async () => {
		await open();
		await all("[data-station-screen]")[2].trigger("click");
		expect(wrapper.findComponent({ name: "OpenTabletDialog" }).props("start")).toEqual({ screen: "Runner", station: "Pass" });
	});
});
