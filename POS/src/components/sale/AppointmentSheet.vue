<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The sheet of an appointment (NeoSalon, step 2, lot G4, plan « Le mode salon de la caisse », board 3): who, when, what, how much, and the -->
	<!-- //// gestures of the salon mode (start, pause, finish, collect, move, cancel). It offers only what `can` says, and keeps a gesture the site does not have off the screen; one filled button, the one -->
	<!-- //// the person almost always makes at this point. It never shows a cost, a margin or a name the cashier may not read: the site decides, the sheet displays. -->
	<aside class="flex h-full min-h-0 flex-col bg-white dark:bg-gray-900" data-test="appointment-sheet" :aria-label="__('Appointment')">
		<div class="flex items-center gap-3 px-4 py-3">
			<button type="button" data-test="sheet-close" class="inline-flex h-11 items-center gap-1 rounded-lg px-2 text-sm text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800" @click="emit('close')">
				<svg class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="m15 18-6-6 6-6" /></svg>
				{{ __("Agenda", null, "Schedule") }}
			</button>
			<span class="flex-1" />
			<span class="rounded-full px-3 py-1 text-xs font-medium" :class="PILLS[stands]" data-test="sheet-state">{{ stateText }}</span>
		</div>

		<div class="flex-1 min-h-0 overflow-y-auto">
			<!-- Booked before the salon closed that day, and not begun: nothing cancels it by itself, the cashier decides with the customer -->
			<div v-if="stands === 'to_handle'" class="mx-4 mt-3 mb-1 rounded-lg bg-yellow-50 px-3 py-2 text-sm text-yellow-900 dark:bg-yellow-400/15 dark:text-yellow-100" data-test="sheet-to-handle">
				{{ appointment.to_handle === "away" ? __("The person is away that day. Nothing is cancelled by itself: move this appointment to another person or day, or cancel it with the customer.") : __("This day is closed. Nothing is cancelled by itself: move this appointment, or cancel it with the customer.") }}
			</div>
			<div class="flex flex-col gap-0.5 border-t border-gray-100 px-4 py-3 dark:border-gray-800">
				<b dir="auto" class="text-3xl leading-tight text-gray-900 dark:text-gray-100" style="font-family: Forum, Georgia, serif" data-test="sheet-customer">{{ appointment.customer_name || __("Walk-in") }}</b>
				<span class="text-sm text-gray-500 dark:text-gray-400">{{ whenText }}</span>
				<!-- //// Neoffice — booked on the phone by a name and a number (29.12.2026): who they are is asked before the appointment is collected -->
				<span v-if="appointment.noted" dir="auto" class="text-sm text-gray-900 dark:text-gray-100" data-test="sheet-noted">{{ [__("Not a customer yet"), appointment.noted.phone].filter(Boolean).join(" · ") }}</span>
			</div>

			<div class="flex flex-col gap-2 border-t border-gray-100 px-4 py-3 dark:border-gray-800">
				<div class="text-xs font-semibold uppercase tracking-wider text-gray-500">{{ __("Services") }}</div>
				<div v-for="(step, at) in wholeSteps" :key="at" class="flex flex-wrap items-center gap-x-3 text-[15px]" :data-test="`sheet-step-${at}`">
					<span class="w-11 flex-none text-xs tabular-nums text-gray-500">{{ hourOf(step.starts_at) }}</span>
					<span class="flex-1" :class="step.variant ? 'min-w-[7.5rem]' : 'min-w-0'">
						<!-- //// Neoffice — « Balayage — Cheveux mi-longs »: beside the person's name, the length was the part cut off, on one line and on a phone on two: the name is whole, in a width it can be read in, and a long name of a person goes under it (24.12.2026) -->
						<span dir="auto" class="text-gray-900 dark:text-gray-100" :class="step.variant ? 'block break-words' : 'block truncate'" :data-test="`sheet-name-${at}`">{{ step.label || step.item_code }}</span>
						<span v-if="optionsText(step)" class="block truncate text-xs text-gray-500">{{ optionsText(step) }}</span>
					</span>
					<span v-if="step.sales_person" :data-test="`sheet-person-${at}`" class="ms-auto inline-flex flex-none items-center gap-2 rounded-full bg-gray-100 py-0.5 pe-3 ps-1 text-[13px] font-medium text-gray-900 dark:bg-gray-700 dark:text-gray-100">
						<span class="flex h-[22px] w-[22px] items-center justify-center rounded-full text-[10px] font-bold text-white" :style="{ background: colorOfStep(step, store.people) }" aria-hidden="true">{{ initialsOf(step.sales_person_name || step.sales_person) }}</span>
						{{ step.sales_person_name || step.sales_person }}
					</span>
					<span v-else class="ms-auto inline-flex flex-none items-center rounded-full border border-dashed border-gray-400 px-3 py-0.5 text-[13px] text-gray-600 dark:text-gray-300">{{ __("To assign") }}</span>
					<!-- //// Neoffice — the variant of the service, changed where it is read: she booked « short hair » and comes with long hair (24.12.2026); on a row of its own, under the name: beside her name it wrapped on four lines -->
					<div v-if="store.capabilities.variant && step.variant?.change" class="w-full ps-14">
						<button type="button" :data-test="`sheet-variant-${at}`" class="-ms-2 inline-flex min-h-[44px] max-w-full items-center rounded-lg px-2 text-start text-sm font-medium text-gray-700 underline underline-offset-2 hover:bg-gray-100 disabled:opacity-50 dark:text-gray-200 dark:hover:bg-gray-800" :disabled="busy || waitsForTheNetwork('variant')" @click="openTheVariants(step)">{{ __("{0}: change", [step.variant.title]) }}</button>
					</div>
				</div>
			</div>

			<!-- //// Neoffice — the customer's file, read only (voie 4, 19.11.2026): her last colour formula, her allergy test and her agreement for health data; never the health remarks, the photos or what a test found -->
			<div v-if="customerFile" class="flex flex-col gap-1 border-t border-gray-100 px-4 py-3 text-sm dark:border-gray-800" data-test="sheet-file">
				<div class="text-xs font-semibold uppercase tracking-wider text-gray-500">{{ __("Customer file") }}</div>
				<div v-if="customerFile.formula" class="flex flex-col gap-0.5" data-test="sheet-file-formula">
					<div class="text-gray-900 dark:text-gray-100"><b dir="auto">{{ customerFile.formula.service || __("Last formula") }}</b><span v-if="customerFile.formula.applied_on" class="text-gray-500"> · {{ dayText(customerFile.formula.applied_on) }}</span></div>
					<div v-if="customerFile.formula.formula" dir="auto" class="whitespace-pre-line text-gray-700 dark:text-gray-200">{{ customerFile.formula.formula }}</div>
					<div v-if="formulaMeta" class="text-xs text-gray-500">{{ formulaMeta }}</div>
					<div v-if="customerFile.formula.remark" dir="auto" class="text-xs text-gray-500">{{ customerFile.formula.remark }}</div>
				</div>
				<div v-else-if="customerFile.allergy" class="text-gray-500" data-test="sheet-file-no-formula">{{ __("No colour formula on file.") }}</div>
				<div v-if="allergyText" :class="customerFile.allergy.state === 'due' || customerFile.allergy.state === 'none' ? 'font-semibold text-amber-700 dark:text-amber-300' : 'text-gray-700 dark:text-gray-200'" data-test="sheet-file-allergy">{{ allergyText }}</div>
				<div :class="customerFile.agreement.state === 'given' ? 'text-gray-700 dark:text-gray-200' : 'text-gray-500'" data-test="sheet-file-agreement">{{ agreementText }}</div>
			</div>

			<!-- //// Neoffice — the cabin (NeoSalon, cabins level 2, 16.11.2026): where the care is, and the cabins it could be put in. The reservation decides what is free and why not; it asks again, under its locks, when the cashier chooses. -->
			<div v-if="cabinInfo.cabin || cabinInfo.needs" class="flex flex-col gap-2 border-t border-gray-100 px-4 py-3 dark:border-gray-800" data-test="sheet-cabin-section">
				<div class="text-xs font-semibold uppercase tracking-wider text-gray-500">{{ __("Cabin") }}</div>
				<div class="flex items-center gap-3">
					<span v-if="cabinInfo.cabin" class="inline-flex min-w-0 flex-1 items-center gap-2 text-[15px] text-gray-900 dark:text-gray-100" data-test="sheet-cabin-current">
						<span class="h-3 w-3 flex-none rounded-full border border-gray-300 dark:border-gray-600" :style="{ background: cabinInfo.cabin.color || 'transparent' }" aria-hidden="true" />
						<span dir="auto" class="truncate">{{ cabinInfo.cabin.label }}</span>
					</span>
					<span v-else class="inline-flex flex-none items-center rounded-full border border-dashed border-gray-400 px-3 py-0.5 text-[13px] text-gray-600 dark:text-gray-300" data-test="sheet-cabin-to-place">{{ __("To place") }}</span>
					<select v-if="cabinOptions.length && can.move" :value="cabinInfo.cabin ? cabinInfo.cabin.name : ''" :disabled="cabinBusy" data-test="sheet-cabin" :aria-label="__('Cabin')" class="min-h-[44px] min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-3 text-[15px] dark:border-gray-600 dark:bg-gray-800" @change="changeTheCabin($event)">
						<option v-if="!cabinInfo.cabin" value="" disabled>{{ __("Choose a cabin") }}</option>
						<option v-for="option in cabinOptions" :key="option.name" :value="option.name" :disabled="!option.free && !option.current" :data-test="`sheet-cabin-${option.name}`">{{ option.label }}{{ option.free || option.current ? "" : ` — ${whyNotCabin(option.why)}` }}</option>
					</select>
				</div>
			</div>

			<div v-if="showsTime" class="flex flex-col gap-1 border-t border-gray-100 px-4 py-3 text-sm dark:border-gray-800" data-test="sheet-time">
				<div class="text-xs font-semibold uppercase tracking-wider text-gray-500">{{ __("Time") }}</div>
				<div class="flex items-baseline justify-between">
					<span class="text-gray-600 dark:text-gray-300" data-test="sheet-time-text">{{ manySteps ? stepsDoneText : clockText }}</span>
					<b class="text-xl tabular-nums text-gray-900 dark:text-gray-100" data-test="sheet-active-time">{{ activeTimeOf(appointment.clock.active_seconds) }}</b>
				</div>
				<!-- //// Neoffice — a clock nobody stopped (the time lane stops it at closing time, at the planned length): the length above is an estimate, and the sheet says so (voie 4, 19.11.2026) -->
				<div v-if="!manySteps && appointment.clock.estimated" class="text-xs text-gray-500" data-test="sheet-estimated"><b>{{ __("Duration estimated") }}</b> · {{ __("Nobody stopped the clock: this is the planned length, not a measure.") }}</div>
				<!-- Only when another appointment of the same person took the time (the clock says which): a pause pressed on this one has nothing to explain -->
				<div v-if="!manySteps && appointment.clock.state === 'paused' && appointment.clock.paused_by" class="text-xs text-gray-500" data-test="sheet-paused-by">{{ __("In pause: the time runs on the other appointment.") }}</div>
				<!-- //// Neoffice — an appointment done in several times has a clock per step (NeoSalon, voie 4, 19.11.2026): each step says where it stands, how long it has really run, and carries the gestures of its own that THIS cashier may make (the site decides: `can_time`). The pose, where nobody works, has no clock. -->
				<div v-if="manySteps" class="mt-1 flex flex-col gap-2" data-test="sheet-step-times">
					<template v-for="(step, at) in wholeSteps" :key="at">
					<div class="flex flex-wrap items-center gap-x-3 gap-y-2" :data-test="`sheet-step-time-${at}`">
						<span class="min-w-[9rem] flex-1">
							<span dir="auto" class="block break-words text-[15px] text-gray-900 dark:text-gray-100">{{ step.label || step.item_code }}</span>
							<span class="block text-xs text-gray-500" :data-test="`sheet-step-clock-${at}`">{{ stepClockText(step) }}</span>
						</span>
						<b class="flex-none text-base tabular-nums text-gray-900 dark:text-gray-100" :data-test="`sheet-step-active-time-${at}`">{{ activeTimeOf(step.clock?.active_seconds) }}</b>
						<button v-for="gesture in stepGestures(step)" :key="gesture.key" type="button" :data-test="`sheet-step-${gesture.key}-${at}`" class="min-h-[44px] flex-none rounded-xl border border-gray-300 px-3 text-[15px] font-medium text-gray-900 disabled:opacity-50 dark:border-gray-500 dark:text-gray-100" :disabled="busy || waitsForTheNetwork(gesture.key)" @click="gesture.run ? gesture.run() : timeGesture(gesture.key, step.booking)">{{ gesture.label }}</button>
					</div>
					<!-- The wait between two steps (a colour that sets: nobody works on it and the person is free): said, with no clock -->
					<div v-if="waitAfter(at)" class="text-xs text-gray-500" :data-test="`sheet-wait-${at}`">{{ waitAfter(at) }}</div>
					</template>
				</div>
			</div>

			<div class="flex flex-col gap-1.5 border-t border-gray-100 px-4 py-3 text-[15px] dark:border-gray-800">
				<div class="flex justify-between"><span class="text-gray-600 dark:text-gray-300">{{ __("Announced") }}</span><b>{{ money(appointment.amount) }}</b></div>
				<!-- //// Neoffice — where the money came in (maintenance#2798): a sale the till validated was collected at the till, the rest was paid ahead online -->
				<div v-if="appointment.paid_amount > 0" class="flex justify-between text-green-700 dark:text-green-300" data-test="sheet-paid">
					<span>{{ appointment.paid_at_the_till ? __("Collected at the till") : __("Already paid online") }}</span><b>− {{ money(appointment.paid_amount) }}</b>
				</div>
				<div v-if="appointment.invoice && appointment.state === 'paid'" class="text-xs text-gray-500" data-test="sheet-invoice">{{ __("Invoice {0}", [appointment.invoice]) }}</div>
				<!-- //// Neoffice — billed from its booking when it came back (26.12.2026): the customer pays that invoice, the till says why it offers nothing. -->
				<div v-if="appointment.on_invoice" class="text-xs text-gray-500" data-test="sheet-on-invoice">{{ __("Billed on invoice {0}: it is paid on that invoice, not at the till.", [appointment.on_invoice]) }}</div>
				<!-- //// Neoffice — only where the till collects it: on a paid appointment there is nothing left to collect (12.11). -->
				<div v-if="can.collect" class="text-xs text-gray-500" data-test="sheet-reprice">{{ announcedPrice ? __("The price announced at booking is collected.") : __("The till prices the services again at today's prices when you collect.") }}</div>
			</div>
		</div>

		<div class="flex flex-col gap-2 border-t border-gray-100 px-4 py-3 dark:border-gray-800" data-test="sheet-gestures">
			<!-- //// Neoffice — offline, what needs the site waits and says so (the tester's replay of the offline till, 19.11.2026): collecting still works, the sale replaces the draft when the network is back -->
			<p v-if="offline && claimable" class="text-sm text-gray-600 dark:text-gray-300" data-test="sheet-claim-needs-network">{{ __("Taking an appointment needs the network.") }}</p>
			<p v-else-if="offline && (primary || secondary.length)" class="text-sm text-gray-600 dark:text-gray-300" data-test="sheet-needs-network">{{ __("No network: the appointment can be collected, the other gestures wait for it.") }}</p>
			<!-- //// Neoffice — nobody has this appointment: what taking it does, said before the button (neoffice-maintenance#3185) -->
			<p v-if="claimable" class="text-sm text-gray-600 dark:text-gray-300" data-test="sheet-claim-note">{{ __("Nobody has this appointment yet. Take it to work on it: it becomes yours alone.") }}</p>
			<button v-if="primary" type="button" :data-test="`sheet-${primary.key}`" class="min-h-[52px] rounded-xl bg-gray-900 text-base font-semibold text-white disabled:opacity-60 dark:bg-gray-100 dark:text-gray-900" :disabled="busy || primary.off || waitsForTheNetwork(primary.key)" @click="primary.run()">{{ primary.label }}</button>
			<div class="grid gap-2" :style="{ gridTemplateColumns: `repeat(auto-fit, minmax(7.5rem, 1fr))` }">
				<button v-for="gesture in secondary" :key="gesture.key" type="button" :data-test="`sheet-${gesture.key}`" class="min-h-[48px] rounded-xl border px-2 text-[15px] font-medium disabled:opacity-50" :class="gesture.danger ? 'border-red-200 text-red-700 dark:border-red-400/40 dark:text-red-300' : 'border-gray-300 text-gray-900 dark:border-gray-500 dark:text-gray-100'" :disabled="busy || gesture.off || waitsForTheNetwork(gesture.key)" @click="gesture.run()">{{ gesture.label }}</button>
			</div>
		</div>
		<AppointmentVariantDialog v-if="variantStep" v-model="variantShown" :appointment="appointment" :step="variantStep" />
		<!-- //// Neoffice — the button stands beside « Pause » all along the appointment, and what it takes back is not found again: it is asked first, with the hour of that start (neoffice-maintenance#3995) -->
		<Dialog v-model="asksToUndo" :options="{ title: kitchenActionLabel('undo-start'), size: 'sm' }">
			<template #body-content>
				<div class="space-y-4" data-test="undo-start-dialog">
					<p class="text-[15px] text-gray-800 dark:text-gray-100">{{ __("Started at {0}: the time measured since then is not kept.", [hourOf(startToUndo?.at)]) }}</p>
					<div class="flex items-center justify-end gap-3 pt-1">
						<button type="button" data-test="undo-start-keep" class="min-h-[48px] rounded-xl px-4 text-[15px] font-semibold text-gray-800 dark:text-gray-100" @click="asksToUndo = false">{{ __("Back") }}</button>
						<button type="button" data-test="undo-start-confirm" class="min-h-[48px] rounded-xl bg-red-700 px-5 text-[15px] font-semibold text-white disabled:opacity-50" :disabled="busy || offline" @click="undoTheStart">{{ kitchenActionLabel("undo-start") }}</button>
					</div>
				</div>
			</template>
		</Dialog>
	</aside>
