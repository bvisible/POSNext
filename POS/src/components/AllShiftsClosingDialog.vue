<!--
  //// Neoffice — added file (no upstream equivalent). The main till (14.12.2026): a till manager sees every session open on the
  //// till, person by person (what each sold, the tips, what each payment mode should hold), counts each person's drawer and
  //// closes them all in one go. Each session closes under its own cashier's name, as their own closing dialog would close it.
-->
<template>
	<Dialog v-model="open" :options="{ title: __('Close all sessions'), size: '3xl' }">
		<template #body-content>
			<div class="flex flex-col gap-3">
				<p class="text-sm text-gray-600">
					{{
						result
							? __("Each session is closed under its own cashier's name.")
							: __(
									"Every session open on this till, person by person. Count each person's drawer: nothing is closed until everyone is counted."
							  )
					}}
				</p>

				<div v-if="loading" class="py-10 text-center text-gray-500">
					{{ __("Loading shift data...") }}
				</div>
				<div
					v-else-if="loadError"
					class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
				>
					{{ loadError }}
				</div>

				<!-- After the closing: one line per person, what went wrong said where it did -->
				<template v-else-if="result">
					<div
						v-for="row in result.closed"
						:key="row.closing_shift"
						class="flex items-center justify-between gap-3 rounded-lg border border-green-200 bg-green-50 px-3 py-2"
					>
						<div>
							<p class="font-semibold text-gray-900">{{ row.full_name }}</p>
							<p class="text-xs text-gray-600">{{ row.closing_shift }}</p>
						</div>
						<div class="text-end">
							<p class="font-semibold text-gray-900">
								{{ formatCurrency(row.grand_total) }}
							</p>
							<p class="text-xs" :class="differenceClass(row.difference)">
								{{ __("Difference") }} {{ formatCurrency(row.difference) }}
							</p>
						</div>
					</div>
					<div
						v-for="row in result.failed"
						:key="row.opening_shift"
						class="rounded-lg border border-red-200 bg-red-50 px-3 py-2"
					>
						<p class="font-semibold text-red-700">
							{{ __("{0}: session not closed", [row.full_name]) }}
						</p>
						<p class="text-xs text-red-700">{{ row.error }}</p>
					</div>
				</template>

				<!-- Before: the people with their figures and a count to enter -->
				<template v-else-if="recap">
					<p v-if="!recap.shifts.length" class="py-6 text-center text-gray-500">
						{{ __("No session is open on this till.") }}
					</p>
					<!-- The day so far in one table, as the X recap prints it: a row per person, a column per mode of payment -->
					<div
						v-if="recap.table && recap.shifts.length"
						class="overflow-x-auto rounded-lg border border-gray-200 bg-white"
					>
						<table class="w-full text-xs">
							<thead>
								<tr class="text-gray-500">
									<th
										v-for="column in recap.table.columns"
										:key="column.label"
										class="px-2 py-1.5 font-medium uppercase tracking-wide"
										:class="column.numeric ? 'text-end' : 'text-start'"
									>
										{{ column.label }}
									</th>
								</tr>
							</thead>
							<tbody>
								<tr
									v-for="row in recap.table.rows"
									:key="row[0]"
									class="border-t border-gray-100"
								>
									<td
										v-for="(value, index) in row"
										:key="index"
										class="px-2 py-1.5"
										:class="
											recap.table.columns[index].numeric
												? 'text-end tabular-nums'
												: ''
										"
									>
										{{ value }}
									</td>
								</tr>
								<tr class="border-t-2 border-gray-900 font-semibold">
									<td
										v-for="(value, index) in recap.table.total"
										:key="index"
										class="px-2 py-1.5"
										:class="
											recap.table.columns[index].numeric
												? 'text-end tabular-nums'
												: ''
										"
									>
										{{ value }}
									</td>
								</tr>
							</tbody>
						</table>
					</div>
					<div
						v-for="shift in recap.shifts"
						:key="shift.opening_shift"
						class="rounded-lg border border-gray-200 bg-white px-3 py-2.5"
					>
						<div class="flex items-start justify-between gap-3">
							<div>
								<p class="font-semibold text-gray-900">
									{{ shift.full_name }}
									<span
										v-if="shift.opening_shift === ownShift"
										class="text-xs font-normal text-gray-500"
									>
										({{ __("this device") }})
									</span>
								</p>
								<p class="text-xs text-gray-500">
									{{ __("Since {0}", [since(shift.started)]) }} ·
									{{ __("{0} invoices", [shift.invoices]) }}
								</p>
							</div>
							<div class="text-end">
								<p class="font-semibold text-gray-900">
									{{ formatCurrency(shift.grand_total) }}
								</p>
								<p v-if="shift.tips_total" class="text-xs text-gray-500">
									{{ __("of which tips") }}
									{{ formatCurrency(shift.tips_total) }}
								</p>
								<p v-if="shift.invoices" class="text-xs text-gray-500">
									{{ __("Average ticket (without tips)") }}
									{{ formatCurrency(shift.average_ticket) }}
								</p>
							</div>
						</div>
						<p v-if="shift.waiting_bills" class="mt-1 text-xs text-yellow-700">
							{{
								__("Printed bills not paid yet, submitted by the closing: {0}", [
									shift.waiting_bills,
								])
							}}
						</p>
						<p v-if="shift.open_drafts" class="mt-1 text-xs text-yellow-700">
							{{ __("Unfinished orders left open: {0}", [shift.open_drafts]) }}
						</p>

						<div class="mt-2 flex flex-col gap-1.5">
							<div
								v-for="payment in countable(shift)"
								:key="payment.mode_of_payment"
								class="flex items-center justify-between gap-3 rounded-md bg-gray-50 px-2.5 py-1.5"
							>
								<div>
									<p class="text-sm font-medium text-gray-900">
										{{ payment.mode_of_payment }}
									</p>
									<p class="text-xs text-gray-500">
										{{ __("Expected") }}
										{{ formatCurrency(payment.expected_amount) }}
									</p>
								</div>
								<div class="flex items-center gap-3">
									<span
										v-if="isCounted(shift, payment)"
										class="text-xs font-medium"
										:class="differenceClass(differenceOf(shift, payment))"
									>
										{{ formatCurrency(differenceOf(shift, payment)) }}
									</span>
									<input
										type="number"
										step="0.01"
										min="0"
										inputmode="decimal"
										placeholder="0.00"
										:value="
											counted[shift.opening_shift]?.[
												payment.mode_of_payment
											] ?? ''
										"
										:disabled="closing"
										:aria-label="
											__('Enter actual amount for {0}', [
												`${shift.full_name} · ${payment.mode_of_payment}`,
											])
										"
										class="w-28 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-center text-base font-semibold text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
										@focus="(event) => event.target.select()"
										@input="
											(event) =>
												setCounted(shift, payment, event.target.value)
										"
									/>
								</div>
							</div>
						</div>
					</div>

					<div
						v-if="recap.shifts.length"
						class="flex items-center justify-between rounded-lg bg-gray-100 px-3 py-2"
					>
						<div class="text-sm text-gray-700">
							{{ __("{0} open sessions", [recap.totals.sessions]) }} ·
							{{ __("{0} invoices", [recap.totals.invoices]) }}
						</div>
						<div class="text-end">
							<p class="font-semibold text-gray-900">
								{{ formatCurrency(recap.totals.grand_total) }}
							</p>
							<p v-if="recap.totals.tips_total" class="text-xs text-gray-600">
								{{ __("of which tips") }}
								{{ formatCurrency(recap.totals.tips_total) }}
							</p>
						</div>
					</div>
				</template>
			</div>
		</template>

		<template #actions>
			<div class="flex w-full items-center justify-between gap-2">
				<div class="flex items-center gap-2">
					<Button variant="subtle" :disabled="closing" @click="finish">
						{{ result ? __("Close") : __("Cancel") }}
					</Button>
					<!-- The tickets of the sessions, to search and to filter by payment mode and by cashier (14.12.2026): what to look through when a mode is off -->
					<Button
						v-if="ticketShifts.length"
						variant="subtle"
						:title="__('Searchable list of the tickets of these sessions')"
						:disabled="closing"
						@click="showTickets = true"
					>
						{{ __("Tickets") }}
					</Button>
					<!-- The X recap: every session so far on one sheet, before anything is closed -->
					<Button
						v-if="!result && recap?.shifts.length"
						variant="subtle"
						:title="__('Prints every open session so far, without closing any')"
						:disabled="closing"
						@click="showRecapPrint = true"
					>
						{{ __("X recap") }}
					</Button>
				</div>
				<Button
					v-if="result?.closed.length"
					variant="solid"
					theme="blue"
					@click="showRecapPrint = true"
				>
					{{ __("Print the recap") }}
				</Button>
				<div v-else-if="!result && recap?.shifts.length" class="flex items-center gap-3">
					<span
						v-if="!everyoneCounted"
						class="text-xs font-medium text-yellow-600 md:text-sm"
					>
						{{ __("Please enter all closing amounts") }}
					</span>
					<Button
						variant="solid"
						theme="blue"
						:loading="closing"
						:disabled="!everyoneCounted || closing"
						@click="closeAll"
					>
						{{ __("Close {0} sessions", [recap.shifts.length]) }}
					</Button>
				</div>
			</div>
		</template>
	</Dialog>
	<ShiftTicketsDialog
		v-model="showTickets"
		:pos-profile="posProfile"
		:opening-shifts="ticketShifts"
		@corrected="refresh"
	/>
	<EodPrintDialog
		v-model="showRecapPrint"
		:recap="recapToPrint"
		@done="showSuccess(__('Recap printed'))"
	/>
