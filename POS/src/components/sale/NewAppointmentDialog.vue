<template>
	<!-- //// Neoffice — added file (no upstream equivalent). Book an appointment at the till (NeoSalon, step 2, lot G4, plan « Le mode salon de la caisse », board 5): the customer, the services (with their -->
	<!-- //// options, as a plate has its supplements), the person or « whoever », and a free slot the reservation offers. The reservation lane knows what can be booked and when: the till does not guess. -->
	<!-- //// Neoffice — the till's drawer instead of a small window in the middle (23.12.2026): at the right, beside the appointment as it takes shape, what the customer has already done and bought (her card, CustomerBrief.vue), so that whoever books her knows it -->
	<NeoDrawer v-model="show" :eyebrow="__('Creation')" :title="__('New appointment')" card-stays card-reads narrow>
			<div class="space-y-4 pt-4" data-test="new-dialog">
				<!-- //// Neoffice — her history in a sentence or two, at a height kept from the start: nothing moves when it arrives (23.12.2026) -->
				<CustomerSentence v-if="brief?.sentence" :text="sentence" :fallback="brief.short" class="max-lg:hidden" />
				<!-- //// Neoffice — a new appointment is the site's: offline the window says so instead of « No service can be booked at this till » and a confirmation that fails (the tester, 19.11.2026) -->
				<p v-if="offline" class="rounded-xl bg-yellow-50 px-4 py-3 text-sm text-yellow-800 dark:bg-yellow-400/15 dark:text-yellow-100" data-test="new-offline">{{ __("No network: a new appointment, and a new customer, wait for it.") }}</p>
				<div class="space-y-1.5">
					<label class="text-sm font-semibold text-gray-800 dark:text-gray-100" for="new-customer">{{ __("Customer") }}</label>
					<div v-if="customer" class="flex items-center gap-3 rounded-xl border border-gray-300 bg-white px-3 py-2 dark:border-gray-600 dark:bg-gray-800" data-test="new-customer-chosen">
						<b dir="auto" class="min-w-0 flex-1 truncate text-[15px] text-gray-900 dark:text-gray-100">{{ customer.customer_name || customer.name }}</b>
						<span v-if="customer.mobile_no" class="text-sm text-gray-500">{{ customer.mobile_no }}</span>
						<button type="button" data-test="new-customer-change" class="-mx-3 -my-2 min-h-[44px] px-3 text-sm font-semibold text-blue-700 dark:text-blue-300" @click="customer = null">{{ __("Change") }}</button>
					</div>
					<!-- //// Neoffice — somebody on the phone the house does not know: a name and a mobile, no customer file; who they are is asked when they come (29.12.2026) -->
					<div v-else-if="noting" class="space-y-2" data-test="new-noted">
						<div class="grid gap-2 sm:grid-cols-2">
							<input id="new-customer" ref="nameField" v-model="caller.name" type="text" autocomplete="off" data-test="new-noted-name" :placeholder="__('Name')" :aria-label="__('Name')" :class="NOTED_FIELD" />
							<PhoneField ref="phoneField" v-model="caller.phone" :placeholder="__('Mobile')" :input-class="NOTED_FIELD" data-test="new-noted-phone" />
						</div>
						<button v-for="row in known" :key="row.name" type="button" :data-test="`new-known-${row.name}`" class="flex min-h-[44px] w-full items-center gap-3 rounded-xl border border-gray-300 px-3 text-start text-[15px] hover:bg-gray-50 dark:border-gray-600 dark:hover:bg-gray-800" @click="pickCustomer(row)">
							<b dir="auto" class="min-w-0 flex-1 truncate">{{ row.customer_name || row.name }}</b><span class="text-sm text-gray-500 dark:text-gray-400">{{ __("Already a customer") }}</span>
						</button>
						<p class="text-sm text-gray-500 dark:text-gray-400">{{ __("No customer file is opened: the till asks for it when they come.") }}</p>
						<button type="button" data-test="new-noted-back" class="-mx-3 min-h-[44px] px-3 text-sm font-semibold text-blue-700 dark:text-blue-300" @click="noting = false">{{ __("Choose a customer instead") }}</button>
					</div>
					<template v-else>
						<input id="new-customer" v-model="query" type="search" autocomplete="off" data-test="new-customer-search" :placeholder="__('Name or mobile')" class="min-h-[44px] w-full rounded-lg border border-gray-300 bg-white px-3 text-[15px] dark:border-gray-600 dark:bg-gray-800" />
						<ul v-if="choices.length" class="max-h-44 overflow-y-auto rounded-xl border border-gray-200 dark:border-gray-700">
							<li v-for="row in choices" :key="row.name">
								<button type="button" :data-test="`new-customer-${row.name}`" class="flex min-h-[44px] w-full items-center gap-3 px-3 text-start text-[15px] hover:bg-gray-50 dark:hover:bg-gray-800" @click="pickCustomer(row)">
									<b dir="auto" class="min-w-0 flex-1 truncate">{{ row.customer_name || row.name }}</b>
									<span class="text-sm text-gray-500">{{ row.mobile_no || "" }}</span>
								</button>
							</li>
						</ul>
						<!-- //// Neoffice — a customer who is not in the book yet is made from here, by the till's own customer form (duplicates and address
						     included, maintenance#1109, #1120): the appointment goes on with her, nothing is typed twice. -->
						<!-- //// Neoffice — on the phone, a name and a number are enough (29.12.2026) -->
						<button v-if="store.capabilities.noted" type="button" data-test="new-customer-note" class="me-2 min-h-[44px] rounded-lg border border-gray-400 px-3 text-start text-[15px] font-semibold text-gray-900 hover:bg-gray-50 dark:border-gray-500 dark:text-gray-100 dark:hover:bg-gray-800" :disabled="offline" @click="noteThem">{{ __("Note a name and a mobile") }}</button>
						<button type="button" data-test="new-customer-create" class="min-h-[44px] rounded-lg border border-dashed border-gray-400 px-3 text-start text-[15px] font-semibold text-gray-900 hover:bg-gray-50 dark:border-gray-500 dark:text-gray-100 dark:hover:bg-gray-800" @click="createCustomer" :disabled="offline">+ {{ __("New Customer") }}<span v-if="query.trim().length >= 2" class="font-normal text-gray-500"> · {{ query.trim() }}</span></button>
					</template>
				</div>

				<!-- //// Neoffice — on a phone, and on a tablet held upright (28.12.2026), the card at the right has no room: the same, folded, under her name -->
				<CustomerBrief v-if="brief" :brief="brief" :chosen="codes" :pos-profile="shiftStore.profileName" compact class="lg:hidden" data-test="new-brief-phone">
					<template #sentence><p v-if="sentence" dir="auto" class="mt-3 rounded-xl bg-gray-100 px-3 py-2 dark:bg-gray-800">{{ sentence }}</p></template>
				</CustomerBrief>

				<div class="space-y-1.5">
					<div class="flex flex-wrap items-center justify-between gap-2" :class="brief?.again ? 'min-h-[44px]' : ''">
						<div class="text-sm font-semibold text-gray-800 dark:text-gray-100">{{ __("Services", null, "appointment") }}</div>
						<button v-if="lastTime.length" type="button" data-test="new-as-last-time" class="inline-flex min-h-[44px] max-w-full items-center gap-2 rounded-full border border-gray-900 px-4 text-sm font-semibold text-gray-900 dark:border-gray-300 dark:text-gray-100" @click="asLastTime">
							<svg class="h-4 w-4 flex-none" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /></svg>
							<span class="flex-none">{{ __("As last time") }}</span><span dir="auto" class="min-w-0 max-w-[16rem] truncate font-normal text-gray-500 dark:text-gray-400">{{ lastTime.map((service) => service.label).join(", ") }}</span>
						</button>
					</div>
					<p v-if="loadingServices" class="text-sm text-gray-500">{{ __("Loading...") }}</p>
					<!-- //// Neoffice — offline the services cannot be read, which is not « nothing can be booked »: the note above already says why (the tester, 19.11.2026) -->
					<p v-else-if="!services.length && !offline" class="text-sm text-gray-500" data-test="new-no-services">{{ __("No service can be booked at this till.") }}</p>
					<!-- //// Neoffice — by the family the site sells them under, in its order (23.12.2026); one family alone is not named -->
					<div v-for="family in families" :key="family.label" class="flex flex-col gap-1.5 pb-1.5 sm:flex-row sm:gap-3" :data-test="`new-family-${family.label}`">
						<span v-if="family.label" dir="auto" class="w-28 flex-none text-sm text-gray-500 sm:pt-3 dark:text-gray-400">{{ family.label }}</span>
						<div class="flex min-w-0 flex-1 flex-wrap gap-2" role="group" :aria-label="family.label || __('Services', null, 'appointment')">
						<button v-for="service in family.services" :key="service.item_code" type="button" :data-test="`new-service-${service.item_code}`" class="inline-flex min-h-[44px] items-center gap-2 rounded-[10px] border px-3 text-[15px]" :class="chosen(service) ? 'border-blue-500 bg-blue-50 text-blue-800 dark:bg-blue-400/15 dark:text-blue-100' : 'border-gray-300 bg-white text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100'" @click="toggle(service)">
							{{ service.label }} <span class="whitespace-nowrap text-xs text-gray-500">{{ money(priceWith(service)) }}</span>
						</button>
						</div>
					</div>
					<div v-for="pick in picks" :key="pick.service.item_code" class="space-y-1">
						<div v-for="group in pick.service.options" :key="group.group" class="flex flex-wrap items-center gap-2">
							<span class="w-28 text-sm text-gray-600 dark:text-gray-300">{{ pick.service.label }} · {{ group.group }}</span>
							<button v-for="choice in group.choices" :key="choice.label" type="button" :data-test="`new-option-${pick.service.item_code}-${choice.label}`" class="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 text-sm" :class="pick.options[group.group] === choice.label ? 'border-blue-500 bg-blue-50 text-blue-800 dark:bg-blue-400/15 dark:text-blue-100' : 'border-gray-300 dark:border-gray-600'" @click="pick.options[group.group] = pick.options[group.group] === choice.label && !group.required ? null : choice.label">
								{{ choice.label }}<span v-if="choice.duration_minutes" class="text-xs text-gray-500 dark:text-gray-400">{{ lengthOf(choice.duration_minutes) }}</span><span v-if="moreFor(pick.service, choice)">{{ moreFor(pick.service, choice) > 0 ? "+" : "−" }}{{ Math.abs(moreFor(pick.service, choice)) }}</span>
							</button>
						</div>
					</div>
				</div>

				<div class="grid gap-3 sm:grid-cols-2">
					<div class="space-y-1.5">
						<div class="text-sm font-semibold text-gray-800 dark:text-gray-100">{{ __("With") }}</div>
						<div class="flex flex-wrap gap-2" role="group">
							<button type="button" data-test="new-person-any" class="min-h-[44px] rounded-[10px] border px-3 text-[15px]" :class="!person ? 'border-blue-500 bg-blue-50 text-blue-800 dark:bg-blue-400/15 dark:text-blue-100' : 'border-gray-300 dark:border-gray-600'" @click="person = null">{{ __("Whoever") }}</button>
							<button v-for="option in offered" :key="option.sales_person" type="button" :data-test="`new-person-${option.sales_person}`" class="min-h-[44px] rounded-[10px] border px-3 text-[15px]" :class="person === option.sales_person ? 'border-blue-500 bg-blue-50 text-blue-800 dark:bg-blue-400/15 dark:text-blue-100' : 'border-gray-300 dark:border-gray-600'" @click="person = option.sales_person">{{ option.sales_person_name }}</button>
						</div>
					</div>
					<label class="flex flex-col gap-1.5 text-sm font-semibold text-gray-800 dark:text-gray-100">
						{{ __("Day") }}
						<input v-model="day" type="date" data-test="new-day" class="min-h-[44px] rounded-lg border border-gray-300 bg-white px-3 text-[15px] font-normal dark:border-gray-600 dark:bg-gray-800" />
					</label>
				</div>

				<div class="space-y-1.5">
					<div class="text-sm font-semibold text-gray-800 dark:text-gray-100">{{ __("Free slots") }}</div>
					<p v-if="!items.length" class="text-sm text-gray-500">{{ __("Choose a service to see the free slots.") }}</p>
					<!-- //// Neoffice — a choice the service cannot do without (short or long hair) is asked before the hours: its length depends on it (23.12.2026) -->
					<p v-else-if="unanswered.length" class="text-sm font-semibold text-gray-800 dark:text-gray-100" data-test="new-unanswered">{{ askText }}</p>
					<p v-else-if="loadingSlots" class="text-sm text-gray-500">{{ __("Loading...") }}</p>
					<p v-else-if="!slots.length" class="text-sm text-gray-500" data-test="new-no-slots">{{ __("No free slot this day.") }}</p>
					<template v-else>
						<FreeHours v-model="slotChosen" :slots="slots" :named="!person" />
						<!-- //// Neoffice — what the hour chosen does to the day, its place kept so that nothing moves (23.12.2026) -->
						<p class="min-h-[20px] text-sm text-gray-900 dark:text-gray-100" aria-live="polite" data-test="new-fit">{{ slotChosen ? sentenceOf(slotChosen, slots) : "" }}</p>
					</template>
				</div>

				<!-- //// Neoffice — nobody has an address of somebody noted: there is nothing to send them (29.12.2026) -->
				<label v-if="!noting || customer" class="flex items-start gap-3 text-[15px] text-gray-900 dark:text-gray-100">
					<input v-model="notify" type="checkbox" data-test="new-notify" class="mt-1 h-5 w-5 rounded border-gray-400" />
					<span><b>{{ __("Send the confirmation to the customer") }}</b></span>
				</label>
			</div>

			<template #card-head>
				<!-- on a phone and on a tablet held upright her card is in the work: this card only says what will be created -->
				<p class="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400"><span v-if="brief" class="max-lg:hidden">{{ __("Customer") }}</span><span :class="brief ? 'lg:hidden' : ''">{{ __("What will be created") }}</span></p>
			</template>
			<template #card>
				<CustomerBrief v-if="brief" :brief="brief" :chosen="codes" :pos-profile="shiftStore.profileName" class="max-lg:hidden" />
			</template>
			<template #foot>
				<!-- //// Neoffice — the appointment as it takes shape, in three lines above the button: it stays in view while her card scrolls -->
				<div class="flex flex-col gap-0.5 pt-1 text-sm text-gray-900 dark:text-gray-100" data-test="new-recap">
					<p v-if="brief" class="mb-1 text-[11px] font-semibold uppercase tracking-wider text-gray-500 max-lg:hidden dark:text-gray-400">{{ __("What will be created") }}</p>
					<p class="flex justify-between gap-2"><b>{{ whenText }}</b><span class="text-end text-gray-500 dark:text-gray-400">{{ whoText }}</span></p>
					<p v-if="picks.length" class="flex justify-between gap-2"><span dir="auto" class="min-w-0">{{ picks.map(namedPick).join(", ") }}</span><b class="flex-none tabular-nums" data-test="new-total">{{ unanswered.length ? "" : money(total) }}</b></p>
					<!-- //// Neoffice — why it is longer than its services, why it costs less: what holds for her at every appointment (23.12.2026) -->
					<p v-if="whyText" class="text-gray-500 dark:text-gray-400" data-test="new-why">{{ whyText }}</p>
				</div>
				<div class="neo-foot pt-1">
					<div class="neo-foot-secondary"><button type="button" class="neo-foot-btn min-h-[44px] rounded-xl px-4 text-[15px] font-semibold text-gray-700 dark:text-gray-200" @click="show = false">{{ __("Cancel") }}</button></div>
					<div class="neo-foot-main"><button type="button" data-test="new-confirm" class="neo-foot-primary min-h-[48px] rounded-xl bg-gray-900 px-5 text-[15px] font-semibold text-white disabled:opacity-50 dark:bg-gray-100 dark:text-gray-900" :disabled="working || !ready || offline" @click="submit">{{ working ? __("Loading...") : confirmText }}</button></div>
				</div>
			</template>
	</NeoDrawer>
	<!-- //// Neoffice — the till's customer form (CustomerFormDialog.vue): the same one as the sale's, so a customer made here is made as there. -->
	<CustomerFormDialog v-model="creating" :pos-profile="shiftStore.profileName" :initial-name="creatingName" @customer-created="onCustomerCreated" />
