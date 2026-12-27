<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The dishes of the cards that no station prepares, on « Stations and flows » (27.12.2026): a salad stood in a family no station had, it left
	     with no ticket and the kitchen never saw it. One line says which; opened, each dish is given its station on the spot (a dish that needs none is left as it is). -->
	<details data-stationless class="rounded-[10px] border border-amber-400 bg-amber-50 text-[14px] text-amber-800">
		<summary class="flex min-h-target cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 touch-manipulation" :title="dishes.map((dish) => dish.label).join(', ')">
			<IconWarning class="h-4 w-4 shrink-0" aria-hidden="true" />
			<span class="min-w-[220px] flex-1">{{ __("On the card, no station prepares: {0}", [named]) }}</span>
			<span class="shrink-0 font-bold underline underline-offset-2">{{ __("Give them a station") }}</span>
		</summary>
		<ul class="m-0 list-none space-y-1 px-4 pb-3">
			<li v-for="dish in dishes" :key="dish.item" data-stationless-dish class="flex flex-wrap items-center gap-x-3 gap-y-1">
				<span class="min-w-[160px] max-w-[320px] flex-1 truncate font-medium">{{ dish.label }}</span>
				<select :aria-label="__('The station of {0}', [dish.label])" :disabled="busy" :class="FIELD" class="text-[#141414] dark:text-ds-paper" @change="give(dish, $event)">
					<option value="">{{ __("Served as it is, no ticket") }}</option>
					<option v-for="station in preparing" :key="station.name" :value="station.name">{{ station.label }}</option>
				</select>
			</li>
		</ul>
	</details>
</template>

<script setup>
import { computed } from "vue";
import { FIELD } from "@/utils/drawerLook";
import IconWarning from "~icons/lucide/triangle-alert";

const props = defineProps({
	// [{ item, label }], as the site reads them (service_flow.without_station)
	dishes: { type: Array, required: true },
	stations: { type: Array, required: true },
	busy: Boolean,
});
const emit = defineEmits(["give"]);

// The dishes the line has the room for; the others are counted, and all are said on hover
const SHOWN = 5;
const named = computed(() => {
	const more = props.dishes.length - SHOWN;
	return [...props.dishes.slice(0, SHOWN).map((dish) => dish.label), ...(more > 0 ? [__("+{0} more", [more])] : [])].join(", ");
});
// A pass prepares nothing, nor does a station out of service
const preparing = computed(() => props.stations.filter((station) => station.active && station.type !== "Pass"));

function give(dish, event) {
	const station = event.target.value;
	// The site answers with the dishes left; refused, the dish is still without one
	event.target.value = "";
	if (station) emit("give", { item: dish.item, station });
}
</script>
