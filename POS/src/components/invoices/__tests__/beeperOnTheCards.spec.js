/**
 * //// Neoffice — added file (no upstream equivalent). The beeper handed to the guest is read on the cards of the screens where the order is prepared and handed over (NeoResto, beepers layer 1): the kitchen's
 * //// ticket and the pass's card carry a bell and the number, beside the table's name, for a table and for a takeaway order alike (the counter is where beepers are handed out). An order without a beeper
 * //// draws nothing, so a restaurant that hands none out sees its cards as they were; a station's card, which gathers dishes of several tables, never carries one.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const call = vi.hoisted(() => vi.fn(async () => ({ status: "success" })));
const restaurantStore = vi.hoisted(() => ({ runnerEnabled: false }));

vi.hoisted(() => {
	globalThis.__ = (text, replace) =>
		replace ? text.replace(/{(\d+)}/g, (_, n) => replace[n] ?? "") : text;
});

vi.mock("frappe-ui", () => ({
	Button: { template: "<button @click=\"$emit('click')\"><slot /></button>" },
}));
vi.mock("@/utils/apiWrapper", () => ({ call }));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }),
}));
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => restaurantStore }));

const { default: KDSOrderCard } = await import("../KDSOrderCard.vue");
const { default: RunnerOrderCard } = await import("../RunnerOrderCard.vue");

let opened = [];
const kitchenDish = () => ({
	item_code: "ITEM-SOUP",
	item_name: "Soup",
	qty: 1,
	kds_status: "Pending",
	kds_batch: 1,
	preparation_station: "kit",
	service_family: "Starter",
	service_color: "",
});
const passDish = () => ({
	name: "ROW-1",
	item_code: "ITEM-SOUP",
	item_name: "Soup",
	qty: 1,
	preparation_station: "kit",
	station_name: "Kitchen",
	station_color: "#D68A59",
	service_family: "Starter",
	service_color: "",
});

function kitchen(order = {}) {
	const wrapper = mount(KDSOrderCard, {
		props: {
			order: {
				name: "SINV-BEEPER",
				restaurant_table: "T4",
				table_display_name: "Table 4",
				ticket_no: 7,
				ticket_digits: 4,
				kds_status: "Preparing",
				creation: "2026-10-30 12:00:00",
				modified: "2026-10-30 12:05:00",
				items: [kitchenDish()],
				...order,
			},
			stations: [{ name: "kit", station_name: "Kitchen", color: "#D68A59" }],
			courseOrder: false,
		},
		attachTo: document.body,
		global: { mocks: { __: globalThis.__ } },
	});
	opened.push(wrapper);
	return wrapper;
}

function pass(card = {}, props = {}) {
	const wrapper = mount(RunnerOrderCard, {
		props: {
			card: {
				key: "SINV-0042",
				title: "Table 22",
				subtitle: "#SINV-0042",
				invoiceName: "SINV-0042",
				creation: "2026-10-30 12:00:00",
				modified: "2026-10-30 12:00:00",
				roomName: "Salle 1",
				ticketNo: "0014",
				items: [passDish()],
				stationGroups: [],
				...card,
			},
			viewMode: "table",
			showStation: false,
			...props,
		},
		attachTo: document.body,
		global: { mocks: { __: globalThis.__ } },
	});
	opened.push(wrapper);
	return wrapper;
}

const beeper = (wrapper) => wrapper.find('[data-test="ticket-beeper"]');
const numberOf = (wrapper) => beeper(wrapper).find('[data-test="ticket-beeper-number"]').text();

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(new Date(2026, 9, 30, 12, 30, 0));
	opened = [];
	call.mockClear();
	window.innerWidth = 1280;
	window.innerHeight = 800;
});
afterEach(() => {
	opened.forEach((wrapper) => wrapper.unmount());
	vi.useRealTimers();
});

describe("the kitchen's ticket", () => {
	it("reads the beeper beside the table's name", () => {
		const wrapper = kitchen({ beeper: 12 });

		expect(beeper(wrapper).exists()).toBe(true);
		expect(numberOf(wrapper)).toBe("12");
		expect(beeper(wrapper).attributes("title")).toBe("Beeper 12");
		expect(
			wrapper.find('[data-test="ticket-ref"]').element.contains(beeper(wrapper).element)
		).toBe(true);
	});

	it("stands before the ticket number and after the table, so the line reads « Table 4 · bell 12 · 0007 »", () => {
		const text = kitchen({ beeper: 12 })
			.get('[data-test="ticket-ref"]')
			.text()
			.replace(/\s+/g, " ");

		expect(text.indexOf("Table 4")).toBeLessThan(text.indexOf("12"));
		expect(text.indexOf("12")).toBeLessThan(text.indexOf("0007"));
	});

	it("draws nothing for an order without a beeper, whatever says none", () => {
		for (const none of [undefined, null, 0, "", "abc"]) {
			expect(beeper(kitchen({ beeper: none })).exists(), String(none)).toBe(false);
		}
	});

	it("keeps the ticket number and the timer on the card", () => {
		const wrapper = kitchen({ beeper: 12 });

		expect(wrapper.find('[data-test="ticket-number"]').text()).toContain("0007");
		expect(wrapper.find('[data-test="ticket-timer"]').exists()).toBe(true);
	});

	it("is on a takeaway order's ticket too: the counter hands out the beepers", () => {
		const wrapper = kitchen({
			beeper: 3,
			is_takeaway: true,
			restaurant_table: null,
			takeaway_number: "T-004",
		});

		expect(numberOf(wrapper)).toBe("3");
	});
});

describe("the pass's card", () => {
	it("reads the beeper beside the table's name", () => {
		const wrapper = pass({ beeper: 5 });

		expect(numberOf(wrapper)).toBe("5");
		expect(beeper(wrapper).attributes("title")).toBe("Beeper 5");
	});

	it("draws nothing for an order without a beeper", () => {
		for (const none of [undefined, null, 0]) {
			expect(beeper(pass({ beeper: none })).exists(), String(none)).toBe(false);
		}
	});

	it("is on a takeaway order's card too", () => {
		expect(numberOf(pass({ beeper: 8, takeaway: true }))).toBe("8");
	});

	it("is never on a station's card, which gathers dishes of several tables", () => {
		const wrapper = pass({ beeper: 5, subtitle: "2 dishes" }, { viewMode: "station" });

		expect(beeper(wrapper).exists()).toBe(false);
	});

	it("keeps the ticket number on the card", () => {
		expect(pass({ beeper: 5 }).find('[data-test="ticket-number"]').text()).toContain("0014");
	});
});
