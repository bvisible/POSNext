/**
 * //// Neoffice — added file (no upstream equivalent). « Stations and flow » (asked on 21.12.2026): the stations are drawn from the left
 * //// (who prepares, when it is ready, where it arrives), the station touched asks its two questions and each answer is saved at once, the
 * //// trial says what happens and writes nothing, and what does not hold together is told in plain words.
 * @vitest-environment jsdom
 */
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => ({ showError: vi.fn() }));

vi.hoisted(() => {
	globalThis.__ = (text, args) =>
		args ? text.replace(/\{(\d+)\}/g, (_, at) => args[at]) : text;
});

vi.mock("frappe-ui", () => ({
	Button: {
		props: ["variant", "size", "loading", "disabled"],
		template: "<button :disabled='disabled'><slot /></button>",
	},
}));
vi.mock("@/utils/apiWrapper", () => ({ call: vi.fn() }));
vi.mock("@/composables/useToast", () => ({ useToast: () => toast }));
vi.mock("@/components/restaurant/WorkflowEditor.vue", () => ({
	default: { template: "<div data-steps-editor />" },
}));

vi.mock("@/components/restaurant/OpenTabletDialog.vue", () => ({
	default: {
		name: "OpenTabletDialog",
		props: ["modelValue", "start"],
		template: "<div data-tablet-dialog />",
	},
}));

const { call } = await import("@/utils/apiWrapper");
const { default: ServiceFlowEditor } = await import("../ServiceFlowEditor.vue");

const station = (name, over = {}) => ({
	active: 1,
	place: null,
	tills: [],
	name,
	label: name,
	type: "Kitchen",
	color: "#F97316",
	ready: "till",
	via_pass: null,
	paper_only: 0,
	workflow: null,
	steps: ["Pending", "Ready"],
	areas: [],
	dishes: 3,
	families: 0,
	...over,
});
const FLOW = {
	stations: [station("Kitchen A"), station("Pass A", { type: "Pass", dishes: 0 })],
	tills: [],
	tills_matter: false,
	rooms: [
		{ name: "R1", label: "Chalet" },
		{ name: "R2", label: "Barn" },
	],
	problems: [],
};

let wrapper;
let flow;
async function open() {
	wrapper = mount(ServiceFlowEditor, {
		props: { modelValue: true },
		global: { mocks: { __: globalThis.__ } },
		attachTo: document.body,
	});
	await flushPromises();
}