</template>

<script setup>
/**
 * The sheet of one appointment of the agenda (a row of the store).
 *
 * emits `close`, `collect` (take it over into the cart), `move` and `cancel` (the dialogs are the page's). The gestures of the time are asked here: the
 * server reads its clock, and the agenda is read again after each.
 */
import { Dialog } from "frappe-ui"
import { computed, ref, watch } from "vue"
import { useAppointment } from "@/composables/useAppointment"
import { useTheNetwork } from "@/composables/useTheNetwork"
import { useAppointmentsStore } from "@/stores/appointments"
import { useSetAsideStore } from "@/stores/setAside"
import { usePOSSettingsStore } from "@/stores/posSettings"
import { usePOSShiftStore } from "@/stores/posShift"
import { activeTimeOf, cabinOf, colorOfStep, dayText, hourOf, initialsOf, lengthOf, minutesLongOf, minutesOf, standsAs, stepsOfTheAppointment, whyNotCabin } from "@/utils/appointments"
import { formatCurrency } from "@/utils/currency"
import { kitchenActionLabel } from "@/utils/kitchenStatus"
import AppointmentVariantDialog from "./AppointmentVariantDialog.vue"

const props = defineProps({
	appointment: { type: Object, required: true },
})
const emit = defineEmits(["close", "collect", "move", "cancel", "repeat"])

