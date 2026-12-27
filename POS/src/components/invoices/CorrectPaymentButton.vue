<!--
  //// Neoffice — added file (no upstream equivalent). « Correct », beside the payment of a ticket in the invoice history (asked on 2026-12-27):
  //// the button of the closing's list of tickets (ShiftTicketsList.vue). Muted when this ticket cannot be corrected: a tap says why. Nothing
  //// where the server offers nothing (a draft, a return, a till that keeps it for its manager).
-->
<template>
	<button
		v-if="ticket"
		type="button"
		class="min-h-[2.25rem] flex-shrink-0 rounded-lg border px-2.5 text-sm"
		:class="
			ticket.correctable
				? 'border-gray-300 bg-white text-gray-900 hover:bg-gray-50'
				: 'border-gray-200 bg-gray-50 text-gray-400'
		"
		:data-test="`correct-${ticket.name}`"
		:aria-disabled="!ticket.correctable"
		:title="ticket.correctable ? __('Correct how a ticket was paid') : ticket.why_not"
		@click="$emit('correct', ticket)"
	>
		{{ __("Correct") }}
	</button>
</template>

<script setup>
defineProps({
	// { name, time, correctable, why_not, payments } (pos_next.api.ticket_correction.corrections_of_the_history), or null
	ticket: { type: Object, default: null },
});
defineEmits(["correct"]);
</script>
