<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The orders validated without the network (asked on 24.12.2026, after ten minutes without the Internet in a restaurant): in the cut the waiter -->
	<!-- //// shows them to the cook, in large type, dish by dish as they are to be made; afterwards he settles here the ones that did not leave by themselves (refused, or too old). -->
	<!-- //// Neoffice — the title says where they are, never that the kitchen has nothing: one of them may have reached it (25.12.2026). -->
	<NeoDrawer :model-value="modelValue" narrow :title="__('Orders kept on this device')" @update:model-value="close">
		<ul class="grid items-start gap-3 pt-4 sm:grid-cols-2">
			<li v-for="order in shown" :key="order.key" data-test="order-to-send" class="flex flex-col rounded-2xl border border-gray-300 bg-white p-4">
				<div class="flex items-baseline justify-between gap-3">
					<h3 class="min-w-0 truncate text-[24px] font-bold leading-tight text-gray-900">{{ nameOf(order) }}</h3>
					{{ " " }}<span class="shrink-0 text-[16px] tabular-nums text-gray-600">{{ formatTime(order.at) }}</span>
					<template v-if="order.sale">{{ " " }}<span data-test="already-paid" class="shrink-0 rounded-md bg-blue-100 px-2 text-[16px] font-semibold text-blue-800">{{ __("Paid") }}</span></template>
				</div>
				<ul class="mt-2 flex flex-col gap-2 text-[20px] leading-snug text-gray-900">
					<li v-for="dish in order.dishes" :key="dish.row" data-test="dish-to-tell">
						<span class="font-bold tabular-nums">{{ dish.qty }} ×</span>
						{{ " " }}<span :class="dish.off ? 'line-through' : ''">{{ dish.name }}</span>
						<template v-if="tagOf(dish)">{{ " " }}<span class="rounded-md bg-gray-100 px-1.5 text-[14px] font-semibold text-gray-700">{{ tagOf(dish) }}</span></template>
						<template v-if="dish.extras.length">{{ " " }}<span class="block text-[17px] text-gray-700">{{ dish.extras.join(" · ") }}</span></template>
					</li>
				</ul>
				<p v-if="whyItStays(order)" data-test="why-it-stays" class="mt-3 text-[15px] font-semibold leading-5" :class="order.refused ? 'text-red-700' : 'text-amber-800'">{{ whyItStays(order) }}</p>

				<template v-if="!order.sale">
					<div v-if="dropping === order.key" class="mt-4 flex flex-wrap items-center gap-2">
						<p class="basis-full text-[15px] text-gray-900">{{ askedOf(order) }}</p>
						<button v-if="!mustStay(order)" type="button" data-test="drop-order-for-good" :class="[BUTTON, 'border-red-700 bg-red-700 text-white']" @click="drop(order)">{{ __("Remove") }}</button>
						<button type="button" data-test="keep-order" :class="[BUTTON, OUTLINED]" @click="dropping = ''">{{ __("Keep it") }}</button>
					</div>
					<div v-else class="mt-4 flex items-center gap-2">
						<!-- //// Neoffice — its table was paid or cancelled meanwhile: « Send » was refused at every press; opened, it is what is left of it, to validate (25.12.2026) -->
						<button type="button" data-test="open-order" :class="[BUTTON, order.closed ? SOLID : OUTLINED]" @click="emit('open', order.order)">{{ __("Open", null, "Order") }}</button>
						<button v-if="!offline && !order.closed" type="button" data-test="send-order" :disabled="Boolean(sending)" :class="[BUTTON, SOLID, 'disabled:opacity-50']" @click="emit('send', order.order)">
							{{ sending === order.key ? __("Sending…") : __("Send") }}
						</button>
						<button
							type="button"
							data-test="drop-order"
							class="ms-auto flex h-12 w-12 items-center justify-center rounded-xl text-gray-600 hover:bg-gray-100"
							:aria-label="__('Remove')"
							:title="__('Remove')"
							@click="dropping = order.key"
						>
							<LucideTrash2 class="h-5 w-5" aria-hidden="true" />
						</button>
					</div>
				</template>
			</li>
		</ul>
		<template #card>
			<p class="text-[15px] leading-6 text-gray-700">{{ __("They leave by themselves once the network is back. One that is more than half an hour old, or that the server refused, waits for you.") }}</p>
		</template>
		<template #foot>
			<div class="neo-foot">
				<div class="neo-foot-secondary">
					<button v-if="sales" type="button" data-test="see-the-sales" :class="[BUTTON, OUTLINED, 'neo-foot-btn']" @click="emit('sales')">{{ __("Sales to send ({0})", [sales]) }}</button>
				</div>
				<div class="neo-foot-main">
					<button type="button" data-test="close-orders-to-send" :class="[BUTTON, SOLID, 'neo-foot-primary']" @click="close(false)">{{ __("Close") }}</button>
				</div>
			</div>
		</template>
	</NeoDrawer>