</template>

<script setup>
/**
 * Book an appointment. `start` is where the cashier pressed (`{ person, from }`: a free hour of a column, or none). emits `update:modelValue` and `booked`.
 */
import { computed, nextTick, reactive, ref, watch } from "vue"
import PhoneField from "@/components/common/PhoneField.vue"
import { useAppointment } from "@/composables/useAppointment"
import { useTheNetwork } from "@/composables/useTheNetwork"
import { useToast } from "@/composables/useToast"
import { useAppointmentsStore } from "@/stores/appointments"
import { useCustomerSearchStore } from "@/stores/customerSearch"
import { usePOSShiftStore } from "@/stores/posShift"
import { call } from "@/utils/apiWrapper"
import { clockOf, dayText, hourOf, isOff, lengthOf } from "@/utils/appointments"
import { formatCurrency } from "@/utils/currency"
import { choiceOfLastTime, servicesByFamily, servicesOfLastTime } from "@/utils/customerBrief"
import { sentenceOf } from "@/utils/freeHours"
import { isANumber, typedFor } from "@/utils/notedPerson"
import NeoDrawer from "../NeoDrawer.vue"
import CustomerBrief from "./CustomerBrief.vue"
import CustomerFormDialog from "./CustomerFormDialog.vue"
import CustomerSentence from "./CustomerSentence.vue"
import FreeHours from "./FreeHours.vue"

