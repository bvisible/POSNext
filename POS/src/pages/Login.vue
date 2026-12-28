<!-- //// Neoffice — this BVISIBLE-FORK header is itself part of the divergence: -->
<!-- //// scripts/annotate_fork.py wrote it in May 2026 (4e0d3068) and is kept only for the -->
<!-- //// sha7 index it carries. The real change in this file is the product name on the -->
<!-- //// first screen a cashier sees — upstream reads "POS Next", the till is sold as -->
<!-- //// Neopos (771950bd, 2026-04-02 "rebrand: rename POS Next to Neopos"). -->
<!--
  BVISIBLE-FORK divergence markers vs upstream BrainWise-DEV/POSNext.
  Each line corresponds to a logical block of fork-specific change in this file.
  Grep the sha7 to find the originating commit via `git log`.
  //// rebrand: rename POS Next to Neopos — 771950b
-->
<template>
	<!-- //// Neoffice — the ground of the page a scanned code opens, when the code comes first (28.12.2026) -->
	<div
		class="min-h-screen flex flex-col items-center justify-center py-12 px-4 sm:px-6 lg:px-8"
		:class="byTheCode ? 'bg-[#FAF3EA] dark:bg-[#14161b]' : 'bg-gray-50'"
	>
		<!-- //// Neoffice — a phone or a tablet of a restaurant signs in by the code shown at the till: the camera opens inside the app, nothing is typed (asked on 28.12.2026) -->
		<CodeSignIn v-if="byTheCode" @opened="openTheCode" @password="signInWay = 'password'" />
		<div v-else class="max-w-md w-full space-y-8">
			<div class="text-center">
				<h2 class="mt-6 text-3xl font-extrabold text-gray-900">
					<!-- //// Neoffice — product name: Neopos, not upstream's "POS Next". This is the -->
					<!-- //// first screen a cashier sees, so the vendor name must not survive here -->
					<!-- //// (771950bd, 2026-04-02 "rebrand: rename POS Next to Neopos"). -->
					{{ __("Sign in to Neopos") }}
				</h2>
				<p class="mt-2 text-sm text-gray-600">
					{{ __("Access your point of sale system") }}
				</p>
			</div>

			<div class="bg-white py-8 px-6 shadow rounded-lg">
				<!-- //// Neoffice — on a tablet a field is as high as a finger, 44 px; upstream draws 28 (25.12.2026) -->
				<form class="space-y-6 [&_input]:h-11 [&_input]:text-[15px]" @submit.prevent="submit">
					<!-- Plain http outside dev mode: never send the password -->
					<div
						v-if="!loginAllowed"
						role="alert"
						class="rounded-md bg-amber-50 p-4 text-sm text-amber-900"
					>
						<p class="font-semibold">{{ __("Secure connection required") }}</p>
						<p class="mt-1">
							{{
								__(
									"Open POS Next over https:// to sign in. Passwords are never sent over an insecure connection."
								)
							}}
						</p>
					</div>
					<div v-if="session.login.error" class="rounded-md bg-red-50 p-4">
						<div class="flex">
							<div class="flex-shrink-0">
								<svg
									class="h-5 w-5 text-red-400"
									viewBox="0 0 20 20"
									fill="currentColor"
								>
									<path
										fill-rule="evenodd"
										d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
										clip-rule="evenodd"
									/>
								</svg>
							</div>
							<div class="ml-3">
								<h3 class="text-sm font-medium text-red-800">
									{{ __("Login Failed") }}
								</h3>
								<div class="mt-2 text-sm text-red-700">
									<!-- //// Neoffice — a cut has no word of the site: reading them left the whole page white (24.12.2026) -->
									<p>{{ whyNotSignedIn(session.login.error) }}</p>
								</div>
							</div>
						</div>
					</div>

					<div>
						<Input
							v-model="loginForm.email"
							required
							name="email"
							type="text"
							:placeholder="__('Enter your username or email')"
							:label="__('User ID / Email')"
							:disabled="session.login.loading"
						/>
					</div>

					<div>
						<label class="block">
							<span class="mb-2 block text-sm leading-4 text-gray-700">{{
								__("Password")
							}}</span>
							<div class="relative">
								<input
									v-model="loginForm.password"
									required
									name="password"
									:type="showPassword ? 'text' : 'password'"
									:placeholder="__('Enter your password')"
									:disabled="session.login.loading"
									class="form-input block w-full border-gray-400 placeholder-gray-500 pe-10"
								/>
								<button
									type="button"
									@click="showPassword = !showPassword"
									class="absolute inset-y-0 end-0 flex items-center pe-3 text-gray-600 hover:text-gray-800 transition-colors focus:outline-none"
									:disabled="session.login.loading"
									tabindex="-1"
									:aria-label="
										showPassword ? __('Hide password') : __('Show password')
									"
								>
									<FeatherIcon
										:name="showPassword ? 'eye-off' : 'eye'"
										class="h-5 w-5"
										:stroke-width="2"
									/>
								</button>
							</div>
						</label>
					</div>

					<div>
						<!-- //// Neoffice — the button too: 44 px instead of 28 (25.12.2026) -->
						<Button
							:loading="session.login.loading"
							:disabled="!loginAllowed"
							variant="solid"
							class="w-full !h-11 py-2 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:opacity-50"
							type="submit"
						>
							{{ session.login.loading ? __("Signing in...") : __("Sign in") }}
						</Button>
					</div>
				</form>
				<!-- //// Neoffice — by the code of the till, in one press from here too (28.12.2026) -->
				<button v-if="scans" type="button" data-test="scan-the-code" class="mt-3 !h-11 w-full" :class="QUIET" :disabled="session.login.loading" @click="scanning = true">
					{{ __("Scan the code") }}
				</button>
				<CodeScanner v-if="scanning" @opened="openTheCode" @close="scanning = false" />
			</div>
		</div>

		<!-- Shift Opening Dialog -->
		<ShiftOpeningDialog
			v-model="showShiftDialog"
			@shift-opened="handleShiftOpened"
			@dialog-closed="handleDialogClosed"
		/>
	</div>
