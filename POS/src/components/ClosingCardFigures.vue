<!--
  //// Neoffice — added file (no upstream equivalent). The figures at the top of the closing drawer's card (20.12.2026): the net variance
  //// large, in the colour of the count (grey until everything is counted, green with a tick when it balances, red short, blue over),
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
			<p v-if="sub" class="mt-0.5 text-xs text-gray-500">{{ sub }}</p>
		</div>
		<dl class="flex flex-col gap-2 text-sm">
			<div class="flex justify-between gap-3">
				<dt class="text-gray-600">{{ __("Total Expected") }}</dt>
				<dd class="font-semibold tabular-nums text-gray-900">{{ formatCurrency(expected) }}</dd>
			</div>
			<div class="flex justify-between gap-3">
				<dt class="text-gray-600">{{ __("Total Actual") }}</dt>
				<dd class="font-semibold tabular-nums text-gray-900">{{ formatCurrency(actual) }}</dd>
			</div>
		</dl>
	</div>
</template>

<script setup>
import { computed } from "vue";
import { useFormatters } from "../composables/useFormatters";
import { varianceTone } from "../utils/closingTone";

const props = defineProps({
	expected: { type: Number, default: 0 },
	actual: { type: Number, default: 0 },
	difference: { type: Number, default: 0 },
	// Everything is counted: until then the variance is only what is still to count
	ready: { type: Boolean, default: false },
	sub: { type: String, default: "" },
});

const { formatCurrency } = useFormatters();
const tone = computed(() => varianceTone(props.difference));
const sign = computed(() => {
	if (!props.ready) return "";
	if (tone.value === "balanced") return "✓ ";
	// Short reads with a minus, like the sentence under the closing button and the rows: one sign everywhere
	return tone.value === "over" ? "+" : "-";
});
const varianceClass = computed(() => {
	if (!props.ready) return "text-gray-400";
	return { balanced: "text-green-600", over: "text-blue-600", short: "text-red-600" }[tone.value];
});
</script>
