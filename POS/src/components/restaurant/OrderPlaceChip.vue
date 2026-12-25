<template>
	<!-- //// Neoffice — added file (no upstream equivalent). Where the order in front of the waiter comes from, when it is not from the server: validated here and not sent yet, or read before the -->
	<!-- //// network was cut (24.12.2026). A very short sign in the head of the table, tablet and phone; the explanation comes at a tap. -->
	<TapBubble
		v-if="sign"
		name="order-place"
		data-test="order-place"
		class="inline-flex min-h-[44px] touch-manipulation items-center rounded-full px-3 text-[13px] font-semibold ring-1 ring-inset sm:min-h-[34px]"
		:class="sign.refused ? 'bg-red-100 text-red-800 ring-red-300' : 'bg-amber-100 text-amber-900 ring-amber-300'"
	>
		<span class="whitespace-nowrap">{{ sign.word }}</span>
		<template #words>
			<p class="text-[14px] leading-5 text-gray-700">{{ sign.words }}</p>
		</template>
	</TapBubble>
</template>

<script setup>
import { computed } from "vue"
import TapBubble from "@/components/common/TapBubble.vue"
import { useOrdersToSend } from "@/composables/useOrdersToSend"
import { usePOSCartStore } from "@/stores/posCart"
import { isForTheCook } from "@/utils/atTheKitchen"
import { formatTime } from "@/utils/currency"
import { isTooOld } from "@/utils/offline/ordersToSend"

const cart = usePOSCartStore()
const { list } = useOrdersToSend()

/** Sent, and its answer lost: the kitchen may have it (25.12.2026). */
const isUnanswered = (order) => order.tried && !order.refused && !order.why && !isTooOld(order) && isForTheCook(order)

function wordsOf(order) {
	const at = formatTime(order.at)
	if (order.refused) return __("The server refused this order: {0} Change it and validate it again.", [order.refused])
	if (order.why) return __("Validated at {0} and still on this device: {1}", [at, order.why])
	if (isTooOld(order)) return __("Validated at {0} and still on this device. Validate it again if it is still to be done.", [at])
	if (isUnanswered(order)) return __("Validated at {0}, nobody answered: ask the kitchen whether it has it. The order leaves again by itself once the network is back.", [at])
	if (!isForTheCook(order)) return __("Validated at {0}, on this device only. It leaves by itself once the network is back.", [at])
	return __("Validated at {0}, on this device only: the kitchen has received nothing. It leaves by itself once the network is back.", [at])
}

const sign = computed(() => {
	if (cart.keptOrder) {
		// The list says what became of it since it was given back
		const order = list.value.find((one) => one.key === cart.keptOrder.key) || cart.keptOrder
		return { word: isUnanswered(order) ? __("No answer") : __("Not sent"), words: wordsOf(order), refused: Boolean(order.refused) }
	}
	const read = cart.readFromTheDevice
	if (!read) return null
	if (!read.at) {
		return {
			word: __("Order not on this device"),
			words: __("The network is cut and this device never read the order of this table. What you add joins it once the network is back."),
		}
	}
	return {
		word: __("Read at {0}", [formatTime(read.at)]),
		words: __("The network is cut: this is the order as this device last read it. What was added elsewhere since is not shown here, and is not lost when you validate."),
	}
})
</script>
