<!--
  //// Neoffice — added file (no upstream equivalent). The body of the main till's closing (14.12.2026): every session open on the
  //// till, person by person, with a count to enter for each; after the closing, one line per person. Since 20.12.2026 it is a mode of
  //// the closing dialog, not a pop-up of its own: the state comes from useAllShiftsClosing, the buttons are AllShiftsClosingActions.
-->
<template>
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
			<ClosingRecapTable v-if="recap.shifts.length" :table="recap.table" />
			<!-- The sessions flow in as many columns as the width allows (26 rem at least each): one column on a phone (20.12.2026) -->
			<div v-if="recap.shifts.length" class="columns-[26rem] gap-3" data-sessions>
			<div
				v-for="shift in recap.shifts"
				:key="shift.opening_shift"
				class="mb-3 break-inside-avoid rounded-lg border border-gray-200 bg-white px-3 py-2.5"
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

				<!-- The same row as the closing of one session: the icon of the mode, « Opening · Expected », the count, and balanced / over / short in colour -->
				<div class="mt-2 flex flex-col gap-2">
					<div
						v-for="payment in countable(shift)"
						:key="payment.mode_of_payment"
						data-mode-row
						class="rounded-lg border px-2.5 py-2 transition-colors"
						:class="ROW[rowTone(shift, payment)]"
					>
						<div class="flex items-center justify-between gap-2">
							<div class="flex min-w-0 items-center gap-2">
								<div
									data-mode-icon
									class="flex-shrink-0 rounded-lg p-1.5"
									:class="getPaymentIcon(payment.mode_of_payment).color"
								>
									<span class="text-base">{{ getPaymentIcon(payment.mode_of_payment).icon }}</span>
								</div>
								<div class="min-w-0">
									<p class="truncate text-sm font-semibold text-gray-900">
										{{ payment.mode_of_payment }}
									</p>
									<p class="truncate text-xs text-gray-500">
										{{ __("Opening") }}
										{{ formatCurrency(payment.opening_amount) }} ·
										{{ __("Expected") }}
										<span class="font-medium text-gray-700">{{
											formatCurrency(payment.expected_amount)
										}}</span>
									</p>
								</div>
							</div>
							<div class="flex flex-shrink-0 items-center gap-2">
								<input
									type="number"
									step="0.01"
									min="0"
									inputmode="decimal"
									placeholder="0.00"
									:value="counted[shift.opening_shift]?.[payment.mode_of_payment] ?? ''"
									:disabled="closing"
									:aria-label="
										__('Enter actual amount for {0}', [
											`${shift.full_name} · ${payment.mode_of_payment}`,
										])
									"
									class="w-24 rounded-lg border border-gray-300 bg-white px-2.5 py-2 text-end text-sm font-semibold text-gray-900 [appearance:textfield] focus:outline-none focus:ring-2 focus:ring-blue-500 md:w-28 md:text-base [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
									@focus="selectAmount"
									@input="(event) => setCounted(shift, payment, event.target.value)"
								/>
								<span
									v-if="isCounted(shift, payment)"
									data-mode-status
									class="w-16 whitespace-nowrap text-end text-xs font-semibold md:w-20 md:text-sm"
									:class="STATUS[rowTone(shift, payment)]"
								>
									{{
										rowTone(shift, payment) === "balanced"
											? __("✓ Balanced")
											: (rowTone(shift, payment) === "over" ? "+" : "-") +
											  formatCurrency(Math.abs(differenceOf(shift, payment)))
									}}
								</span>
							</div>
						</div>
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
	<EodPrintDialog
		v-model="showRecapPrint"
		:recap="recapToPrint"
		@done="showSuccess(__('Recap printed'))"
	/>
</template>

<script setup>
import { useFormatters } from "../composables/useFormatters";
import { getPaymentIcon } from "../utils/paymentIcon";
import { selectAmount } from "../utils/selectAmount";
import ClosingRecapTable from "./ClosingRecapTable.vue";
import { useToast } from "../composables/useToast";
import EodPrintDialog from "./EodPrintDialog.vue";

const props = defineProps({
	// What useAllShiftsClosing gives: the sessions, the counts, the answer of the closing.
	model: { type: Object, required: true },
	posProfile: { type: String, required: true },
	// The shift of the device the closing is opened from: it is closed with the others.
	ownShift: { type: String, default: "" },
});

const { formatCurrency } = useFormatters();
const { showSuccess } = useToast();

// The colours of a row and of its status, by tone: as the closing of one session draws them
const ROW = {
	idle: "border-gray-200 bg-gray-50",
	balanced: "border-green-200 bg-green-50",
	over: "border-blue-200 bg-blue-50",
	short: "border-red-200 bg-red-50",
};
const STATUS = { balanced: "text-green-700", over: "text-blue-700", short: "text-red-700" };

// Refs of the model stay refs: the template reads them as plain values.
const {
	loading,
	loadError,
	recap,
	result,
	counted,
	showRecapPrint,
	recapToPrint,
	countable,
	isCounted,
	differenceOf,
	differenceClass,
	rowTone,
	setCounted,
	since,
	closing,
} = props.model;
</script>
