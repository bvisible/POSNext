<!-- //// Neoffice — added file (no upstream equivalent). The camera of the phone or the tablet, opened inside the app, reads the code shown at the till (asked on 28.12.2026): no other app to look for, -->
<!-- //// nothing to type. It takes the till's code only (utils/tillCode.js), hands it to the site of this page, and stays open on a code that opened nothing: the next one is aimed at from here. -->
<template>
	<Teleport to="body">
		<div data-test="code-scanner" role="dialog" aria-modal="true" :aria-label="__('Scan the code')" class="fixed inset-0 z-[10002] flex flex-col items-center justify-center overflow-hidden bg-[#1B1A19] text-[#FFFDF8]">
			<video ref="video" class="absolute inset-0 h-full w-full object-cover" playsinline muted autoplay></video>
			<button
				type="button"
				data-test="scanner-close"
				class="absolute end-3 top-3 z-10 flex h-12 w-12 items-center justify-center rounded-full bg-black/55 touch-manipulation"
				:aria-label="__('Close')"
				@click="emit('close')"
			>
				<svg class="h-6 w-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
			</button>
			<!-- What is around the frame is dimmed by the frame's own shadow -->
			<div
				v-if="camera !== 'none'"
				class="relative aspect-square w-[min(68vw,46vh,320px)] rounded-[26px] border-[5px] border-white shadow-[0_0_0_100vmax_rgba(0,0,0,0.35)]"
				aria-hidden="true"
			></div>
			<p
				data-test="scanner-says"
				role="status"
				class="absolute inset-x-0 bottom-0 z-10 px-6 pt-4 text-center text-[18px] font-semibold leading-snug pb-[max(28px,env(safe-area-inset-bottom))]"
				:class="wrong ? 'bg-[#141414]' : 'bg-black/45'"
			>{{ says }}</p>
		</div>
	</Teleport>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue"
import { startReader } from "@/utils/barcodeReader"
import { handOver, tokenIn } from "@/utils/tillCode"

/** `opened`: the site said yes, with what it opens (utils/tillCode.js, handOver); `close`: left without a code. */
const emit = defineEmits(["opened", "close"])

const video = ref(null)
// starting | live | none
const camera = ref("starting")
const wrong = ref("")
const busy = ref(false)
// The site said no to them: read again every two seconds, they are not sent again (the refused ones count against this address)
const judged = new Set()
let reader = null
let left = false

const says = computed(() => {
	if (camera.value === "none") return __("The camera did not open. Allow it for this app, or sign in with a password.")
	if (busy.value) return __("Opening the screen…")
	return wrong.value || (camera.value === "live" ? __("Aim at the code of the till") : __("Opening the camera…"))
})

function stop() {
	reader?.stop()
	reader = null
}

async function start() {
	try {
		const started = await startReader(video.value, take, { qr: true })
		// Left while it was opening
		if (left) return started.stop()
		reader = started
		camera.value = "live"
	} catch {
		camera.value = "none"
	}
}

async function take(text) {
	if (busy.value) return
	const token = tokenIn(text)
	if (!token) {
		wrong.value = __("This is not a code of the till. At the till, choose a screen or a waiter first.")
		return
	}
	if (judged.has(token)) return
	busy.value = true
	const found = await handOver(token)
	busy.value = false
	if (found.state === "opened") {
		stop()
		return emit("opened", found)
	}
	// Only a site that said nothing may say yes the next time: a cut, a restart
	if (found.state !== "failed" || found.message) judged.add(token)
	if (found.state === "busy") wrong.value = __("Wait a few minutes, then scan a new code shown at the till.")
	else wrong.value = found.message || (found.state === "refused" ? __("This code has expired or was already used. Ask for a new one at the till.") : __("Check the connection, then scan the code again."))
}

// A device takes the camera away from an app that is no longer in front, and does not give it back
function comeBack() {
	if (document.visibilityState !== "visible" || camera.value !== "live" || busy.value) return
	stop()
	start()
}

function onKey(event) {
	if (event.key === "Escape") emit("close")
}

onMounted(() => {
	document.addEventListener("visibilitychange", comeBack)
	window.addEventListener("keydown", onKey)
	start()
})
onBeforeUnmount(() => {
	left = true
	document.removeEventListener("visibilitychange", comeBack)
	window.removeEventListener("keydown", onKey)
	stop()
})
</script>
