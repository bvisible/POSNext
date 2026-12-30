<template>
	<!-- //// Neoffice — added file (no upstream equivalent). Cancel an appointment, or mark the customer absent (NeoSalon, step 2, lot G4, plan « Le mode salon de la caisse », board 5): the -->
	<!-- //// reservation frees the slot, warns the customer when asked, and refunds what she paid online (the salon's decision of 10.11: automatically); the dialog says what it did. -->
	<Dialog v-model="show" :options="{ title: __('Cancel the appointment'), size: 'md' }">
		<template #body-content>
			<div class="space-y-4" data-test="cancel-dialog">
				<p dir="auto" class="text-[15px] text-gray-800 dark:text-gray-100"><b>{{ appointment.customer_name || __("Walk-in") }}</b> · {{ titleOf(appointment) }} · {{ hourOf(appointment.starts_at) }}</p>

				<!-- //// Neoffice — past the notice the business asks for: the customer could no longer cancel alone, the cashier still can (27.12.2026) -->
				<p v-if="appointment.late && reason === 'cancelled'" class="rounded-xl bg-yellow-50 px-4 py-3 text-sm leading-snug text-yellow-800 dark:bg-yellow-400/15 dark:text-yellow-100" data-test="cancel-late">{{ appointment.late }}</p>

				<fieldset v-if="reasons.length > 1" class="space-y-2">
					<legend class="mb-1 text-sm font-semibold text-gray-800 dark:text-gray-100">{{ __("Why") }}</legend>
					<label v-for="option in reasons" :key="option.value" class="flex min-h-[48px] items-center gap-3 rounded-xl border px-4 text-[15px]" :class="reason === option.value ? 'border-blue-500 bg-blue-50 text-blue-800 dark:bg-blue-400/15 dark:text-blue-100' : 'border-gray-300 text-gray-900 dark:border-gray-600 dark:text-gray-100'">
						<input v-model="reason" type="radio" name="cancel-reason" :value="option.value" :data-test="`cancel-${option.value}`" class="h-4 w-4" />
						{{ option.label }}
					</label>
				</fieldset>

				<p v-if="appointment.paid_amount > 0" class="rounded-xl bg-yellow-50 px-4 py-3 text-sm leading-snug text-yellow-800 dark:bg-yellow-400/15 dark:text-yellow-100" data-test="cancel-refund">
					<b>{{ __("{0} was paid online.", [money(appointment.paid_amount)]) }}</b> {{ refundSaid }}
				</p>

				<!-- //// Neoffice — a card vouches for this appointment (28.12.2026): the amount, the card and the rule are read before anything is pressed -->
				<dl v-if="owed > 0" class="rounded-xl bg-gray-50 px-4 py-1 text-[15px] text-gray-900 dark:bg-gray-700/40 dark:text-gray-100" data-test="cancel-card">
					<div class="flex justify-between gap-4 py-2"><dt>{{ __("Part of the price kept") }}</dt><dd class="font-semibold">{{ keptPart }}</dd></div>
					<div class="flex justify-between gap-4 border-t border-gray-200 py-2 dark:border-gray-600"><dt>{{ __("Card kept") }}</dt><dd class="font-semibold">{{ appointment.card.label }}</dd></div>
					<div class="flex justify-between gap-4 border-t border-gray-200 py-2 dark:border-gray-600"><dt class="font-semibold">{{ __("Charged now") }}</dt><dd class="text-lg font-bold">{{ money(owed) }}</dd></div>
					<p class="border-t border-gray-200 py-2 text-sm leading-snug text-gray-600 dark:border-gray-600 dark:text-gray-300">{{ ruleSaid }}</p>
				</dl>

				<!-- //// Neoffice — nothing leaves for this customer (30.12.2026): see MoveAppointmentDialog -->
				<p v-if="reason !== 'no_show' && untold" class="rounded-xl bg-yellow-50 px-4 py-3 text-sm leading-snug text-yellow-800 dark:bg-yellow-400/15 dark:text-yellow-100" data-test="cancel-untold">{{ __("No message is sent, neither by e-mail nor by SMS: tell the customer yourself.") }}</p>
				<label v-else-if="reason !== 'no_show'" class="flex items-start gap-3 text-[15px] text-gray-900 dark:text-gray-100">
					<input v-model="notify" type="checkbox" data-test="cancel-notify" class="mt-1 h-5 w-5 rounded border-gray-400" />
					<span><b>{{ __("Warn the customer") }}</b><span class="block text-sm text-gray-500 dark:text-gray-400">{{ __("The slot is free again in the agenda at once.") }}</span></span>
				</label>
				<!-- //// Neoffice — an absence sends the customer no message (the reservation app tells nobody): the box offered to warn her and said the slot was free again, an hour already gone (12.11). -->
				<p v-else class="text-sm text-gray-500 dark:text-gray-400" data-test="cancel-no-message">{{ owed > 0 ? __("Charged, the customer receives a receipt. Without charging, no message is sent.") : __("No message is sent for an absence.") }}</p>

				<!-- //// Neoffice — with a card to charge, two answers and none by default (28.12.2026): charge what is said above, or ask nothing -->
				<div v-if="owed > 0" class="space-y-2 pt-1">
					<button type="button" data-test="cancel-charge" class="min-h-[48px] w-full rounded-xl bg-red-700 px-5 text-[15px] font-semibold text-white disabled:opacity-50" :disabled="working" @click="submit(true)">{{ working ? __("Loading...") : __("Charge {0}", [money(owed)]) }}</button>
					<button type="button" data-test="cancel-free" class="min-h-[48px] w-full rounded-xl border border-gray-300 px-5 text-[15px] font-semibold text-gray-900 disabled:opacity-50 dark:border-gray-600 dark:text-gray-100" :disabled="working" @click="submit(false)">{{ reason === "no_show" ? __("Absent, without charging") : __("Cancel without charging") }}</button>
					<button type="button" data-test="cancel-keep" class="min-h-[48px] w-full rounded-xl px-4 text-[15px] font-semibold text-gray-800 dark:text-gray-100" @click="show = false">{{ __("Keep the appointment") }}</button>
				</div>
				<div v-else class="flex items-center justify-end gap-3 pt-1">
					<button type="button" data-test="cancel-keep" class="min-h-[48px] rounded-xl px-4 text-[15px] font-semibold text-gray-800 dark:text-gray-100" @click="show = false">{{ __("Keep the appointment") }}</button>
					<button type="button" data-test="cancel-confirm" class="min-h-[48px] rounded-xl bg-red-700 px-5 text-[15px] font-semibold text-white disabled:opacity-50" :disabled="working" @click="submit()">{{ working ? __("Loading...") : confirmText }}</button>
				</div>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
