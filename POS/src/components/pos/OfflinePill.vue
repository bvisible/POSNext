<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The sign of a till that is cut off, in its header (asked on 24.12.2026, after ten minutes without the Internet in a restaurant). A very short -->
	<!-- //// word stays, with what waits to be sent; the explanation comes at a tap. In the header and not in a band under it: a band pushes the whole till down at the very moment somebody types. -->
	<!-- //// It stays, once the network is back, as long as an order of a table has not left: the kitchen does not know it. -->
	<TapBubble v-if="offline" name="offline" at-the-end data-test="offline-pill" :class="PILL">
		<LucideWifiOff class="h-4 w-4 flex-shrink-0" aria-hidden="true" />
		<span class="whitespace-nowrap text-[13px] font-semibold">{{ __("Offline") }}</span>
		<span v-if="waiting" data-test="offline-waiting" :class="COUNT">{{ waiting }}</span>
		<template #words="{ close }">
			<p class="text-[15px] font-semibold text-gray-900">{{ __("Offline since {0}", [since]) }}</p>
			<p class="mt-1 text-[13px] leading-5 text-gray-600">
				{{ __("The sales and the orders stay on this device. They are sent by themselves when the network is back.") }}
			</p>
			<button
				v-if="waiting"
				type="button"
				data-test="offline-show"
				class="mt-3 min-h-[44px] w-full rounded-lg border border-gray-300 px-3 text-[13px] font-semibold text-gray-900 hover:bg-gray-50"
				@click="show(close)"
			>
				{{ __("See what waits ({0})", [waiting]) }}
			</button>
		</template>
	</TapBubble>
	<button v-else type="button" data-test="to-send-pill" :class="PILL" @click="$emit('show')">
		<span class="whitespace-nowrap text-[13px] font-semibold">{{ __("To send") }}</span>
		<span :class="COUNT">{{ waiting }}</span>
	</button>
</template>

<script setup>
import { ref, watch } from "vue"
import TapBubble from "@/components/common/TapBubble.vue"
import { formatTime } from "@/utils/currency"
import LucideWifiOff from "~icons/lucide/wifi-off"

const props = defineProps({
	/** whether the network is cut now */
	offline: { type: Boolean, default: false },
	/** how many sales, movements and orders of this device wait to be sent */
	waiting: { type: Number, default: 0 },
})
const emit = defineEmits(["show"])

const PILL =
	"flex min-h-target items-center gap-1.5 rounded-full bg-amber-100 px-3 text-amber-900 ring-1 ring-inset ring-amber-300 transition-colors hover:bg-amber-200 touch-manipulation"
const COUNT = "min-w-[20px] rounded-full bg-amber-900 px-1.5 text-center text-[12px] font-bold leading-5 tabular-nums text-white"

const since = ref("")
watch(
	() => props.offline,
	(offline) => {
		if (offline) since.value = formatTime(new Date())
	},
	{ immediate: true },
)

// Short of room, a browser empties the memory of a site by itself: once something waits here, and is nowhere else, it is asked not to (25.12.2026)
watch(
	() => props.waiting > 0,
	(waits) => waits && navigator.storage?.persist?.().catch(() => {}),
	{ immediate: true },
)

function show(close) {
	close()
	emit("show")
}
</script>