const store = useAppointmentsStore()
const shiftStore = usePOSShiftStore()
//// Neoffice — what the till collects: the price announced at booking, or the day's (setting « Price collected »)
const announcedPrice = computed(() => usePOSSettingsStore().appointmentsAtTheAnnouncedPrice)
const { clock, claim, cabinsOf, changeCabin, fileOf } = useAppointment()
//// Neoffice — the gestures that ask the site (the time, move, cancel, repeat) wait for the network; collecting does not (voie 4, 19.11.2026)
const offline = useTheNetwork()
const NEEDS_THE_NETWORK = ["start", "undo_start", "pause", "finish", "move", "aside", "cancel", "repeat", "claim", "variant"]
const waitsForTheNetwork = (key) => offline.value && NEEDS_THE_NETWORK.includes(key)
const busy = ref(false)

const PILLS = {
	booked: "bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200",
	started: "bg-blue-50 text-blue-700 dark:bg-blue-400/20 dark:text-blue-100",
	finished: "bg-orange-50 text-orange-700 dark:bg-orange-400/20 dark:text-orange-100",
	in_the_till: "bg-blue-50 text-blue-700 dark:bg-blue-400/20 dark:text-blue-100",
	to_handle: "bg-yellow-100 text-yellow-800 dark:bg-yellow-400/20 dark:text-yellow-100",
	paid: "bg-green-50 text-green-700 dark:bg-green-400/20 dark:text-green-100",
	absent: "bg-red-50 text-red-700 dark:bg-red-400/20 dark:text-red-100",
}

