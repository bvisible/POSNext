<template>
	<!-- //// Neoffice — added file (no upstream equivalent). What guests paid twice, from their phone and to the waiter who could not know (utils/offline/moneyToGiveBack.js, 25.12.2026). It stays in the -->
	<!-- //// header until somebody says it is settled: the message that told it is gone in a few seconds, and the money is in the drawer. -->
	<TapBubble v-if="toGiveBack.length" name="to-give-back" at-the-end data-test="to-give-back-pill" :class="PILL">
		<LucideHandCoins class="h-4 w-4 flex-shrink-0" aria-hidden="true" />
		<span :class="[WORD, leftOut(signs)]">{{ __("To give back", null, "Cash") }}</span>
		{{ " " }}<span :class="COUNT">{{ formatCurrency(total) }}</span>
		<template #words>
			<p class="text-[15px] font-semibold text-gray-900">{{ __("To give back to the guests") }}</p>
			<p v-if="paidFromAPhone()" class="mt-1 text-[13px] leading-5 text-gray-600">{{ whyToGiveBack() }}</p>
			<ul class="mt-2 max-h-[50vh] divide-y divide-gray-200 overflow-y-auto">
				<li v-for="{ sale, place, amount, at, why } in toGiveBack" :key="sale" data-test="paid-twice" class="flex flex-wrap items-baseline gap-x-2 gap-y-2 py-3">
					<span class="min-w-0 truncate text-[16px] font-bold text-gray-900">{{ place }}</span>
					{{ " " }}<span class="text-[13px] tabular-nums text-gray-600">{{ since(at) }}</span>
					{{ " " }}<span class="ms-auto text-[16px] font-bold tabular-nums text-gray-900">{{ formatCurrency(amount) }}</span>
					<p v-if="why" class="w-full text-[13px] leading-5 text-gray-600" data-test="why-to-give-back">{{ why }}</p>
					{{ " " }}<button
						type="button"
						data-test="it-is-settled"
						class="min-h-[44px] w-full rounded-lg border border-gray-300 px-3 text-[13px] font-semibold text-gray-900 hover:bg-gray-50"
						@click="itIsSettled(sale)"
					>
						{{ __("It is settled") }}
					</button>
				</li>
			</ul>
		</template>
	</TapBubble>
</template>

<script setup>
import { computed } from "vue"
import TapBubble from "@/components/common/TapBubble.vue"
import { useFormatters } from "@/composables/useFormatters"
import { formatDateTime, formatTime } from "@/utils/currency"
import { itIsSettled, paidFromAPhone, toGiveBack, whyToGiveBack } from "@/utils/offline/moneyToGiveBack"
import LucideHandCoins from "~icons/lucide/hand-coins"
import { COUNT, leftOut, PILL, WORD } from "./headerPill"

defineProps({
	/** how many signs stand in the header, this one included: beside others, it leaves its word out (headerPill.js) */
	signs: { type: Number, default: 1 },
})

const { formatCurrency } = useFormatters()
const total = computed(() => toGiveBack.value.reduce((sum, { amount }) => sum + amount, 0))
const since = (at) => (new Date(at).toDateString() === new Date().toDateString() ? formatTime(at) : formatDateTime(at))
</script>
