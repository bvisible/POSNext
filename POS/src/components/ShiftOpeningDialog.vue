<!--
  BVISIBLE-FORK divergence markers vs upstream BrainWise-DEV/POSNext.
  Each line corresponds to a logical block of fork-specific change in this file.
  Grep the sha7 to find the originating commit via `git log`.
  //// Neoffice — upstream opens every shift on an empty drawer. A Swiss shop leaves a float in
  //// the till overnight, so the dialog asks the server what the previous closing kept back
  //// (pos_next.api.shifts.get_suggested_opening_balance), pre-fills the cash Mode of Payment
  //// with it and says where the figure comes from; the spinner was widened to cover that
  //// second call so the amount cannot change under the cashier's fingers, and the fetch is
  //// best effort so it can never block opening a shift (5783eb27, 2026-03-28).
  //// cash withdrawal at shift closing with suggested opening balance — 5783eb2
-->
<template>
	<!-- //// Neoffice — put away while the closing of the session it found is open, and back after it (25.12.2026). Upstream's closing is a window like this one and opens over it; ours is a drawer that
	     sits under the till's windows (NeoDrawer.vue), so this one covered the count. -->
	<Dialog
		:model-value="open && !showClosingDialog"
		:options="{ title: __('Open POS Shift'), size: step === 2 ? 'lg' : 'xl' }"
		@update:model-value="(shown) => (open = shown)"
	>
		<!-- //// Neoffice — the head of the opening window (design system §6.18): the eyebrow above, the title in Forum, and on the
		     opening balances the title is the question the cashier answers; upstream drew the plain title of frappe-ui. -->
		<template #body-header>
			<div class="mb-5 flex items-start justify-between gap-3" data-test="opening-head">
				<div class="min-w-0">
					<p class="text-[11px] font-semibold uppercase tracking-wider text-gray-500" data-test="opening-eyebrow">
						<!-- //// Neoffice — the question that reopens a closed day is about its closing (23.12.2026). -->
						{{ step === REOPEN ? __("Closing · {0}", [selectedProfile?.name]) : __("Opening · Till") }}
					</p>
					<h3 class="mt-1 text-2xl text-gray-900" style="font-family: Forum, Georgia, serif; font-weight: 400">
						<!-- //// Neoffice — a till with two drawers (francs and euros, asked on 21.12.2026) is asked about both; a person without
						     a cash float (24.12.2026) is asked about none. -->
						{{
							step === REOPEN
								? __("Reopen the closed day?")
								: step !== 2 || /* //// Neoffice — no drawer to ask about without a float (24.12.2026) */ noFloat
								? __("Open POS Shift")
								: cashMethods.length > 1
								? __("How much is in the cash drawers?")
								: __("How much is in the cash drawer?")
						}}
					</h3>
				</div>
				<button
					type="button"
					class="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100"
					:aria-label="__('Close')"
					@click="open = false"
				>
					<svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
						<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
					</svg>
				</button>
			</div>
		</template>
		<template #body-content>
			<div class="flex flex-col gap-6">
				<!-- Step 1: Select POS Profile -->
				<div v-if="step === 1" class="flex flex-col gap-4">
					<div>
						<label class="block text-sm font-medium text-gray-700 mb-2 text-start">
							{{ __("Select POS Profile") }}
						</label>
						<!-- //// Neoffice — cut off from the server there is no till to choose, and it is nobody's settings: the window says that it waits for the network, and goes on by itself (24.12.2026). -->
						<div v-if="waitsForTheNetwork" class="flex flex-col items-center gap-2 py-8 text-center" role="status" data-test="opening-offline">
							<LucideWifiOff class="h-8 w-8 text-amber-600" aria-hidden="true" />
							<p class="font-medium text-gray-900">{{ __("No connection") }}</p>
							<p class="max-w-sm text-sm text-gray-600">
								{{ __("Opening the till needs the network. It goes on by itself when the network is back.") }}
							</p>
						</div>
						<!-- //// Neoffice — v-else-if: see the notice above. -->
						<div v-else-if="profilesResource.loading" class="text-center py-4">
							<div
								class="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"
							></div>
						</div>
						<div
							v-else-if="profilesResource.data && profilesResource.data.length > 0"
							class="grid grid-cols-1 gap-3"
						>
							<div
								v-for="profile in profilesResource.data"
								:key="profile.name"
								@click="selectPosProfile(profile)"
								:class="[
									'p-4 border rounded-lg cursor-pointer transition-all',
									selectedProfile?.name === profile.name
										? 'border-blue-500 bg-blue-50 ring-2 ring-blue-500'
										: 'border-gray-200 hover:border-blue-300 hover:bg-gray-50',
								]"
							>
								<div class="flex justify-between items-start">
									<div class="text-start">
										<h3 class="font-medium text-gray-900">
											{{ profile.name }}
										</h3>
										<p class="text-sm text-gray-500 mt-1">
											{{ profile.company }}
										</p>
									</div>
									<span
										class="text-xs text-gray-500 bg-gray-100 px-2 py-1 rounded"
									>
										{{ profile.currency }}
									</span>
								</div>
							</div>
						</div>
						<div v-else class="text-center py-8 text-gray-500">
							<p>
								{{
									__(
										"No POS Profiles available. Please contact your administrator."
									)
								}}
							</p>
						</div>
					</div>

					<!-- //// Neoffice — not in a cut: the notice above says it, in words of the till and not of the browser. -->
					<div v-if="profilesResource.error && !waitsForTheNetwork" class="rounded-md bg-red-50 p-4">
						<p class="text-sm text-red-800">{{ profilesResource.error }}</p>
					</div>
				</div>

				<!-- Step 2: Enter Opening Balances -->
				<div v-if="step === 2" class="flex flex-col gap-4">
					<!-- //// Neoffice — above the keyboard of a tablet laid down a tab of Chrome leaves 277 px: the till's name makes way for « Open the shift » (28.12.2026). -->
					<div class="mb-4 [@media(max-height:300px)]:hidden" data-test="opening-till">
						<div class="flex items-center justify-between">
							<div class="text-start">
								<h3 class="font-medium text-gray-900">
									{{ selectedProfile?.name }}
								</h3>
								<p class="text-sm text-gray-500">{{ selectedProfile?.company }}</p>
							</div>
							<!-- //// Neoffice — « Change Profile » goes back to the choice of till, which a user who may use one till only never saw (see initDialog): nothing to change, so the button is not offered. Upstream offered it every time. -->
							<Button v-if="!hasOnlyOneProfile" variant="subtle" @click="step = 1">{{
								__("Change Profile")
							}}</Button>
						</div>
					</div>

					<div>
						<!-- //// Neoffice — the spinner must also cover the suggested-balance call: otherwise the -->
						<!-- //// payment list rendered with empty amounts and the suggestion arrived afterwards, so -->
						<!-- //// the cashier saw the field change under their fingers (5783eb27, 2026-03-28 "cash -->
						<!-- //// withdrawal at shift closing with suggested opening balance"). -->
						<div
							v-if="dialogDataResource.loading || suggestedBalanceResource.loading"
							class="text-center py-4"
						>
							<div
								class="inline-block animate-spin rounded-full h-6 w-6 border-b-2 border-blue-600"
							></div>
						</div>

						<!-- //// Neoffice — one field for each cash Mode of Payment, big and proposed from the last closing and editable; the other
						     modes (card, TWINT, a terminal) have no float and open at zero, so they are named under it and not asked for a value.
						     Upstream listed every mode with its own 0.00 field. A till with no cash mode at all keeps a field for each mode. -->
						<div v-else-if="paymentMethods.length > 0" class="flex flex-col gap-5">
							<!-- //// Neoffice — two drawers stand side by side, each in its currency (design validated on 22.12.2026); one under the other on a phone. -->
							<div
								v-if="cashMethods.length"
								class="grid grid-cols-1 gap-4"
								:class="cashMethods.length > 1 ? 'sm:grid-cols-2' : ''"
							>
								<!-- //// Neoffice — ours: one field a cash drawer, in its currency -->
								<div v-for="method in cashMethods" :key="method.name" class="min-w-0" data-test="opening-cash">
									<label
										:for="`opening-${method.name}`"
										class="block text-start text-sm font-medium text-gray-700"
									>
										{{ method.mode_of_payment }}
									</label>
									<div
										class="mt-1 flex items-center gap-3 rounded-lg border border-gray-300 bg-white px-4 py-2 focus-within:border-gray-900"
									>
										<!-- //// Neoffice — the cash amount is a big field in Forum (design validated on 21.12.2026); Enter opens the shift. -->
										<input
											:id="`opening-${method.name}`"
											v-model="openingBalances[method.mode_of_payment]"
											v-bind="cashFieldProps"
											@keydown.enter.prevent="openShift"
										/>
										<!-- //// Neoffice — the currency of this cash mode is written beside its amount. -->
										<span class="text-sm text-gray-500">{{ method.currency_symbol || method.currency }}</span>
									</div>
									<!-- //// Neoffice — says where the pre-filled amount comes from: it is what the previous
									     shift left in the drawer after its closing withdrawal, not something anyone typed
									     (5783eb27, 2026-03-28). -->
									<p
										v-if="suggested[method.mode_of_payment] > 0"
										class="mt-1 text-start text-xs text-gray-500"
										data-test="opening-suggested"
									>
										{{ __("Carried over from the last closing. Editable.") }}
									</p>
								</div>
							</div>
							<!-- //// Neoffice — the rate each currency is taken at for this session (asked on 21.12.2026), changed here by a till manager when it is fixed. -->
							<OpeningRate
								v-for="rate in rates"
								:key="rate.currency"
								:rate="rate"
								:pos-profile="selectedProfile?.name || ''"
								@changed="readRates"
							/>
							<!-- //// Neoffice — and leaves its height to the button once a phone's keyboard is up: in a tab of Chrome « Open the shift » stood under it (28.12.2026). -->
							<div v-if="otherMethods.length" class="[@media(max-height:480px)]:hidden" data-test="opening-other">
								<p class="text-start text-[11px] font-semibold uppercase tracking-wider text-gray-500">
									<!-- //// Neoffice — without a float there is no field above to add to: the heading says why (24.12.2026). -->
									{{ noFloat ? __("No cash float") : __("Also at this till") }}
								</p>
								<div class="mt-2 flex flex-wrap gap-2">
									<span
										v-for="method in otherMethods"
										:key="method.name"
										class="rounded-full border border-gray-200 bg-gray-50 px-3 py-1 text-sm text-gray-700"
									>
										{{ method.mode_of_payment }}
									</span>
								</div>
								<!-- //// Neoffice — says why these modes have no field: they open at zero. -->
								<p class="mt-2 text-start text-xs text-gray-500">
									{{ __("They open at 0.00: nothing to enter.") }}
								</p>
							</div>
						</div>

						<div v-else class="text-center py-4 text-gray-500">
							<p class="text-sm">
								{{ __("No payment methods configured for this POS Profile") }}
							</p>
						</div>
					</div>

					<!-- //// Neoffice — a till closed by mistake is opened again from here, by a till manager (asked on 23.12.2026); upstream has no way back. -->
					<ClosedDay :days="closedDays" @ask="askToReopen" />

					<div v-if="dialogDataResource.error" class="rounded-md bg-red-50 p-4">
						<p class="text-sm text-red-800">{{ dialogDataResource.error }}</p>
					</div>

					<div v-if="createShiftResource.error" class="rounded-md bg-red-50 p-4">
						<p class="text-sm text-red-800">{{ createShiftResource.error }}</p>
					</div>
				</div>

				<!-- //// Neoffice — why the day is reopened, and what it does (23.12.2026). -->
				<ReopenQuestion
					v-if="step === REOPEN"
					v-model:reason="reopening.reason"
					v-model:note="reopening.note"
					:day="reopening.day"
					:error="reopening.error"
					@confirm="reopenTheDay"
				/>

				<!-- Step 3: Resume or Open New -->
				<div v-if="step === 3" class="flex flex-col gap-4">
					<div class="text-center">
						<div
							class="mx-auto flex items-center justify-center h-12 w-12 rounded-full bg-blue-100 mb-4"
						>
							<svg
								class="h-6 w-6 text-blue-600"
								fill="none"
								stroke="currentColor"
								viewBox="0 0 24 24"
							>
								<path
									stroke-linecap="round"
									stroke-linejoin="round"
									stroke-width="2"
									d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
								/>
							</svg>
						</div>
						<h3 class="text-lg font-medium text-gray-900 mb-2">
							{{ __("Existing Shift Found") }}
						</h3>
						<p class="text-sm text-gray-500 mb-6">
							{{
								__(
									"You have an open shift. Would you like to resume it or close it and open a new one?"
								)
							}}
						</p>

						<div v-if="existingShift" class="bg-gray-50 rounded-lg p-4 mb-6">
							<div class="text-sm text-gray-600">
								<!-- //// Neoffice — two plain phrases (28.12.2026). Upstream writes the markup inside them as entities, which Vue reads: what was looked up was never the -->
								<!-- //// phrase of the catalogue, and « POS Profile: » and « Opened: » stayed in English. Drop this when upstream writes plain phrases -->
								<p class="mb-2">
									<strong>{{ __("Till") }}</strong> {{ existingShift.pos_profile?.name }}
								</p>
								<p>
									<strong>{{ __("Session opened at") }}</strong>
									{{ formatDateTime(existingShift.pos_opening_shift?.period_start_date) }}
								</p>
							</div>
						</div>

						<!-- //// Neoffice — on two lines where the card is too narrow (on a phone of 360 px it cut both buttons), and the height of a finger as at the foot (28.12.2026) -->
						<div class="flex flex-wrap gap-3 justify-center max-xl:[&>button]:h-11">
							<Button variant="solid" theme="blue" @click="resumeShift">
								{{ __("Resume Shift") }}
							</Button>
							<Button
								variant="subtle"
								theme="gray"
								@click="closeAndOpenNew"
								:disabled="closingExistingShift"
							>
								{{ __("Close & Open New") }}
							</Button>
						</div>
					</div>
				</div>
			</div>
		</template>

		<template #actions>
			<div class="flex justify-between w-full">
				<!-- //// Neoffice — the Back button is not offered to a user who may use one till only: the dialog opens straight on that till's opening balances (see initDialog), so there is no choice step to go back to. Upstream offered it from the second step on. -->
				<Button
					v-if="step === 2 && !hasOnlyOneProfile"
					variant="subtle"
					@click="step--"
				>
					{{ __("Back") }}
				</Button>
				<div v-else></div>

				<!-- //// Neoffice — `items-center`, and the way back in the size next to the ink button's: upstream's 28 px one hung 5 px
				     higher than ours (25.12.2026). On a tablet and a phone they have the height of a finger (28.12.2026). -->
				<div class="flex items-center gap-2 max-xl:[&>button]:h-11">
					<!-- //// Neoffice — the two answers to « Reopen the closed day? » (23.12.2026): back to the opening, or the action in ink. -->
					<Button v-if="step === REOPEN" variant="subtle" size="md" :disabled="reopening.busy" @click="step = 2">
						{{ __("Back") }}
					</Button>
					<button
						v-if="step === REOPEN"
						type="button"
						class="inline-flex items-center justify-center gap-2 rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-gray-900 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
						:disabled="!canReopen"
						data-test="reopen-confirm"
						@click="reopenTheDay"
					>
						{{ __("Reopen the day") }}
						<!-- //// Neoffice — the key that does the same, from the note. -->
						<kbd class="rounded bg-white/20 px-1.5 py-0.5 text-xs font-medium">↵</kbd>
					</button>
					<!-- //// Neoffice — `v-if`: the question above has its own way back; upstream always shows Cancel. -->
					<Button
						v-if="step !== REOPEN"
						variant="subtle"
						size="md"
						@click="closeDialog('cancelled')"
						:disabled="createShiftResource.loading"
					>
						{{ __("Cancel") }}
						<!-- //// Neoffice — the key that does the same is written on the button (design system §6.18). -->
						<kbd v-if="step === 2" class="ms-1.5 rounded bg-gray-200 px-1.5 py-0.5 text-xs font-medium">Esc</kbd>
					</Button>
					<Button
						v-if="step === 1"
						variant="solid"
						theme="blue"
						@click="nextStep"
						:disabled="!selectedProfile"
					>
						{{ __("Next") }}
					</Button>
					<!-- //// Neoffice — the action of the opening balances is in ink and named by its verb, with its key written on it
					     (design system §6.18); upstream drew the blue frappe-ui button. -->
					<button
						v-if="step === 2"
						ref="openButton"
						type="button"
						class="inline-flex items-center justify-center gap-2 rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-gray-900 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
						:disabled="createShiftResource.loading"
						@click="openShift"
					>
						{{ __("Open Shift") }}
						<!-- //// Neoffice — the key that does the same is written on the action. -->
						<kbd class="rounded bg-white/20 px-1.5 py-0.5 text-xs font-medium">↵</kbd>
					</button>
				</div>
			</div>
		</template>
	</Dialog>

	<ShiftClosingDialog
		v-if="existingShift"
		v-model="showClosingDialog"
		:opening-shift="existingShift?.pos_opening_shift?.name"
		@shift-closed="handleExistingShiftClosed"
	/>