const props = defineProps({
	modelValue: { type: Boolean, default: false },
	start: { type: Object, default: () => ({ person: null, from: null }) },
})
const emit = defineEmits(["update:modelValue", "booked"])

const store = useAppointmentsStore()
//// Neoffice — the network, followed (19.11.2026): see the note above the customer
const offline = useTheNetwork()
const shiftStore = usePOSShiftStore()
const appointment = useAppointment()
const customerSearchStore = useCustomerSearchStore()
const { showSuccess } = useToast()

const show = computed({ get: () => props.modelValue, set: (value) => emit("update:modelValue", value) })
const money = (amount) => formatCurrency(amount, shiftStore.profileCurrency || undefined)

const query = ref("")
const choices = ref([])
const customer = ref(null)
const services = ref([])
const loadingServices = ref(false)
// The services picked, in the order they are done, each with the options chosen: `{ service, options: { group: label } }`
const picks = ref([])
const person = ref(null)
const day = ref("")
const slots = ref([])
const slotChosen = ref(null)
const loadingSlots = ref(false)
const notify = ref(true)
const working = ref(false)
//// Neoffice — somebody on the phone who is no customer yet (29.12.2026): `caller` a name and a mobile, `known` the customers who have that number already
const NOTED_FIELD = "min-h-[44px] w-full rounded-lg border border-gray-300 bg-white px-3 text-[15px] text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
const noting = ref(false)
const caller = reactive({ name: "", phone: "" })
const known = ref([])
const nameField = ref(null)
const phoneField = ref(null)
// The till's customer form, opened on what the cashier typed in the search
const creating = ref(false)
const creatingName = ref("")
let searching = null
let asking = 0

