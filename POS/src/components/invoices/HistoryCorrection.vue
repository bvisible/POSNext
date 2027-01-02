<!--
  //// Neoffice — added file (no upstream equivalent). What the last correction did, said in the invoice history, and the closing's correction
  //// window on the ticket in hand (asked on 2026-12-27). Read from useHistoryCorrections.
-->
<template>
	<p v-if="done" class="rounded-lg bg-green-50 px-3 py-2 text-start text-sm text-green-800" role="status" data-test="correction-notice">
		{{ done }}
	</p>
	<TicketCorrectionDialog
		v-model="showCorrection"
		:ticket="picked"
		:modes="answer.modes"
		@corrected="model.sold"
		@refused="model.refused"
	/>
</template>

<script setup>
import TicketCorrectionDialog from "@/components/TicketCorrectionDialog.vue";

const props = defineProps({
	// What useHistoryCorrections returned
	model: { type: Object, required: true },
});
const { answer, picked, showCorrection, done } = props.model;
</script>