describe("the editor of stations and flow", () => {
	beforeEach(() => {
		flow = JSON.parse(JSON.stringify(FLOW));
		call.mockReset();
		call.mockImplementation(async (method, args) => {
			if (method.endsWith("get_service_flow")) return flow;
			if (method.endsWith("save_service_flow_station")) {
				const row = flow.stations.find((s) => s.name === args.name);
				if (args.ready) {
					row.ready = args.ready;
					row.via_pass = args.via_pass || null;
				}
				if (args.areas) row.areas = JSON.parse(args.areas);
				return flow;
			}
			if (method.endsWith("try_service_flow"))
				return { steps: [{ title: "Kitchen A", text: "Receives it." }], warning: null };
			if (method === "frappe.client.get_list") return [{ name: "D1", item_name: "Burger" }];
			return null;
		});
	});
	afterEach(() => wrapper?.unmount());

	it("draws one line per station, with its steps and the rooms it reaches", async () => {
		await open();

		expect(wrapper.findAll("[data-flow-station]")).toHaveLength(2);
		expect(wrapper.findAll("[data-flow-ready]")[0].text()).toContain("The till shows it");
		// A station that names no room reaches every room
		expect(wrapper.findAll("[data-flow-rooms]")[0].text()).toContain("Chalet");
		expect(wrapper.findAll("[data-flow-rooms]")[0].text()).toContain("Barn");
	});

	it("saves the way a dish is told ready as soon as it is chosen", async () => {
		await open();

		await wrapper.find('[data-ready-mode="runner"] input').trigger("change");
		await flushPromises();

		expect(call).toHaveBeenCalledWith(
			"pos_next.api.service_flow.save_service_flow_station",
			expect.objectContaining({ name: "Kitchen A", ready: "runner" })
		);
		expect(wrapper.findAll("[data-flow-ready]")[0].text()).toContain("A runner brings it");
	});

	it("hands the dishes to the pass in service when a pass is chosen", async () => {
		await open();

		await wrapper.find('[data-ready-mode="pass"] input').trigger("change");
		await flushPromises();

		expect(call).toHaveBeenCalledWith(
			"pos_next.api.service_flow.save_service_flow_station",
			expect.objectContaining({ ready: "pass", via_pass: "Pass A" })
		);
	});

	it("saves the rooms ticked, and none ticked means every room", async () => {
		await open();

		await wrapper.find('[data-room="R1"] input').setValue(true);
		await flushPromises();

		expect(call).toHaveBeenCalledWith(
			"pos_next.api.service_flow.save_service_flow_station",
			expect.objectContaining({ name: "Kitchen A", areas: JSON.stringify(["R1"]) })
		);
	});

	it("tells what does not hold together in the words of the person", async () => {
		flow.problems = [
			{
				code: "room_unserved",
				room: "R2",
				text: "No station serves the room Barn: its dishes are sent nowhere.",
			},
		];
		await open();

		expect(wrapper.find("[data-flow-problems]").text()).toContain(
			"No station serves the room Barn"
		);
	});

	it("tries a dish and shows the walk, writing nothing", async () => {
		await open();

		await wrapper.find("[data-trial-item]").setValue("D1");
		await wrapper.find("[data-trial-run]").trigger("click");
		await flushPromises();

		expect(call).toHaveBeenCalledWith("pos_next.api.service_flow.try_service_flow", {
			item: "D1",
			area: undefined,
		});
		expect(wrapper.findAll("[data-trial-step]")).toHaveLength(1);
		expect(
			call.mock.calls.some(([method]) => method.endsWith("save_service_flow_station"))
		).toBe(false);
	});

	it("shows the warning of the trial when a room is served by no station for the dish", async () => {
		call.mockImplementation(async (method) => {
			if (method.endsWith("get_service_flow")) return flow;
			if (method.endsWith("try_service_flow"))
				return { steps: [], warning: "Some stations prepare Burger, none for Barn." };
			if (method === "frappe.client.get_list") return [{ name: "D1", item_name: "Burger" }];
		});
		await open();

		await wrapper.find("[data-trial-item]").setValue("D1");
		await wrapper.find("[data-trial-run]").trigger("click");
		await flushPromises();

		expect(wrapper.find("[data-trial-warning]").text()).toContain("none for Barn");
	});

	// //// Neoffice — the tills (21.12.2026): the column and the question exist from two tills, never with one
	it("does not ask where the order is taken when the restaurant has one till or none", async () => {
		await open();

		expect(wrapper.find("[data-flow-tills]").exists()).toBe(false);
		expect(wrapper.find("[data-tills-question]").exists()).toBe(false);
		expect(wrapper.find("[data-trial-till]").exists()).toBe(false);
	});

	describe("with two tills", () => {
		beforeEach(() => {
			flow.tills = [
				{ name: "Chalet till", label: "Chalet till" },
				{ name: "Barn till", label: "Barn till" },
			];
			flow.tills_matter = true;
			flow.stations[0].tills = ["Chalet till"];
		});

		it("shows the tills each station receives, every till for a station that names none", async () => {
			await open();

			const cells = wrapper.findAll("[data-flow-tills]");
			expect(cells[0].text()).toContain("Chalet till");
			expect(cells[0].text()).not.toContain("Barn till");
			expect(cells[1].text()).toContain("Barn till");
		});

		it("saves the tills ticked on a station", async () => {
			await open();

			await wrapper.find('[data-till="Barn till"] input').setValue(true);
			await flushPromises();

			expect(call).toHaveBeenCalledWith(
				"pos_next.api.service_flow.save_service_flow_station",
				expect.objectContaining({
					name: "Kitchen A",
					tills: JSON.stringify(["Chalet till", "Barn till"]),
				})
			);
		});

		it("tries a dish from a till", async () => {
			await open();

			await wrapper.find("[data-trial-item]").setValue("D1");
			await wrapper.find("[data-trial-till]").setValue("Barn till");
			await wrapper.find("[data-trial-run]").trigger("click");
			await flushPromises();

			expect(call).toHaveBeenCalledWith("pos_next.api.service_flow.try_service_flow", {
				item: "D1",
				area: undefined,
				till: "Barn till",
			});
		});
	});

	// //// Neoffice — the stations in one place, their service, their place and the plan (21.12.2026)
	it("lists every station, in service or not, and leaves the ones out of service out of the flow", async () => {
		flow.stations[1].active = 0;
		await open();

		expect(wrapper.findAll("[data-station-card]")).toHaveLength(2);
		expect(wrapper.findAll("[data-flow-station]")).toHaveLength(1);
	});

	it("switches a station on or off", async () => {
		await open();

		await wrapper.findAll("[data-station-active]")[1].setValue(false);
		await flushPromises();

		expect(call).toHaveBeenCalledWith(
			"pos_next.api.service_flow.save_service_flow_station",
			expect.objectContaining({ name: "Pass A", active: 0 })
		);
	});

	it("adds a station with its name and type", async () => {
		call.mockImplementation(async (method) =>
			method.endsWith("create_service_flow_station")
				? { ...flow, created: "Kitchen A" }
				: method.endsWith("get_service_flow")
				? flow
				: {}
		);
		await open();

		await wrapper.find("[data-station-add]").trigger("click");
		await wrapper.find("[data-station-name]").setValue("Grill");
		await wrapper.find("[data-station-type]").setValue("Kitchen");
		await wrapper.find("[data-station-form]").trigger("submit");
		await flushPromises();

		expect(call).toHaveBeenCalledWith(
			"pos_next.api.service_flow.create_service_flow_station",
			{
				station_name: "Grill",
				station_type: "Kitchen",
			}
		);
	});

	it("places a station in a room or outside the rooms", async () => {
		await open();

		await wrapper.find('[data-place="R2"] input').setValue(true);
		await flushPromises();

		expect(call).toHaveBeenCalledWith(
			"pos_next.api.service_flow.save_service_flow_station",
			expect.objectContaining({ name: "Kitchen A", place: "R2" })
		);
	});

	it("draws the stations outside the rooms on top and the ones in a room inside it", async () => {
		flow.stations[1].place = "R1";
		await open();

		const outside = wrapper.find("[data-plan-outside]");
		expect(outside.text()).toContain("Kitchen A");
		expect(outside.text()).not.toContain("Pass A");
		expect(wrapper.find('[data-plan-room="R1"]').text()).toContain("Pass A");
	});

	it("deletes a station only after a second click", async () => {
		await open();

		await wrapper.find("[data-station-delete]").trigger("click");
		expect(call).not.toHaveBeenCalledWith(
			"pos_next.api.service_flow.delete_service_flow_station",
			expect.anything()
		);
		expect(wrapper.find("[data-station-delete-confirm]").exists()).toBe(true);
	});

	it("draws the way of a dish through the pass and the runner to the rooms", async () => {
		flow.stations[0].ready = "pass";
		flow.stations[0].via_pass = "Pass A";
		await open();

		const steps = wrapper.findAll("[data-path-step]").map((step) => step.text());
		expect(steps).toEqual(["Kitchen A", "Pass A", "Runner", "Every room"]);
	});

	it("goes straight to the rooms when the till shows the dish", async () => {
		await open();

		const steps = wrapper.findAll("[data-path-step]").map((step) => step.text());
		expect(steps).toEqual(["Kitchen A", "Shown on the till", "Every room"]);
	});

	it("chooses the pass without asking which one: the server puts it in service", async () => {
		await open();

		await wrapper.find('[data-ready-mode="pass"] input').setValue(true);
		await flushPromises();

		expect(call).toHaveBeenCalledWith(
			"pos_next.api.service_flow.save_service_flow_station",
			expect.objectContaining({ name: "Kitchen A", ready: "pass" })
		);
	});

	it("opens a tablet for the kitchen or the runner screen of the station", async () => {
		await open();

		expect(wrapper.find('[data-screen="Kitchen"]').text()).toContain("Kitchen A");
		await wrapper.find('[data-screen="Runner"] button').trigger("click");

		const dialog = wrapper.findComponent({ name: "OpenTabletDialog" });
		expect(dialog.exists()).toBe(true);
		expect(dialog.props("start")).toEqual({ screen: "Runner", station: "Kitchen A" });
	});
});