</template>

<script setup>
import { Button, Dialog } from "frappe-ui";
import { computed, reactive, ref, watch } from "vue";
import { useFormatters } from "../composables/useFormatters";
import { useToast } from "../composables/useToast";
import { call } from "@/utils/apiWrapper";
import EodPrintDialog from "./EodPrintDialog.vue";
import ShiftTicketsDialog from "./ShiftTicketsDialog.vue";
import { failureSentence } from "@/utils/ticketCorrection";

const props = defineProps({
	modelValue: { type: Boolean, required: true },
	posProfile: { type: String, required: true },
	// The shift of the device this dialog is opened from: it is closed with the others, and the till has to know.
	ownShift: { type: String, default: "" },
});
const emit = defineEmits(["update:modelValue", "done"]);

const { formatCurrency } = useFormatters();
const { showError, showSuccess } = useToast();

const open = computed({
	get: () => props.modelValue,
	set: (value) => emit("update:modelValue", value),
});

const loading = ref(false);
const loadError = ref("");
const recap = ref(null);
const closing = ref(false);
const result = ref(null);
// {opening shift: {payment mode: the text typed}}: a text, so an empty field is told from a counted zero.
const counted = reactive({});
// The recap sheet: of the sessions still open (X) before the closing, of the closings after it.
const showRecapPrint = ref(false);
// The tickets of the sessions in front of the person: those still open, or the ones just closed
const showTickets = ref(false);
const ticketShifts = computed(() =>
	result.value
		? result.value.closed.map((row) => row.opening_shift)
		: (recap.value?.shifts || []).map((shift) => shift.opening_shift)
);
const recapToPrint = computed(() => ({
	posProfile: props.posProfile,
	closingShifts: result.value ? result.value.closed.map((row) => row.closing_shift) : [],
}));

