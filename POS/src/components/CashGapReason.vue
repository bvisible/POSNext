<!--
  //// Neoffice — added file (no upstream equivalent). The cash of a closing is not what was expected: where the gap comes from, in one tap and a
  //// note if it helps, and where it goes in the books (asked on 2026-12-23, pos_next/cash_gap.py). Nobody closing chooses an account: it is
  //// chosen once for the tills of the company, and a till manager takes the proposed one here, in one click.
-->
<template>
	<section
		class="flex flex-col gap-2.5 rounded-lg border border-amber-300 bg-amber-50 p-3 md:p-4"
		data-gap-reason
		:data-gap-reason-missing="reason ? undefined : ''"
	>
		<h4 class="text-start text-sm font-semibold text-gray-900">
			{{ __("Where does the gap come from?") }}
		</h4>
		<div
			class="flex flex-wrap gap-2"
			role="radiogroup"
			:aria-label="__('Where does the gap come from?')"
		>
			<button
				v-for="choice in reasons"
				:key="choice.value"
				type="button"
				role="radio"
				class="min-h-[2.75rem] rounded-full border px-4 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60"
				:class="
					reason === choice.value
						? 'border-gray-900 bg-gray-900 text-white'
						: 'border-gray-300 bg-white text-gray-800 hover:border-gray-900'
				"
				:aria-checked="reason === choice.value ? 'true' : 'false'"
				:disabled="disabled"
				:data-reason="choice.value"
				@click="$emit('reason', choice.value)"
			>
				{{ choice.label }}
			</button>
		</div>
		<!-- 16 px, or an iPhone zooms the page on entering the field -->
		<input
			type="text"
			maxlength="280"
			class="h-11 w-full rounded-md border border-gray-300 bg-white px-3 text-base text-gray-900 placeholder:text-gray-500 focus:border-gray-900 focus:outline-none focus:ring-1 focus:ring-gray-900"
			:placeholder="__('A note, if it helps')"
			:aria-label="__('A note, if it helps')"
			:value="note"
			:disabled="disabled"
			data-gap-note
			@input="(event) => $emit('note', event.target.value)"
		/>
		<slot name="action" />
		<template v-if="booking">
			<p
				v-if="booking.account"
				class="text-start text-xs leading-snug text-gray-700"
				data-gap-account
			>
				{{
					__("In the books: {0} in « {1} ». Reopening the day takes that entry back.", [
						gap,
						booking.account,
					])
				}}
			</p>
			<div
				v-else-if="booking.may_choose"
				class="flex flex-wrap items-center gap-x-3 gap-y-2"
				data-gap-propose
			>
				<p class="min-w-0 flex-1 basis-56 text-start text-xs leading-snug text-gray-700">
					{{
						__(
							"In the books, the gaps of the cash go in one account, chosen once. Proposed: « {0} ».",
							[booking.proposal]
						)
					}}
				</p>
				<button
					type="button"
					class="min-h-[2.75rem] rounded-lg border border-gray-900 bg-white px-4 text-sm font-semibold text-gray-900 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60"
					:disabled="disabled || choosing"
					@click="chooseTheAccount"
				>
					{{ __("Use this account") }}
				</button>
			</div>
			<p v-else class="text-start text-xs leading-snug text-gray-700" data-gap-unbooked>
				{{
					__(
						"Nobody has chosen the account of the cash differences yet: the gap is written on the closing, not in the books."
					)
				}}
			</p>
		</template>
	</section>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import { useToast } from "../composables/useToast";
import { call } from "../utils/apiWrapper";
import { failureSentence } from "../utils/ticketCorrection";

const props = defineProps({
	// « -2.90 »: what misses, as it is written in the window
	gap: { type: String, required: true },
	// More cash than expected, in every currency: money that went out unwritten explains nothing then
	over: { type: Boolean, default: false },
	reason: { type: String, default: "" },
	note: { type: String, default: "" },
	// { account, proposal, may_choose }: pos_next.cash_gap.offer
	// The first of several sessions says it for all: the others are given none
	booking: { type: Object, default: null },
	posProfile: { type: String, default: "" },
	disabled: { type: Boolean, default: false },
});
const emit = defineEmits(["reason", "note", "booking"]);

const { showError } = useToast();
const EXPENSE = "Expense not written down";
const reasons = computed(() =>
	[
		{ value: "Change given wrong", label: __("Change given wrong") },
		{ value: EXPENSE, label: __("Expense not written down") },
		{ value: "Not known", label: __("I do not know") },
	].filter((choice) => !props.over || choice.value !== EXPENSE)
);
// A count corrected from too little to too much: the reason said before is not offered any more
watch(
	() => props.over && props.reason === EXPENSE,
	(gone) => gone && emit("reason", "")
);

const choosing = ref(false);
async function chooseTheAccount() {
	choosing.value = true;
	try {
		const answer = await call("pos_next.cash_gap.choose_gap_account", {
			pos_profile: props.posProfile,
		});
		emit("booking", answer?.message ?? answer);
	} catch (error) {
		showError(failureSentence(error, __("The account could not be chosen.")));
	} finally {
		choosing.value = false;
	}
}
</script>