//// Neoffice — what the customer has already done and bought (23.12.2026): `brief` her card, or null (nothing to say, or nothing this cashier may read); `sentence` what the site's assistant says of it, null while it is asked
const brief = ref(null)
const sentence = ref(null)
let reading = 0
const families = computed(() => servicesByFamily(services.value))
const codes = computed(() => picks.value.map((pick) => pick.service.item_code))
const lastTime = computed(() => (codes.value.length ? [] : servicesOfLastTime(brief.value, services.value)))

//// Neoffice — whether the services picked are those of the customer's last visit, taken in one press and left as they are: another customer does not inherit them (23.12.2026)
const hers = ref(false)

const chosen = (service) => picks.value.some((pick) => pick.service.item_code === service.item_code)
const offered = computed(() => {
	// The people who do every service chosen (a service that names nobody is done by anybody)
	const named = picks.value.map((pick) => pick.service.people.map((p) => p.sales_person))
	return store.people.filter((option) => option.sales_person && !isOff(option) && named.every((list) => !list.length || list.includes(option.sales_person)))
})
/** What the reservation is given: the services in order, each with the choices made, by the article that sells each choice (`item`): that is what the reservation applies to the booking. */
const items = computed(() =>
	picks.value.map((pick) => {
		const chosen = pick.service.options
			.map((group) => group.choices.find((c) => c.label === pick.options[group.group]))
			.filter((choice) => choice?.item)
			.map((choice) => ({ item: choice.item }))
		return { item_code: pick.service.item_code, options: chosen.length ? JSON.stringify(chosen) : null }
	}),
)
//// Neoffice — what a service cannot do without and nobody answered yet (short or long hair): asked before the hours, never guessed (23.12.2026)
const unanswered = computed(() => picks.value.flatMap((pick) => pick.service.options.filter((group) => group.required && group.choices.length && !pick.options[group.group]).map((group) => group.group)))
const askText = computed(() => {
	const gone = hers.value ? brief.value?.again?.gone || [] : []
	return gone.length ? __("« {0} » is no longer offered: choose another one.", [gone.join(", ")]) : __("Choose first: {0}.", [unanswered.value.join(", ")])
})
const namedPick = (pick) => {
	const answers = pick.service.options.filter((group) => group.required).map((group) => pick.options[group.group]).filter(Boolean)
	return answers.length ? `${pick.service.label} (${answers.join(", ")})` : pick.service.label
}
//// Neoffice — what holds for her at every appointment: her minutes are counted in the hours, her discount in the total (the reservation counts both again), and the reason is said (23.12.2026)
const herDiscount = computed(() => Number(brief.value?.particulars?.discount_percentage) || 0)
//// Neoffice — what she pays and why, said by the reservation with the hours: her discount or a stronger offer of the house, never both; until they are there, her discount alone (24.12.2026)
const costs = computed(() => (slotChosen.value || slots.value[0])?.costs || null)
const whyText = computed(() => {
	const more = slots.value[0]?.more_minutes || brief.value?.particulars?.more_minutes || 0
	return [more ? __("{0} min more for this customer", [more]) : "", costs.value ? costs.value.why : herDiscount.value && picks.value.length ? __("{0} % off, as always", [herDiscount.value]) : ""].filter(Boolean).join(" · ")
})
const ready = computed(() => Boolean((customer.value || (noting.value && caller.name.trim())) && items.value.length && !unanswered.value.length && slotChosen.value))
//// Neoffice — a senior asks a price of her own, for long hair too: a service and its variants cost what they do with the person the appointment is taken with, chosen or the one whose hour it is; the window said everybody's price and her invoice asked more (25.12.2026)
const priceWith = (what) => {
	const who = person.value || slotChosen.value?.sales_person
	const own = who ? what.people?.find((one) => one.sales_person === who)?.price : null
	return Number(own ?? what.price) || 0
}
/** What a choice adds to its service: a variant has its whole price, with her too; an option says what it adds. */
const moreFor = (service, choice) => (choice.price == null ? Number(choice.price_delta) || 0 : Math.round((priceWith(choice) - priceWith(service)) * 100) / 100)
/** The price of what is chosen, options included, as the services announce it, her own discount taken off. */
const total = computed(() =>
	costs.value ? costs.value.total : (1 - herDiscount.value / 100) * picks.value.reduce((sum, { service, options }) => {
		const choices = service.options.map((group) => group.choices.find((choice) => choice.label === options[group.group])).filter(Boolean)
		return sum + priceWith(service) + choices.reduce((more, choice) => more + moreFor(service, choice), 0)
	}, 0),
)
const whenText = computed(() => {
	const hours = slotChosen.value ? [slotChosen.value.starts_at, slotChosen.value.ends_at].filter(Boolean).map(hourOf).join(" → ") : ""
	return [day.value ? dayText(day.value) : "", hours].filter(Boolean).join(", ")
})
const whoText = computed(() => {
	const named = slotChosen.value?.sales_person_name || store.people.find((option) => option.sales_person === person.value)?.sales_person_name
	return named ? __("with {0}", [named], "Customer brief") : __("Whoever")
})
const confirmText = computed(() => (slotChosen.value ? __("Book {0}", [hourOf(slotChosen.value.starts_at)]) : __("Book")))

