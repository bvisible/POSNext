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
					<!-- One difference per currency (22.12.2026), the second one only when it is not zero: a drawer in euros is never added to one in francs -->
					<p
						v-for="gap in differencesOf(row)"
						:key="gap.currency"
						class="text-xs"
						:class="differenceClass(gap.amount)"
						data-closed-difference
					>
						{{ __("Difference") }}
						{{ sayMoney(gap.amount, gap.symbol, formatCurrency) }}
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
			<!-- How far the count is: one mark per amount, in the colour of its row (22.12.2026) -->
			<div
				v-if="marks.length"
				data-progress
				class="flex flex-wrap items-center gap-x-3 gap-y-1"
			>
				<p class="text-sm font-semibold text-gray-900">{{ progressText }}</p>
				<div class="flex flex-wrap gap-1" aria-hidden="true">
					<span
						v-for="(tone, index) in marks"
						:key="index"
						class="h-1.5 w-6 rounded-full"
						:class="MARK[tone]"
					></span>
				</div>
			</div>
			<p v-else-if="recap.shifts.length" data-nothing-to-count class="text-sm text-gray-600">
				{{ __("No session holds money: there is nothing to count.") }}
			</p>
			<!-- The sessions flow in as many columns as the width allows (26 rem at least each): one column on a phone (20.12.2026).
			     A session that holds no money and leaves nothing waiting has no card: its line in the table above says it (22.12.2026).
			     The tips and the average ticket are in that table too: the card keeps one line of head, so that several people fit a screen. -->
			<div
				v-if="shownShifts.length"
				class="columns-[26rem] gap-3"
				data-sessions
				data-count-list="sessions"
			>
				<div
					v-for="shift in shownShifts"
					:key="shift.opening_shift"
					data-session
					class="mb-2.5 break-inside-avoid rounded-lg border border-gray-200 bg-white p-2"
				>
					<div class="flex items-baseline justify-between gap-3 px-1">
						<p class="min-w-0 truncate text-sm font-semibold text-gray-900">
							{{ shift.full_name }}
							<span class="text-xs font-normal text-gray-500">
								<template v-if="shift.opening_shift === ownShift"
									>({{ __("this device") }})</template
								>
								· {{ __("Since {0}", [since(shift.started)]) }} ·
								{{
									shift.invoices === 1
										? __("{0} invoice", [1])
										: __("{0} invoices", [shift.invoices])
								}}
							</span>
						</p>
						<p class="flex-shrink-0 text-sm font-semibold tabular-nums text-gray-900">
							{{ formatCurrency(shift.grand_total) }}
						</p>
					</div>
					<p v-if="shift.waiting_bills" class="mt-1 px-1 text-xs text-yellow-700">
						{{
							__("Printed bills not paid yet, submitted by the closing: {0}", [
								shift.waiting_bills,
							])
						}}
					</p>
					<p v-if="shift.open_drafts" class="mt-1 px-1 text-xs text-yellow-700">
						{{ __("Unfinished orders left open: {0}", [shift.open_drafts]) }}
					</p>

					<!-- The same row as the closing of one session (CountRow) -->
					<div v-if="countable(shift).length" class="mt-1.5 flex flex-col gap-1.5">
						<CountRow
							v-for="payment in countable(shift)"
							:key="payment.mode_of_payment"
							:payment="payment"
							:is-cash="payment.mode_of_payment === recap.cash_mode_of_payment"
							:value="counted[shift.opening_shift]?.[payment.mode_of_payment] ?? ''"
							:difference="
								isCounted(shift, payment) ? differenceOf(shift, payment) : 0
							"
							:state="rowState(shift, payment)"
							:tips="payment.tips_amount || 0"
							:symbol-place="twoCurrencies"
							:home="recap.company_currency"
							:rate="rateOf(payment)"
							:disabled="closing"
							:label="
								__('Enter actual amount for {0}', [
									`${shift.full_name} · ${payment.mode_of_payment}`,
								])
							"
							@count="(value) => setCounted(shift, payment, value)"
						/>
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
						<span data-tips-in-cash
							>({{ __("in cash") }}
							{{ formatCurrency(recap.totals.tips_in_cash || 0) }})</span
						>
					</p>
				</div>
			</div>
		</template>

		<!-- What is done and what was collected, as the closing of one session ends it (20.12.2026): the cash withdrawal, then the tax summary of the whole till. -->
		<div
			v-if="!loading && !loadError && recap?.shifts.length"
			class="grid grid-cols-[repeat(auto-fit,minmax(min(22rem,100%),1fr))] items-start gap-3"
			data-closing-facts
		>
			<div
				v-if="recap.closing_withdrawal_problem && !result"
				class="col-span-full rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800"
			>
				{{
					__("No cash withdrawal at this closing: {0}", [
						recap.closing_withdrawal_problem,
					])
				}}
			</div>

			<!-- What leaves the drawers, one card under the other: the tips, then the withdrawal -->
			<div v-if="cashLeaves" class="flex flex-col gap-3" data-cash-out>
				<!-- The tips handed out before the Z, then what is withdrawn (22.12.2026): the order in which the cash leaves the drawers -->
				<TipsPayoutCard
					v-if="tipsOffered && !result"
					:payout="tips"
					:asked="tipsAsked"
					:left="canWithdraw || !cashIsCounted ? null : cashRemaining"
					:disabled="closing"
					@toggle="toggleTips"
				/>

				<!-- The cash taken out of the drawers: one amount for the whole till, from the cash counted over every session -->
				<div
					v-if="canWithdraw && !result"
					data-withdrawal
					class="overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm"
				>
					<div class="border-b border-amber-200 bg-amber-50 px-3 py-2.5 md:px-5 md:py-3">
						<h3 class="text-sm font-medium text-amber-900 md:text-lg">
							{{ __("Cash Withdrawal") }}
						</h3>
						<p class="mt-1 text-xs text-amber-700">
							{{
								__(
									"Withdraw cash from the register. The remaining amount will be suggested as opening balance for the next shift."
								)
							}}
						</p>
					</div>
					<div class="p-3 md:p-4">
						<div class="grid grid-cols-1 gap-3 sm:grid-cols-3 md:gap-4">
							<div
								class="rounded-lg border border-gray-200 bg-gray-50 p-3 text-start"
							>
								<span
									class="mb-1 block text-xs font-medium uppercase text-gray-500"
									>{{ __("Cash Counted") }}</span
								>
								<CashCountedFigure
									:counted="cashIsCounted ? cashCounted : null"
									:tips="tips.total"
								/>
							</div>
							<div
								class="rounded-lg border border-amber-300 bg-white p-3 text-start"
							>
								<label
									for="all-shifts-withdrawal"
									class="mb-1 block text-xs font-medium uppercase text-amber-700"
									>{{ __("Withdraw") }}</label
								>
								<input
									id="all-shifts-withdrawal"
									data-withdrawal-input
									type="number"
									step="0.01"
									min="0"
									inputmode="decimal"
									:value="withdrawal"
									:max="cashCounted"
									:disabled="closing"
									class="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-2 text-lg text-gray-900 [appearance:textfield] focus:outline-none focus:ring-2 focus:ring-blue-500"
									@focus="selectAmount"
									@input="(event) => setWithdrawal(event.target.value)"
								/>
								<div class="mt-1 text-xs text-amber-600">
									{{ __("Leave it empty if you take nothing out") }}
								</div>
							</div>
							<div
								class="rounded-lg border p-3 text-start"
								:class="
									cashRemaining > 0
										? 'border-green-200 bg-green-50'
										: 'border-gray-200 bg-gray-50'
								"
							>
								<span
									class="mb-1 block text-xs font-medium uppercase"
									:class="cashRemaining > 0 ? 'text-green-600' : 'text-gray-500'"
									>{{ __("Remaining") }}</span
								>
								<div
									class="text-lg font-bold md:text-xl"
									:class="cashRemaining > 0 ? 'text-green-700' : 'text-gray-900'"
									data-cash-remaining
								>
									{{ cashIsCounted ? formatCurrency(cashRemaining) : "–" }}
								</div>
								<div
									class="mt-1 text-xs"
									:class="cashRemaining > 0 ? 'text-green-600' : 'text-gray-500'"
								>
									{{ __("Next opening balance") }}
								</div>
							</div>
						</div>
						<div
							v-if="withdrawalAmount > 0 && withdrawalExceedsCash"
							class="mt-3 rounded-lg border border-red-200 bg-red-50 p-3"
							data-withdrawal-warning
						>
							<p class="text-xs font-medium text-red-700 md:text-sm">
								{{
									tips.total
										? __(
												"The withdrawal is larger than the cash the tips leave in the drawer."
										  )
										: __(
												"Withdrawal amount cannot exceed the counted cash amount."
										  )
								}}
							</p>
						</div>
					</div>
				</div>

				<!-- Once closed: the tips handed out, then what was withdrawn -->
				<div
					v-if="result && result.tips_paid > 0"
					data-tips-paid
					class="flex items-center justify-between rounded-lg border border-gray-200 bg-white p-3 md:p-4"
				>
					<div>
						<p class="text-sm font-medium text-gray-900">
							{{ __("Tips handed out") }}
						</p>
						<!-- What stays is said once, by the last of the two amounts that left -->
						<p v-if="!(result.cash_withdrawn > 0)" class="mt-1 text-xs text-gray-600">
							{{
								__("Remaining balance for next shift: {0}", [
									formatCurrency(leftAfterClosing),
								])
							}}
						</p>
					</div>
					<p class="text-lg font-bold tabular-nums text-gray-900 md:text-xl">
						{{ formatCurrency(result.tips_paid) }}
					</p>
				</div>

				<!-- Once closed: what really left the drawers (the share of a session that could not be closed is still in its drawer) -->
				<div
					v-if="result && result.cash_withdrawn > 0"
					data-withdrawn
					class="rounded-lg border border-amber-200 bg-amber-50 p-3 md:p-4"
				>
					<div class="flex items-center justify-between">
						<div>
							<p class="text-sm font-medium text-amber-900">
								{{ __("Cash Withdrawn") }}
							</p>
							<p class="mt-1 text-xs text-amber-700">
								{{
									__("Remaining balance for next shift: {0}", [
										formatCurrency(leftAfterClosing),
									])
								}}
							</p>
						</div>
						<div class="text-lg font-bold text-amber-900 md:text-xl">
							{{ formatCurrency(result.cash_withdrawn) }}
						</div>
					</div>
				</div>
			</div>

			<!-- What was collected in taxes, over every session: one line per account and rate, as the closing of one session lists them -->
			<div
				v-if="taxes.length"
				data-tax-summary
				class="overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm"
			>
				<div class="border-b border-gray-200 bg-gray-50 px-3 py-2.5 md:px-5 md:py-3">
					<h3 class="text-sm font-medium text-gray-900 md:text-lg">
						{{ __("Tax Summary") }}
					</h3>
				</div>
				<div class="p-3 md:p-4">
					<div class="flex flex-col gap-2 md:gap-3">
						<div
							v-for="(tax, idx) in taxes"
							:key="idx"
							class="flex items-center justify-between border-b border-gray-100 py-2 last:border-0"
						>
							<div>
								<p class="text-xs font-medium text-gray-900 md:text-sm">
									{{ tax.account_head }}
								</p>
								<p v-if="Number(tax.rate)" class="text-xs text-gray-500">
									{{ formatQuantity(tax.rate) }}%
								</p>
							</div>
							<p class="text-sm font-semibold text-gray-900 md:text-base">
								{{ formatCurrency(tax.amount) }}
							</p>
						</div>
					</div>
					<div class="mt-3 border-t border-gray-200 pt-3 md:mt-4 md:pt-4">
						<div class="flex items-center justify-between">
							<span class="text-xs font-medium text-gray-700 md:text-sm">{{
								__("Total Tax Collected")
							}}</span>
							<span
								class="text-base font-bold text-gray-900 md:text-lg"
								data-tax-total
								>{{ formatCurrency(totalTax) }}</span
							>
						</div>
					</div>
				</div>
			</div>
		</div>
	</div>
	<EodPrintDialog
		v-model="showRecapPrint"
		:recap="recapToPrint"
		@done="showSuccess(__('Recap printed'))"
	/>
