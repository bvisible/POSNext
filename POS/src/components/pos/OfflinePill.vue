<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The sign of a till that is cut off, in its header (asked on 24.12.2026, after ten minutes without the Internet in a restaurant). A very short -->
	<!-- //// word stays, with what waits to be sent; the explanation comes at a tap. In the header and not in a band under it: a band pushes the whole till down at the very moment somebody types. -->
	<div ref="root" class="relative">
		<button
			type="button"
			data-test="offline-pill"
			class="flex min-h-target items-center gap-1.5 rounded-full bg-amber-100 px-3 text-amber-900 ring-1 ring-inset ring-amber-300 transition-colors hover:bg-amber-200 touch-manipulation"
			:aria-expanded="open ? 'true' : 'false'"
			@click="open = !open"
		>
			<LucideWifiOff class="h-4 w-4 flex-shrink-0" aria-hidden="true" />
			<span class="whitespace-nowrap text-[13px] font-semibold">{{ __("Offline") }}</span>
			<span
				v-if="waiting"
				data-test="offline-waiting"
				class="min-w-[20px] rounded-full bg-amber-900 px-1.5 text-center text-[12px] font-bold leading-5 tabular-nums text-white"
				>{{ waiting }}</span
			>
		</button>
		<div
			v-if="open"
			role="status"
			data-test="offline-words"
			class="absolute end-0 top-full z-[210] mt-2 w-72 rounded-xl border border-gray-200 bg-white p-4 text-start shadow-lg"
		>
			<p class="text-[15px] font-semibold text-gray-900">{{ __("Offline since {0}", [since]) }}</p>
			<p class="mt-1 text-[13px] leading-5 text-gray-600">
				{{ __("The sales stay on this device. They are sent by themselves when the network is back.") }}
			</p>
			<button
				v-if="waiting"
				type="button"
				data-test="offline-show"
				class="mt-3 min-h-[44px] w-full rounded-lg border border-gray-300 px-3 text-[13px] font-semibold text-gray-900 hover:bg-gray-50"
				@click="show"
			>
				{{ __("See what waits ({0})", [waiting]) }}
			</button>
		</div>
	</div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from "vue"
import LucideWifiOff from "~icons/lucide/wifi-off"

defineProps({
	/** how many sales and movements of this device wait for the network */
	waiting: { type: Number, default: 0 },
})
const emit = defineEmits(["show"])

const root = ref(null)
const open = ref(false)
// The pill is drawn when the till finds itself cut off, and goes with the cut
const since = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })

function show() {
	open.value = false
	emit("show")
}
function closeElsewhere(event) {
	if (!root.value?.contains(event.target)) open.value = false
}
onMounted(() => document.addEventListener("pointerdown", closeElsewhere))
onBeforeUnmount(() => document.removeEventListener("pointerdown", closeElsewhere))
</script>