watch(
	() => props.modelValue,
	async (open) => {
		if (!open) return
		//// Neoffice — the phone field takes nothing until the theme's has loaded (PhoneField.vue): asked for now, it is there when the mobile is typed. Loaded at that
		//// moment only, it dropped a number typed at once, on a call, and the appointment was booked without it (29.12.2026)
		window.neoffice_phone_site?.ready?.()?.catch?.(() => {})
		query.value = ""
		choices.value = []
		customer.value = null
		brief.value = null
		hers.value = false
		creating.value = false
		noting.value = false
		Object.assign(caller, { name: "", phone: "" })
		known.value = []
		picks.value = []
		slots.value = []
		slotChosen.value = null
		notify.value = true
		person.value = props.start?.person?.sales_person || null
		day.value = store.date
		loadingServices.value = true
		services.value = await appointment.services()
		loadingServices.value = false
	},
	{ immediate: true },
)

watch(query, (text) => {
	clearTimeout(searching)
	if (!text || text.length < 2) {
		choices.value = []
		return
	}
	searching = setTimeout(async () => {
		try {
			const answer = await call("pos_next.api.customers.get_customers", { search_term: text, pos_profile: shiftStore.profileName, limit: 8 })
			const list = answer?.message ?? answer
			choices.value = Array.isArray(list) ? list : list?.customers || []
		} catch {
			choices.value = []
		}
	}, 250)
})

