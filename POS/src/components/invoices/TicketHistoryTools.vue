<!--
  //// Neoffice — added file (no upstream equivalent). What narrows the till's tickets (28.12.2026): one field that searches all of them on the server, the period, the way they
  //// were paid. It stays in place above the list; `model` is the state of useTicketHistory.
-->
<template>
	<div class="flex flex-col gap-2.5">
		<div class="flex flex-wrap items-center gap-2">
			<label class="relative min-w-[14rem] flex-1">
				<LucideSearch class="pointer-events-none absolute start-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-500" aria-hidden="true" />
				<input
					:value="search"
					type="text"
					inputmode="search"
					enterkeyhint="search"
					autocomplete="off"
					data-test="history-search"
					:placeholder="__('Number, customer, article, amount, table…')"
					:aria-label="__('Search all the tickets')"
					class="h-12 w-full rounded-xl border border-gray-300 bg-white pe-12 ps-11 text-base text-gray-900 focus:border-gray-900 focus:outline-none focus:ring-1 focus:ring-gray-900"
					@input="model.type($event.target.value)"
					@keydown.enter.prevent="model.read()"
				/>
				<button
					v-if="search"
					type="button"
					data-test="history-clear"
					class="absolute end-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-gray-500 hover:text-gray-900"
					:aria-label="__('Clear the search')"
					@click="clear"
				>
					<LucideX class="h-5 w-5" aria-hidden="true" />
				</button>
			</label>
			<!-- The back end of the till reads the history of any till its manager runs: which one, when there are several (asked on 27.12.2026) -->
			<select
				v-if="tills.length > 1"
				:value="posProfile"
				data-test="history-till"
				class="h-12 max-w-[45%] rounded-xl border border-gray-300 bg-white text-base text-gray-900"
				:aria-label="__('Till')"
				@change="$emit('till', $event.target.value)"
			>
				<option v-for="till in tills" :key="till" :value="till">{{ till }}</option>
			</select>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<button
				v-for="choice in periods"
				:key="choice.value"
				type="button"
				:class="chip(period === choice.value)"
				:aria-pressed="period === choice.value"
				:data-test="`history-period-${choice.value || 'all'}`"
				@click="model.pickPeriod(choice.value)"
			>
				{{ choice.label }}
			</button>
			<label :class="chip(period === 'day')" class="relative inline-flex cursor-pointer items-center gap-1.5">
				<LucideCalendar class="h-4 w-4" aria-hidden="true" />
				{{ period === "day" && day ? formatTicketDate(day) : __("A date") }}
				<input
					type="date"
					data-test="history-day"
					class="absolute inset-0 h-full w-full cursor-pointer opacity-0"
					:value="day"
					:max="isoDay(new Date())"
					:aria-label="__('A date')"
					@click="openCalendar"
					@change="$event.target.value ? model.pickPeriod('day', $event.target.value) : model.pickPeriod('')"
				/>
			</label>
			<template v-if="modes.length > 1">
				<span class="mx-1 h-6 w-px bg-gray-300 max-sm:hidden" aria-hidden="true"></span>
				<template v-if="modes.length <= 4">
					<button
						v-for="name in modes"
						:key="name"
						type="button"
						:class="chip(mode === name)"
						:aria-pressed="mode === name"
						data-test="history-mode"
						@click="model.pickMode(mode === name ? '' : name)"
					>
						{{ name }}
					</button>
				</template>
				<select
					v-else
					:value="mode"
					data-test="history-mode"
					class="h-10 rounded-lg border border-gray-300 bg-white py-0 text-sm font-medium text-gray-900"
					:aria-label="__('Payment mode')"
					@change="model.pickMode($event.target.value)"
				>
					<option value="">{{ __("All payment modes") }}</option>
					<option v-for="name in modes" :key="name" :value="name">{{ name }}</option>
				</select>
			</template>
			<p class="ms-auto text-sm text-gray-600" role="status" data-test="history-count">{{ count }}</p>
		</div>
	</div>
</template>

<script setup>
import { computed, toRefs } from "vue";
import LucideCalendar from "~icons/lucide/calendar";
import LucideSearch from "~icons/lucide/search";
import LucideX from "~icons/lucide/x";
import { isoDay } from "@/composables/useTicketHistory";
import { formatTicketDate } from "@/utils/shiftTickets";

const props = defineProps({
	model: { type: Object, required: true },
	tills: { type: Array, default: () => [] },
	posProfile: { type: String, default: "" },
});
defineEmits(["till"]);
const { search, mode, period, day, modes, found, state } = toRefs(props.model);

const periods = [
	{ value: "", label: __("All") },
	{ value: "today", label: __("Today") },
	{ value: "week", label: __("7 days") },
];
const chip = (on) => [
	"min-h-[2.5rem] rounded-lg border px-3 text-sm font-medium",
	on ? "border-gray-900 bg-gray-900 text-white" : "border-gray-300 bg-white text-gray-900 hover:bg-gray-50",
];
const count = computed(() => {
	if (state.value === "reading") return __("Searching…");
	if (state.value === "failed") return "";
	return found.value === 1 ? __("1 ticket") : __("{0} tickets", [found.value]);
});
function clear() {
	props.model.search = "";
	props.model.read();
}
// The whole chip opens the calendar, not the small sign the browser draws at the end of the field
function openCalendar(event) {
	try {
		event.target.showPicker?.();
	} catch {
		// A browser that opens it by itself, or not from here
	}
}
</script>