</template>

<script setup>
//// Neoffice — upstream also imported `Input`: the cash field is a plain input now (see cashFieldProps).
import { Button, Dialog } from "frappe-ui";
import { createResource } from "frappe-ui";
import { computed, nextTick, ref, watch } from "vue";
//// Neoffice — the door the cashier came through is read from the route (NeoResto lot 1, task 5, see fetchProfiles).
import { useRoute } from "vue-router";
import { doorOf } from "@/utils/neoresto";
import { useShift } from "../composables/useShift";
import { useFormatters } from "../composables/useFormatters";
//// Neoffice — the rate of the session, for a till that takes another currency (asked on 21.12.2026).
import { call } from "@/utils/apiWrapper";
import OpeningRate from "./OpeningRate.vue";
//// Neoffice — a day closed by mistake, opened again (asked on 23.12.2026).
import ClosedDay from "./ClosedDay.vue";
import ReopenQuestion from "./ReopenQuestion.vue";
import { failureSentence } from "@/utils/ticketCorrection";
import { useToast } from "../composables/useToast";
//// Neoffice — the window that waits for the network (24.12.2026).
import { useTheNetwork } from "@/composables/useTheNetwork";
import LucideWifiOff from "~icons/lucide/wifi-off";
import ShiftClosingDialog from "./ShiftClosingDialog.vue";
import { useClosingRule } from "@/composables/useClosingRule"; //// Neoffice — see closeAndOpenNew

