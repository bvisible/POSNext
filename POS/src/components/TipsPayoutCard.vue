<!--
  //// Neoffice — added file (no upstream equivalent). The tips to hand out at the closing (22.12.2026), the same card for the closing of one
  //// session and of every session. The drawer is counted whole, tips included; a line ticked here takes its tips out before the Z: the ones
  //// paid in cash, and the ones paid by card or Twint, which are paid with the cash of the drawer. A line left alone stays to hand out.
-->
<template>
	<div
		data-tips-payout
		class="overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm"
	>
		<div
			class="flex items-center justify-between gap-2 border-b border-gray-200 bg-gray-50 px-3 py-2.5 md:px-5 md:py-3"
		>
			<h3 class="flex items-center gap-1.5 text-sm font-medium text-gray-900 md:text-lg">
				{{ __("Tips to hand out") }}
				<HelpBulb v-model:open="helpOpen" :text="help.join('\n\n')" />
			</h3>
			<p
				v-if="payout.total"
				data-tips-total
				class="text-sm font-bold tabular-nums text-gray-900 md:text-base"
			>
				− {{ formatCurrency(payout.total) }}
			</p>
		</div>
		<div
			v-if="helpOpen"
			data-tips-help
			class="flex flex-col gap-1.5 border-b border-gray-100 px-3 py-2.5 text-start text-xs text-gray-700 md:px-5"
		>
			<p v-for="line in help" :key="line">{{ line }}</p>
		</div>
		<p v-if="payout.problem" class="px-3 py-2.5 text-sm text-amber-800 md:px-5">
			{{ payout.problem }}
		</p>
		<div v-else class="flex flex-col divide-y divide-gray-100 px-3 md:px-5">
			<label
				v-for="line in lines"
				:key="line.way"
				:data-tip-way="line.way"
				class="flex min-h-[44px] cursor-pointer items-center gap-3 py-1.5"
			>
				<input
					type="checkbox"
					class="h-5 w-5 flex-shrink-0 rounded border-gray-400 text-gray-900 focus:ring-2 focus:ring-amber-300"
					:checked="asked.includes(line.way)"
					:disabled="disabled"
					@change="$emit('toggle', line.way)"
				/>
				<span class="min-w-0 flex-1 text-start text-sm font-semibold text-gray-900">
					{{ line.label }}
					<span v-if="line.note" class="text-xs font-normal text-gray-600">{{
						line.note
					}}</span>
				</span>
				<span class="text-sm font-semibold tabular-nums text-gray-900">{{
					formatCurrency(line.amount)
				}}</span>
			</label>
			<p
				v-for="person in payout.kept"
				:key="person.name"
				data-tips-kept
				class="py-1.5 text-start text-xs font-semibold text-amber-800"
			>
				{{
					person.name
						? __("{0}: not enough cash, {1} stays to hand out", [
								person.name,
								formatCurrency(person.amount),
						  ])
						: __("Not enough cash, {0} stays to hand out", [
								formatCurrency(person.amount),
						  ])
				}}
			</p>
			<!-- Where no withdrawal is offered under it, the card says itself what the next opening will propose -->
			<p
				v-if="payout.total && left !== null"
				data-tips-left
				class="flex items-baseline justify-between gap-3 py-2 text-sm text-gray-700"
			>
				{{ __("Left in the drawer") }}
				<span class="font-bold tabular-nums text-green-700">{{
					formatCurrency(left)
				}}</span>
			</p>
		</div>
	</div>
</template>

<script setup>
import { computed, ref } from "vue";
import { useFormatters } from "../composables/useFormatters";
import HelpBulb from "./settings/HelpBulb.vue";

const props = defineProps({
	// What tipsPayout (utils/tipsPayout.js) says of the drawers for what is ticked
	payout: { type: Object, required: true },
	// The ways that are ticked: `cash`, `other`
	asked: { type: Array, default: () => [] },
	// What stays in the drawer; null where the cash withdrawal says it, or before the cash is counted
	left: { type: Number, default: null },
	disabled: { type: Boolean, default: false },
});
defineEmits(["toggle"]);

const { formatCurrency } = useFormatters();

const helpOpen = ref(false);
const help = [
	__(
		"Count the whole drawer, tips included. What you tick is taken out of the drawer before the Z and handed to the staff."
	),
	__(
		"What you do not tick is not lost: it stays to hand out. The card and Twint tips reached the bank, and the manager gives them in cash later, to each person their own or shared between everybody."
	),
	__(
		"It is done at the office, in the « Tips » tab: Neoffice writes down who gave, to whom and how much, books the money out and prints the sheet to sign."
	),
];

const lines = computed(() =>
	[
		{ way: "cash", label: __("Tips in cash") },
		{
			way: "other",
			label: __("Tips card/Twint"),
			note: __("paid with the cash of the drawer"),
		},
	]
		.map((line) => ({ ...line, amount: props.payout.offered[line.way] }))
		.filter((line) => line.amount)
);
</script>
