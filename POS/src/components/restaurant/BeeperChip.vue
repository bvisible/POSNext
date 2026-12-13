<!-- //// Neoffice — added file (no upstream equivalent). The beeper handed to the guest, as the kitchen's, the pass's and the takeaway screen's cards show it (NeoResto, beepers layer 1): a bell and the number, beside the table's name. The kitchen calls that number when the order leaves, so it reads as bold as the card's own reference. Nothing is drawn for an order without a beeper. -->
<template>
	<span
		v-if="number"
		data-test="ticket-beeper"
		class="inline-flex items-baseline gap-1 whitespace-nowrap font-semibold text-gray-800 dark:[&&]:!text-gray-100"
		:title="label"
		:aria-label="label"
	>
		<svg
			class="h-[0.95em] w-[0.95em] flex-none self-center"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			stroke-linecap="round"
			stroke-linejoin="round"
			viewBox="0 0 24 24"
			aria-hidden="true"
		>
			<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
			<path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
		</svg>
		<span class="tabular-nums" data-test="ticket-beeper-number">{{ number }}</span>
	</span>
</template>

<script setup>
import { computed } from "vue";
import { normalizeBeeper } from "@/utils/beeperNumbers";

const props = defineProps({
	/** The order's `beeper`, as the server tells it: a number, or nothing. */
	beeper: { type: [Number, String], default: null },
});

const number = computed(() => normalizeBeeper(props.beeper));
const label = computed(() => __("Beeper {0}", [number.value]));
</script>
