<!--
  //// Neoffice — added file (no upstream equivalent). The question asked before a closed day is opened again (2026-12-23): why, and what it does.
  //// The reason is kept on the closing with the name of who reopened it (pos_next/reopening.py); « Other » asks for a few words.
-->
<template>
	<div class="flex flex-col gap-4" data-test="reopen-question">
		<div>
			<p class="text-start text-sm font-semibold text-gray-900">{{ __("Why?") }}</p>
			<div class="mt-2 flex flex-wrap gap-2" role="radiogroup" :aria-label="__('Why?')">
				<button
					v-for="choice in reasons"
					:key="choice.value"
					type="button"
					role="radio"
					class="min-h-[2.75rem] rounded-full border px-4 text-sm font-medium transition-colors"
					:class="
						reason === choice.value
							? 'border-gray-900 bg-gray-900 text-white'
							: 'border-gray-300 bg-white text-gray-800 hover:border-gray-900'
					"
					:aria-checked="reason === choice.value ? 'true' : 'false'"
					:data-reason="choice.value"
					@click="$emit('update:reason', choice.value)"
				>
					{{ choice.label }}
				</button>
			</div>
		</div>
		<!-- 16 px, or an iPhone zooms the page on entering the field -->
		<input
			type="text"
			maxlength="280"
			class="h-11 w-full rounded-md border border-gray-300 bg-white px-3 text-base text-gray-900 placeholder:text-gray-500 focus:border-gray-900 focus:outline-none focus:ring-1 focus:ring-gray-900"
			:placeholder="noteLabel"
			:aria-label="noteLabel"
			:value="note"
			@input="(event) => $emit('update:note', event.target.value)"
			@keydown.enter.prevent="$emit('confirm')"
		/>
		<ul
			class="flex list-disc flex-col gap-1.5 ps-5 text-start text-sm leading-snug text-gray-700"
		>
			<li v-for="fact in facts" :key="fact">{{ fact }}</li>
		</ul>
		<p
			v-if="!day.mine"
			class="rounded-lg bg-amber-50 px-3 py-2 text-start text-sm text-amber-900"
		>
			{{
				__("It is the session of {0}, who finds it again when opening the till.", [
					day.person,
				])
			}}
		</p>
		<p
			v-if="error"
			class="rounded-lg bg-red-50 px-3 py-2 text-start text-sm text-red-800"
			role="alert"
		>
			{{ error }}
		</p>
	</div>
</template>

<script setup>
import { computed } from "vue";
import { useFormatters } from "../composables/useFormatters";

const props = defineProps({
	day: { type: Object, required: true },
	reason: { type: String, default: "" },
	note: { type: String, default: "" },
	error: { type: String, default: "" },
});
defineEmits(["update:reason", "update:note", "confirm"]);

const { formatDateTime } = useFormatters();
const reasons = computed(() => [
	{ value: "Closed too early", label: __("Closed too early") },
	{ value: "Counted wrong", label: __("Counted wrong") },
	{ value: "A ticket to correct", label: __("A ticket to correct") },
	{ value: "Other", label: __("Other") },
]);
const noteLabel = computed(() =>
	props.reason === "Other" ? __("In a few words, why") : __("A note, if it helps")
);
const kept = computed(() =>
	props.day.tickets === 1
		? __("The ticket and what was collected stay.")
		: __("The {0} tickets and what was collected stay.", [props.day.tickets])
);
const facts = computed(() => [
	...(props.day.tickets ? [kept.value] : []),
	__("The closing of {0} is cancelled, not deleted. Its count can still be read.", [
		formatDateTime(props.day.closed_on),
	]),
	__("Its entries in the books are cancelled, then made again at the next closing."),
]);
</script>
