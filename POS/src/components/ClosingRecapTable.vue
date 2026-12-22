<!--
  //// Neoffice — added file (no upstream equivalent). The recap table of the closing (20.12.2026): a row per person, a column per mode of
  //// payment, the opening float, the drawer the till should hold, and a total row. The server builds it (open_shifts.recap_table, the one
  //// the A4 recap prints), so that the closing of every session and the closing of one session read the same figures in the same words.
  //// A single person is its own total: the total row is then left out (`showTotal` false).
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
						v-for="column in table.columns"
						:key="column.label"
						class="px-2.5 py-2 align-bottom font-semibold uppercase leading-tight tracking-wide"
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
						v-for="(value, index) in row"
						:key="index"
						class="px-2.5 py-2.5"
						:class="cellClass(index)"
						:data-float="table.columns[index].key === 'opening_float' ? 'true' : undefined"
					>
						<span
							v-for="(line, at) in linesOf(value)"
							:key="at"
							class="block"
							:class="lineClass(index, at)"
							>{{ line }}</span
						>
					</td>
				</tr>
				<tr v-if="showTotal" data-total class="border-t-2 border-gray-900 font-semibold">
					<td
						v-for="(value, index) in table.total"
						:key="index"
						class="px-2.5 py-2.5"
						:class="cellClass(index)"
					>
						<span
							v-for="(line, at) in linesOf(value)"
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
		props.table.columns[index].numeric ? "whitespace-nowrap" : "",
		worth ? "font-normal text-gray-500" : "",
	];
}

function cellClass(index) {
	const column = props.table.columns[index];
	return [
		column.numeric ? "text-end tabular-nums" : "",
		column.key === "opening_float" ? "bg-orange-50 font-semibold" : "",
		index === 0 ? "font-semibold text-gray-900" : "",
	];
}
</script>
