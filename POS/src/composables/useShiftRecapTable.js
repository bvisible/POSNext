//// Neoffice — added file (no upstream equivalent). The recap table of ONE session at its closing (20.12.2026): the same table, built by the
//// server, that the closing of every session shows, with the opening float. Asked for only where the figures are shown: a till that hides
//// the expected amounts shows none, and the server refuses it to a cashier anyway. Of two readings that cross, the later one wins.
import { ref } from "vue";
import { call } from "@/utils/apiWrapper";

/**
 * @param {() => string} openingShift the session being closed
 * @param {() => boolean} shown whether the figures of the session are shown (not blind, not yet closed)
 */
export function useShiftRecapTable(openingShift, shown) {
	const table = ref(null);
	let reading = 0;

	async function load() {
		const mine = ++reading;
		if (!openingShift() || !shown()) {
			table.value = null;
			return;
		}
		try {
			const response = await call("pos_next.api.open_shifts.get_shift_recap_table", {
				opening_shift: openingShift(),
			});
			if (mine === reading) table.value = response?.message ?? response ?? null;
		} catch {
			// The table is a help to the eye: without it the closing still shows its own figures
			if (mine === reading) table.value = null;
		}
	}

	return { table, load };
}
