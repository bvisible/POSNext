<!--
  //// Neoffice — added file (no upstream equivalent). What the list of the tickets in front of the person adds up to, mode by mode, for the card of the drawer (20.12.2026), read from the state of useShiftTickets: the tickets drawer and the
  //// « Tickets » step of the closing drawer show the same pieces.
-->
<template>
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
		<!-- Where the check stands (20.12.2026): how many of the tickets in front of the person are ticked, and what they add up to, in the picked mode when one is picked -->
		<div class="mt-4 flex flex-col gap-1 border-t border-gray-200 pt-3" data-test="ticked-summary">
			<p class="text-sm font-semibold text-gray-900">
				{{ __("Ticked {0} of {1}", [checkedCount, count]) }}
			</p>
			<p v-if="checkedCount" class="text-sm tabular-nums text-gray-700">
				{{
					formatCurrency(
						mode ? checkedSummary.byMode[mode] || 0 : checkedSummary.total
					)
				}}
			</p>
			<button
				v-if="Object.keys(checked).length"
				type="button"
				data-test="untick-all"
				class="self-start text-xs text-gray-500 underline hover:text-gray-900"
				@click="uncheckAll"
			>
				{{ __("Untick all") }}
			</button>
		</div>
	</div>
</template>

<script setup>
import { toRefs } from "vue";
import { useFormatters } from "../composables/useFormatters";

const props = defineProps({ model: { type: Object, required: true } });
// The state is one reactive object: its refs are read here as refs, so that the template reads and writes them by name
const { loading, loadError, data, mode, count, summary, period, otherModes, checked, checkedCount, checkedSummary } =
	toRefs(props.model);
const { uncheckAll } = props.model;
const { formatCurrency } = useFormatters();
</script>