/**
 * Cancel an appointment (the customer cancels) or mark it absent (she did not come). emits `update:modelValue` and `cancelled` with the answer.
 */
import { Dialog } from "frappe-ui"
import { computed, ref, watch } from "vue"
import { useAppointment } from "@/composables/useAppointment"
import { useToast } from "@/composables/useToast"
import { useAppointmentsStore } from "@/stores/appointments"
import { usePOSShiftStore } from "@/stores/posShift"
import { hourOf, titleOf, wayToTell } from "@/utils/appointments"
import { formatCurrency } from "@/utils/currency"

const props = defineProps({
	modelValue: { type: Boolean, default: false },
	appointment: { type: Object, required: true },
})
const emit = defineEmits(["update:modelValue", "cancelled"])

const store = useAppointmentsStore()
const shiftStore = usePOSShiftStore()
const { cancel } = useAppointment()
const { showInfo, showWarning } = useToast()

const REASONS = [
	{ value: "cancelled", label: __("The customer cancels") },
	{ value: "no_show", label: __("The customer did not come (absent)") },
]
//// Neoffice — a card vouches for this appointment and its hour has not come (28.12.2026): nobody is absent yet, and « did not come » charged
//// the card of the next day's customer. The hour is read again each time the dialog opens: the agenda may have been on screen since the morning.
const notYet = computed(() => props.modelValue && props.appointment.card?.begun === false && new Date(String(props.appointment.starts_at).replace(" ", "T")) > new Date())
const reasons = computed(() => (notYet.value ? REASONS.filter((one) => one.value !== "no_show") : REASONS))
const show = computed({ get: () => props.modelValue, set: (value) => emit("update:modelValue", value) })
const reason = ref("cancelled")
const notify = ref(true)
const untold = computed(() => wayToTell(props.appointment) === "nothing") //// Neoffice — see above (30.12.2026)
const working = ref(false)
const money = (amount) => formatCurrency(amount, shiftStore.profileCurrency || undefined)
const confirmText = computed(() => (reason.value === "no_show" ? __("Mark absent") : __("Cancel the appointment")))
//// Neoffice — what an absence keeps and gives back, before it is marked (12.11): the fee the scale asks for an absence is kept out of
//// what she paid, as compensation, and the rest goes back to her card. The dialog said « refunded automatically » for an absence too.
const refundSaid = computed(() => {
	if (reason.value !== "no_show") {
		//// Neoffice — a late cancellation keeps what the scale asks at this notice out of what she paid (12.11): « refunded automatically »
		//// was said whatever it kept. Nothing kept, or a reservation app that does not say: the sentence it always said.
		const kept = Number(props.appointment.cancel_kept || 0)
		const back = Number(props.appointment.cancel_refund || 0)
		if (!(kept > 0)) return __("It is refunded automatically, by the same means of payment.")
		if (back > 0) return __("Cancelled now, {0} is kept by the cancellation scale and {1} is refunded by the same means of payment.", [money(kept), money(back)])
		return __("Cancelled now, all of it is kept by the cancellation scale: nothing goes back.")
	}
	// A reservation app that predates these amounts says nothing: no figure rather than a false « nothing goes back »
	if (props.appointment.absent_kept == null && props.appointment.absent_refund == null)
		return __("Marked absent, what the scale asks for an absence is kept and the rest is refunded by the same means of payment.")
	const kept = Number(props.appointment.absent_kept || 0)
	const back = Number(props.appointment.absent_refund || 0)
	if (back > 0) return __("Marked absent, {0} is kept for the absence and {1} is refunded by the same means of payment.", [money(kept), money(back)])
	return __("Marked absent, all of it is kept for the absence: nothing goes back.")
})