const props = defineProps({
	modelValue: Boolean,
	//// Neoffice — opened from the end of a session (SessionEndDrawer.vue, 28.12.2026): its till is chosen already (`profile`); a person without a float opens in one tap (`atOnce`); or
	//// the day of that closing is opened again (`reopen`, its name).
	profile: { type: String, default: "" },
	atOnce: Boolean,
	reopen: { type: String, default: "" },
});

const emit = defineEmits(["update:modelValue", "shift-opened", "dialog-closed"]);

const open = computed({
	get: () => props.modelValue,
	set: (value) => emit("update:modelValue", value),
});

const { createOpeningShift, getOpeningDialogData, checkOpeningShift } = useShift();
const { formatDateTime } = useFormatters();

const step = ref(1);
//// Neoffice — the step that asks why a closed day is opened again, beside upstream's three (23.12.2026).
const REOPEN = "reopen";
const selectedProfile = ref(null);
//// Neoffice — the button that opens the shift, focused when no amount field takes the Enter key (24.12.2026).
const openButton = ref(null);
const openingBalances = ref({});
const existingShift = ref(null);
const showClosingDialog = ref(false);
const closingExistingShift = ref(false);
const restartProfileName = ref(null);
//// Neoffice — what the last closing left in the drawer, and for which Mode of Payment
//// (5783eb27, 2026-03-28). In each drawer since 22.12.2026, by Mode of Payment and in the drawer's currency: the second one was forgotten.
const suggested = ref({});
const suggestedCashMode = ref("");
//// Neoffice — the currencies this till takes besides its own, each with the rate a session opened now takes (pos_next.currency_drawers).
const rates = ref([]);

