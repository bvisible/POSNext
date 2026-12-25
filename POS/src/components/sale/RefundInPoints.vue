<!-- //// Neoffice — added file (no upstream equivalent). What of a refund goes back as points, said where the money is chosen and again in the summary: the
summary is out of sight on the screen of a till, and the cashier read « 8.30 » for an article of 10.00 without a word (seen on 2026-12-25). -->
<template>
	<p
		v-if="state === 'failed'"
		class="text-sm text-red-600 text-start"
		role="alert"
		data-test="refund-points-failed"
	>
		{{ __("The points to give back could not be read.") }}
		<button
			type="button"
			class="py-1 font-semibold underline underline-offset-2"
			@click="$emit('retry')"
		>
			{{ __("Try again") }}
		</button>
	</p>
	<div v-else class="flex justify-between items-center gap-3 text-sm" data-test="refund-points">
		<span class="text-gray-600 text-start">{{ __("Given back as points:") }} {{ said }}</span>
		<span class="font-medium text-gray-700 whitespace-nowrap">{{
			state ? "…" : `-${amount}`
		}}</span>
	</div>
</template>

<script setup>
defineProps({
	said: { type: String, default: "" },
	// Already with its currency
	amount: { type: String, default: "" },
	// "" | "asking" | "failed" (composables/usePointsGivenBack.js)
	state: { type: String, default: "" },
});
defineEmits(["retry"]);
</script>