</template>

<script setup>
import { FeatherIcon } from "frappe-ui";
//// Neoffice — onUnmounted: see the sign-out that waits for the network, below. computed: which way to sign in shows
import { computed, onMounted, onUnmounted, reactive, ref, watch } from "vue";
//// Neoffice — useRoute: the pushes to the till below carry the query string of this page on (see `route`).
import { useRoute, useRouter } from "vue-router";
import { canLogin, currentLoginEnv } from "@/utils/secureLogin";
import ShiftOpeningDialog from "../components/ShiftOpeningDialog.vue";
import { session } from "../data/session";
import { useSessionLock } from "../composables/useSessionLock";
import { cleanupUserSession } from "../utils/sessionCleanup";
//// Neoffice — why the sign-in did not go through
import { whyNotSignedIn } from "../utils/noAnswer";
//// Neoffice — somebody signed out here in a cut: the site is told as soon as it answers, and before a colleague signs in (utils/signOutOwed.js, 25.12.2026)
import { offlineState } from "../utils/offline/offlineState";
import { sendTheSignOut } from "../utils/signOutOwed";
import { ensureCSRFToken } from "../utils/csrf";
import { offlineWorker } from "../utils/offline/workerClient";
import { logger } from "@/utils/logger";
//// Neoffice — signing in by the code shown at the till, and what can wait while somebody types (28.12.2026)
import CodeScanner from "../components/common/CodeScanner.vue";
import CodeSignIn from "../components/common/CodeSignIn.vue";
import { useSignedInMeanwhile } from "../composables/useSignedInMeanwhile";
import { useWork } from "../utils/atWork";
import { QUIET } from "../utils/drawerLook";
import { canScanTheCode, keepSignInWay, signInWay } from "../utils/signInWay";
import { openWhatItOpens } from "../utils/tillCode";

const log = logger.create("Login");

const router = useRouter();
//// Neoffice — the door follows the entry (NeoResto lot 1, task 5). NeoResto's entry route is /pos?mode=restaurant, and the
//// router carries its query string to this page when the visitor is not signed in. The shift dialog here reads the door from
//// this route, and so does the one the till opens later (after a shift closing, from its shift buttons, "Close & Open New"):
//// upstream pushed the till with no query, which dropped the door at the first sign-in and left the restaurant cashier at
//// the usual door for the rest of the session. The three pushes below carry this route's query to the till. Remove them
//// if upstream keeps the query on its pushes.
const route = useRoute();
// Login needs HTTPS (or localhost) unless frontend or backend dev mode is on
const loginAllowed = canLogin(currentLoginEnv());
const { cachePasswordHashFromLogin } = useSessionLock();