// Get POS Profiles
const profilesResource = createResource({
	url: "pos_next.api.pos_profile.get_pos_profiles",
	auto: false,
});

//// Neoffice — upstream offered every till of the user. NeoResto's button opens /pos?mode=restaurant, the restaurant door,
//// which offers the restaurant's tills; the usual entry offers the others (NeoResto lot 1, task 5). This dialog sits on the
//// login page and on the till, so it reads the door from the route it is in (the router keeps the query string on the way
//// to the login), each time it asks for the list and not once and for all: the page may move from one door to the other
//// while the dialog stays mounted. The request has no cache key on purpose, as a key would keep the answer of one door
//// and serve it at the other. The usual door sends an explicit {}: a bare fetch() replays the params of the last request.
const route = useRoute();
function fetchProfiles() {
	const door = doorOf(route);
	return profilesResource.fetch(door ? { mode: door } : {});
}

// Get dialog data (payment methods)
const dialogDataResource = createResource({
	url: "pos_next.api.shifts.get_opening_dialog_data",
	auto: false,
});

//// Neoffice — upstream opens every shift at zero. A Swiss shop leaves a float in the
//// till overnight, so we ask the server what the last closing kept back and propose it
//// (5783eb27, 2026-03-28 "cash withdrawal at shift closing with suggested opening
//// balance").
// Get suggested opening balance from last closing shift
const suggestedBalanceResource = createResource({
	url: "pos_next.api.shifts.get_suggested_opening_balance",
	auto: false,
});

