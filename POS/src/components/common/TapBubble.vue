<template>
	<!-- //// Neoffice — added file (no upstream equivalent). A very short sign that explains itself at a tap (the pill of a till that is cut off, where an order comes from; 24.12.2026). -->
	<div ref="root" class="relative min-w-0" @keydown.esc="closeByKey" @focusout="closeOnceLeft">
		<button ref="sign" type="button" v-bind="$attrs" :aria-expanded="open ? 'true' : 'false'" @click="open = !open">
			<slot />
		</button>
		<div
			v-if="open"
			ref="hung"
			role="status"
			:data-test="`${name}-words`"
			class="absolute top-full z-[210] mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-gray-200 bg-white p-4 text-start shadow-lg"
			:class="atTheEnd ? 'end-0' : 'start-0'"
			:style="{ transform: shift ? `translateX(${shift}px)` : '' }"
		>
			<slot name="words" :close="close" />
		</div>
	</div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from "vue"
import { useToast } from "@/composables/useToast"

defineOptions({ inheritAttrs: false })
defineProps({
	/** what its words are called in the tests */
	name: { type: String, required: true },
	/** the words hang from the end of the sign, not from its start */
	atTheEnd: { type: Boolean, default: false },
})

const root = ref(null)
const sign = ref(null)
const open = ref(false)
const close = () => {
	open.value = false
}

/** What is left on each side of the words when they are as wide as they may be (`max-w` above). */
const MARGIN = 16
const hung = ref(null)
const shift = ref(0)
// On a phone the sign is anywhere in the width: hung from it, the words began before the edge of the screen (25.12.2026). Measured once they are drawn, before anybody sees them
watch(
	open,
	(isOpen) => {
		if (!isOpen) return (shift.value = 0)
		// The message that announced it says the same, and hangs over them on a phone (Toast.vue)
		useToast().hideToast()
		const { left, right } = hung.value.getBoundingClientRect()
		const end = document.documentElement.clientWidth - MARGIN
		shift.value = left < MARGIN ? MARGIN - left : Math.min(0, end - right)
	},
	{ flush: "post" },
)
function closeElsewhere(event) {
	if (!root.value?.contains(event.target)) close()
}
/** At the keyboard: Escape is for the words alone while they are open, and the focus that goes to something else leaves them. It goes nowhere at a press on a text. */
function closeByKey(event) {
	if (!open.value) return
	event.stopPropagation()
	close()
	sign.value.focus()
}
function closeOnceLeft({ relatedTarget }) {
	if (relatedTarget && !root.value.contains(relatedTarget)) close()
}
onMounted(() => document.addEventListener("pointerdown", closeElsewhere))
onBeforeUnmount(() => document.removeEventListener("pointerdown", closeElsewhere))
</script>
