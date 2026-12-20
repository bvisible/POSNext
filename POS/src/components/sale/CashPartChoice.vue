<template>
	<!-- //// Neoffice — added file (no upstream equivalent). « To collect » of the cash block in the payment window: ONE choice made of
	     words (All, 1/2, 1/3, 1/4, Other amount), not a field and three divisions side by side (asked on 2026-12-20: « c'est plein de
	     chiffres »). A figure shows only when what is collected differs from the whole; « Other amount » opens the field. The dialog
	     owns the amount (v-model, text, "" = the whole of what is left); this component owns which choice is on. Amounts are in centimes. -->
	<div class="flex flex-wrap items-center gap-1.5" data-test="cash-part">
		<span class="text-xs font-medium text-gray-600 whitespace-nowrap">{{ __("To collect", null, "Cash") }}</span>
		<button type="button" data-test="cash-part-all" :class="chip(!isPart && !other)" @click="pickAll">
			{{ __("All", null, "Cash") }}
		</button>
		<template v-if="!restaurant">
			<button
				v-for="n in [2, 3, 4]"
				:key="n"
				type="button"
				data-test="cash-part-share"
				:class="chip(share === n && !other)"
				@click="pickShare(n)"
			>
				1/{{ n }}
			</button>
		</template>
		<button type="button" data-test="cash-part-other" :class="chip(other)" @click="pickOther">
			{{ __("Other amount", null, "Cash") }}
		</button>
		<input
			v-if="other"
			ref="field"
			:value="modelValue"
			inputmode="decimal"
			autocomplete="off"
			data-test="cash-part-input"
			class="w-24 h-8 px-2 text-sm text-end rounded-neo-sm border border-gray-300 bg-white"
			@input="$emit('update:modelValue', $event.target.value)"
		/>
		<span v-else-if="isPart" class="text-sm font-semibold text-gray-900" data-test="cash-part-figure">{{ format(due / 100) }}</span>
	</div>
</template>

<script setup>
import { computed, nextTick, ref } from "vue";

const props = defineProps({
	// What the cashier typed or picked, "" = the whole of what is left
	modelValue: { type: String, default: "" },
	// Centimes still owed, and centimes collected now
	remaining: { type: Number, default: 0 },
	due: { type: Number, default: 0 },
	// A restaurant till splits the bill its own way: no divisions here
	restaurant: { type: Boolean, default: false },
	format: { type: Function, required: true },
});
const emit = defineEmits(["update:modelValue"]);

const share = ref(null);
const other = ref(false);
const field = ref(null);
const isPart = computed(() => props.due < props.remaining);

function chip(on) {
	return [
		"h-8 px-2.5 text-xs font-semibold rounded-neo-sm border transition-colors",
		on
			? "border-gray-900 bg-gray-900 text-white"
			: "border-gray-200 bg-white text-gray-700 hover:border-blue-400 hover:bg-blue-50",
	];
}
function pickAll() {
	share.value = null;
	other.value = false;
	emit("update:modelValue", "");
}
// A share of what is left, rounded to 5 centimes
function pickShare(people) {
	share.value = people;
	other.value = false;
	emit("update:modelValue", ((Math.round(props.remaining / people / 5) * 5) / 100).toFixed(2));
}
function pickOther() {
	share.value = null;
	other.value = true;
	emit("update:modelValue", "");
	nextTick(() => field.value?.focus());
}

// The dialog starts over (a payment was added, another method was picked, a new sale)
defineExpose({ reset: pickAll });
</script>
