<!--
  //// Neoffice — added file (no upstream equivalent). « Total | Notes and coins »: how the cash of a closing is counted (asked on 2026-12-23).
  //// One switch for every drawer of the window, the same for the closing of one session and of every session. Where the till imposes a way
  //// (`imposed`, cash_count_way of its settings) there is nothing to choose, so nothing is shown.
-->
<template>
	<div
		v-if="!imposed"
		class="inline-flex flex-shrink-0 rounded-lg bg-gray-100 p-0.5 text-sm font-semibold"
		role="radiogroup"
		:aria-label="__('How the cash is counted')"
		data-count-way
	>
		<button
			v-for="choice in ways"
			:key="choice.way"
			type="button"
			role="radio"
			class="min-h-[2.5rem] rounded-md px-3.5 transition-colors disabled:cursor-not-allowed disabled:opacity-60"
			:class="
				way === choice.way
					? 'bg-white text-gray-900 shadow-sm'
					: 'text-gray-600 hover:text-gray-900'
			"
			:aria-checked="way === choice.way ? 'true' : 'false'"
			:disabled="disabled"
			:data-way="choice.way"
			@click="$emit('choose', choice.way)"
		>
			{{ choice.label }}
		</button>
	</div>
</template>

<script setup>
import { computed } from "vue";

defineProps({
	// "total" | "pieces"
	way: { type: String, required: true },
	imposed: { type: String, default: "" },
	disabled: { type: Boolean, default: false },
});
defineEmits(["choose"]);

const ways = computed(() => [
	{ way: "total", label: __("Total") },
	{ way: "pieces", label: __("Notes and coins", null, "Cash") },
]);
</script>
