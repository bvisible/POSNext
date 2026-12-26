<!--
  //// Neoffice — added file (no upstream equivalent). The buttons of the main till's closing, in the foot of the closing drawer's card
  //// (20.12.2026): « ← Back » to the person's own closing before anything is closed, « Close » once something is; the tickets, the X recap and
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
		:way-out-label="outcome?.closed.length || result ? __('Close') : __('← Back')"
		:show-tickets="ticketShifts.length > 0"
		:tickets-title="__('Searchable list of the tickets of these sessions')"
		:recap-label="!result && recap?.shifts.length ? __('X recap') : ''"
		:recap-title="__('Prints every open session so far, without closing any')"
		:busy="closing"
		@way-out="outcome?.closed.length || result ? $emit('finish') : $emit('back')"
		@tickets="$emit('tickets')"
		@recap="showRecapPrint = true"
		@missing="goToMissing"
		@primary="result?.closed.length ? (showRecapPrint = true) : $emit('check')"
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
//// Neoffice — `check`: the closing of every session is checked before it is confirmed (26.12.2026).
defineEmits(["back", "finish", "tickets", "check"]);

// Refs of the model stay refs: the template reads them as plain values.
const {
	recap,
	result,
	outcome,
	closing,
	sendingWaiting,
	showRecapPrint,
	ticketShifts,
	everyoneCounted,
	byCurrency,
	refusedWithdrawal,
	missingCount,
	missingReasons,
	closeAll,
} = props.model;
const { formatCurrency } = useFormatters();

// After the closing: print the recap. Before: close every session, once everyone is counted.
const showPrimary = computed(() =>
	result.value ? Boolean(result.value.closed.length) : Boolean(recap.value?.shifts.length)
);
const primaryLabel = computed(() =>
	result.value
		? __("Print the Z")
		: everyoneCounted.value && missingReasons.value.length
		? __("Say where the gap comes from")
		: recap.value?.shifts.length === 1
		? __("Check {0} session", [1])
		: __("Check {0} sessions", [recap.value?.shifts.length])
);
// Everything the button waits for is here: the count, a withdrawal the drawers can give, and a reason for each cash gap (23.12.2026)
const ready = computed(
	() => everyoneCounted.value && !refusedWithdrawal.value && !missingReasons.value.length
);
const tone = computed(() =>
	result.value
		? "ink"
		: closingTone({
				ready: ready.value,
				// Balanced only when every currency is (22.12.2026)
				difference: gapsOf(byCurrency.value)[0]?.difference || 0,
		  })
);
// And while a colleague's cash movement is being sent (26.12.2026): the amounts to count are about to change
const primaryDisabled = computed(() =>
	Boolean(!result.value && (!ready.value || closing.value || sendingWaiting.value))
);
// The grey button goes to the first amount still to enter, or to the withdrawal when that is what holds it
function goToMissing() {
	if (focusNextToEnter(document.querySelector('[data-count-list="sessions"]'))) return;
	const reason = document.querySelector("[data-gap-reason-missing] [data-reason]");
	(reason || document.querySelector("[data-withdrawal-input]"))?.focus();
}
// Why the button is grey, green or red, in a sentence under it; nothing once the closing is done
const hint = computed(() => {
	if (result.value || !showPrimary.value) return { text: "", tone: "muted" };
	// As the closing of one session says it: the button is grey for that reason, not for a missing count
	if (everyoneCounted.value && refusedWithdrawal.value) {
		return { text: refusedWithdrawal.value, tone: "bad" };
	}
	// A person whose cash is counted and does not match, while others are still to count, is not what the button waits for first
	if (everyoneCounted.value && missingReasons.value.length) {
		return {
			text: __("Net variance {0}: say where each cash gap comes from", [
				sayGaps(byCurrency.value, formatCurrency),
			]),
			tone: "bad",
		};
	}
	return closingHint({
		tone: tone.value,
		missing: missingCount.value,
		format: () => sayGaps(byCurrency.value, formatCurrency),
	});
});
</script>
