<!--
  //// Neoffice — added file (no upstream equivalent). The figures at the top of the closing drawer's card (20.12.2026): the net variance
  //// large, in the colour of the count (grey until everything is counted, green with a tick when it balances, red short or over),
  //// with what was expected and what was counted under it. One component for the closing of one session and of every session.
-->
<template>
	<div class="mt-4 flex flex-col gap-4" data-closing-figures>
		<div>
			<p class="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
				{{ __("Net Variance") }}
			</p>
			<p data-variance class="text-3xl font-bold tabular-nums" :class="varianceClass">
				{{ sign }}{{ formatCurrency(Math.abs(difference)) }}
			</p>
			<!-- A drawer in another currency (22.12.2026): its own variance under the first one, never added to it -->
			<p
				v-for="other in others"
				:key="other.currency"
				data-variance-other
				class="text-xl font-bold tabular-nums"
				:class="toneClass(other.difference)"
			>
				{{ signOf(other.difference)
				}}{{ sayMoney(Math.abs(other.difference), other.symbol, formatCurrency) }}
			</p>
			<p v-if="sub" class="mt-0.5 text-xs text-gray-500">{{ sub }}</p>
		</div>
		<dl class="flex flex-col gap-2 text-sm">
			<div class="flex justify-between gap-3">
				<dt class="text-gray-600">{{ __("Total Expected") }}</dt>
				<dd class="text-end font-semibold tabular-nums text-gray-900" data-expected>
					{{ formatCurrency(expected) }}
					<span v-for="other in others" :key="other.currency" class="block">{{
						sayMoney(other.expected, other.symbol, formatCurrency)
					}}</span>
				</dd>
			</div>
			<div class="flex justify-between gap-3">
				<dt class="text-gray-600">{{ __("Total Actual") }}</dt>
				<dd class="text-end font-semibold tabular-nums text-gray-900" data-actual>
					{{ formatCurrency(actual) }}
					<span v-for="other in others" :key="other.currency" class="block">{{
						sayMoney(other.actual, other.symbol, formatCurrency)
					}}</span>
				</dd>
			</div>
		</dl>
	</div>
</template>

<script setup>
import { computed } from "vue";
import { useFormatters } from "../composables/useFormatters";
import { sayMoney } from "../utils/cashDrawers";
import { varianceTone } from "../utils/closingTone";

const props = defineProps({
	expected: { type: Number, default: 0 },
	actual: { type: Number, default: 0 },
	difference: { type: Number, default: 0 },
	// Everything is counted: until then the variance is only what is still to count
	ready: { type: Boolean, default: false },
	sub: { type: String, default: "" },
	// The same three figures for each drawer in another currency: [{ currency, symbol, expected, actual, difference }]
	others: { type: Array, default: () => [] },
});

const { formatCurrency } = useFormatters();
const sign = computed(() => signOf(props.difference));
const varianceClass = computed(() => toneClass(props.difference));

function signOf(difference) {
	// Grey or not, short reads with a minus, like the card beside it, the sentence under the closing button and the rows: one sign everywhere
	if (!props.ready) return varianceTone(difference) === "short" ? "-" : "";
	return { balanced: "✓ ", over: "+", short: "-" }[varianceTone(difference)];
}
function toneClass(difference) {
	if (!props.ready) return "text-gray-400";
	return { balanced: "text-green-600", over: "text-red-600", short: "text-red-600" }[
		varianceTone(difference)
	];
}
</script>
