<!-- //// Neoffice — added file (no upstream equivalent). What the row of a dish says on the editor of a card, between its name and its price (asked on 25.12.2026): the options it offers, with what each
     //// adds to the price, and the station that prepares it. The columns are drawn by cardRows.css; their heads are said once by the card editor. -->
<template>
	<div class="card-row-facts">
		<div v-if="restaurantStore.modifierGroups?.length" class="card-row-options" data-row-options>
			<span v-for="group in groups.slice(0, SHOWN)" :key="group.name" :title="group.said" data-row-option-group
				class="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-md border border-gray-200 bg-white px-2 py-1 text-xs text-gray-600">
				<IconPencil v-if="group.addedAfterwards" class="h-3 w-3 flex-shrink-0 text-gray-500" aria-hidden="true" data-added-afterwards />
				<span class="flex-shrink-0 font-semibold text-gray-800">{{ group.name }}</span>
				{{ " " }}<span class="truncate">{{ group.choices }}</span>
			</span>
			<span v-if="groups.length > SHOWN" :title="groups.slice(SHOWN).map((group) => group.said).join('\n\n')" data-row-more-options
				class="rounded-md border border-gray-200 bg-white px-2 py-1 text-xs font-semibold text-gray-600">+{{ groups.length - SHOWN }}</span>
		</div>
		<div v-if="hasStations" class="card-row-stations" data-row-stations>
			<span v-for="place in stations" :key="place.station.station" :title="place.said" data-row-station-name
				class="inline-flex max-w-full items-center gap-1.5 rounded-full border border-gray-300 bg-white px-2.5 py-0.5 text-sm text-gray-700">
				<span class="h-2.5 w-2.5 flex-shrink-0 rounded-full" :style="{ backgroundColor: place.station.color || '#F55D1A' }" data-station-dot></span>
				<span class="truncate">{{ place.station.station_name }}</span>
			</span>
			<span v-if="!stations.length" :title="__('No station prepares {0}: it is served as it is, with no ticket.', [name])" data-row-no-station
				class="inline-flex max-w-full items-center gap-1.5 rounded-full border border-amber-400 bg-amber-50 px-2.5 py-0.5 text-sm font-medium text-amber-800">
				<IconWarning class="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
				<span class="truncate">{{ __("No station") }}</span>
			</span>
		</div>
	</div>
</template>

<script setup>
import { computed } from "vue"
import { useRestaurantStore } from "@/stores/restaurant"
import { asksWhenOrdering } from "@/utils/optionGroups"
import IconPencil from "~icons/lucide/pencil"
import IconWarning from "~icons/lucide/triangle-alert"

const props = defineProps({
	item: { type: String, required: true },
	itemGroup: { type: String, default: "" },
	name: { type: String, default: "" },
	formatPrice: { type: Function, required: true },
})

// The groups of options a row has the room for; the others are counted
const SHOWN = 2

const restaurantStore = useRestaurantStore()

/** A choice with what it adds to the price of the dish, or takes off it. */
function choice(option) {
	const more = Number(option.price_adjustment) || 0
	return more ? `${option.option_name} ${more > 0 ? "+" : "−"}${props.formatPrice(Math.abs(more))}` : option.option_name
}

const groups = computed(() =>
	(restaurantStore.getModifiersForItem?.(props.item, props.itemGroup) || []).map((group) => {
		const choices = (group.options || []).map(choice).join(" · ")
		const addedAfterwards = !asksWhenOrdering(group)
		const when = addedAfterwards ? __("Added afterwards") : Number(group.required) ? __("Required") : ""
		return { name: group.group_name, choices, addedAfterwards, said: [__("{0}: {1}", [group.group_name, choices]), when].filter(Boolean).join("\n") }
	}),
)

const hasStations = computed(() => Object.keys(restaurantStore.stationInfos || {}).length > 0)

// The stations that prepare the dish, each with the flows that send it there: one flow says nothing more than its station
const stations = computed(() => {
	const places = restaurantStore.placesOfADish?.(props.item, props.itemGroup) || []
	const found = new Map()
	for (const { flow, station } of places) {
		if (!station) continue
		if (!found.has(station.station)) found.set(station.station, { station, flows: [] })
		found.get(station.station).flows.push(flow)
	}
	return [...found.values()].map(({ station, flows }) => ({
		station,
		said: places.length > 1 ? __("{0}: {1}", [station.station_name, flows.join(", ")]) : station.station_name,
	}))
})
</script>
