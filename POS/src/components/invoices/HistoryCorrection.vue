<!--
  //// Neoffice — added file (no upstream equivalent). What the invoice history says about a correction (what the last one did, or why the ticket
  //// tapped is not corrected), and the closing's correction window on the ticket in hand (asked on 2026-12-27). Read from useHistoryCorrections.
-->
<template>
	<p
		v-if="done || whyNot"
		class="rounded-lg px-3 py-2 text-start text-sm"
		:class="done ? 'bg-green-50 text-green-800' : 'bg-yellow-50 text-yellow-800'"
		role="status"
		data-test="correction-notice"
	>
		{{ done || whyNot }}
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
const { answer, picked, showCorrection, done, whyNot } = props.model;
</script>
