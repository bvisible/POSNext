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

<script setup>
import { toRefs } from "vue";
import { formatTicketDate } from "@/utils/shiftTickets";

const props = defineProps({ model: { type: Object, required: true } });
// The state is one reactive object: its refs are read here as refs, so that the template reads and writes them by name
const { loading, loadError, data, term, mode, user, day, days } = toRefs(props.model);
const { chipClass } = props.model;
</script>
