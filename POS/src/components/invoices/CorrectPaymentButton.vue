<!--
  //// Neoffice — added file (no upstream equivalent). « Correct », beside the payment of a ticket in the invoice history (asked on 2026-12-27):
  //// the button of the closing's list of tickets (ShiftTicketsList.vue). No button where a ticket cannot be corrected, and none where the
  //// server offers nothing (a draft, a return, a person who is not a till manager): a greyed one made people wonder (asked on 2027-01-02).
-->
<template>
	<button
		v-if="ticket?.correctable"
		type="button"
		class="min-h-[2.25rem] flex-shrink-0 rounded-lg border border-gray-300 bg-white px-2.5 text-sm text-gray-900 hover:bg-gray-50"
		:data-test="`correct-${ticket.name}`"
		:title="__('Correct how a ticket was paid')"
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
