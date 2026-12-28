<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The page a kitchen's or a runner's tablet, or a waiter's phone, opens by -->
	<!-- //// scanning the QR code a manager shows at the till (NeoResto lot 1, task 16; a waiter's: 28.12.2026): it hands the token over -->
	<!-- //// by a POST, and the device, signed in, goes to its screen. No password is typed. Right after the code it says what the device -->
	<!-- //// is now and offers to install the till, before the screen opens: the browser gives its invitation to a page once, and a page -->
	<!-- //// that is left loses it. With no code, or once its session has ended, it says how to get one, or reads it itself -->
	<!-- //// (CodeSignIn.vue). A visitor's page: no store, no offline worker, plain fetch (see the guest pages). -->
	<div class="flex min-h-screen items-center justify-center bg-[#FAF3EA] px-6 py-10 dark:bg-[#14161b]" data-test="pair-page">
		<CodeSignIn v-if="WORDS[state]" :title="WORDS[state].title" :message="message || WORDS[state].message" :wrong="state !== 'waiting'" @opened="welcome" @password="router.push({ name: 'Login' })" />

		<div v-else class="w-full max-w-[380px] text-center text-[#141414] dark:text-ds-paper">
			<p v-if="state === 'opened'" class="mb-6 inline-flex items-center gap-2 rounded-full bg-[#E9F7EE] px-4 py-2 text-[17px] font-bold leading-snug text-[#11663A]" data-test="paired-as">
				<svg class="h-5 w-5 shrink-0" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
				{{ found.user ? __("Signed in as {0}", [found.full_name || found.user]) : __("Tablet connected: {0}", [screenName(found)]) }}
			</p>
			<InstallInvite v-if="offer" :way="offer" @later="open" @done="open" />
			<!-- No words beside the wheel: a device that opens the till for the first time has none of its language yet -->
			<svg v-else class="mx-auto h-12 w-12 animate-spin text-[#D68A59]" fill="none" viewBox="0 0 24 24" role="status" :aria-label="__('Opening the screen…')">
				<circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="2.500" />
				<path class="opacity-90" stroke="currentColor" stroke-width="2.500" stroke-linecap="round" d="M12 2a10 10 0 0 1 10 10" />
			</svg>
		</div>
	</div>
</template>

<script>
import { ref } from "vue"

// What the page found belongs to the page load, not to one mount (task 16, fix round 2): the app may mount the page a
// second time once the token has left the address, and that mount must show the first one's answer, not ask for a code
// the person just scanned. One state for the whole load, then.
// waiting (no token: how to get one), pairing, opened (the device is signed in, its screen comes next), refused (the token
// opens nothing), busy (too many attempts), failed
const pageState = ref("waiting")
const pageMessage = ref("")
// What the code opened (utils/tillCode.js, handOver), and the way the till is offered before that screen opens
const pageFound = ref(null)
const pageOffer = ref(null)
const waitedForIt = ref(false)
let wait = null
let gone = false

/** A new page load (the specs mount the page once per case). */
export function forgetThePairing() {
	pageState.value = "waiting"
	pageMessage.value = ""
	pageFound.value = pageOffer.value = null
	waitedForIt.value = gone = false
	clearTimeout(wait)
}
</script>

<script setup>
import { onMounted, onUnmounted, watch } from "vue"
import { useRouter } from "vue-router"
import CodeSignIn from "@/components/common/CodeSignIn.vue"
import InstallInvite from "@/components/common/InstallInvite.vue"
import { usePWAInstall } from "@/composables/usePWAInstall"
import { useSignedInMeanwhile } from "@/composables/useSignedInMeanwhile"
import { ASKS, GESTURES, MENU } from "@/utils/installWay"
import { screenName } from "@/utils/tabletScreens"
import { openPage } from "@/utils/tabletSession"
import { forgetWhoWasHere, handOver } from "@/utils/tillCode"

// Chrome sends its invitation half a second after the page; three seconds without one: the till is on this device already
const WAIT_MS = 3_000

const WORDS = {
	waiting: { title: "", message: "" },
	refused: { title: __("This code no longer opens a screen"), message: __("This code has expired or was already used. Ask for a new one at the till.") },
	busy: { title: __("Too many attempts"), message: __("Wait a few minutes, then scan a new code shown at the till.") },
	failed: { title: __("The screen could not be opened"), message: __("Check the connection, then scan the code again.") },
}

const router = useRouter()
const { way, asAnApp, isSnoozed } = usePWAInstall()

const state = pageState
const message = pageMessage
const found = pageFound
const offer = pageOffer

/**
 * The token the QR code carries, in the fragment of the address; it leaves the address bar and the history at once.
 * The server names it `token` wherever it holds it (its error snapshots redact that name).
 */
function takeTheToken() {
	// A token is URL-safe as it is: nothing to decode
	const token = (window.location.hash || "").replace(/^#/, "")
	if (token) {
		window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}`)
	}
	return token
}

async function redeem(token) {
	state.value = "pairing"
	message.value = ""
	const answer = await handOver(token)
	if (answer.state === "opened") return welcome(answer)
	message.value = answer.message
	state.value = answer.state
}

/** The device is signed in, by the code its camera opened or by the one read here. A person's is cleaned now, not at the end: the icon of the installed till may be what is pressed next. */
async function welcome(answer) {
	state.value = "pairing"
	if (answer.user) await forgetWhoWasHere()
	found.value = answer
	state.value = "opened"
	wait = setTimeout(() => (waitedForIt.value = true), WAIT_MS)
}

function open() {
	if (gone) return
	gone = true
	// Loaded anew: the app starts again with the session the device now holds
	openPage(found.value.redirect)
}

/** Offered once the browser can do it, before the screen opens; never in the installed app, nor to who said « later » this week. */
function offerOrOpen() {
	if (state.value !== "opened") return
	if (asAnApp.value || isSnoozed()) return open()
	if (offer.value) return
	// A browser that knows of invitations and sent none has the till already: its menu is for the others
	const invites = "onbeforeinstallprompt" in window
	if (way.value === ASKS || way.value === GESTURES || (way.value === MENU && !invites)) offer.value = way.value
	else if (!invites || waitedForIt.value) open()
}
watch([state, way, asAnApp, waitedForIt], offerOrOpen, { immediate: true })

/**
 * A token in the address is redeemed, once: taking it empties the address, so a second mount finds none and shows
 * what the first one found. A camera application may open the next code in the same tab: only the fragment changes,
 * nothing is loaded or mounted again, and the hashchange brings that token here.
 */
function redeemTheTokenInTheAddress() {
	const token = takeTheToken()
	if (token) redeem(token)
}

useSignedInMeanwhile(() => Boolean(WORDS[state.value]))
onMounted(() => {
	window.addEventListener("hashchange", redeemTheTokenInTheAddress)
	redeemTheTokenInTheAddress()
})
onUnmounted(() => window.removeEventListener("hashchange", redeemTheTokenInTheAddress))
</script>
