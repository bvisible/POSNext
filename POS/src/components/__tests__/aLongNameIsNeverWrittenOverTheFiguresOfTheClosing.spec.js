/**
 * //// Neoffice — added file (no upstream equivalent). Seen on 2026-12-23 in the closing of every session: two accounts of one name get their
 * //// e-mail written after it, and that long name was written over the tickets and the sales of its row. The name has a width of its own and
 * //// goes to a second line; its cell must not forbid it.
 * @vitest-environment jsdom
 */
import { mount } from "@vue/test-utils";
import { expect, it } from "vitest";
import ClosingRecapTable from "../ClosingRecapTable.vue";

const LONG = "Marie Rochat (marie.rochat-remplacante@restaurant-example.test)";

it("sends a long name to a second line, and keeps the figures on one", () => {
	const wrapper = mount(ClosingRecapTable, {
		props: {
			table: {
				columns: [
					{ label: "Person", numeric: false },
					{ label: "Tickets", numeric: true },
					{ label: "Sales", numeric: true },
				],
				rows: [[LONG, "12", "1'250.00"]],
				total: ["Total", "12", "1'250.00"],
			},
		},
		global: { mocks: { __: (s) => s } },
	});
	const [name, tickets, sales] = wrapper.findAll("tbody tr")[0].findAll("td");
	expect(name.text()).toBe(LONG);
	expect(name.classes()).not.toContain("whitespace-nowrap");
	expect(name.find("span").classes()).not.toContain("whitespace-nowrap");
	expect(name.find("span").classes()).toEqual(expect.arrayContaining(["max-w-[11rem]", "break-words"]));
	for (const figure of [tickets, sales]) expect(figure.find("span").classes()).toContain("whitespace-nowrap");
});
