<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The strip of the till that tells the cashier something waits at a station whose screen opens over the till (NeoResto lot 1, -->
	<!-- //// Daniel, 17.12.2026: the pads of the sommeliers send drinks to the bar, and the till has to show it « de manière très claire »). It stands between the header and the work, like the -->
	<!-- //// notices of a guest's order (FloorNotices), only while a ticket waits, one button per station: « Bar · 3 to do », in the signal colour, blinking (still when the device asks for -->
	<!-- //// less motion). A press opens the panel of the station. It is drawn on every screen of the till but the floor plan, whose own chips blink for the same stations; the panel is -->
	<!-- //// hosted here too, so that it opens from the strip, from a chip and from wherever the till is. -->
	<section v-if="shown.length" data-test="station-alerts" role="status" aria-live="polite" class="flex flex-none flex-wrap gap-2 px-3 pt-2">
		<button
			v-for="station in shown"
			:key="station.name"
			type="button"
			data-test="station-alert"
			:data-station="station.name"
			class="inline-flex h-11 min-w-[44px] touch-manipulation items-center gap-2 rounded-[10px] bg-[#F55D1A] px-4 text-sm font-bold text-[#141414] shadow-sm motion-safe:animate-pulse active:bg-[#d94e12]"
			@click="watch.openPanel(station.name)"
		>
			<LucideBell class="h-5 w-5" aria-hidden="true" />
			<span>{{ __("{0}: {1} to do", [station.station_name, watch.waiting[station.name]]) }}</span>
		</button>
	</section>
	<StationPanel v-if="watch.panel" :station="watch.panel" :restaurant="restaurantStore.tillRestaurant || ''" @close="watch.closePanel" />
</template>

<script setup>
import { computed, onBeforeUnmount, watch as watchEffect } from "vue"
import LucideBell from "~icons/lucide/bell"
import StationPanel from "@/components/restaurant/StationPanel.vue"
import { useRestaurantStore } from "@/stores/restaurant"
import { useStationWatchStore } from "@/stores/stationWatch"
import { blinksWhenSomethingWaits } from "@/utils/stationScreen"

/**
 * onTheFloor: the floor plan is on screen (no table open): its chips blink, so the strip stays away
 */
const props = defineProps({ onTheFloor: { type: Boolean, default: false } })

const restaurantStore = useRestaurantStore()
const watch = useStationWatchStore()

// The stations that ask for the cashier's eye: their screen opens on the till and their field says they blink
const watched = computed(() => (restaurantStore.isEnabled ? (restaurantStore.floorStations || []).filter(blinksWhenSomethingWaits) : []))
watchEffect(
	() => watched.value.map((station) => station.name),
	(names) => watch.watch(names),
	{ immediate: true },
)
onBeforeUnmount(() => watch.stop())

const shown = computed(() => (props.onTheFloor ? [] : watched.value.filter((station) => (watch.waiting[station.name] || 0) > 0)))
</script>
