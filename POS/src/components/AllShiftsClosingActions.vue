<!--
  //// Neoffice — added file (no upstream equivalent). The buttons of the main till's closing, in the foot of the closing drawer's card
  //// (20.12.2026): « ← Back » to the person's own closing before anything is closed, « Close » once it is; the tickets, the X recap and
  //// the closing of every session. They are the buttons of ClosingFoot, the same as the closing of one session: the big closing button in
  //// the colour of the count, the others under it. « Tickets » opens the « Tickets » step of the same drawer (it emits `tickets`).
-->
<template>
	<ClosingFoot
		:primary-label="primaryLabel"
		:tone="tone"
		:primary-disabled="primaryDisabled"
		:primary-loading="closing"
		:show-primary="showPrimary"
		:hint="hint.text"
		:hint-tone="hint.tone"
		:way-out-label="result ? __('Close') : __('← Back')"
		:show-tickets="ticketShifts.length > 0"
		:tickets-title="__('Searchable list of the tickets of these sessions')"
		:recap-label="!result && recap?.shifts.length ? __('X recap') : ''"
		:recap-title="__('Prints every open session so far, without closing any')"
		:busy="closing"
		@way-out="result ? $emit('finish') : $emit('back')"
		@tickets="$emit('tickets')"
		@recap="showRecapPrint = true"
		@missing="goToMissing"
		@primary="result?.closed.length ? (showRecapPrint = true) : closeAll()"
	/>
</template>

<script setup>
import { computed } from "vue";
import { useFormatters } from "../composables/useFormatters";
import { gapsOf, sayGaps } from "../utils/cashDrawers";
import { closingHint, closingTone } from "../utils/closingTone";
import { focusNextToEnter } from "../utils/countFields";
import ClosingFoot from "./ClosingFoot.vue";

const props = defineProps({
	// What useAllShiftsClosing gives: the sessions, the counts, the answer of the closing.
	model: { type: Object, required: true },
});
defineEmits(["back", "finish", "tickets"]);

// Refs of the model stay refs: the template reads them as plain values.
const {
	recap,
	result,
	closing,
	showRecapPrint,
	ticketShifts,
	everyoneCounted,
	byCurrency,
	withdrawalExceedsCash,
	missingCount,
	closeAll,
} = props.model;
const { formatCurrency } = useFormatters();

// After the closing: print the recap. Before: close every session, once everyone is counted.
const showPrimary = computed(() =>
	result.value ? Boolean(result.value.closed.length) : Boolean(recap.value?.shifts.length)
);
const primaryLabel = computed(() =>
	result.value ? __("Print the Z") : __("Close {0} sessions", [recap.value?.shifts.length])
);
const tone = computed(() =>
	result.value
		? "ink"
		: closingTone({
				ready: everyoneCounted.value && !withdrawalExceedsCash.value,
				// Balanced only when every currency is (22.12.2026)
				difference: gapsOf(byCurrency.value)[0]?.difference || 0,
		  })
);
const primaryDisabled = computed(
	() => !result.value && (!everyoneCounted.value || closing.value || withdrawalExceedsCash.value)
);
// The grey button goes to the first amount still to enter, or to the withdrawal when that is what holds it
function goToMissing() {
	if (focusNextToEnter(document.querySelector('[data-count-list="sessions"]'))) return;
	document.querySelector("[data-withdrawal-input]")?.focus();
}
// Why the button is grey, green or red, in a sentence under it; nothing once the closing is done
const hint = computed(() => {
	if (result.value || !showPrimary.value) return { text: "", tone: "muted" };
	// As the closing of one session says it: the button is grey for that reason, not for a missing count
	if (everyoneCounted.value && withdrawalExceedsCash.value) {
		return { text: __("The withdrawal is larger than the cash counted"), tone: "bad" };
	}
	return closingHint({
		tone: tone.value,
		missing: missingCount.value,
		format: () => sayGaps(byCurrency.value, formatCurrency),
	});
});
</script>