const money = (amount) => formatCurrency(amount, shiftStore.profileCurrency || undefined)
const stands = computed(() => standsAs(props.appointment))
const can = computed(() => props.appointment.can || {})
const state = computed(() => props.appointment.clock?.state || "idle")
const stateText = computed(() => {
	switch (stands.value) {
		case "started":
			return state.value === "paused" ? __("In pause") : __("In progress")
		case "finished":
			return __("To collect")
		case "in_the_till":
			return __("In the till")
		case "to_handle":
			return __("To handle")
		case "paid":
			return __("Paid")
		case "absent":
			return __("Absent")
		default:
			return __("Booked")
	}
})
const whenText = computed(() => {
	const length = minutesLongOf(props.appointment)
	return `${hourOf(props.appointment.starts_at)} → ${hourOf(props.appointment.ends_at)}${length ? ` · ${lengthOf(length)}` : ""}`
})
const showsTime = computed(() => store.capabilities.clock && !["paid", "absent"].includes(props.appointment.state) && (state.value !== "idle" || can.value.clock))
const clockText = computed(() => {
	const clockState = props.appointment.clock || {}
	if (clockState.state === "done") return __("Finished at {0}", [hourOf(clockState.ended_at)])
	if (clockState.state === "idle") return __("Not started")
	return __("Started at {0}", [hourOf(clockState.started_at)])
})