//// Neoffice — her card is read as soon as she is chosen, the sentence once the card is there: neither holds the window, and an answer that comes for another customer is dropped (23.12.2026)
watch(customer, async (chosenOne) => {
	const ticket = ++reading
	brief.value = null
	sentence.value = null
	if (hers.value) {
		hers.value = false
		picks.value = []
	}
	if (!chosenOne?.name) return
	const read = await appointment.briefOf(chosenOne.name)
	if (ticket !== reading) return
	brief.value = read
	if (!read?.sentence) return
	const said = await appointment.sentenceOf(chosenOne.name)
	if (ticket === reading) sentence.value = said
})

/** The services of her last visit, chosen in one press, in the order they were done. */
function asLastTime() {
	for (const service of lastTime.value) toggle(service)
	hers.value = true
}

function pickCustomer(row) {
	customer.value = row
	choices.value = []
	noting.value = false
}

//// Neoffice — from the search to a name and a mobile, what was typed going with it (29.12.2026)
async function noteThem() {
	Object.assign(caller, typedFor(query.value))
	noting.value = true
	await nextTick()
	if (caller.name) phoneField.value?.focus()
	else nameField.value?.focus()
}
let lookingFor = null
let looked = 0
watch(
	() => (noting.value ? caller.phone : ""),
	(phone) => {
		clearTimeout(lookingFor)
		const ticket = ++looked
		known.value = []
		if (!isANumber(phone)) return
		lookingFor = setTimeout(async () => {
			const rows = await appointment.customersOfNumber(phone)
			if (ticket === looked) known.value = rows
		}, 250)
	},
)