// Create shift resource
const createShiftResource = createOpeningShift;

//// Neoffice — see initDialog: one till offered means no choice to make, and no step to go back to.
const hasOnlyOneProfile = computed(() => profilesResource.data?.length === 1);

// Computed payment methods for selected profile
const paymentMethods = computed(() => {
	if (!dialogDataResource.data || !selectedProfile.value) return [];

	return (dialogDataResource.data.payments_method || []).filter(
		(method) => method.parent === selectedProfile.value.name
	);
});

//// Neoffice — what the cash field is: a number in Forum, big (design validated on 21.12.2026).
const cashFieldProps = {
	type: "number",
	inputmode: "decimal",
	placeholder: "0.00",
	step: "0.01",
	min: "0",
	class: "w-full border-0 bg-transparent p-0 text-3xl text-gray-900 focus:outline-none focus:ring-0",
	style: "font-family: Forum, Georgia, serif",
};

//// Neoffice — a person this till lists without a cash float (a waiter whose takings go to the till) is asked for no amount (24.12.2026,
//// pos_next/cash_float.py): every mode is named as opening at 0.00.
const noFloat = computed(() =>
	Boolean(
		(dialogDataResource.data?.pos_profiles_data || []).find(
			(till) => till.name === selectedProfile.value?.name
		)?.no_cash_float
	)
);