//// Neoffice — an appointment done in several times has a clock per step (NeoSalon, voie 4, 19.11.2026). One of several steps shows each step's own clock and gestures;
//// its clock above is the sum of them, and the gestures of the time are not offered twice (the bottom buttons would only reach its first step).
const wholeSteps = computed(() => stepsOfTheAppointment(props.appointment))
const manySteps = computed(() => wholeSteps.value.length > 1)
const stepsDoneText = computed(() => {
	const steps = wholeSteps.value
	return __("{0} of {1} steps finished", [steps.filter((step) => step.clock?.state === "done").length, steps.length])
})
function stepClockText(step) {
	const clockState = step.clock || {}
	if (clockState.state === "done") {
		const text = __("Finished at {0}", [hourOf(clockState.ended_at)])
		return clockState.estimated ? `${text} · ${__("Duration estimated")}` : text
	}
	if (clockState.state === "running") return __("Started at {0}", [hourOf(clockState.started_at)])
	if (clockState.state === "paused") return __("In pause")
	return __("Not started")
}
/** The wait between a step and the next one (a colour that sets: nobody works on it, the person is free), « Wait · 30 min »; "" when there is none. */
function waitAfter(at) {
	const steps = wholeSteps.value
	const gap = (minutesOf(steps[at + 1]?.starts_at) ?? Number.NaN) - (minutesOf(steps[at]?.ends_at) ?? Number.NaN)
	return Number.isFinite(gap) && gap >= 1 ? __("Wait · {0}", [lengthOf(gap)]) : ""
}
//// Neoffice — a start pressed by mistake is taken back where it was pressed (neoffice-maintenance#3995), as a cook takes back the start of a dish: the same
//// gesture, the same words. An appointment begun is neither moved nor cancelled, so that press left no way out. The site says which start can be
//// (`last_start`), and is told that one: asked twice, or from a sheet not read again, the good start before it stays.
const startToUndo = ref(null)
const asksToUndo = computed({
	get: () => Boolean(startToUndo.value),
	set: (open) => {
		if (!open) startToUndo.value = null
	},
})
const undoStart = (clockState, booking) =>
	clockState?.last_start
		? [{ key: "undo_start", label: kitchenActionLabel("undo-start"), run: () => (startToUndo.value = { booking, at: clockState.last_start }) }]
		: []
