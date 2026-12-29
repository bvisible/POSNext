<!--
  //// Neoffice — added file (no upstream equivalent). The ticket in hand, in the card beside the list (28.12.2026): what it came to, its lines, what came back of it.
-->
<template>
	<div v-if="ticket" class="flex flex-col gap-3 text-gray-900" data-test="ticket-card">
		<div>
			<p v-if="!headed" class="text-xs font-semibold uppercase tracking-wider text-gray-600">{{ ticket.name }}</p>
			<p class="mt-0.5 text-[2.5rem] font-bold leading-tight tracking-tight tabular-nums md:text-[3.5rem] lg:text-[3.25rem]" data-test="ticket-total">
				<span class="me-1.5 text-[1.125rem] font-semibold">{{ currency }}</span>{{ formatCurrency(ticketTotal(ticket)) }}
			</p>
			<TotalInCurrency :sale="ticket" />
			<p class="mt-1 text-sm text-gray-700 md:text-base">
				{{ formatDate(ticket.posting_date) }} {{ formatTime(ticket.posting_time) }} · {{ ticket.customer_name }}
			</p>
			<p v-if="ways.length < 2" class="mt-0.5 text-sm text-gray-700 md:text-base" data-test="ticket-paid">{{ ways[0]?.name || notPaid }}</p>
			<span
				v-if="room"
				:data-test="`room-card-${ticket.name}`"
				class="mt-1.5 inline-block rounded-full bg-white px-2 py-0.5 text-xs font-medium text-gray-800"
				>{{ room }}</span
			>
			<TicketStatus v-if="!onRoom" :ticket="ticket" class="mt-1.5" />
		</div>
		<!-- Paid several ways: a line for each, with its amount (asked on 28.12.2026) -->
		<dl v-if="ways.length > 1" class="flex flex-col gap-1 border-t border-gray-300 pt-3 text-sm md:text-[1.125rem] lg:text-[1.0625rem]" data-test="ticket-paid">
			<div v-for="way in ways" :key="way.name" class="flex justify-between gap-3">
				<dt class="min-w-0">{{ way.name }}</dt>
				<dd class="flex-none tabular-nums">{{ formatCurrency(way.amount) }}</dd>
			</div>
		</dl>
		<dl v-if="sum.lines.length" class="flex flex-col gap-1.5 border-t border-gray-300 pt-3 text-sm md:text-[1.125rem] lg:text-[1.0625rem]">
			<div v-for="(line, index) in sum.lines" :key="index" class="flex justify-between gap-3" data-test="ticket-line">
				<dt class="min-w-0">{{ line.quantity }} × {{ line.name }}</dt>
				<dd class="flex-none tabular-nums">{{ formatCurrency(line.amount) }}</dd>
			</div>
			<div v-if="sum.discount" class="flex justify-between gap-3 text-gray-700">
				<dt>{{ __("Discount") }}</dt>
				<dd class="flex-none tabular-nums">{{ formatCurrency(-sum.discount) }}</dd>
			</div>
			<div v-if="sum.card" class="flex justify-between gap-3 text-gray-700" data-test="ticket-gift-card">
				<dt>{{ __("Gift Card") }}</dt>
				<dd class="flex-none tabular-nums">{{ formatCurrency(-sum.card) }}</dd>
			</div>
			<div v-if="sum.added" class="flex justify-between gap-3 text-gray-700">
				<dt>{{ __("Tax") }}</dt>
				<dd class="flex-none tabular-nums">{{ formatCurrency(sum.added) }}</dd>
			</div>
			<div v-if="ticket.returned" class="flex justify-between gap-3 border-t border-gray-300 pt-1.5 font-semibold" data-test="ticket-returned">
				<dt>{{ __("Already given back") }}</dt>
				<dd class="flex-none tabular-nums">{{ formatCurrency(-ticket.returned) }}</dd>
			</div>
		</dl>
	</div>
</template>

<script setup>
import { computed } from "vue";
import TicketStatus from "./TicketStatus.vue";
import TotalInCurrency from "./TotalInCurrency.vue";
import { useFormatters } from "@/composables/useFormatters";
import { sumOf, ticketTotal, waysPaid } from "@/utils/ticketRow";

const props = defineProps({
	ticket: { type: Object, default: null },
	currency: { type: String, default: "" },
	// What the chip of a meal put on a hotel room says, and whether it is still there
	room: { type: String, default: "" },
	onRoom: { type: Boolean, default: false },
	// In the drawer's card its number is on the line of the cross (`card-head`)
	headed: { type: Boolean, default: false },
});
const { formatCurrency, formatDate, formatTime } = useFormatters();
const sum = computed(() => sumOf(props.ticket));
const ways = computed(() => waysPaid(props.ticket));
const notPaid = computed(() => (props.ticket?.docstatus === 1 ? __("Not paid") : __("No payment mode")));
</script>
