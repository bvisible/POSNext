<!-- //// Neoffice — added file (no upstream equivalent). « For how many? »: an option chosen for a line of several goes to the number of units said here, one -->
<!-- //// unless told otherwise (asked on 23.12.2026: two beers, one with grenadine). Shared by the options dialog and the phone's options sheet. -->
<template>
	<div data-option-units class="flex items-center justify-between gap-3 rounded-[10px] border border-[#DCD4C7] px-3 py-1.5 text-[#141414]">
		<span class="text-[14px] font-bold">{{ __("For how many?") }}</span>
		<div class="flex items-center">
			<button
				type="button"
				data-units-less
				:aria-label="__('One less')"
				:disabled="modelValue <= 1"
				class="w-11 h-11 text-[22px] touch-manipulation disabled:text-[#BFB5A4]"
				@click="$emit('update:modelValue', Math.max(1, modelValue - 1))"
			>
				−
			</button>
			<span data-units class="w-7 text-center text-[18px] font-bold tabular-nums" aria-live="polite">{{ modelValue }}</span>
			<button
				type="button"
				data-units-more
				:aria-label="__('One more')"
				:disabled="modelValue >= of"
				class="w-11 h-11 text-[22px] touch-manipulation disabled:text-[#BFB5A4]"
				@click="$emit('update:modelValue', Math.min(of, modelValue + 1))"
			>
				+
			</button>
			<span class="ps-1 text-[13px] tabular-nums text-[#6F665A]">{{ __("of {0}", [of], "Units of a line") }}</span>
		</div>
	</div>
</template>

<script setup>
defineProps({
	modelValue: { type: Number, required: true },
	// The units of the line
	of: { type: Number, required: true },
})
defineEmits(["update:modelValue"])
</script>