</template>

<script setup>
import { computed, ref, watch } from "vue"
import NeoDrawer from "@/components/NeoDrawer.vue"
import { nameOf, whyItCannotGo } from "@/composables/useOrdersToSend"
import { toTellTheCook } from "@/utils/atTheKitchen"
import { formatTime } from "@/utils/currency"
import { kitchenStatusLabel } from "@/utils/kitchenStatus"
import { isTooOld } from "@/utils/offline/ordersToSend"
import LucideTrash2 from "~icons/lucide/trash-2"

const props = defineProps({
	modelValue: { type: Boolean, required: true },
	/** what waits (utils/offline/ordersToSend.js) */
	orders: { type: Array, required: true },
	/** those whose bill was paid here: they leave with their sale, and are only to be told to the cook */
	paid: { type: Array, default: () => [] },
	offline: { type: Boolean, default: false },
	/** the key of the order that is being sent */
	sending: { type: String, default: "" },
	/** how many sales and movements wait too: they have their own window */
	sales: { type: Number, default: 0 },
})
const emit = defineEmits(["update:modelValue", "open", "send", "drop", "sales"])

const BUTTON = "min-h-[48px] rounded-xl border px-4 text-[16px] font-semibold touch-manipulation"
const OUTLINED = "border-gray-300 bg-white text-gray-900 hover:bg-gray-50"
const SOLID = "border-gray-900 bg-gray-900 text-white"

const shown = computed(() =>
	[...props.orders, ...props.paid]
		.map((order) => ({ ...order, order, dishes: toTellTheCook(order) }))
		.filter((order) => !order.sale || order.dishes.length)
		.sort((a, b) => a.at - b.at),
)

function tagOf(dish) {
	if (dish.held) return kitchenStatusLabel("Waiting")
	if (dish.off) return __("Taken off")
	return dish.changed ? __("Changed") : ""
}
function whyItStays(order) {
	if (order.refused || order.why) return order.refused || order.why
	if (isTooOld(order)) return __("More than half an hour old: send it only if it is still to be done.")
	// Told to the cook as if he had nothing, it would be cooked twice (25.12.2026)
	return order.tried && order.dishes.length ? __("Nobody answered when it was sent: ask the kitchen whether it has it.") : ""
}

// Sent once without an answer, the kitchen may have it: only the site can say, when it is back
const mustStay = (order) => order.tried && props.offline
function askedOf(order) {
	if (mustStay(order)) return whyItCannotGo()
	return order.tried || !order.dishes.length ? __("Remove this order?") : __("Remove this order? The kitchen will never receive it.")
}

// Asked for the order whose bin was tapped, in its own card
const dropping = ref("")
function drop({ order }) {
	dropping.value = ""
	emit("drop", order)
}

const close = (open) => {
	dropping.value = ""
	emit("update:modelValue", open)
}
watch(
	() => shown.value.length,
	(left) => {
		if (!left && props.modelValue) close(false)
	},
)
</script>
