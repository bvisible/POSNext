/**
 * //// Neoffice — added file (no upstream equivalent). The recap table of the closing (20.12.2026): a row per person and a column per
 * //// mode of payment, with the opening float; the same table for one session and for every session of the till.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import ClosingRecapTable from "../ClosingRecapTable.vue";

const table = {
	columns: [
		{ label: "Person" },
		{ label: "Tickets", numeric: true },
		{ label: "Opening float", numeric: true, key: "opening_float" },
		{ label: "Status" },
	],
	rows: [["Ana", "2", "150.00", "Session open"]],
	total: ["Total", "2", "150.00", ""],
};

const show = (props) => mount(ClosingRecapTable, { props: { table, ...props } });

describe("the recap table of the closing", () => {
	it("draws the heads, a row per person and a total row", () => {
		const wrapper = show();

		expect(wrapper.findAll("th").map((cell) => cell.text())).toEqual([
			"Person",
			"Tickets",
			"Opening float",
			"Status",
		]);
		expect(wrapper.findAll("tbody tr")).toHaveLength(2);
		expect(wrapper.findAll("tbody tr")[0].text()).toContain("Ana");
		expect(wrapper.find("[data-total]").text()).toContain("Total");
	});

	it("leaves the total row out when there is a single person, whose row is the total", () => {
		const wrapper = show({ showTotal: false });

		expect(wrapper.findAll("tbody tr")).toHaveLength(1);
		expect(wrapper.find("[data-total]").exists()).toBe(false);
	});

	it("marks the opening float column so that it stands out", () => {
		const wrapper = show();

		expect(wrapper.findAll("th")[2].attributes("data-float")).toBe("true");
		expect(wrapper.findAll("tbody tr")[0].findAll("td")[2].attributes("data-float")).toBe(
			"true"
		);
		expect(wrapper.findAll("th")[1].attributes("data-float")).toBeUndefined();
	});

	it("folds a long name rather than pushing the float and the drawer out of the screen", () => {
		const cells = show().findAll("tbody tr")[0].findAll("td span");

		expect(cells[0].classes()).toContain("break-words");
		expect(cells[2].classes()).toContain("whitespace-nowrap");
	});

	it("shows the tips in two parts once there are some, and never their whole beside them", () => {
		const tips = {
			columns: [
				{ label: "Person" },
				{ label: "Tips", key: "tips" },
				{ label: "Tips in cash", key: "tips_cash" },
				{ label: "Tips by card, Twint…", key: "tips_other" },
			],
			rows: [["Ana", "34.50", "12.50", "22.00"]],
			total: ["Total", "34.50", "12.50", "22.00"],
		};
		const heads = (table) =>
			show({ table })
				.findAll("th")
				.map((cell) => cell.text());
		expect(heads(tips)).toEqual(["Person", "Tips in cash", "Tips by card, Twint…"]);
		expect(show({ table: tips }).find("tbody tr").text()).not.toContain("34.50");

		const none = {
			columns: tips.columns.slice(0, 2),
			rows: [["Ana", "0.00"]],
			total: ["Total", "0.00"],
		};
		expect(heads(none)).toEqual(["Person", "Tips"]);
	});

	it("draws nothing without a table", () => {
		expect(
			mount(ClosingRecapTable, { props: { table: null } })
				.find("table")
				.exists()
		).toBe(false);
	});
});