function unwrap(response) {
	return response?.message ?? response;
}

async function load() {
	loading.value = true;
	loadError.value = "";
	recap.value = null;
	result.value = null;
	Object.keys(counted).forEach((key) => delete counted[key]);
	try {
		recap.value = unwrap(
			await call("pos_next.api.open_shifts.get_open_shifts_recap", {
				pos_profile: props.posProfile,
			})
		);
	} catch (error) {
		loadError.value = failureSentence(
			error,
			__("Unable to load shift data. Please check your connection and try again.")
		);
	} finally {
		loading.value = false;
	}
}

// A ticket corrected from the list moves what the sessions expect in each mode: the recap is read again, what was counted stays
async function refresh() {
	if (result.value) return;
	try {
		recap.value = unwrap(
			await call("pos_next.api.open_shifts.get_open_shifts_recap", {
				pos_profile: props.posProfile,
			})
		);
	} catch (error) {
		showError(
			failureSentence(
				error,
				__("Unable to load shift data. Please check your connection and try again.")
			)
		);
	}
}

// The dialog can be left by its button, its cross or a click beside it: the till is told of what was closed whichever way.
watch(
	() => props.modelValue,
	(isOpen) => {
		if (isOpen) {
			load();
		} else if (result.value) {
			emit("done", result.value);
			result.value = null;
		}
	},
	{ immediate: true }
);

// A mode that holds no money and should hold none is not counted: the server takes it as zero.
function countable(shift) {
	return shift.payments.filter((payment) => payment.expected_amount || payment.opening_amount);
}

function typed(shift, payment) {
	return counted[shift.opening_shift]?.[payment.mode_of_payment];
}

function isCounted(shift, payment) {
	const value = typed(shift, payment);
	return value !== undefined && value !== "";
}

function differenceOf(shift, payment) {
	return Math.round((Number(typed(shift, payment)) - payment.expected_amount) * 100) / 100;
}

function differenceClass(difference) {
	if (!difference) return "text-green-700";
	return difference > 0 ? "text-blue-700" : "text-red-700";
}

function setCounted(shift, payment, value) {
	counted[shift.opening_shift] = {
		...counted[shift.opening_shift],
		[payment.mode_of_payment]: value,
	};
}

const everyoneCounted = computed(
	() =>
		Boolean(recap.value?.shifts.length) &&
		recap.value.shifts.every((shift) =>
			countable(shift).every((payment) => isCounted(shift, payment))
		)
);

function since(started) {
	const date = new Date(started);
	return Number.isNaN(date.getTime())
		? started
		: date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

async function closeAll() {
	closing.value = true;
	try {
		const figures = {};
		for (const shift of recap.value.shifts) {
			figures[shift.opening_shift] = Object.fromEntries(
				countable(shift).map((payment) => [
					payment.mode_of_payment,
					Number(typed(shift, payment)),
				])
			);
		}
		result.value = unwrap(
			await call("pos_next.api.open_shifts.close_open_shifts", {
				pos_profile: props.posProfile,
				counted: JSON.stringify(figures),
			})
		);
	} catch (error) {
		showError(__("Error submitting closing shift: {0}", [error?.message || ""]));
	} finally {
		closing.value = false;
	}
}

function finish() {
	open.value = false;
}
</script>
