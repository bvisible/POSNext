<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The free hours of a day at the till, each with what it does to that day (23.12.2026): a tint, a dot and, under them, the words. An hour that -->
	<!-- //// loses a gap can be chosen: it is a warning. `slots`: as the site gives them; `modelValue`: the one chosen; `named`: whose hour it is, when nobody was chosen yet. -->
	<div data-test="free-hours">
		<div class="flex flex-wrap gap-2" role="group" :aria-label="__('Free slots')">
			<button
				v-for="slot in slots"
				:key="`${slot.starts_at}-${slot.sales_person}`"
				type="button"
				:data-test="`new-slot-${hourOf(slot.starts_at)}`"
				:data-fit="slot.fit || ''"
				:aria-pressed="slot === modelValue"
				:aria-label="
					[hourOf(slot.starts_at), slot.sales_person_name, saidOf(slot)]
						.filter(Boolean)
						.join('. ')
				"
				:title="saidOf(slot)"
				class="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] border px-3 text-[15px] tabular-nums"
				:class="slot === modelValue ? CHOSEN : TINTS[slot.fit || '']"
				@click="emit('update:modelValue', slot)"
			>
				<b class="font-semibold">{{ hourOf(slot.starts_at) }}</b>
				<FitDot v-if="slot.fit" :fit="slot.fit" />
				<span v-if="named && slot.sales_person_name" class="text-xs opacity-80">{{
					slot.sales_person_name
				}}</span>
			</button>
		</div>
		<p
			v-if="kinds.length"
			class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-gray-600 dark:text-gray-300"
			data-test="free-hours-legend"
		>
			<span v-for="fit in kinds" :key="fit" class="inline-flex items-center gap-1.5"
				><FitDot :fit="fit" :class="INKS[fit]" />{{ meaningOf(fit) }}</span
			>
		</p>
	</div>
</template>

<script setup>
import { computed, h } from "vue";
import { hourOf } from "@/utils/appointments";
import { FITS, TINTS, meaningOf, saidOf } from "@/utils/freeHours";

const props = defineProps({
	slots: { type: Array, required: true },
	modelValue: { type: Object, default: null },
	named: { type: Boolean, default: true },
});
const emit = defineEmits(["update:modelValue"]);

const CHOSEN =
	"border-gray-900 bg-gray-900 text-white dark:border-gray-100 dark:bg-gray-100 dark:text-gray-900";
const INKS = {
	tight: "text-green-700 dark:text-green-200",
	usable: "text-orange-700 dark:text-orange-200",
	lost: "text-red-700 dark:text-red-200",
};
// The kinds the day holds, the best first: a kind that is not there is not explained
const kinds = computed(() => FITS.filter((fit) => props.slots.some((slot) => slot.fit === fit)));

/** Full, half, empty. */
const FitDot = ({ fit }) =>
	h("svg", { viewBox: "0 0 12 12", class: "h-2.5 w-2.5 flex-none", "aria-hidden": "true" }, [
		fit === "tight"
			? h("circle", { cx: 6, cy: 6, r: 5, fill: "currentColor" })
			: h("circle", {
					cx: 6,
					cy: 6,
					r: 4.25,
					fill: "none",
					stroke: "currentColor",
					"stroke-width": 1.5,
			  }),
		fit === "usable"
			? h("path", { d: "M6 1.75a4.25 4.25 0 0 0 0 8.5z", fill: "currentColor" })
			: null,
	]);
FitDot.props = ["fit"];
</script>
