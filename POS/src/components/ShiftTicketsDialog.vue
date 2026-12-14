<!--
  //// Neoffice — added file (no upstream equivalent). The tickets of a session, to search and to filter (14.12.2026): when what a payment
  //// mode holds is not what was counted (a card terminal that is not wired to the till, a mode chosen by mistake), the ticket is found
  //// here by its time, its amount or its number, and the list is narrowed to one payment mode and one cashier. A till manager lists
  //// every session of the till (`openingShifts`), a cashier their own. A till manager also corrects how a ticket was paid from here: the ticket is
  //// cancelled and sold again with the right payment modes (TicketCorrectionDialog); the list says why a ticket cannot be.
-->
<template>
	<Dialog
		v-model="open"
		:options="{
			title: multiple ? __('Tickets of the sessions') : __('Tickets of the session'),
			size: '4xl',
		}"
	>
		<template #body-content>
			<div class="flex min-w-0 flex-col gap-3">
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
					<!-- Search: the time, the amount, the number, the customer, the table, the cashier or the mode -->
					<input
						ref="searchBox"
						v-model="term"
						type="search"
						inputmode="search"
						autocomplete="off"
						:placeholder="__('Search by time, amount, number, customer or table')"
						:aria-label="__('Search by time, amount, number, customer or table')"
						class="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
					/>

					<!-- Filters: one payment mode, one cashier -->
					<div class="flex flex-wrap items-center gap-2">
						<button
							type="button"
							:class="chipClass(!mode)"
							:aria-pressed="!mode"
							@click="mode = ''"
						>
							{{ __("All payment modes") }}
						</button>
						<button
							v-for="name in data.modes"
							:key="name"
							type="button"
							:class="chipClass(mode === name)"
							:aria-pressed="mode === name"
							@click="mode = mode === name ? '' : name"
						>
							{{ name }}
						</button>
						<select
							v-if="data.cashiers.length > 1"
							v-model="user"
							:aria-label="__('Cashier')"
							class="ms-auto rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
						>
							<option value="">{{ __("All cashiers") }}</option>
							<option
								v-for="cashier in data.cashiers"
								:key="cashier.user"
								:value="cashier.user"
							>
								{{ cashier.full_name }}
							</option>
						</select>
					</div>

					<!-- What the list in front of the person adds up to, mode by mode: the figure to hold against the card terminal's own total -->
					<div
						class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg bg-gray-100 px-3 py-2 text-sm"
					>
						<span class="font-medium text-gray-900">
							{{ count === 1 ? __("1 ticket") : __("{0} tickets", [count]) }} ·
							<!-- With a payment mode picked, the figure in front is what that mode took (a ticket paid in two modes counts only its part): the one to hold against the terminal's own total -->
							<template v-if="mode">
								{{ mode }} {{ formatCurrency(summary.byMode[mode] || 0) }}
							</template>
							<template v-else>{{ formatCurrency(summary.total) }}</template>
						</span>
						<span class="flex flex-wrap gap-x-3 text-gray-700">
							<span v-for="(amount, name) in otherModes" :key="name">
								{{ name }}
								<span class="font-semibold tabular-nums">{{
									formatCurrency(amount)
								}}</span>
							</span>
							<span v-if="summary.tips">
								{{ __("of which tips") }}
								<span class="font-semibold tabular-nums">{{
									formatCurrency(summary.tips)
								}}</span>
							</span>
						</span>
					</div>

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
					<div
						v-else
						class="max-h-[50vh] max-w-full overflow-auto rounded-lg border border-gray-200 bg-white"
					>
						<table class="w-full text-sm">
							<thead
								class="sticky top-0 bg-white text-xs uppercase tracking-wide text-gray-500"
							>
								<tr>
									<th class="px-2 py-2 sm:px-3 text-start font-medium">
										{{ __("Time") }}
									</th>
									<th class="px-2 py-2 sm:px-3 text-start font-medium">
										{{ __("Number") }}
									</th>
									<th
										v-if="data.cashiers.length > 1"
										class="px-2 py-2 sm:px-3 text-start font-medium"
									>
										{{ __("Cashier") }}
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
										class="hidden px-2 py-2 sm:px-3 text-end font-medium sm:table-cell"
									>
										{{ __("Total") }}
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
								>
									<td
										class="whitespace-nowrap px-2 py-2 sm:px-3 font-medium tabular-nums text-gray-900"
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
									</td>
									<td
										v-if="data.cashiers.length > 1"
										class="px-2 py-2 sm:px-3 text-gray-700"
									>
										{{ ticket.cashier }}
									</td>
									<td
										class="hidden px-2 py-2 sm:px-3 text-gray-700 sm:table-cell"
									>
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
												{{ payment.mode_of_payment }}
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
										<span
											v-if="ticket.tips"
											class="block text-xs text-gray-500"
										>
											{{ __("of which tips") }}
											{{ formatCurrency(ticket.tips) }}
										</span>
									</td>
									<td
										v-if="data.can_correct"
										class="sticky right-0 whitespace-nowrap bg-white px-2 py-2 sm:px-3 text-end"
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
		</template>

		<template #actions>
			<div class="flex w-full justify-start">
				<Button variant="subtle" @click="open = false">{{ __("Close") }}</Button>
			</div>
		</template>
	</Dialog>

	<!-- A till manager's correction of how the ticket in hand was paid -->
	<TicketCorrectionDialog
		v-if="data?.can_correct"
		v-model="showCorrection"
		:ticket="picked"
		:modes="data.correct_modes || []"
		@corrected="onCorrected"
	/>
