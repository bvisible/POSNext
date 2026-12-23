/**
 * //// Neoffice — added file (no upstream equivalent). The office's page of a till shows the currencies the till accepts beside its payment methods
 * //// (asked on 2026-12-21): on that tab only, to the till's manager only, and never while a change waits to be saved, since accepting a currency adds a
 * //// payment method and the page is read again.
 * @vitest-environment node
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

const PAGE = fileURLToPath(new URL("../../../../../pos_next/pos_next/page/till_settings/till_settings.js", import.meta.url));
const TABS = [
	{ key: "payments", label: "Payments", section: "till" },
	{ key: "accounting", label: "Accounting", section: "till" },
];

/** As much of jQuery as the drawing of the page uses: everything answers itself, and its first element is a known one. */
function element() {
	const first = { id: "panel" };
	return new Proxy(() => {}, {
		get: (_target, key) => (key === "0" ? first : key === "length" ? 1 : () => element()),
		apply: () => element(),
	});
}

async function open({ can = { till: true }, tab = "payments" } = {}) {
	const mounted = [];
	const page = { main: element(), btn_primary: element(), btn_secondary: element(), set_primary_action() {}, set_secondary_action() {}, add_menu_item: element };
	let route = ["till-settings", "Bar"];
	const frappe = {
		pages: { "till-settings": {} },
		ui: { make_app_page: () => page },
		model: { can_read: () => false },
		require: vi.fn((_file, then) => then()),
		show_alert: vi.fn(),
		call: vi.fn(({ method }) =>
			Promise.resolve({
				message: method.endsWith("get_desk_tills")
					? { tills: [{ name: "Bar" }], can: {} }
					: { pos_profile: "Bar", can, tabs: TABS, groups: [], settings: [], values: {} },
			})
		),
		get_route: () => route,
		set_route: (...parts) => {
			route = parts;
		},
		route_options: null,
		utils: { escape_html: (text) => text, debounce: (fn) => fn },
	};
	const pos_next = { till_currencies: { mount: (options) => mounted.push(options) } };
	const window = { localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
	new Function("frappe", "__", "$", "window", "document", "pos_next", readFileSync(PAGE, "utf8"))(
		frappe,
		(text) => text,
		element,
		window,
		{ getElementById: () => null, head: element() },
		pos_next
	);
	const wrapper = {};
	frappe.pages["till-settings"].on_page_load(wrapper);
	const shown = wrapper.till_settings;
	shown.active_tab = tab;
	await shown.load("Bar");
	return { frappe, mounted, shown };
}

describe("the currencies a till accepts, on the office's page", () => {
	it("stand in the tab of the payments, for the till that is open", async () => {
		const { frappe, mounted } = await open();

		expect(frappe.require).toHaveBeenCalledWith("/assets/pos_next/js/till_currencies.js", expect.any(Function));
		expect(mounted).toHaveLength(1);
		expect(mounted[0].pos_profile).toBe("Bar");
		expect(mounted[0].parent).toEqual({ id: "panel" });
	});

	it("are in no other tab, and not shown to whoever does not manage the till", async () => {
		expect((await open({ tab: "accounting" })).mounted).toHaveLength(0);
		expect((await open({ can: { till: false, restaurant: true } })).mounted).toHaveLength(0);
	});

	it("read the page again once they changed its payment methods", async () => {
		const { frappe, mounted } = await open();
		frappe.call.mockClear();

		mounted[0].changed();

		expect(frappe.call.mock.calls.map(([request]) => request.args)).toEqual([{ pos_profile: "Bar" }]);
	});

	it("wait for a change to be saved, and say so", async () => {
		const { frappe, mounted, shown } = await open();
		expect(mounted[0].free()).toBe(true);

		shown.is_dirty = () => true;

		expect(mounted[0].free()).toBe(false);
		expect(frappe.show_alert).toHaveBeenCalledTimes(1);
	});
});
