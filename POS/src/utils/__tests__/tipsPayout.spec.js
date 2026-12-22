//// Neoffice — added file (no upstream equivalent): which tips each drawer can hand out at the closing (22.12.2026).
import { describe, expect, it } from "vitest";
import { tipsPayout } from "@/utils/tipsPayout";

const ana = { key: "OS-1", name: "Ana", cash: 160, tips: { cash: 5, other: 4.5, problem: null } };
const bob = { key: "OS-2", name: "Bob", cash: 20, tips: { cash: 0, other: 30, problem: null } };

describe("the tips handed out at the closing", () => {
	it("offers what every session holds, and pays nothing until it is ticked", () => {
		expect(tipsPayout([ana, bob], [])).toEqual({
			offered: { cash: 5, other: 34.5 },
			problem: "",
			total: 0,
			ways: { "OS-1": [], "OS-2": [] },
			kept: [],
		});
	});

	it("pays each person from their own drawer, and says whose drawer does not hold them", () => {
		const said = tipsPayout([ana, bob], ["cash", "other"]);

		expect(said.total).toBe(9.5);
		expect(said.ways).toEqual({ "OS-1": ["cash", "other"], "OS-2": [] });
		expect(said.kept).toEqual([{ name: "Bob", amount: 30 }]);
	});

	it("pays the cash tips first when the drawer cannot pay both", () => {
		const said = tipsPayout([{ ...ana, cash: 5 }], ["other", "cash"]);

		expect(said.ways).toEqual({ "OS-1": ["cash"] });
		expect(said.kept).toEqual([{ name: "Ana", amount: 4.5 }]);
	});

	it("pays nothing where the till cannot book them, and says why", () => {
		const said = tipsPayout(
			[{ ...ana, tips: { ...ana.tips, problem: "This till has no account for its tips." } }],
			["cash"]
		);

		expect(said.problem).toBe("This till has no account for its tips.");
		expect(said.total).toBe(0);
		expect(said.kept).toEqual([]);
	});
});
