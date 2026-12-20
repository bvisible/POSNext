<!--
  //// Neoffice — added file (no upstream equivalent). The search and the filters of the tickets of a closing, which stay in place above the list (20.12.2026), read from the state of useShiftTickets: the tickets drawer and the
  //// « Tickets » step of the closing drawer show the same pieces.
-->
<template>
	<div v-if="data && !loading && !loadError" class="flex flex-col gap-2">
		<div class="flex flex-wrap items-center gap-2">
			<!-- Search: the day, the time, the amount, the number, the customer, the table, the cashier or the mode -->
			<input
				:ref="(el) => (model.searchBox = el)"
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
			<!-- The list as it stands (search, filters, order) on a sheet with a box per ticket, to hold against the card terminal's own slip (20.12.2026) -->
			<button
				type="button"
				data-test="print-statement"
				:disabled="!shown.length || printing"
				class="ms-auto inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-gray-900 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
				@click="printStatement"
			>
				<svg
					class="h-4 w-4"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"
				>
					<path d="M6 9V2h12v7" />
					<path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
					<rect x="6" y="14" width="12" height="8" />
				</svg>
				{{ printing ? __("Making the statement...") : __("Print the statement") }}
			</button>
		</div>
		<p
			v-if="printError"
			class="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700"
			role="alert"
		>
			{{ printError }}
		</p>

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

<script setup>
import { toRefs } from "vue";
import { formatTicketDate } from "@/utils/shiftTickets";

const props = defineProps({ model: { type: Object, required: true } });
// The state is one reactive object: its refs are read here as refs, so that the template reads and writes them by name
const { loading, loadError, data, term, mode, user, day, days, shown, printing, printError } = toRefs(
	props.model
);
const { chipClass, printStatement } = props.model;
</script>
