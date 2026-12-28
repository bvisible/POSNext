<!-- //// Neoffice — added file (no upstream equivalent). The person who uses the till was signed out meanwhile (utils/sessionEnded.js): his password is asked on the spot, over the page, and he goes on -->
<!-- //// where he was (asked on 24.12.2026). By the login page he would lose the order in front of him: it empties the cart. The form is the one of the till code's window (TillCodeDialog.vue). -->
<!-- //// On a phone or a tablet of a restaurant, by the code shown at the till too: a waiter who came in by a code may know no password (28.12.2026). -->
<template>
	<div
		v-if="shown"
		data-test="sign-in-again"
		role="dialog"
		aria-modal="true"
		:aria-label="__('Your session has ended on this device')"
		class="fixed inset-0 z-[10001] flex items-center justify-center bg-black/50 p-4"
	>
		<form class="w-full max-w-sm rounded-xl bg-white shadow-xl" @submit.prevent="signIn">
			<div class="border-b border-gray-200 px-5 py-4">
				<h3 class="text-lg font-semibold text-gray-900">{{ __("Your session has ended on this device") }}</h3>
				<p class="mt-1 text-sm text-gray-600">{{ __("Sign in again and go on: nothing is lost.") }}</p>
			</div>
			<div class="px-5 py-4">
				<!-- For the device's own password manager -->
				<input :value="session.user" type="text" autocomplete="username" class="hidden" readonly tabindex="-1" aria-hidden="true" />
				<label for="sign-in-again-password" class="mb-1 block text-sm font-medium text-gray-700">{{ __("Password of {0}", [userName]) }}</label>
				<input
					id="sign-in-again-password"
					ref="field"
					v-model="password"
					data-test="sign-in-again-password"
					type="password"
					autocomplete="current-password"
					:disabled="busy"
					class="min-h-target w-full rounded-lg border border-gray-300 px-3 text-base"
				/>
				<p v-if="why" role="alert" class="mt-2 text-sm text-red-600">{{ why }}</p>
				<button
					v-if="scans"
					type="button"
					data-test="sign-in-again-scan"
					class="mt-3 min-h-target w-full rounded-lg border border-gray-300 px-4 text-sm font-semibold text-gray-700 hover:bg-gray-50 [@media(max-height:300px)]:hidden"
					:disabled="busy"
					@click="scanning = true"
				>
					{{ __("Scan the code") }}
				</button>
			</div>
			<div class="flex justify-between gap-2 border-t border-gray-200 px-5 py-3">
				<button
					type="button"
					data-test="sign-in-again-leave"
					class="min-h-target rounded-lg px-4 text-sm font-medium text-gray-700 hover:bg-gray-100"
					:disabled="busy"
					@click="leave"
				>
					{{ __("Sign Out") }}
				</button>
				<button
					type="submit"
					class="min-h-target rounded-lg bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
					:disabled="busy || !password"
				>
					{{ busy ? __("Signing in...") : __("Sign in") }}
				</button>
			</div>
		</form>
	</div>
	<!-- Beside the window, not in it: the answer to the code signs him in, and the window closes before the camera has said so -->
	<CodeScanner v-if="scanning" @opened="byTheCode" @close="scanning = false" />
</template>

<script setup>
import { computed, nextTick, ref, watch } from "vue"
import { useRoute, useRouter } from "vue-router"
import CodeScanner from "@/components/common/CodeScanner.vue"
import { useSessionLock } from "@/composables/useSessionLock"
import { usualDoor } from "@/composables/useSignedInMeanwhile"
import { session } from "@/data/session"
import { useUserData } from "@/data/user"
import { usePOSShiftStore } from "@/stores/posShift"
import { forceRefreshCSRFToken } from "@/utils/csrf"
import { forgetKeepSignedIn, keepStaffSignedIn } from "@/utils/keepSignedIn"
import { whyNotSignedIn } from "@/utils/noAnswer"
import { canLogin, currentLoginEnv } from "@/utils/secureLogin"
import { sessionEnded } from "@/utils/sessionEnded"
import { canScanTheCode, signInWay } from "@/utils/signInWay"
import { signedInUser } from "@/utils/tabletSession"
import { openWhatItOpens } from "@/utils/tillCode"

const route = useRoute()
const router = useRouter()
const { userName } = useUserData()
const { isLocked, clearLock, cachePasswordHashFromLogin } = useSessionLock()

const field = ref(null)
const password = ref("")
const why = ref("")
const busy = ref(false)
const scans = canScanTheCode()
const scanning = ref(false)

// A visitor's page has nobody to sign in again, and a paired tablet goes back to its pairing page (utils/tabletSession.js)
const shown = computed(() => sessionEnded.value && session.isLoggedIn && !route.meta?.allowGuest && !route.meta?.pairable)

watch(
	shown,
	async (now) => {
		if (!now) return
		password.value = why.value = ""
		await nextTick()
		// The keyboard would cover the camera's button on a phone that signs in by the code
		if (!scans || signInWay.value === "password") field.value?.focus()
	},
	{ immediate: true },
)
watch(password, () => {
	why.value = ""
})

function leave() {
	session.user = null
	router.replace({ name: "Login", query: route.query })
}

async function signIn() {
	if (busy.value || !password.value) return
	// The login page says why no password leaves from here
	if (!canLogin(currentLoginEnv())) return leave()
	const typed = password.value
	busy.value = true
	try {
		await session.login.submit({ email: session.user, password: typed })
	} catch (error) {
		why.value = whyNotSignedIn(error)
		return
	} finally {
		busy.value = false
	}
	await goOn()
	await cachePasswordHashFromLogin(typed)
}

/** He is signed in again: the page goes on where he was. */
async function goOn() {
	if (isLocked.value) clearLock()
	await forceRefreshCSRFToken()
	keepStaffSignedIn(usePOSShiftStore().currentShift?.pos_profile)
}

let leaving = false
/** A colleague's session, or the one of a tablet's screen: the page starts again as theirs. */
function startAgainAs(found) {
	if (leaving) return
	leaving = true
	return openWhatItOpens(found)
}
// The phone's own camera opens the till's code in the browser, beside this page: whoever it signed in there is who the site answers here
watch(sessionEnded, (ended) => {
	const now = signedInUser()
	if (!ended && session.isLoggedIn && now && now !== session.user) startAgainAs({ redirect: usualDoor(), user: now })
})

function byTheCode(found) {
	scanning.value = false
	if (found.user !== session.user) return startAgainAs(found)
	sessionEnded.value = false
	// The session a code opens is a new one, to be kept as the last one was
	forgetKeepSignedIn()
	return goOn()
}
</script>
