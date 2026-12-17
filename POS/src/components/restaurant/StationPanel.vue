<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The screen of a preparation station as a PANEL over the till (NeoResto lot 1, Daniel, 17.12.2026: « un pop-up aussi grand que la page, -->
	<!-- //// sans ouvrir d'onglet »). It is the « large » size of the design system's windows (§6.18): the screen less 5 %, against the right edge, the whole height; the 5 % that is left on the -->
	<!-- //// left is the till, dimmed, and a press on it closes the panel. The till underneath is not touched (its cart, its table), and what the panel shows is the preparation screen itself, -->
	<!-- //// read the same way (pages/KDS.vue, `embedded`): the tickets, the bands, the filters, the buttons. Closing: the ink « Close » of its bar, the Esc key, or the strip of the till. -->
	<Teleport to="body">
		<div
			data-test="station-panel"
			role="dialog"
			aria-modal="true"
			:aria-label="__('Preparation screen')"
			class="fixed inset-0 z-[300] flex bg-black/40"
		>
			<button
				type="button"
				data-test="station-panel-strip"
				class="w-[5%] min-w-[28px] flex-none cursor-pointer touch-manipulation"
				:aria-label="__('Close')"
				@click="emit('close')"
			></button>
			<div class="relative min-w-0 flex-1 overflow-hidden border-l border-gray-300 bg-gray-100 shadow-2xl dark:border-gray-700 dark:bg-gray-900">
				<KDS embedded :station="station" :restaurant="restaurant" @close="emit('close')" />
			</div>
		</div>
	</Teleport>
</template>

<script setup>
import { onBeforeUnmount, onMounted } from "vue"
import KDS from "@/pages/KDS.vue"

/**
 * station:    the preparation station whose screen it is (its name, the document's), empty for all of them
 * restaurant: the till's restaurant, which the till's own address does not carry
 */
defineProps({
	station: { type: String, default: "" },
	restaurant: { type: String, default: "" },
})
const emit = defineEmits(["close"])

// Esc closes it, unless something inside already took the key (a window of the screen, a menu)
function onKey(event) {
	if (event.key === "Escape" && !event.defaultPrevented) emit("close")
}
onMounted(() => window.addEventListener("keydown", onKey))
onBeforeUnmount(() => window.removeEventListener("keydown", onKey))
</script>
