<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The zone « To place again » over the agenda of a salon (23.12.2026): an appointment waits there while the cashier looks for its new place. Dragged there, -->
	<!-- //// or put aside from its sheet; dragged out to its new hour, or its card pressed, then a free hour. It keeps its hour until it is moved, and the customer is told nothing before (stores/setAside.js). -->
	<section
		class="flex min-h-[44px] flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border-[1.5px] border-dashed px-3 py-1.5"
		:class="[
			// over the band of the week nothing of the days may show through
			overTheWeek ? 'absolute inset-x-4 bottom-2 top-0 z-30 bg-white dark:bg-gray-900' : 'mx-4 mb-2',
			over ? 'border-blue-500 ring-2 ring-blue-500' : target ? 'border-blue-500' : 'border-gray-300 dark:border-gray-600',
			over && !overTheWeek ? 'bg-blue-50 dark:bg-blue-400/20' : '',
		]"
		data-aside-zone
		data-test="aside-zone"
		:aria-label="__('To place again')"
	>
		<b class="flex flex-none items-center gap-1.5 text-sm text-gray-900 dark:text-gray-100">
			{{ __("To place again") }}
			<span v-if="aside.cards.length" class="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-blue-600 px-1.5 text-xs font-bold text-white" data-test="aside-count">{{ aside.cards.length }}</span>
		</b>
		<div v-for="card in aside.cards" :key="card.booking" class="flex min-w-0 max-w-full items-stretch overflow-hidden rounded-lg border bg-white dark:bg-gray-800" :class="aside.armed === card.booking ? 'border-blue-500 ring-2 ring-blue-500' : 'border-gray-300 dark:border-gray-600'">
			<button
				type="button"
				class="flex min-h-[44px] min-w-0 select-none flex-col justify-center px-3 text-start leading-tight"
				:aria-pressed="aside.armed === card.booking ? 'true' : 'false'"
				:data-test="`aside-card-${card.booking}`"
				@pointerdown="emit('lift', $event, card)"
				@touchmove="emit('hold', $event)"
				@contextmenu="touching && $event.preventDefault()"
				@click="emit('press', card)"
			>
				<b dir="auto" class="max-w-[260px] truncate text-[13px] text-gray-900 dark:text-gray-100">{{ card.row.customer_name || __("Walk-in") }}</b>
				<span class="max-w-[260px] truncate text-xs text-gray-600 dark:text-gray-300">{{ whereOf(card) }}</span>
			</button>
			<button type="button" class="w-11 flex-none text-lg text-gray-500 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700" :title="__('Take it out: it keeps its hour')" :aria-label="__('Take {0} out of the zone: the hour does not change', [card.row.customer_name || __('Walk-in')])" :data-test="`aside-out-${card.booking}`" @click="aside.takeOut(card.booking)">×</button>
		</div>
		<span v-if="says" class="text-[13px] text-gray-600 dark:text-gray-300" role="status" data-test="aside-says">{{ says }}</span>
	</section>
</template>

<script setup>
/**
 * emits `lift` (event, card: the pointer is down on a card), `hold` (event: a finger moves on it) and `press` (card: pressed without being dragged). The agenda owns the gesture.
 */
import { computed } from "vue"
import { useSetAsideStore } from "@/stores/setAside"
import { titleOf } from "@/utils/appointments"

const props = defineProps({
	// an appointment is being dragged that could be put here, and it is over the zone
	target: { type: Boolean, default: false },
	over: { type: Boolean, default: false },
	touching: { type: Boolean, default: false },
	// nothing waits: the zone lies over the band of the week for the time of the gesture, and takes no row
	overTheWeek: { type: Boolean, default: false },
	// the hour is chosen, the site is asked whether the appointment is still there
	checking: { type: Boolean, default: false },
})
const emit = defineEmits(["lift", "hold", "press"])
const aside = useSetAsideStore()

const says = computed(() => {
	if (props.checking) return __("Checking...")
	if (aside.armed) return __("Choose the day, then press the new hour.")
	return aside.cards.length ? "" : __("Drag an appointment here, change the day, then drop it at its new hour. It keeps its hour until then.")
})

/** « Tue 23 Dec, 10:00 · Maya · Colour »: where it still stands, then what it is. */
function whereOf(card) {
	const when = new Date(`${card.day}T12:00:00`)
	const day = Number.isNaN(when.getTime()) ? card.day : when.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })
	const person = card.row.steps?.find((step) => step?.sales_person)?.sales_person_name
	return [`${day}, ${card.start}`, person, titleOf(card.row)].filter(Boolean).join(" · ")
}
</script>
