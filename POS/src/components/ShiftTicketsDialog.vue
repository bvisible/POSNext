<!--
  //// Neoffice — added file (no upstream equivalent). The tickets of a session, to search and to filter (14.12.2026): when what a payment
  //// mode holds is not what was counted (a card terminal that is not wired to the till, a mode chosen by mistake), the ticket is found
  //// here by its time, its amount or its number, and the list is narrowed to one payment mode and one cashier. A till manager lists
  //// every session of the till (`openingShifts`), a cashier their own. A till manager also corrects how a ticket was paid from here: the ticket is
  //// cancelled and sold again with the right payment modes (TicketCorrectionDialog); the list says why a ticket cannot be.
  //// It is the till's wide drawer (NeoDrawer, 20.12.2026): a closing can cover several days, so every ticket shows its day, the list sorts on a click
  //// on a title (the newest first by default), the search and the filters stay in place above the list, and the card at the right adds up what the
  //// list in front of the person holds, mode by mode, to be held against the card terminal's own total.
-->
<template>
	<NeoDrawer v-model="open" :title="title" :eyebrow="eyebrow">
		<template v-if="data && !loading && !loadError" #tools>
			<div class="flex flex-col gap-2">
				<div class="flex flex-wrap items-center gap-2">
					<!-- Search: the day, the time, the amount, the number, the customer, the table, the cashier or the mode -->
					<input
						ref="searchBox"
						v-model="term"
						type="search"
						inputmode="search"
						autocomplete="off"
						:placeholder="__('Search by date, time, amount, number, customer or table')"
						:aria-label="__('Search by date, time, amount, number, customer or table')"
						class="min-w-[14rem] flex-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
					/>
					<select
						v-if="days.length > 1"
						v-model="day"
						:aria-label="__('Date')"
						class="rounded-lg border border-gray-300 bg-white px-2.5 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
					>
						<option value="">{{ __("All dates") }}</option>
						<option v-for="value in days" :key="value" :value="value">
							{{ formatTicketDate(value) }}
						</option>
					</select>
					<select
						v-if="data.cashiers.length > 1"
						v-model="user"
						:aria-label="__('Cashier')"
						class="rounded-lg border border-gray-300 bg-white px-2.5 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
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

				<!-- Filter: one payment mode -->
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
				</div>
			</div>
		</template>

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
							>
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
									<span v-if="ticket.tips" class="block text-xs text-gray-500">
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

		<!-- What the list in front of the person adds up to, mode by mode: the figure to hold against the card terminal's own total -->
		<template #card>
			<div v-if="data && !loading && !loadError" class="flex flex-col gap-1">
				<p class="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
					{{ __("What the list adds up to") }}
				</p>
				<p class="mt-1 text-2xl font-semibold leading-tight text-gray-900">
					{{ count === 1 ? __("1 ticket") : __("{0} tickets", [count]) }} ·
					<!-- With a payment mode picked, the figure in front is what that mode took (a ticket paid in two modes counts only its part): the one to hold against the terminal's own total -->
					<template v-if="mode">
						{{ mode }} {{ formatCurrency(summary.byMode[mode] || 0) }}
					</template>
					<template v-else>{{ formatCurrency(summary.total) }}</template>
				</p>
				<p v-if="period" class="text-sm text-gray-500">{{ period }}</p>
				<ul class="mt-4 flex flex-col gap-2 text-sm text-gray-700">
					<li v-for="(amount, name) in otherModes" :key="name" class="flex justify-between gap-3">
						<span>{{ name }}</span>
						<span class="font-semibold tabular-nums text-gray-900">{{
							formatCurrency(amount)
						}}</span>
					</li>
					<li v-if="summary.tips" class="flex justify-between gap-3">
						<span>{{ __("of which tips") }}</span>
						<span class="font-semibold tabular-nums text-gray-900">{{
							formatCurrency(summary.tips)
						}}</span>
					</li>
				</ul>
			</div>
		</template>

		<template #foot>
			<button
				type="button"
				class="inline-flex items-center justify-center gap-2 rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-gray-900 focus:ring-offset-2"
				@click="open = false"
			>
				{{ __("Close") }}
				<kbd class="rounded bg-white/20 px-1.5 py-0.5 text-xs font-medium">Esc</kbd>
			</button>
		</template>
	</NeoDrawer>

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
import { computed, nextTick, ref, watch } from "vue";
import { useFormatters } from "../composables/useFormatters";
import { call } from "@/utils/apiWrapper";
import {
	dateRange,
	daysOf,
	filterTickets,
	formatTicketDate,
	sortTickets,
	summarize,
} from "@/utils/shiftTickets";
import { failureSentence } from "@/utils/ticketCorrection";
import NeoDrawer from "./NeoDrawer.vue";
import SortArrow from "./SortArrow.vue";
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
const day = ref("");
// The column the list is sorted on, and which way: the newest first until a title is clicked
const sort = ref({ key: "date", dir: "desc" });
const searchBox = ref(null);
// The correction of a ticket: the ticket in hand, what the last one did, and why a ticket was refused when it was tapped
const showCorrection = ref(false);
const picked = ref(null);
const done = ref("");
const whyNot = ref("");

const multiple = computed(() => props.openingShifts.length > 1);
const title = computed(() =>
	multiple.value ? __("Tickets of the sessions") : __("Tickets of the session")
);
const eyebrow = computed(() =>
	multiple.value
		? `${props.posProfile} · ${__("{0} sessions", [props.openingShifts.length])}`
		: props.posProfile
);
const days = computed(() => (data.value ? daysOf(data.value.tickets) : []));
const shown = computed(() =>
	data.value
		? sortTickets(
				filterTickets(data.value.tickets, {
					term: term.value,
					mode: mode.value,
					user: user.value,
					date: day.value,
				}),
				sort.value
		  )
		: []
);
// The days the list in front of the person covers: « 19.12.2026 – 20.12.2026 », or the one day
const period = computed(() => {
	const { from, to } = dateRange(shown.value);
	if (!from) return "";
	return from === to
		? formatTicketDate(from)
		: `${formatTicketDate(from)} – ${formatTicketDate(to)}`;
});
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

// The way a column sorts when its title is clicked the first time; a second click turns it round
const FIRST_DIRECTION = { date: "desc", number: "desc", cashier: "asc", total: "desc" };
function sortBy(key) {
	sort.value =
		sort.value.key === key
			? { key, dir: sort.value.dir === "asc" ? "desc" : "asc" }
			: { key, dir: FIRST_DIRECTION[key] || "desc" };
}
const ariaSort = (key) =>
	sort.value.key === key ? (sort.value.dir === "asc" ? "ascending" : "descending") : undefined;
const sortClass = (key) => [
	"inline-flex items-center gap-1 rounded uppercase tracking-wide hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
	sort.value.key === key ? "text-gray-900" : "",
];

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
		day.value = "";
		sort.value = { key: "date", dir: "desc" };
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