//// Neoffice — the modes that get a field: the cash ones (type Cash, flagged by the server, or the one the last closing proposed an
//// amount for); the others are only named. A till with no cash mode keeps a field for each of its modes, as upstream did.
const cashMethods = computed(() => {
	if (noFloat.value) return [];
	const all = paymentMethods.value;
	const cash = all.filter(
		(method) => method.is_cash || method.mode_of_payment === suggestedCashMode.value
	);
	return cash.length ? cash : all;
});
const otherMethods = computed(() =>
	paymentMethods.value.filter((method) => !cashMethods.value.includes(method))
);

// Watch dialog open state
// Use { immediate: true } to ensure initDialog runs even when
// the component mounts with open already true (e.g., after logout with dialog open)
watch(
	open,
	(isOpen) => {
		if (isOpen) {
			initDialog();
		} else {
			resetDialog();
		}
	},
	{ immediate: true }
);

watch(showClosingDialog, (isOpen) => {
	closingExistingShift.value = isOpen;
	if (!isOpen && existingShift.value) {
		restartProfileName.value = null;
	}
});

//// Neoffice — the opening of a till that is cut off (asked on 24.12.2026): the tills cannot be read, so the window waits for the network and starts again by itself. A window the cashier had
//// already begun is left as it is.
const offline = useTheNetwork();
const waitsForTheNetwork = computed(() => offline.value && step.value === 1 && !profilesResource.data);
watch(offline, (isOffline, wasOffline) => {
	if (wasOffline && !isOffline && open.value && step.value === 1 && !profilesResource.data) initDialog();
});