function createCustomer() {
	creatingName.value = query.value.trim()
	creating.value = true
}
//// Neoffice — the form fills its name when `initialName` CHANGES: the same text typed again would find it empty (the tester, 19.11.2026), so the name is forgotten when the form closes
watch(creating, (open) => {
	if (!open) creatingName.value = ""
})

/** The customer the form made, or the one who already existed and was taken in place of a second one (`neo_existing`): she is the appointment's customer. */
async function onCustomerCreated(made) {
	customer.value = made
	choices.value = []
	query.value = ""
	await customerSearchStore.addCustomerToCache(made)
	showSuccess(made.neo_existing ? __("Customer {0} selected", [made.customer_name]) : __("{0} created and selected", [made.customer_name]))
}

function toggle(service) {
	hers.value = false
	const at = picks.value.findIndex((pick) => pick.service.item_code === service.item_code)
	if (at >= 0) picks.value.splice(at, 1)
	else {
		//// Neoffice — the choice she had last time is proposed, and stands to be changed (23.12.2026)
		const options = {}
		for (const group of service.options || []) {
			const choice = choiceOfLastTime(brief.value, service, group)
			if (choice) options[group.group] = choice.label
		}
		picks.value.push(reactive({ service, options }))
	}
	if (person.value && !offered.value.some((option) => option.sales_person === person.value)) person.value = null
}

