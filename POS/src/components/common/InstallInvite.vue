<!-- //// Neoffice — added file (no upstream equivalent). The offer to install the till, as the boards of 28.12.2026 show it: the icon, « Install the till », one real button where the browser can do it, the three -->
<!-- //// gestures on an iPhone and an iPad, « Later ». One content for the window over the till (InstallOffer.vue) and for the page a scanned code opens (pages/PairDevice.vue). -->
<template>
	<div class="text-center text-[#141414] dark:text-ds-paper" data-test="install-invite">
		<img :src="ICON" alt="" width="80" height="80" class="mx-auto h-20 w-20 rounded-[18px] shadow-neo" />

		<template v-if="stage">
			<h2 class="mt-4 font-display text-[28px] leading-tight">{{ stage === "installed" ? __("The till is installed") : __("The till is being installed…") }}</h2>
			<p class="mt-1.5 text-[16px]" :class="MUTED">{{ stage === "installed" ? __("Open it with its icon.") : __("Its icon is coming to the screen.") }}</p>
			<button type="button" data-test="install-go-on" class="mt-6" :class="[QUIET, BIG]" @click="emit('done')">{{ __("Go on here") }}</button>
		</template>

		<template v-else>
			<h2 class="mt-4 font-display text-[28px] leading-tight">{{ __("Install the till") }}</h2>
			<p v-if="way !== GESTURES" class="mt-1.5 text-[16px]" :class="MUTED">{{ __("An icon on the screen, without tabs.") }}</p>

			<ol v-if="way === GESTURES" class="m-0 mt-4 list-none space-y-2.5 p-0 text-start">
				<li v-for="gesture in gestures" :key="gesture.icon" data-test="install-gesture" class="flex min-h-[56px] items-center gap-3.5 rounded-[12px] border border-black/10 bg-white px-4 py-2 dark:border-[rgba(255,251,245,0.14)]">
					<!-- The blue of the buttons of the iPhone: it is them the eye looks for -->
					<svg class="h-7 w-7 shrink-0 text-[#1677D2] dark:text-[#5AA9F0]" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true"><path :d="gesture.icon" /></svg>
					<span class="min-w-0">
						<b class="block text-[17px] leading-snug">{{ gesture.label }}</b>
						<span v-if="gesture.where" class="block text-[14px]" :class="MUTED">{{ gesture.where }}</span>
					</span>
				</li>
			</ol>
			<p v-else-if="way === MENU" class="mt-3 text-[16px]" data-test="install-menu">{{ __("In your browser's menu, choose « Install app » or « Add to home screen ».") }}</p>

			<div class="mt-6 flex flex-col gap-2.5">
				<button v-if="way === ASKS" type="button" data-test="install-now" class="inline-flex items-center justify-center gap-2" :class="[INK, BIG]" :disabled="busy" @click="install">
					<svg class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0-4-4m4 4 4-4M4 19h16" /></svg>
					{{ __("Install the till") }}
				</button>
				<button type="button" data-test="install-later" :class="[QUIET, BIG]" :disabled="busy" @click="later">{{ __("Later") }}</button>
			</div>
		</template>
	</div>
</template>

<script setup>
import { ref } from "vue"
import { usePWAInstall } from "@/composables/usePWAInstall"
import { INK, MUTED, QUIET } from "@/utils/drawerLook"
import { ASKS, GESTURES, MENU } from "@/utils/installWay"

/** The way this browser installs the till: utils/installWay.js. */
defineProps({ way: { type: String, default: null } })
/** `later`: put off, or turned down in the browser's window; `done`: the person has read where the till is now. */
const emit = defineEmits(["later", "done"])

const ICON = "/assets/pos_next/pos/icon-192.png"
const BIG = "min-h-[52px] w-full text-[17px]"

const { stage, promptInstall, snooze } = usePWAInstall()
const busy = ref(false)

// In the order of the fingers, with the very words of the iPhone and the iPad
const gestures = [
	{ icon: "M12 15V3m0 0L8 7m4-4 4 4M7 11H5.5A1.5 1.5 0 0 0 4 12.500V19.500A1.500 1.500 0 0 0 5.500 21h13a1.500 1.500 0 0 0 1.500-1.500V12.500A1.500 1.500 0 0 0 18.500 11H17", label: __("Share", null, "iPhone") },
	{ icon: "M5.500 3.500h13a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2ZM12 8v8M8 12h8", label: __("Add to Home Screen", null, "iPhone"), where: __("under « View More »") },
	{ icon: "M4.500 12.500l5 5 10-11", label: __("Add", null, "iPhone") },
]

async function install() {
	busy.value = true
	const agreed = await promptInstall()
	busy.value = false
	if (!agreed) emit("later")
}

function later() {
	snooze()
	emit("later")
}
</script>