async function undoTheStart() {
	const { booking, at } = startToUndo.value
	await timeGesture("undo_start", booking, at)
	asksToUndo.value = false
}
/** What a person may do with the time of one step, by where it stands: the site says whether THIS cashier may time it at all (`can_time`). */
function stepGestures(step) {
	if (!step.can_time || !step.booking) return []
	switch (step.clock?.state) {
		case "running":
			return [
				...undoStart(step.clock, step.booking),
				{ key: "pause", label: __("Pause") },
				{ key: "finish", label: __("Finish") },
			]
		case "paused":
			return [...undoStart(step.clock, step.booking), { key: "start", label: __("Resume the time") }]
		case "done":
			return []
		default:
			return [{ key: "start", label: __("Start") }]
	}
}

/** The options a line carries, « Length: Mid, Level: 7 », from the JSON the line holds. */
function optionsText(step) {
	if (!step?.options) return ""
	try {
		const groups = JSON.parse(step.options)
		return (Array.isArray(groups) ? groups : [])
			.map((group) => {
				const chosen = (group?.options || []).map((option) => option?.name || option?.label).filter(Boolean)
				return chosen.length ? `${group?.group || group?.name || ""}${group?.group || group?.name ? ": " : ""}${chosen.join(", ")}` : ""
			})
			.filter(Boolean)
			.join(" · ")
	} catch {
		return ""
	}
}

//// Neoffice — the cabins this appointment could be in (NeoSalon, cabins level 2, 16.11.2026), asked when the sheet opens on an appointment that has one or has to be placed
const cabinInfo = computed(() => cabinOf(props.appointment))
const cabinOptions = ref([])
const cabinBusy = ref(false)
let cabinAsked = 0

