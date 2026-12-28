<!-- //// Neoffice — added file (no upstream equivalent). Signing in by the code shown at the till (board of 28.12.2026): « Scan the code », which opens the camera inside the app, and « With a password ». -->
<!-- //// One piece for the page a scanned code opens, whatever that code did (pages/PairDevice.vue), and for the sign-in page of a phone or a tablet (pages/Login.vue). -->
<template>
	<section class="mx-auto w-full max-w-[380px] text-center text-[#141414] dark:text-ds-paper" data-test="code-sign-in">
		<span v-if="wrong" class="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-red-50 text-red-600" aria-hidden="true">
			<svg class="h-8 w-8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>
		</span>
		<img v-else :src="ICON" alt="" width="80" height="80" class="mx-auto h-20 w-20 rounded-[18px] shadow-neo" />

		<h1 class="mt-5 font-display text-[32px] leading-tight" data-test="code-title">{{ title || (scans ? __("Sign in") : __("Scan the code shown at the till")) }}</h1>
		<p class="mt-2 text-[17px] leading-snug" :class="MUTED" data-test="code-message">{{ message || howToGetOne }}</p>

		<div class="mt-7 flex flex-col gap-2.5">
			<button v-if="scans" type="button" data-test="scan-the-code" class="inline-flex items-center justify-center gap-2.5" :class="[INK, BIG]" @click="scanning = true">
				<svg class="h-6 w-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true">
					<path d="M4 8V5.500A1.500 1.500 0 0 1 5.500 4H8M16 4h2.500A1.500 1.500 0 0 1 20 5.500V8M20 16v2.500a1.500 1.500 0 0 1-1.500 1.500H16M8 20H5.500A1.500 1.500 0 0 1 4 18.500V16M8.500 8.500h2.500V11H8.500zM13 8.500h2.500V11H13zM8.500 13h2.500v2.500H8.500zM13 13h2.500v2.500" />
				</svg>
				{{ __("Scan the code") }}
			</button>
			<button type="button" data-test="with-a-password" :class="[QUIET, BIG]" @click="emit('password')">{{ __("With a password") }}</button>
		</div>

		<CodeScanner v-if="scanning" @opened="opened" @close="scanning = false" />
	</section>
</template>

<script setup>
import { computed, ref } from "vue"
import CodeScanner from "@/components/common/CodeScanner.vue"
import { INK, MUTED, QUIET } from "@/utils/drawerLook"
import { canScanTheCode } from "@/utils/signInWay"

defineProps({
	// What the last code did, else how to sign in
	title: { type: String, default: "" },
	message: { type: String, default: "" },
	// The last code opened nothing
	wrong: { type: Boolean, default: false },
})
/** `opened`: a code was read here and the site said yes (utils/tillCode.js, handOver); `password`: the person signs in with his own. */
const emit = defineEmits(["opened", "password"])

const ICON = "/assets/pos_next/pos/icon-192.png"
const BIG = "min-h-[56px] w-full text-[18px]"

const scans = canScanTheCode()
const scanning = ref(false)

const howToGetOne = computed(() =>
	scans
		? __("The code is shown at the till.")
		: __("A manager chooses “{0}” at the till and shows a QR code. Scan it with the camera of this device: the screen opens, with no password.", [__("Open a tablet or a phone")]),
)

function opened(found) {
	scanning.value = false
	emit("opened", found)
}
</script>