</template>

<script setup>
import { Button, Dialog } from "frappe-ui";
import { computed, nextTick, ref, watch } from "vue";
import { useFormatters } from "../composables/useFormatters";
import { call } from "@/utils/apiWrapper";
import { filterTickets, summarize } from "@/utils/shiftTickets";
import { failureSentence } from "@/utils/ticketCorrection";
import TicketCorrectionDialog from "./TicketCorrectionDialog.vue";

const props = defineProps({
	modelValue: { type: Boolean, required: true },
	posProfile: { type: String, required: true },
	// The sessions to list (opening shift names); none: the session of the person who opens the dialog
	openingShifts: { type: Array, default: () => [] },
});
const emit = defineEmits(["update:modelValue", "corrected"]);

const { formatCurrency } = useFormatters();

const open = computed({
	get: () => props.modelValue,
	set: (value) => emit("update:modelValue", value),
});

const loading = ref(false);
const loadError = ref("");
const data = ref(null);
const term = ref("");
const mode = ref("");
const user = ref("");
const searchBox = ref(null);
// The correction of a ticket: the ticket in hand, what the last one did, and why a ticket was refused when it was tapped
const showCorrection = ref(false);
const picked = ref(null);
const done = ref("");
const whyNot = ref("");

const multiple = computed(() => props.openingShifts.length > 1);
const shown = computed(() =>
	data.value
		? filterTickets(data.value.tickets, {
				term: term.value,
				mode: mode.value,
				user: user.value,
		  })
		: []
);
const summary = computed(() => summarize(shown.value));
// The other payment modes of the list, once one is picked: what the same tickets took in the other modes
const otherModes = computed(() =>
	Object.fromEntries(
		Object.entries(summary.value.byMode).filter(([name]) => name !== mode.value)
	)
);
const count = computed(() => shown.value.length);

function chipClass(active) {
	return [
		"rounded-full border px-3 py-1 text-sm transition-colors",
		active
			? "border-gray-900 bg-gray-900 text-white"
			: "border-gray-300 bg-white text-gray-700 hover:bg-gray-50",
	];
}

function unwrap(response) {
	return response?.message ?? response;
}

function correct(ticket) {
	done.value = "";
	whyNot.value = "";
	if (!ticket.correctable) {
		whyNot.value = ticket.why_not;
		return;
	}
	picked.value = ticket;
	showCorrection.value = true;
}

// The list is read again, the search and the filters kept: the person goes on with the next ticket
async function onCorrected(result) {
	done.value = __("Ticket {0} was cancelled and sold again as {1}.", [
		result.cancelled,
		result.corrected,
	]);
	// The expected amounts of the closing windows behind this one have moved with the modes
	emit("corrected", result);
	await load(true);
}

async function load(keepFilters = false) {
	loading.value = true;
	loadError.value = "";
	if (!keepFilters) {
		data.value = null;
		term.value = "";
		mode.value = "";
		user.value = "";
		done.value = "";
		whyNot.value = "";
	}
	try {
		data.value = unwrap(
			await call("pos_next.api.shift_tickets.get_shift_tickets", {
				pos_profile: props.posProfile,
				opening_shifts: props.openingShifts.length
					? JSON.stringify(props.openingShifts)
					: undefined,
			})
		);
	} catch (error) {
		loadError.value = failureSentence(
			error,
			__("Unable to load the tickets. Please check your connection and try again.")
		);
	} finally {
		loading.value = false;
	}
	await nextTick();
	if (!keepFilters) searchBox.value?.focus();
}

watch(
	() => props.modelValue,
	(isOpen) => {
		if (isOpen) load();
	},
	{ immediate: true }
);
</script>
