<!--
  //// Neoffice — added file (no upstream equivalent). The list of the tickets of a closing, the only part that scrolls, with the correction window opened from a ticket (20.12.2026), read from the state of useShiftTickets: the tickets drawer and the
  //// « Tickets » step of the closing drawer show the same pieces.
-->
<template>
	<div class="flex min-w-0 flex-col gap-3 pt-1">
		<div v-if="loading" class="py-10 text-center text-gray-500">
			{{ __("Loading shift data...") }}
		</div>
		<div
			v-else-if="loadError"
			class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
		>
			{{ loadError }}
		</div>

		<template v-else-if="data">
			<!-- What the last correction did, or why a ticket cannot be corrected -->
			<p
				v-if="done"
				class="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800"
				role="status"
			>
				{{ done }}
			</p>
			<p
				v-if="whyNot"
				class="rounded-lg bg-yellow-50 px-3 py-2 text-sm text-yellow-800"
				role="status"
			>
				{{ whyNot }}
			</p>

			<p v-if="!data.tickets.length" class="py-6 text-center text-gray-500">
				{{ __("No ticket in this session yet.") }}
			</p>
			<p v-else-if="!shown.length" class="py-6 text-center text-gray-500">
				{{ __("No ticket matches this search.") }}
			</p>
			<div v-else class="max-w-full rounded-lg border border-gray-200 bg-white">
				<table class="w-full text-sm">
					<thead
						class="sticky top-0 z-[1] bg-white text-xs uppercase tracking-wide text-gray-500"
					>
						<tr>
							<!-- The box of the head ticks, or unticks, every ticket in front of the person (20.12.2026) -->
							<th class="w-10 px-2 py-2 sm:px-3">
								<label class="flex h-8 w-8 cursor-pointer items-center justify-center">
									<input
										type="checkbox"
										class="h-5 w-5 cursor-pointer accent-gray-900"
										:checked="allShownChecked"
										:aria-label="__('Tick all the tickets shown')"
										@change="checkShown($event.target.checked)"
									/>
								</label>
							</th>
							<th
								:aria-sort="ariaSort('date')"
								class="px-2 py-2 sm:px-3 text-start font-medium"
							>
								<button type="button" :class="sortClass('date')" @click="sortBy('date')">
									{{ __("Date") }}
									<SortArrow v-if="sort.key === 'date'" :dir="sort.dir" />
								</button>
							</th>
							<th class="px-2 py-2 sm:px-3 text-start font-medium">
								{{ __("Time") }}
							</th>
							<th
								:aria-sort="ariaSort('number')"
								class="px-2 py-2 sm:px-3 text-start font-medium"
							>
								<button type="button" :class="sortClass('number')" @click="sortBy('number')">
									{{ __("Number") }}
									<SortArrow v-if="sort.key === 'number'" :dir="sort.dir" />
								</button>
							</th>
							<th
								v-if="data.cashiers.length > 1"
								:aria-sort="ariaSort('cashier')"
								class="px-2 py-2 sm:px-3 text-start font-medium"
							>
								<button type="button" :class="sortClass('cashier')" @click="sortBy('cashier')">
									{{ __("Cashier") }}
									<SortArrow v-if="sort.key === 'cashier'" :dir="sort.dir" />
								</button>
							</th>
							<th
								class="hidden px-2 py-2 sm:px-3 text-start font-medium sm:table-cell"
							>
								{{ __("Customer") }}
							</th>
							<th class="px-2 py-2 sm:px-3 text-start font-medium">
								{{ __("Payment") }}
							</th>
							<th
								:aria-sort="ariaSort('total')"
								class="hidden px-2 py-2 sm:px-3 text-end font-medium sm:table-cell"
							>
								<button
									type="button"
									:class="sortClass('total')"
									class="ms-auto"
									@click="sortBy('total')"
								>
									{{ __("Total") }}
									<SortArrow v-if="sort.key === 'total'" :dir="sort.dir" />
								</button>
							</th>
							<th
								v-if="data.can_correct"
								class="sticky right-0 bg-white px-2 py-2 sm:px-3 font-medium"
							>
								<span class="sr-only">{{ __("Action") }}</span>
							</th>
						</tr>
					</thead>
					<tbody>
						<tr
							v-for="ticket in shown"
							:key="ticket.name"
							class="border-t border-gray-100 align-top"
							:class="isChecked(ticket) ? 'bg-green-50' : ''"
						>
							<!-- A box to tick the ticket off against the card terminal's slip: kept on this device -->
							<td class="w-10 px-2 py-2 sm:px-3">
								<label class="flex h-8 w-8 cursor-pointer items-center justify-center">
									<input
										type="checkbox"
										class="h-5 w-5 cursor-pointer accent-gray-900"
										:checked="isChecked(ticket)"
										:aria-label="__('Tick ticket {0}', [ticket.name])"
										@change="check(ticket, $event.target.checked)"
									/>
								</label>
							</td>
							<td
								class="whitespace-nowrap px-2 py-2 sm:px-3 font-medium tabular-nums text-gray-900"
							>
								{{ formatTicketDate(ticket.date) }}
							</td>
							<td
								class="whitespace-nowrap px-2 py-2 sm:px-3 tabular-nums text-gray-900"
							>
								{{ ticket.time }}
							</td>
							<td class="whitespace-nowrap px-2 py-2 sm:px-3 text-gray-700">
								{{ ticket.name }}
								<span
									v-if="ticket.is_return"
									class="ms-1 rounded bg-red-50 px-1.5 py-0.5 text-xs text-red-700"
								>
									{{ __("Return") }}
								</span>
								<!-- On a phone the Total column gives way: its figure is read under the number, so that nothing is read by scrolling sideways -->
								<span
									class="block font-semibold tabular-nums text-gray-900 sm:hidden"
									>{{ formatCurrency(ticket.total) }}</span
								>
								<TotalInCurrency class="sm:hidden" :sale="ticket" />
							</td>
							<td
								v-if="data.cashiers.length > 1"
								class="px-2 py-2 sm:px-3 text-gray-700"
							>
								{{ ticket.cashier }}
							</td>
							<td class="hidden px-2 py-2 sm:px-3 text-gray-700 sm:table-cell">
								{{ ticket.customer }}
								<span v-if="ticket.table" class="text-xs text-gray-500">
									· {{ __("Table") }} {{ ticket.table }}
								</span>
							</td>
							<td class="px-2 py-2 sm:px-3">
								<div
									v-for="(payment, index) in ticket.payments"
									:key="index"
									class="flex flex-wrap items-baseline gap-x-2 text-gray-700"
								>
									<span
										:class="
											mode && payment.mode_of_payment === mode
												? 'font-semibold text-gray-900'
												: ''
										"
									>
										{{ sayNotes(payment) }}
									</span>
									<span class="tabular-nums">{{
										formatCurrency(payment.amount)
									}}</span>
									<span
										v-if="payment.online"
										class="rounded bg-blue-50 px-1.5 py-0.5 text-xs text-blue-700"
									>
										{{ __("Paid online") }}
									</span>
								</div>
							</td>
							<td
								class="hidden whitespace-nowrap px-2 py-2 sm:px-3 text-end tabular-nums sm:table-cell"
							>
								<span class="font-semibold text-gray-900">{{
									formatCurrency(ticket.total)
								}}</span>
								<!-- In the other currency the till takes (25.12.2026) -->
								<TotalInCurrency :sale="ticket" />
								<span v-if="ticket.tips" class="block text-xs text-gray-500">
									{{ __("of which tips") }}
									{{ formatCurrency(ticket.tips) }}
								</span>
							</td>
							<td
								v-if="data.can_correct"
								class="sticky right-0 whitespace-nowrap px-2 py-2 sm:px-3 text-end"
								:class="isChecked(ticket) ? 'bg-green-50' : 'bg-white'"
							>
								<!-- A ticket that cannot be corrected keeps its button, muted: a tap says why -->
								<button
									type="button"
									class="rounded-lg border px-2.5 py-1 text-sm"
									:class="
										ticket.correctable
											? 'border-gray-300 bg-white text-gray-900 hover:bg-gray-50'
											: 'border-gray-200 bg-gray-50 text-gray-400'
									"
									:aria-disabled="!ticket.correctable"
									:title="ticket.correctable ? '' : ticket.why_not"
									@click="correct(ticket)"
								>
									{{ __("Correct") }}
								</button>
							</td>
						</tr>
					</tbody>
				</table>
			</div>
			<p v-if="data.truncated" class="text-xs text-yellow-700">
				{{
					__("The list is cut at {0} tickets: narrow it with the search.", [
						data.tickets.length,
					])
				}}
			</p>
		</template>
	</div>


	<!-- The correction of how the ticket in hand was paid: the cashier's, for their own session, or a till manager's -->
	<TicketCorrectionDialog
		v-if="data?.can_correct"
		v-model="showCorrection"
		:ticket="picked"
		:modes="data.correct_modes || []"
		@corrected="onCorrected"
	/>
</template>

<script setup>
import { toRefs } from "vue";
import { useFormatters } from "../composables/useFormatters";
import { formatTicketDate } from "@/utils/shiftTickets";
import { sayNotes } from "@/utils/currencyTender";
import TotalInCurrency from "@/components/invoices/TotalInCurrency.vue";
import SortArrow from "./SortArrow.vue";
import TicketCorrectionDialog from "./TicketCorrectionDialog.vue";

const props = defineProps({ model: { type: Object, required: true } });
// The state is one reactive object: its refs are read here as refs, so that the template reads and writes them by name
const { loading, loadError, data, mode, done, whyNot, shown, sort, showCorrection, picked, allShownChecked } = toRefs(
	props.model
);
const { sortBy, ariaSort, sortClass, correct, onCorrected, isChecked, check, checkShown } = props.model;
const { formatCurrency } = useFormatters();
</script>