</template>

<script setup>
import { computed } from "vue";
import { useFormatters } from "../composables/useFormatters";
import { sayExchange, sayMoney } from "../utils/cashDrawers";
import { selectAmount } from "../utils/selectAmount";
import ClosingRecapTable from "./ClosingRecapTable.vue";
import CashCountedFigure from "./CashCountedFigure.vue";
import CountRow from "./CountRow.vue";
import TipsPayoutCard from "./TipsPayoutCard.vue";
import { useToast } from "../composables/useToast";
import EodPrintDialog from "./EodPrintDialog.vue";

const props = defineProps({
	// What useAllShiftsClosing gives: the sessions, the counts, the answer of the closing.
	model: { type: Object, required: true },
	posProfile: { type: String, required: true },
	// The shift of the device the closing is opened from: it is closed with the others.
	ownShift: { type: String, default: "" },
});

const { formatCurrency, formatQuantity } = useFormatters();
const { showSuccess } = useToast();

// The marks of the progress line, in the colours of the rows
const MARK = {
	next: "bg-amber-300",
	todo: "bg-amber-300",
	balanced: "bg-green-500",
	over: "bg-red-500",
	short: "bg-red-500",
};

// What the server says of each currency; a till that answers with the one amount of before is read the same
function differencesOf(row) {
	const all = row.differences || [{ currency: "", symbol: "", amount: row.difference }];
	return all.filter((gap, index) => !index || gap.amount);
}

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
	rowState,
	missingCount,
	setCounted,
	since,
	closing,
	withdrawal,
	setWithdrawal,
	taxes,
	totalTax,
	canWithdraw,
	cashCounted,
	cashIsCounted,
	cashRemaining,
	withdrawalAmount,
	withdrawalExceedsCash,
	byCurrency,
	tips,
	tipsAsked,
	tipsOffered,
	toggleTips,
} = props.model;
const twoCurrencies = computed(() => byCurrency.value.length > 1);
// The rate a session took the currency of this drawer at, to read only
const rateOf = (payment) =>
	payment.currency
		? sayExchange({
				symbol: payment.symbol,
				rate: payment.exchange_rate,
				home: recap.value.company_currency,
		  })
		: "";

const cashLeaves = computed(() =>
	result.value
		? result.value.tips_paid > 0 || result.value.cash_withdrawn > 0
		: tipsOffered.value || canWithdraw.value
);
// What stays in the drawers of the sessions that did close
const leftAfterClosing = computed(() =>
	Math.max(
		0,
		cashCounted.value - (result.value?.cash_withdrawn || 0) - (result.value?.tips_paid || 0)
	)
);

const shownShifts = computed(() =>
	(recap.value?.shifts || []).filter(
		(shift) => countable(shift).length || shift.waiting_bills || shift.open_drafts
	)
);
const marks = computed(() =>
	(recap.value?.shifts || []).flatMap((shift) =>
		countable(shift).map((payment) => rowState(shift, payment))
	)
);
const progressText = computed(() => {
	const missing = missingCount.value;
	if (!missing) return __("Everything is counted");
	return missing === 1
		? __("1 amount left to enter")
		: __("{0} amounts left to enter", [missing]);
});
</script>