//// Neoffice — see `profile` above
const tillOfTheEnd = () => props.profile && profilesResource.data?.find((one) => one.name === props.profile);
async function initDialog() {
	step.value = 1;
	selectedProfile.value = null;
	existingShift.value = null;
	openingBalances.value = {};
	dialogDataResource.reset();

	try {
		// Await profile fetch to ensure data is loaded before proceeding
		//// Neoffice — the tills of the door the cashier came through (see fetchProfiles).
		await fetchProfiles();

		// Check if user already has an open shift
		const checkResult = await checkOpeningShift.fetch();
		if (checkResult) {
			existingShift.value = checkResult;
			step.value = 3;
		//// Neoffice — or its till is chosen already: see `profile` above
		} else if (hasOnlyOneProfile.value || tillOfTheEnd()) {
			//// Neoffice — a user who may use one till only has nothing to choose: the dialog goes straight to the opening
			//// balances of that till (asked on 13.12.2026, « s'il n'y a qu'une caisse, il ne faut pas devoir choisir »). With
			//// several tills the choice stays. Upstream always opened on the choice of the till.
			selectedProfile.value = tillOfTheEnd() || profilesResource.data[0]; //// Neoffice — see `profile` above
			await nextStep();
		}
	} catch (error) {
		console.error("Error initializing shift dialog:", error);
		// Error will be displayed via profilesResource.error in the UI
	}
}

function resetDialog() {
	step.value = 1;
	selectedProfile.value = null;
	openingBalances.value = {};
	existingShift.value = null;
	profilesResource.reset();
	dialogDataResource.reset();
	createShiftResource.reset();
}

function selectPosProfile(profile) {
	selectedProfile.value = profile;
}

async function nextStep() {
	if (step.value === 1 && selectedProfile.value) {
		await dialogDataResource.fetch();
		//// Neoffice — what the drawers are proposed with and the rate of the session, read together (see below).
		//// Neoffice — and the day just closed, which a till manager may reopen (23.12.2026).
		await Promise.all([proposeTheDrawers(), readRates(), readClosedDays()]);
		//// Neoffice — see `reopen` and `atOnce` above; a day that cannot be opened again any more says why in the list of this window
		const day = props.reopen && closedDays.value.find((one) => one.closing === props.reopen && !one.refused);
		if (day) return askToReopen(day);
		step.value = 2;
		if (props.atOnce && noFloat.value) return openShift(); //// Neoffice — see `atOnce` above
		//// Neoffice — Enter opens the shift from the amount field; without one, the button holds the focus (24.12.2026).
		if (noFloat.value) {
			await nextTick();
			openButton.value?.focus();
		}
	}
}

//// Neoffice — added block (asked on 23.12.2026): a day closed by mistake is given back to its person, with a reason, by a till manager, as long
//// as nobody opened the till since. The server holds the rule (pos_next/reopening.py); without its answer the till opens as usual.
const { showSuccess } = useToast();
const closedDays = ref([]);
const reopening = ref({});
async function readClosedDays() {
	closedDays.value = [];
	try {
		const answer = await call("pos_next.reopening.get_the_closed_day", {
			pos_profile: selectedProfile.value.name,
		});
		closedDays.value = answer?.message ?? answer ?? [];
	} catch {
		// Nothing to reopen is not a reason to keep the till closed
	}
}
function askToReopen(day) {
	reopening.value = { day, reason: "", note: "", error: "", busy: false };
	step.value = REOPEN;
}
const canReopen = computed(() => {
	const { reason, note, busy } = reopening.value;
	return Boolean(!busy && reason && (reason !== "Other" || note.trim()));
});
async function reopenTheDay() {
	if (!canReopen.value) return;
	const { day, reason, note } = reopening.value;
	reopening.value.busy = true;
	reopening.value.error = "";
	try {
		await call("pos_next.reopening.reopen_the_day", {
			closing_shift: day.closing,
			reason,
			note,
		});
	} catch (error) {
		reopening.value.error = failureSentence(error, __("The day could not be reopened."));
		reopening.value.busy = false;
		return;
	}
	if (day.mine) {
		// The session is the person's own: the till goes on with it, as « Resume Shift » does
		await checkOpeningShift.fetch();
		resumeShift();
		return;
	}
	showSuccess(__("The day of {0} is open again.", [day.person]));
	await readClosedDays();
	step.value = 2;
}

