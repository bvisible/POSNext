<!--
  //// Neoffice — added file (no upstream equivalent). Once the till is closed: what left its drawers and what stays in them, one amount per
  //// currency, never added (23.12.2026). The same card for the closing of one session and of every session.
-->
<template>
	<div
		data-withdrawn
		class="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 md:p-4"
	>
		<div class="min-w-0 text-start">
			<p class="text-sm font-medium text-amber-900">{{ __("Cash Withdrawn") }}</p>
			<p class="mt-1 text-xs tabular-nums text-amber-700">
				{{ __("Remaining balance for next shift: {0}", [left]) }}
			</p>
		</div>
		<div
			class="flex-shrink-0 text-end text-lg font-bold tabular-nums text-amber-900 md:text-xl"
		>
			<p v-for="row in withdrawn" :key="row.symbol" data-withdrawn-amount>
				{{ sayMoney(row.withdrawn, row.symbol, formatCurrency) }}
			</p>
		</div>
	</div>
</template>

<script setup>
import { computed } from "vue";
import { useFormatters } from "../composables/useFormatters";
import { sayMoney } from "../utils/cashDrawers";

const props = defineProps({
	// One per drawer: { symbol, withdrawn, left }, the company's money first
	drawers: { type: Array, required: true },
});

const { formatCurrency } = useFormatters();

const withdrawn = computed(() => props.drawers.filter((row) => row.withdrawn > 0));
const left = computed(() =>
	props.drawers.map((row) => sayMoney(row.left, row.symbol, formatCurrency)).join(" · ")
);
</script>