async function loadTheCabins() {
	const asked = ++cabinAsked
	const row = props.appointment
	const open = store.capabilities.cabin && row.booking && !["paid", "absent"].includes(row.state) && (cabinInfo.value.cabin || cabinInfo.value.needs)
	if (!open) {
		cabinOptions.value = []
		return
	}
	const list = await cabinsOf(row.booking)
	// An answer that comes after the sheet moved to another appointment is of no use
	if (asked === cabinAsked) cabinOptions.value = list
}
watch(() => [props.appointment.booking, props.appointment.starts_at, cabinInfo.value.cabin?.name, cabinInfo.value.needs], loadTheCabins, { immediate: true })

//// Neoffice — the customer's file, read only (NeoSalon, voie 4, 19.11.2026): her last colour formula, where her allergy test stands and her agreement for health data, asked when the sheet opens on an appointment.
//// Never the health remarks, the photos or what a test found. A site that keeps no customer record, or a till that cannot ask (offline), shows nothing.
const customerFile = ref(null)
let fileAsked = 0

async function loadTheFile() {
	const asked = ++fileAsked
	const row = props.appointment
	//// Neoffice — the file is asked for an appointment the cashier may work only (neoffice-maintenance#3176): the door of the gestures refuses a colleague's or one nobody holds, to a cashier who reads only her own, and the till asked anyway (a refusal at every opening of the sheet). An answer that does not say (`may` absent) is asked as before.
	if (!store.capabilities.file || !row.booking || row.may === false) {
		customerFile.value = null
		return
	}
	const file = await fileOf(row.booking)
	// An answer that comes after the sheet moved to another appointment is of no use
	if (asked === fileAsked) customerFile.value = file
}
watch(() => props.appointment.booking, loadTheFile, { immediate: true })

const allergyText = computed(() => {
	const test = customerFile.value?.allergy
	if (!test) return ""
	if (test.state === "none") return __("No allergy test on file.")
	if (test.state === "due") return __("Allergy test to do again (done on {0}).", [dayText(test.tested_on)])
	if (test.state === "before_each") return __("Allergy test done again before each colouring (last on {0}).", [dayText(test.tested_on)])
	return test.valid_until ? __("Allergy test done on {0}, valid until {1}.", [dayText(test.tested_on), dayText(test.valid_until)]) : __("Allergy test done on {0}.", [dayText(test.tested_on)])
})
const agreementText = computed(() => {
	const agreement = customerFile.value?.agreement
	if (!agreement) return ""
	if (agreement.state === "given") return agreement.on ? __("Agreement for health data given on {0}.", [dayText(agreement.on)]) : __("Agreement for health data given.")
	if (agreement.state === "withdrawn") return agreement.on ? __("Agreement for health data withdrawn on {0}.", [dayText(agreement.on)]) : __("Agreement for health data withdrawn.")
	return __("No agreement for health data on file.")
})
const formulaMeta = computed(() => {
	const formula = customerFile.value?.formula
	if (!formula) return ""
	return [formula.developer, formula.minutes ? __("{0} min", [formula.minutes]) : ""].filter(Boolean).join(" · ")
})

//// Neoffice — the window that gives a service another variant (24.12.2026), opened on one step; closed when the sheet moves to another appointment
const variantStep = ref(null)
const variantShown = ref(false)
function openTheVariants(step) {
	variantStep.value = step
	variantShown.value = true
}
watch(
	() => props.appointment.booking,
	() => {
		variantShown.value = false
		asksToUndo.value = false
	},
)

async function changeTheCabin(event) {
	const chosen = event.target.value
	if (cabinBusy.value || !chosen || chosen === cabinInfo.value.cabin?.name) return
	cabinBusy.value = true
	const done = await changeCabin(props.appointment.booking, chosen)
	if (done) await store.refresh()
	else event.target.value = cabinInfo.value.cabin?.name || ""
	// The cabins are read again whichever way it went: the one that was free a moment ago may not be any more
	await loadTheCabins()
	cabinBusy.value = false
}

async function timeGesture(action, booking = props.appointment.booking, startedAt = null) {
	if (busy.value) return
	busy.value = true
	const done = await (startedAt ? clock(booking, action, null, startedAt) : clock(booking, action))
	busy.value = false
	if (done) await store.refresh()
}

