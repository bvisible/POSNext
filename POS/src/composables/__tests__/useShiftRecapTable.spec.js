/**
 * //// Neoffice — added file (no upstream equivalent). The recap table of one session at its closing (20.12.2026): asked of the server when
 * //// the figures are shown, never when the till hides the expected amounts, and never left stale when the figures are read again.
 */
import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const callMock = vi.hoisted(() => vi.fn());
vi.mock("@/utils/apiWrapper", () => ({ call: callMock }));

const { useShiftRecapTable } = await import("../useShiftRecapTable");

const TABLE = { columns: [{ label: "Person" }], rows: [["Ana"]], total: ["Total"] };
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the recap table of one session", () => {
	it("asks the server for the table of the shift when its figures are shown", async () => {
		callMock.mockReset().mockResolvedValue({ message: TABLE });
		const { table, load } = useShiftRecapTable(() => "OS-1", () => true);

		await load();

		expect(callMock).toHaveBeenCalledWith("pos_next.api.open_shifts.get_shift_recap_table", {
			opening_shift: "OS-1",
		});
		expect(table.value).toEqual(TABLE);
	});

	it("does not ask, and shows no table, where the till hides the expected amounts", async () => {
		callMock.mockReset();
		const { table, load } = useShiftRecapTable(() => "OS-1", () => false);

		await load();

		expect(callMock).not.toHaveBeenCalled();
		expect(table.value).toBeNull();
	});

	it("leaves no table when the server refuses, rather than a wrong one", async () => {
		callMock.mockReset().mockRejectedValue(new Error("refused"));
		const { table, load } = useShiftRecapTable(() => "OS-1", () => true);
		table.value = TABLE;

		await load();

		expect(table.value).toBeNull();
	});

	it("keeps the last answer when two readings cross: the older one never overwrites the newer", async () => {
		let release;
		callMock
			.mockReset()
			.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
			.mockResolvedValueOnce({ message: { ...TABLE, rows: [["Newer"]] } });
		const { table, load } = useShiftRecapTable(() => "OS-1", () => true);

		const older = load();
		await load();
		release({ message: { ...TABLE, rows: [["Older"]] } });
		await older;
		await settle();

		expect(table.value.rows).toEqual([["Newer"]]);
	});

	it("reads again when the shown figures change", async () => {
		callMock.mockReset().mockResolvedValue({ message: TABLE });
		const shown = ref(false);
		const { table, load } = useShiftRecapTable(() => "OS-1", () => shown.value);
		await load();
		expect(table.value).toBeNull();

		shown.value = true;
		await load();
		expect(table.value).toEqual(TABLE);
	});
});
