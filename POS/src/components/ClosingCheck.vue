<!--
  //// Neoffice — added file (no upstream equivalent). The step before a closing is made (asked on 26.12.2026: « display the amount being
  //// closed and the amount taken out, so that we are sure we filled everything right, then validate »): what is closed, mode by mode, and
  //// the cash drawer with what is taken out and what stays in it. Nothing is closed here: the drawer's foot confirms, or goes back to the
  //// count. A drawer that holds more than it opened with and that nothing is taken out of says so, for the one who forgot. A till that
  //// counts blind is shown neither what was expected nor a difference.
-->
<template>
	<div data-closing-check class="flex flex-col gap-3 md:gap-4">
		<p class="text-sm text-gray-600">{{ __("Nothing is closed yet. Check the amounts, then confirm.") }}</p>
		<p v-if="sessions.length > 1" data-check-sessions class="text-sm font-medium text-gray-900">
			{{ __("{0} sessions: {1}", [sessions.length, sessions.join(", ")]) }}
		</p>
		<div class="grid gap-3 md:gap-4 lg:grid-cols-[3fr_2fr]">
			<section class="self-start overflow-hidden rounded-lg border border-gray-200">
				<h4 class="border-b border-gray-200 bg-gray-50 px-4 py-2.5 text-sm font-semibold text-gray-900">
					{{ __("What you are closing") }}
				</h4>
				<table class="w-full text-sm tabular-nums">
					<thead>
						<tr class="text-[11px] uppercase tracking-wider text-gray-500">
							<th class="px-4 py-2 text-start font-semibold">{{ __("Method") }}</th>
							<th v-if="!blind" class="px-4 py-2 text-end font-semibold">{{ __("Expected") }}</th>
							<th class="px-4 py-2 text-end font-semibold">{{ __("Counted") }}</th>
							<th v-if="!blind" class="px-4 py-2 text-end font-semibold">{{ __("Difference") }}</th>
						</tr>
					</thead>
					<tbody>
						<tr v-for="row in rows" :key="row.key" data-check-row class="border-t border-gray-100">
							<td class="px-4 py-2.5 text-gray-900">{{ row.label }}</td>
							<td v-if="!blind" class="px-4 py-2.5 text-end">{{ said(row, row.expected) }}</td>
							<td class="px-4 py-2.5 text-end font-semibold text-gray-900">{{ said(row, row.counted) }}</td>
							<td
								v-if="!blind"
								class="px-4 py-2.5 text-end"
								:class="row.gap ? 'font-semibold text-red-600' : 'text-green-700'"
							>
								{{ said(row, row.gap) }}
							</td>
						</tr>
					</tbody>
				</table>
				<p v-if="sales" class="border-t border-gray-200 px-4 py-2.5 text-sm text-gray-600">
					{{ __("Sales") }} : <span class="font-semibold text-gray-900">{{ formatCurrency(sales.total) }}</span>
					· {{ Number(sales.invoices) === 1 ? __("{0} invoice", [1]) : __("{0} invoices", [sales.invoices]) }}
				</p>
			</section>

			<section v-if="drawers.length" class="self-start overflow-hidden rounded-lg border border-gray-200">
				<h4 class="border-b border-gray-200 bg-gray-50 px-4 py-2.5 text-sm font-semibold text-gray-900">
					{{ __("The cash drawer") }}
				</h4>
				<div v-for="drawer in drawers" :key="drawer.mode" class="tabular-nums">
					<p v-if="drawers.length > 1" class="px-4 pt-2.5 text-xs font-semibold text-gray-500">{{ drawer.mode }}</p>
					<p class="flex justify-between gap-3 px-4 py-2.5 text-sm">
						<span>{{ __("Counted in the drawer") }}</span><span>{{ said(drawer, drawer.counted) }}</span>
					</p>
					<p v-if="offersWithdrawal" class="flex justify-between gap-3 border-t border-gray-100 px-4 py-2.5 text-sm">
						<span>− {{ __("Taken out of the drawer") }}</span><span>{{ said(drawer, drawer.amount) }}</span>
					</p>
					<p data-check-left class="flex justify-between gap-3 border-t-2 border-gray-900 bg-gray-50 px-4 py-3 text-lg font-semibold text-gray-900">
						<span>= {{ __("Left in the drawer") }}</span><span>{{ said(drawer, drawer.left) }}</span>
					</p>
				</div>
				<p
					v-for="drawer in forgotten"
					:key="drawer.mode"
					data-nothing-taken-out
					role="status"
					class="m-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-900"
				>
					{{ __("No cash is taken out: the next opening starts with {0}.", [said(drawer, drawer.left)]) }}
				</p>
			</section>
		</div>
	</div>
</template>

<script setup>
import { computed } from "vue";
import { useFormatters } from "../composables/useFormatters";

const props = defineProps({
	// {key, label, symbol, expected, counted, gap}: one per payment method counted
	rows: { type: Array, default: () => [] },
	// {mode, symbol, counted, amount (taken out), left, opened}: one per cash drawer
	drawers: { type: Array, default: () => [] },
	offersWithdrawal: { type: Boolean, default: false },
	blind: { type: Boolean, default: false },
	sales: { type: Object, default: null },
	sessions: { type: Array, default: () => [] },
});

const { formatCurrency } = useFormatters();
// A drawer kept in another currency says its own symbol; the company's money as everywhere else in the till
const said = (line, amount) =>
	line.symbol ? `${line.symbol} ${Number(amount || 0).toFixed(2)}` : formatCurrency(Number(amount || 0));

// Only the company's money is taken out for the bank: a drawer in another currency keeps its change
const forgotten = computed(() =>
	props.offersWithdrawal
		? props.drawers.filter(
				(drawer) =>
					!drawer.symbol && !drawer.amount && Number(drawer.counted || 0) - Number(drawer.opened || 0) > 0.004
			)
		: []
);
</script>