//// Neoffice — an appointment nobody has: the cashier who is one of the people of the salon takes it (`can.claim`, the site has the gesture); until she has, it is not hers to work and the sheet offers nothing else. It becomes hers, alone, and the agenda read again gives the gestures (neoffice-maintenance#3185, Jérémy, 20.11.2026)
const claimable = computed(() => Boolean(store.capabilities.claim) && Boolean(props.appointment.claimable))
async function takeIt() {
	busy.value = true
	await claim(props.appointment.booking)
	busy.value = false
	// whoever has it now, she or the colleague who was first, the agenda says
	await store.refresh()
}

/** The gestures, by where the appointment stands: one filled button, the others with an outline, the dangerous one in red. */
const collect = computed(() => ({ key: "collect", label: stands.value === "in_the_till" ? __("Resume") : __("Collect"), off: !can.value.collect, run: () => emit("collect", props.appointment) }))
const primary = computed(() => {
	const row = props.appointment
	if (claimable.value) return { key: "claim", label: __("I take it"), run: takeIt }
	if (row.state === "paid" || row.state === "absent") return null
	// The salon is closed that day: what the cashier does first is move it (or, when it can no longer be moved, cancel it below)
	if (stands.value === "to_handle" && store.capabilities.move && can.value.move) return { key: "move", label: __("Move"), run: () => emit("move", row) }
	if (store.capabilities.clock && can.value.clock && !manySteps.value) {
		if (state.value === "idle") return { key: "start", label: __("Start"), run: () => timeGesture("start") }
		if (state.value === "running") return { key: "finish", label: __("Finish"), run: () => timeGesture("finish") }
		if (state.value === "paused") return { key: "start", label: __("Resume the time"), run: () => timeGesture("start") }
	}
	return can.value.collect ? collect.value : null
})
/** Coming back: any appointment of a customer the site can repeat, a paid one too (the customer's next visit), never an absent one. */
const repeating = computed(() => ({ key: "repeat", label: __("Repeat"), run: () => emit("repeat", props.appointment) }))
//// Neoffice — never for a walk-in: the reservation books the next visits for a customer and refuses an appointment of nobody (the audit of 18.11, voie 4).
const canRepeat = computed(() => Boolean(store.capabilities.repeat) && Boolean(props.appointment.booking) && Boolean(props.appointment.customer) && props.appointment.state !== "absent")
//// Neoffice — « Set aside » (23.12.2026): where a finger does not drag (a phone) and for the keyboard, the appointment is put in « To place again » from here, then its card pressed and its new hour pressed.
//// Nothing is written: it keeps its hour. Set aside already, the same button takes it out.
const aside = useSetAsideStore()
const waits = computed(() => aside.has(props.appointment.booking))
const settingAside = computed(() => ({
	key: "aside",
	label: waits.value ? __("No longer set aside") : __("Set aside", null, "Appointment"),
	run: () => {
		if (waits.value) aside.takeOut(props.appointment.booking)
		else aside.put(props.appointment, store.date)
		emit("close")
	},
}))
const secondary = computed(() => {
	const row = props.appointment
	if (claimable.value) return []
	//// Neoffice — paid online and not served yet, the reservation app lets it be cancelled or marked absent at the till (everything
	//// happens at the till, 10.11); paid at the till, it says no: the way back is a refund there.
	if (row.state === "paid") {
		const list = []
		if (store.capabilities.cancel && can.value.cancel) list.push({ key: "cancel", label: __("Cancel"), danger: true, run: () => emit("cancel", row) })
		if (canRepeat.value) list.push(repeating.value)
		return list
	}
	if (row.state === "absent") return []
	const list = []
	//// Neoffice — first of them, under the button that has just taken the place of « Start » (neoffice-maintenance#3995)
	if (store.capabilities.clock && can.value.clock && !manySteps.value)
		list.push(...undoStart(row.clock, row.booking))
	if (primary.value && primary.value.key !== "collect" && can.value.collect) list.push(collect.value)
	if (store.capabilities.clock && can.value.clock && !manySteps.value && state.value === "running") list.push({ key: "pause", label: __("Pause"), run: () => timeGesture("pause") })
	if (store.capabilities.move && primary.value?.key !== "move") list.push({ key: "move", label: __("Move"), off: !can.value.move, run: () => emit("move", row) })
	if (store.capabilities.move && can.value.move) list.push(settingAside.value)
	if (store.capabilities.cancel) list.push({ key: "cancel", label: __("Cancel"), danger: true, off: !can.value.cancel, run: () => emit("cancel", row) })
	if (canRepeat.value) list.push(repeating.value)
	return list
})
</script>
