<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The red band on top of a service screen that no longer hears the server (see composables/useServerLink.js). It stays until a reading answers. -->
	<div
		v-if="lost"
		role="alert"
		data-test="server-link-band"
		class="flex flex-wrap items-center gap-x-3 gap-y-1 bg-red-600 px-4 py-2 text-white shadow-md"
	>
		<LucideWifiOff class="h-5 w-5 shrink-0" aria-hidden="true" />
		<span class="font-semibold">{{ __("Cannot reach the server") }}</span>
		<span>{{ __("New orders are not shown.") }}</span>
		<span v-if="lastReadAt" class="ml-auto text-sm text-red-50">
			{{ __("Last update at {0}", [timeOf(lastReadAt)]) }}
		</span>
		<span v-else class="ml-auto text-sm text-red-50">{{ __("Nothing has been read yet.") }}</span>
	</div>
</template>

<script setup>
import LucideWifiOff from "~icons/lucide/wifi-off"

defineProps({
	/** true while the screen is out of touch with the server */
	lost: { type: Boolean, default: false },
	/** the time (ms) of the last good reading, or null */
	lastReadAt: { type: Number, default: null },
})

// With the seconds: a cook looking at the band tells at once whether the picture is a minute old or an hour old
const timeOf = (millis) =>
	new Date(millis).toLocaleTimeString([], {
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
	})
</script>
