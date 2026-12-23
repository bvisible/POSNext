<!--
  //// Neoffice — added file (no upstream equivalent). The recap table of the closing (20.12.2026): a row per person, a column per mode of
  //// payment, the opening float, the drawer the till should hold, and a total row. The server builds it (open_shifts.recap_table, the one
  //// the A4 recap prints), so that the closing of every session and the closing of one session read the same figures in the same words.
  //// A single person is its own total: the total row is then left out (`showTotal` false).
  //// The tips are two columns here, the part in the drawer and the part gone to the bank (22.12.2026); their whole is for the A4 sheet.
  //// The heads are short, so that they hold on one line where the screen has the room; `hint` says on hover what they stand for.
  //// The status is left out where every row says the same (« Session open », four times): it cost a second line to every row (22.12.2026).
-->
<template>
	<div
		v-if="table"
		class="overflow-x-auto rounded-xl border border-gray-200 bg-white"
		data-recap-table
	>
		<table class="w-full text-xs md:text-[13px]">
			<thead>
				<tr class="bg-gray-50 text-gray-500">
					<th
						v-for="{ column } in shown"
						:key="column.label"
						:title="column.hint || undefined"
						class="px-2 py-2 align-bottom text-[11px] font-semibold uppercase leading-tight"
						:class="[
							column.numeric ? 'text-end' : 'text-start',
							column.key === 'opening_float' ? 'bg-orange-50 text-orange-800' : '',
						]"
						:data-float="column.key === 'opening_float' ? 'true' : undefined"
					>
						{{ column.label }}
					</th>
				</tr>
			</thead>
			<tbody>
				<tr v-for="row in table.rows" :key="row[0]" class="border-t border-gray-100">
					<td
						v-for="{ column, index } in shown"
						:key="index"
						class="px-2 py-2"
						:class="cellClass(index)"
						:data-float="column.key === 'opening_float' ? 'true' : undefined"
					>
						<span
							v-for="(line, at) in linesOf(row[index])"
							:key="at"
							class="block"
							:class="lineClass(index, at)"
							>{{ line }}</span
						>
					</td>
				</tr>
				<tr v-if="showTotal" data-total class="border-t-2 border-gray-900 font-semibold">
					<td
						v-for="{ index } in shown"
						:key="index"
						class="px-2 py-2"
						:class="cellClass(index)"
					>
						<span
							v-for="(line, at) in linesOf(table.total[index])"
							:key="at"
							class="block"
							:class="lineClass(index, at)"
							>{{ line }}</span
						>
					</td>
				</tr>
			</tbody>
		</table>
	</div>
</template>

<script setup>
import { computed } from "vue";

const props = defineProps({
	// { columns: [{label, numeric, key?}], rows: [[…]], total: […] } as open_shifts.recap_table gives it
	table: { type: Object, default: null },
	showTotal: { type: Boolean, default: true },
});

// A cell says one line per currency (22.12.2026): « 200.00 » and « 50.00 € » of the float, or what came in and, under it, its worth
function linesOf(value) {
	return String(value ?? "").split("\n");
}
function lineClass(index, at) {
	const worth = props.table.columns[index].key === "in_currency" && at > 0;
	return [
		// A long name goes to a second line: the float and the drawer, at the end of the row, stay on the screen (22.12.2026)
		props.table.columns[index].numeric
			? "whitespace-nowrap"
			: "min-w-[7rem] max-w-[11rem] break-words",
		worth ? "font-normal text-gray-500" : "",
	];
}
const shown = computed(() => {
	const tipsAreSplit = props.table.columns.some((column) => column.key === "tips_cash");
	return props.table.columns
		.map((column, index) => ({ column, index }))
		.filter(({ column, index }) => {
			if (column.key === "tips") return !tipsAreSplit;
			return (
				column.key !== "status" ||
				new Set(props.table.rows.map((row) => row[index])).size > 1
			);
		});
});

function cellClass(index) {
	const column = props.table.columns[index];
	return [
		column.numeric ? "text-end tabular-nums" : "",
		column.key === "opening_float" ? "bg-orange-50 font-semibold" : "",
		// Never on one line by force: a name longer than its column was written over the figures beside it (23.12.2026)
		index === 0 ? "font-semibold text-gray-900" : "",
	];
}
</script>
