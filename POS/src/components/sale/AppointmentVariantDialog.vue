<template>
	<!-- //// Neoffice — added file (no upstream equivalent). Another variant for an appointment already taken (24.12.2026): she booked « short hair » online and comes with long hair. Each variant says how -->
	<!-- //// long it lasts with this person, when it ends and what it costs; the one chosen says what it runs into, and never refuses for it: the customer is in the chair, the salon settles the rest. -->
	<Dialog v-model="show" :options="{ title: offered?.title || step.variant?.title || '', size: 'lg' }">
		<template #body-content>
			<div class="space-y-4" data-test="variant-dialog">
				<div class="rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 leading-snug dark:border-gray-700 dark:bg-gray-800">
					<b dir="auto" class="block truncate text-[15px] text-gray-900 dark:text-gray-100">{{ appointment.customer_name || __("Walk-in") }} · {{ step.label || step.item_code }}</b>
					<span class="text-sm text-gray-600 dark:text-gray-300">{{ hourOf(step.starts_at) }}<template v-if="step.sales_person_name || step.sales_person"> · {{ step.sales_person_name || step.sales_person }}</template></span>
				</div>

				<!-- The cart holds the lines of the appointment as they were when it was taken over: changed under it, the sale would be paid at the old price -->
				<p v-if="inTheCart" class="rounded-xl bg-yellow-50 px-4 py-3 text-sm text-yellow-800 dark:bg-yellow-400/15 dark:text-yellow-100" data-test="variant-in-the-cart">{{ __("This appointment is in the cart. Empty the cart, make the change here, then take the appointment again.") }}</p>
				<p v-else-if="loading" class="text-sm text-gray-500" data-test="variant-loading">{{ __("Loading...") }}</p>
				<p v-else-if="!offered" class="rounded-xl bg-yellow-50 px-4 py-3 text-sm text-yellow-800 dark:bg-yellow-400/15 dark:text-yellow-100" data-test="variant-refused">{{ refusal || __("This appointment cannot be changed.") }}</p>
				<div v-else class="flex flex-col gap-2" role="radiogroup" :aria-label="offered.title">
					<button v-for="(row, at) in offered.variants" :key="row.name" type="button" role="radio" :aria-checked="chosen === row.name" :data-test="`variant-${at}`" class="flex min-h-[56px] items-center gap-3 rounded-xl border px-4 py-2 text-start" :class="chosen === row.name ? 'border-gray-900 ring-1 ring-gray-900 dark:border-gray-100 dark:ring-gray-100' : 'border-gray-300 dark:border-gray-600'" @click="chosen = row.name">
						<span class="min-w-0 flex-1 leading-snug">
							<span dir="auto" class="block break-words text-[15px] font-semibold text-gray-900 dark:text-gray-100">{{ row.label }}<span v-if="row.current" class="ms-2 inline-block rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700 dark:bg-gray-700 dark:text-gray-200" data-test="variant-current">{{ __("Now", null, "Variant") }}</span></span>
							<span class="block text-sm text-gray-600 dark:text-gray-300">{{ __("{0}, until {1}", [lengthOf(row.minutes), hourOf(row.ends_at)]) }}</span>
						</span>
						<b v-if="row.price !== null" class="flex-none tabular-nums text-gray-900 dark:text-gray-100">{{ money(row.price) }}</b>
					</button>
				</div>

				<div v-if="said.length" class="space-y-1 rounded-xl bg-yellow-50 px-4 py-3 text-sm leading-snug text-yellow-800 dark:bg-yellow-400/15 dark:text-yellow-100" role="status" data-test="variant-said">
					<p v-for="sentence in said" :key="sentence" dir="auto">{{ sentence }}</p>
				</div>

				<div class="flex items-center justify-end gap-3 pt-1">
					<button type="button" data-test="variant-close" class="min-h-[48px] rounded-xl px-4 text-[15px] font-semibold text-gray-700 dark:text-gray-200" @click="show = false">{{ __("Close") }}</button>
					<button type="button" data-test="variant-confirm" class="min-h-[48px] rounded-xl bg-gray-900 px-5 text-[15px] font-semibold text-white disabled:opacity-50 dark:bg-gray-100 dark:text-gray-900" :disabled="working || !picked || picked.current" @click="submit">{{ working ? __("Loading...") : __("Change the appointment") }}</button>
				</div>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
/**
 * Give one service of an appointment another variant. emits `update:modelValue`, and `changed` once the reservation has written it (the agenda is read again before).
 */
import { Dialog } from "frappe-ui"
import { computed, ref, watch } from "vue"
import { useAppointment } from "@/composables/useAppointment"
import { useAppointmentsStore } from "@/stores/appointments"
import { usePOSCartStore } from "@/stores/posCart"
import { usePOSShiftStore } from "@/stores/posShift"
import { hourOf, lengthOf, stepsOfTheAppointment } from "@/utils/appointments"
import { formatCurrency } from "@/utils/currency"

const props = defineProps({
	modelValue: { type: Boolean, default: false },
	appointment: { type: Object, required: true },
	// the step whose variant is changed: the reservation answers for its booking
	step: { type: Object, required: true },
})
const emit = defineEmits(["update:modelValue", "changed"])

const store = useAppointmentsStore()
const { variantsOf, changeVariant, refusal } = useAppointment()

const show = computed({ get: () => props.modelValue, set: (value) => emit("update:modelValue", value) })
const offered = ref(null)
const chosen = ref("")
const loading = ref(false)
const working = ref(false)
let asked = 0

const money = (amount) => formatCurrency(amount, usePOSShiftStore().profileCurrency || undefined)
const inTheCart = computed(() => {
	const taken = usePOSCartStore().appointment?.booking
	return Boolean(taken) && [props.appointment.booking, ...stepsOfTheAppointment(props.appointment).map((step) => step?.booking)].includes(taken)
})
const picked = computed(() => offered.value?.variants.find((row) => row.name === chosen.value) || null)
const said = computed(() => (picked.value ? [...picked.value.over, ...picked.value.notes] : []))

async function load() {
	const mine = ++asked
	offered.value = null
	chosen.value = ""
	if (inTheCart.value) return
	loading.value = true
	const answer = await variantsOf(props.step.booking)
	// An answer that comes after the window was closed, or opened on another appointment, is of no use
	if (mine !== asked) return
	loading.value = false
	offered.value = answer
	chosen.value = answer?.variants.find((row) => row.current)?.name || ""
}
watch(() => [props.modelValue, props.step.booking], ([open]) => (open ? load() : asked++), { immediate: true })

async function submit() {
	if (working.value || !picked.value || picked.value.current) return
	working.value = true
	const done = await changeVariant(props.step.booking, picked.value.name)
	working.value = false
	if (!done) return
	await store.refresh()
	show.value = false
	emit("changed", done)
}
</script>
