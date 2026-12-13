/**
 * //// Neoffice — added file (no upstream equivalent). « Which beeper? » (NeoResto, beepers layer 1): the question an order opened empty asks by itself (behind « How many people? » when both are asked), the
 * //// one the header's pastille asks, and what they do. Confirming keeps the number in the cart; when the order already exists on the server it is saved there too (`set_order_beeper`), and a refusal keeps the
 * //// previous number and the question open. Without a draft the number just lives in the cart until the first « Valider » saves it. « Later » and « Cancel » leave the beeper as it was, and a restaurant that
 * //// hands out no beeper is asked nothing.
 * @vitest-environment jsdom
 */
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({ calls: [], fail: false, toasts: [], taken: {} }));
const restaurant = vi.hoisted(() => ({
	useBeepers: true,
	beeperAsksOnOpen: true,
	beeperCount: 5,
}));

vi.hoisted(() => {
	globalThis.__ = (s) => s;
});
vi.mock("frappe-ui", () => ({
	call: vi.fn(async () => ({})),
	createResource: () => ({ submit: vi.fn(), reload: vi.fn(), fetch: vi.fn() }),
}));
vi.mock("@/utils/apiWrapper", () => ({
	call: vi.fn(async (method, args) => {
		server.calls.push([method, args]);
		if (method.endsWith("get_beepers")) {
			return { enabled: true, count: 5, taken: server.taken, free: [] };
		}
		if (server.fail) throw new Error("taken");
		return { beeper: args.beeper || null };
	}),
}));
vi.mock("@/composables/useToast", () => ({
	useToast: () => ({
		showError: (message) => server.toasts.push(message),
		showSuccess: vi.fn(),
		showWarning: vi.fn(),
	}),
}));
vi.mock("@/stores/restaurant", () => ({ useRestaurantStore: () => restaurant }));
vi.mock("@/stores/posShift", () => ({ usePOSShiftStore: () => ({ profileName: "Till 1" }) }));
vi.mock("@/stores/posSettings", () => ({
	usePOSSettingsStore: () => ({ shouldEnforceStockValidation: () => false }),
}));
vi.mock("@/utils/offline", () => ({ isOffline: () => false, getCachedItem: vi.fn() }));

const { useBeeper } = await import("../useBeeper");
const { usePOSCartStore } = await import("@/stores/posCart");

const SET = "pos_next.api.restaurant.set_order_beeper";
const GET = "pos_next.api.restaurant.get_beepers";