//// Neoffice — pre-fills the opening balance of each cash drawer from the last closing. Best effort: a
//// failure here must never stop the cashier from opening the shift, hence the silent
//// catch (5783eb27, 2026-03-28). A function of its own since 22.12.2026: a shift opened right after the closing of the former one skipped it.
async function proposeTheDrawers() {
	suggested.value = {};
	suggestedCashMode.value = "";
	try {
		const result = await suggestedBalanceResource.submit({
			pos_profile: selectedProfile.value.name,
		});
		if (!result) return;
		suggestedCashMode.value = result.cash_mode_of_payment || "";
		suggested.value = result.by_mode || {
			[suggestedCashMode.value]: result.suggested_amount || 0,
		};
		for (const [mode, amount] of Object.entries(suggested.value)) {
			if (mode && amount > 0) openingBalances.value[mode] = amount;
		}
	} catch {
		//// Neoffice — best effort (see above).
		// Suggestion is optional, don't block opening
	}
}

//// Neoffice — asked only for a till with a drawer in another currency. The server writes the rate on the session by itself: without this
//// answer the shift opens all the same, the line is only not shown.
async function readRates() {
	//// Neoffice — no float, no rate to say (24.12.2026).
	const foreign = !noFloat.value && paymentMethods.value.some((method) => method.currency_symbol);
	if (!foreign) {
		rates.value = [];
		return;
	}
	try {
		const answer = await call("pos_next.currency_drawers.get_opening_rates", {
			pos_profile: selectedProfile.value.name,
		});
		rates.value = answer?.message ?? answer ?? [];
	} catch {
		rates.value = [];
	}
}

async function openShift() {
	if (!selectedProfile.value) return;

	// Prepare balance details
	const balance_details = paymentMethods.value.map((method) => ({
		mode_of_payment: method.mode_of_payment,
		//// Neoffice — what was typed for another till is not sent for one without a float (24.12.2026).
		opening_amount: noFloat.value ? 0 : Number.parseFloat(openingBalances.value[method.mode_of_payment] || 0),
	}));

	try {
		await createShiftResource.submit({
			pos_profile: selectedProfile.value.name,
			company: selectedProfile.value.company,
			balance_details,
		});

		emit("shift-opened");
		closeDialog("shift-opened");
	} catch (error) {
		console.error("Error opening shift:", error);
	}
}

function resumeShift() {
	emit("shift-opened");
	closeDialog("resumed");
}

//// Neoffice — the same rule as « Close Shift », for the session found open (composables/useClosingRule.js, 25.12.2026). Upstream opens the closing without looking at what waits on the device: an expense
//// paid from the drawer was in none of its figures, and could no longer be booked.
const { readyToClose } = useClosingRule();
async function closeAndOpenNew() {
	//// Neoffice — `closingExistingShift`: a second press while the sales that wait are sent
	if (!existingShift.value?.pos_opening_shift?.name || closingExistingShift.value) {
		return;
	}

	//// Neoffice — see above. The window may have been left, or started again, meanwhile
	const found = existingShift.value;
	closingExistingShift.value = true;
	const ready = await readyToClose(found.pos_opening_shift.name).finally(() => {
		closingExistingShift.value = false;
	});
	if (!ready || !open.value || existingShift.value !== found) return;

	restartProfileName.value = existingShift.value.pos_profile?.name || null;
	showClosingDialog.value = true;
}

function closeDialog(reason) {
	open.value = false;
	emit("dialog-closed", { reason });
}

async function handleExistingShiftClosed() {
	showClosingDialog.value = false;
	const profileToRestore = restartProfileName.value;
	restartProfileName.value = null;
	existingShift.value = null;
	step.value = 1;
	openingBalances.value = {};

	await checkOpeningShift.fetch();

	if (!profilesResource.data || profilesResource.data.length === 0) {
		//// Neoffice — the tills of the door the cashier came through (see fetchProfiles).
		await fetchProfiles();
	}

	if (profileToRestore) {
		const matchedProfile = profilesResource.data?.find(
			(profile) => profile.name === profileToRestore
		);

		if (matchedProfile) {
			selectedProfile.value = matchedProfile;
			await dialogDataResource.fetch();
			//// Neoffice — the drawers just counted are proposed, with the rate of the session, as at any opening (see nextStep).
			await Promise.all([proposeTheDrawers(), readRates(), readClosedDays()]);
			step.value = 2;
		}
	}
}
</script>