//// Neoffice — what the card kept for this appointment is charged by the gesture chosen (28.12.2026): 0 without a card, and in time
const owed = computed(() => Number((reason.value === "no_show" ? props.appointment.card?.absent : props.appointment.card?.cancel) || 0))
const keptPart = computed(() => `${Number(props.appointment.card?.percent || 0)} %`)
const ruleSaid = computed(() => __("Rule accepted by the customer on {0}. One charge only, and the card is then removed.", [props.appointment.card?.accepted_on || ""]))

watch(
	() => props.modelValue,
	(open) => {
		if (!open) return
		reason.value = "cancelled"
		// Telling a customer who did not come that her appointment is cancelled is no courtesy
		notify.value = true
	},
	{ immediate: true },
)
watch(reason, (value) => {
	notify.value = value === "cancelled"
})

async function submit(charge = null) {
	if (working.value) return
	working.value = true
	const done = await cancel(props.appointment.booking, { reason: reason.value, notify: notify.value, ...(charge == null ? {} : { charge }) })
	working.value = false
	if (!done) return
	//// Neoffice — charged, refused by the bank (a link to pay left), or not answered yet, in the words of the reservation (28.12.2026)
	if (done.card && done.charged) (done.charged === "Paid" ? showInfo : showWarning)(done.card)
	if (done.refunded > 0) showInfo(__("{0} refunded to the customer.", [money(done.refunded)]))
	//// Neoffice — why the money stayed, or why nothing goes back, in the words of the reservation (26.12): only the amount left was said
	if (done.to_refund > 0) showWarning(done.refund_notice || __("{0} is still to be refunded to the customer.", [money(done.to_refund)]))
	else if (done.refund_notice) showInfo(done.refund_notice)
	await store.refresh()
	emit("cancelled", done)
	show.value = false
}
</script>