// The free slots are asked again whenever what they depend on changes
watch([items, person, day, () => customer.value?.name, () => props.modelValue], async () => {
	slotChosen.value = null
	slots.value = []
	const ticket = ++asking
	if (!props.modelValue || !items.value.length || unanswered.value.length || !day.value) {
		loadingSlots.value = false
		return
	}
	loadingSlots.value = true
	const found = await appointment.slots(day.value, items.value, person.value, customer.value?.name || null)
	if (ticket !== asking) return
	loadingSlots.value = false
	slots.value = found
	// The hour the cashier pressed is the slot she meant, when the reservation offers it
	if (props.start?.from !== null && props.start?.from !== undefined) {
		const wanted = clockOf(props.start.from)
		slotChosen.value = found.find((slot) => hourOf(slot.starts_at) === wanted) || null
	}
})

async function submit() {
	if (working.value || !ready.value) return
	//// Neoffice — somebody noted has no customer file, and a number that is none is said under its field (29.12.2026)
	if (!customer.value && phoneField.value?.check() === false) return
	working.value = true
	const done = await appointment.book(customer.value?.name || null, items.value, slotChosen.value.starts_at, {
		salesPerson: person.value || slotChosen.value.sales_person || null,
		notify: Boolean(customer.value && notify.value),
		...(customer.value ? {} : { person: { name: caller.name.trim(), phone: caller.phone } }),
	})
	working.value = false
	if (!done) return
	await store.refresh()
	emit("booked", done)
	show.value = false
}
</script>