const loginForm = reactive({
	email: "",
	password: "",
});

const showShiftDialog = ref(false);
const showPassword = ref(false);

//// Neoffice — by the code or by a password: the way that worked last comes first (utils/signInWay.js). A computer, a shop's till and a page that has no camera keep the form alone.
const scans = canScanTheCode();
const scanning = ref(false);
const byTheCode = computed(() => scans && signInWay.value === "code");

function openTheCode(found) {
	scanning.value = false;
	keepSignInWay("code");
	openWhatItOpens(found);
}

//// Neoffice — nobody is asked to install the till while he signs in (composables/useInstallOffer.js)
useWork(() => loginForm.email || loginForm.password || session.login.loading || showShiftDialog.value);
//// Neoffice — and nobody is asked who he is once the camera of his phone has signed him in, in the browser beside the installed till
useSignedInMeanwhile(() => !session.isLoggedIn && !session.login.loading);

// Reset state when login page mounts
onMounted(async () => {
	// Clear login form
	loginForm.email = "";
	loginForm.password = "";
	showPassword.value = false;

	// Clear any login errors
	if (session.login.error) {
		session.login.reset();
	}

	// Only clear state if user is NOT logged in
	// If user is already logged in (e.g., after successful login), don't clear their session
	if (!session.isLoggedIn) {
		showShiftDialog.value = false;
		await cleanupUserSession();
	}
});

//// Neoffice — see the import above
onUnmounted(offlineState.subscribe(({ isOffline }) => isOffline || session.login.loading || sendTheSignOut()));

//// Neoffice — async, for the wait below
async function submit() {
	if (!loginAllowed || !loginForm.email || !loginForm.password) {
		return;
	}
	await sendTheSignOut(); //// Neoffice — see the import above

	session.login.submit({
		email: loginForm.email.trim(),
		password: loginForm.password,
	});
}

// Watch for successful login
watch(
	() => session.isLoggedIn,
	async (isLoggedIn) => {
		if (isLoggedIn) {
			keepSignInWay("password"); //// Neoffice — see `byTheCode`: a code opens the till by another page
			// Initialize CSRF token after successful login
			try {
				log.info("User logged in, initializing CSRF token...");
				await ensureCSRFToken();

				// Sync CSRF token to worker for background API calls
				if (window.csrf_token) {
					await offlineWorker.setCSRFToken(window.csrf_token);
				}
			} catch (error) {
				log.error("Failed to initialize CSRF token after login:", error);
			}

			// Cache password hash for offline session unlock
			await cachePasswordHashFromLogin(loginForm.password);

			// Show shift opening dialog after successful login
			showShiftDialog.value = true;
		}
	}
);

// Watch for dialog being closed via X button (v-model update)
// When user closes dialog without action, navigate to POSSale
watch(showShiftDialog, (isOpen, wasOpen) => {
	// Only navigate if dialog was open and is now closed, and user is logged in
	if (wasOpen === true && isOpen === false && session.isLoggedIn) {
		//// Neoffice — the door goes on to the till (see `route` above).
		router.push({ name: "POSSale", query: route.query });
	}
});

function handleShiftOpened() {
	// Navigate to POS sale after shift is opened
	//// Neoffice — the door goes on to the till (see `route` above).
	router.push({ name: "POSSale", query: route.query });
}

function handleDialogClosed({ reason }) {
	// Navigate to /pos when dialog is cancelled or resumed
	// "cancelled" means user closed dialog without action
	// "resumed" means user chose to resume existing shift
	// In both cases, navigate to POSSale (existing shift will be active)
	if (reason === "cancelled" || reason === "resumed") {
		//// Neoffice — the door goes on to the till (see `route` above).
		router.push({ name: "POSSale", query: route.query });
	}
}

// Clear error when user starts typing
watch([() => loginForm.email, () => loginForm.password], () => {
	if (session.login.error) {
		session.login.reset();
	}
});
</script>
