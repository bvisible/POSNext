<template>
	<!-- //// Neoffice — added file (no upstream equivalent). What a printer lacks, in a word in the header, and what to do at a tap (asked on 27.12.2026: « est-ce que ça peut remonter un message pour dire il n'y a -->
	<!-- //// plus de papier, et que les gens mettent le papier ? »). It goes by itself with the new roll. Red when nothing comes out and the drawer stays shut, amber otherwise (utils/printerTrouble.js). -->
	<TapBubble v-if="troubles.length" name="printer" at-the-end data-test="printer-pill" :class="stopped ? PILL_STOPPED : PILL">
		<LucidePrinter class="h-4 w-4 flex-shrink-0" aria-hidden="true" />
		<!-- //// Without room the name of the station is cut first, down to three letters, then the word: a long sign pushed the menu of the person out of the screen (27.12.2026) -->
		<span :class="[WORD, 'flex', leftOut(signs)]">
			<template v-if="place">
				<span data-test="printer-place" class="max-w-[6rem] truncate" :class="place.length > 4 ? 'min-w-[2.25rem] shrink-[9999]' : 'shrink-0'">{{ place }}</span>
				<span class="mx-1">{{ " · " }}</span>
			</template>
			<span class="truncate">{{ inAWord(troubles[0]) }}</span>
		</span>
		<template v-if="troubles.length > 1">
			{{ " " }}<span :class="stopped ? COUNT_STOPPED : COUNT">{{ troubles.length }}</span>
		</template>
		<template #words="{ close }">
			<ul class="max-h-[50vh] divide-y divide-gray-200 overflow-y-auto">
				<li v-for="{ printer, title, todo, mayBeGone } in said" :key="printer" data-test="printer-trouble" class="py-3 first:pt-0 last:pb-0">
					<p class="text-[15px] font-semibold text-gray-900">{{ title }}</p>
					<p class="mt-1 text-[13px] leading-5 text-gray-600">{{ todo }}</p>
					<!-- //// A drawer may be taken away for good, and many tills have none: the sign does not stay for ever (asked on 27.12.2026) -->
					<button
						v-if="mayBeGone"
						type="button"
						data-test="no-more-drawer"
						class="mt-3 min-h-[44px] w-full rounded-lg border border-gray-300 px-3 text-[13px] font-semibold text-gray-900 hover:bg-gray-50"
						@click="(close(), $emit('no-more-drawer', printer))"
					>
						{{ __("I no longer have a drawer") }}
					</button>
				</li>
			</ul>
		</template>
	</TapBubble>
</template>

<script setup>
import { computed } from "vue"
import TapBubble from "@/components/common/TapBubble.vue"
import { explained, inAWord, nothingPrints } from "@/utils/printerTrouble"
import LucidePrinter from "~icons/lucide/printer"
import { COUNT, COUNT_STOPPED, leftOut, PILL, PILL_STOPPED, WORD } from "./headerPill"

const props = defineProps({
	/** what the printers of the till lack, the most pressing first (stores/cloudPrnt.js) */
	troubles: { type: Array, default: () => [] },
	/** how many signs stand in the header, this one included: beside others, it leaves its word out (headerPill.js) */
	signs: { type: Number, default: 1 },
})

defineEmits([
	/** the drawer of this printer was taken away for good */
	"no-more-drawer",
])

/** the stations of the printer that comes first: « Kitchen, Pizza ». None for the till's own */
const place = computed(() => props.troubles[0]?.place)
const stopped = computed(() => nothingPrints(props.troubles[0]?.trouble))
const said = computed(() => props.troubles.map((entry) => ({ printer: entry.printer, mayBeGone: entry.mayBeGone, ...explained(entry) })))
</script>