let cart;
let beeper;
beforeEach(() => {
	setActivePinia(createPinia());
	cart = usePOSCartStore();
	beeper = useBeeper();
	server.calls = [];
	server.fail = false;
	server.toasts = [];
	server.taken = {};
	restaurant.useBeepers = true;
	restaurant.beeperAsksOnOpen = true;
	restaurant.beeperCount = 5;
	vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("the question « Which beeper? »", () => {
	it("is not open until it is asked", () => {
		expect(beeper.asking.value).toBe(false);
		expect(beeper.mode.value).toBeNull();
	});

	it("opens from the header in the « change » mode and reads the numbers from the server", () => {
		beeper.ask("change");

		expect(beeper.asking.value).toBe(true);
		expect(beeper.mode.value).toBe("change");
		expect(server.calls.map(([method]) => method)).toContain(GET);
		expect(server.calls.find(([method]) => method === GET)[1]).toEqual({
			pos_profile: "Till 1",
		});
	});

	it("opens in the « open » mode when it is asked by itself", () => {
		beeper.ask("open");

		expect(beeper.mode.value).toBe("open");
	});

	it("is the header's by default", () => {
		beeper.ask();
		expect(beeper.mode.value).toBe("change");
	});

	it("is never asked of a restaurant that hands out no beeper", () => {
		restaurant.useBeepers = false;

		beeper.ask("change");

		expect(beeper.asking.value).toBe(false);
		expect(beeper.enabled.value).toBe(false);
		expect(server.calls).toEqual([]);
	});

	it("closes with the cart: the question dies with the order", async () => {
		beeper.ask("open");

		await cart.clearCart();

		expect(beeper.asking.value).toBe(false);
		expect(cart.restaurantBeeper).toBeNull();
	});
});

describe("an order opened empty", () => {
	it("asks by itself when the restaurant hands out beepers and none was given", () => {
		expect(beeper.askOnOpen()).toBe(true);

		expect(beeper.mode.value).toBe("open");
	});

	it("asks nothing when the restaurant hands out no beeper", () => {
		restaurant.useBeepers = false;

		expect(beeper.askOnOpen()).toBe(false);
		expect(beeper.asking.value).toBe(false);
	});

	it("asks nothing when the restaurant gives a beeper from the button only, and the button still opens the question", () => {
		restaurant.beeperAsksOnOpen = false;

		expect(beeper.askOnOpen()).toBe(false);
		expect(beeper.asking.value).toBe(false);
		expect(server.calls).toEqual([]);

		beeper.ask();

		expect(beeper.asking.value).toBe(true);
		expect(beeper.mode.value).toBe("change");
	});

	it("does not queue the question behind « How many people? » either when it is the button's only", () => {
		restaurant.beeperAsksOnOpen = false;
		cart.coversAsk = "open";

		expect(beeper.askOnOpen()).toBe(false);
		expect(cart.beeperAsk).toBe(null);
	});

	it("asks nothing when the order holds a beeper already", () => {
		cart.setRestaurantBeeper(3);

		expect(beeper.askOnOpen()).toBe(false);
		expect(beeper.asking.value).toBe(false);
	});

	it("asks nothing of a takeaway ticket, whose number is its own", () => {
		cart.isTakeaway = true;

		expect(beeper.askOnOpen()).toBe(false);
	});

	it("waits behind « How many people? » and opens when that one closes", () => {
		cart.coversAsk = "open";

		expect(beeper.askOnOpen()).toBe(true);
		expect(beeper.asking.value).toBe(false);
		expect(cart.beeperAsk).toBe("wait");

		cart.coversAsk = null;
		beeper.releaseAfterCovers();

		expect(beeper.mode.value).toBe("open");
	});

	it("does not open the waiting question while the people are still being asked", () => {
		cart.coversAsk = "open";
		beeper.askOnOpen();

		beeper.releaseAfterCovers();

		expect(beeper.asking.value).toBe(false);
	});
});

describe("confirming a beeper", () => {
	it("keeps the number in the cart when the order has no draft yet, and calls nothing", async () => {
		beeper.ask("open");
		server.calls = [];

		const kept = await beeper.confirm(4);

		expect(kept).toBe(true);
		expect(cart.restaurantBeeper).toBe(4);
		expect(beeper.asking.value).toBe(false);
		expect(server.calls).toEqual([]);
	});

	it("also saves it on the order when the order exists", async () => {
		cart.$patch({ currentDraftId: "FA-0001" });
		beeper.ask("change");

		const kept = await beeper.confirm("4");

		expect(kept).toBe(true);
		expect(server.calls.filter(([method]) => method === SET)).toEqual([
			[SET, { invoice: "FA-0001", beeper: 4 }],
		]);
		expect(cart.restaurantBeeper).toBe(4);
		expect(beeper.asking.value).toBe(false);
	});

	it("keeps the previous beeper, says so and leaves the question open when the server refuses", async () => {
		cart.$patch({ currentDraftId: "FA-0001" });
		cart.setRestaurantBeeper(2);
		beeper.ask("change");
		server.fail = true;

		const kept = await beeper.confirm(4);

		expect(kept).toBe(false);
		expect(cart.restaurantBeeper).toBe(2);
		expect(beeper.asking.value).toBe(true);
		expect(server.toasts).toEqual(["Failed to save the beeper"]);
	});

	it("reads the numbers again after a refusal: another till may have taken that one", async () => {
		cart.$patch({ currentDraftId: "FA-0001" });
		beeper.ask("change");
		server.fail = true;
		server.calls = [];

		await beeper.confirm(4);

		expect(server.calls.map(([method]) => method)).toEqual([SET, GET]);
	});

	it("refuses what is no beeper number and calls nothing", async () => {
		beeper.ask("change");
		server.calls = [];

		for (const value of [0, 100, "abc", null, 2.5]) {
			expect(await beeper.confirm(value), String(value)).toBe(false);
		}

		expect(cart.restaurantBeeper).toBeNull();
		expect(server.calls).toEqual([]);
	});

	it("drops the answer of an order that was left while the server answered", async () => {
		cart.$patch({ currentDraftId: "FA-0001" });
		beeper.ask("change");
		const pending = beeper.confirm(4);
		cart.$patch({ currentDraftId: "FA-0002" });

		expect(await pending).toBe(false);
		expect(cart.restaurantBeeper).toBeNull();
	});
});

describe("giving the beeper back", () => {
	it("takes it away from the cart alone when the order has no draft", async () => {
		cart.setRestaurantBeeper(3);
		beeper.ask("change");
		server.calls = [];

		expect(await beeper.giveBack()).toBe(true);

		expect(cart.restaurantBeeper).toBeNull();
		expect(server.calls).toEqual([]);
	});

	it("saves the return on the order that exists: a beeper of 0 means none", async () => {
		cart.$patch({ currentDraftId: "FA-0001" });
		cart.setRestaurantBeeper(3);
		beeper.ask("change");

		await beeper.giveBack();

		expect(server.calls.filter(([method]) => method === SET)).toEqual([
			[SET, { invoice: "FA-0001", beeper: 0 }],
		]);
		expect(cart.restaurantBeeper).toBeNull();
	});
});

describe("« Later » and « Cancel »", () => {
	it("close the question and leave the beeper as it was", () => {
		cart.setRestaurantBeeper(3);
		for (const answer of [beeper.later, beeper.cancel]) {
			beeper.ask("change");
			answer();
			expect(beeper.asking.value).toBe(false);
			expect(cart.restaurantBeeper).toBe(3);
		}
	});
});

describe("the numbers the window offers", () => {
	it("are the restaurant's, with the ones another order holds marked", async () => {
		server.taken = { 2: "FA-9" };
		beeper.ask("change");
		await Promise.resolve();
		await Promise.resolve();

		const states = Object.fromEntries(
			beeper.choices.value.map((choice) => [choice.number, choice.state])
		);

		expect(Object.keys(states).length).toBe(5);
		expect(states[2]).toBe("taken");
		expect(states[1]).toBe("free");
	});
});
