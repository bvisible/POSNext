<!--
  //// Neoffice — added file (no upstream equivalent). A line of a ticket in the refund window (validated on 28.12.2026). It is grey and at zero until it is tapped: tapped, it lights
  //// up with one unit given back, and a line of several units gets its − and +. Upstream wrote the whole quantity on every line, ticked or not: nothing said what was given back.
-->
<template>
	<div
		:data-test="`refund-line-${item.name}`"
		class="refund-line cursor-pointer rounded-xl border-2 px-3.5 py-2.5"
		:class="item.selected ? 'is-lit text-gray-900' : 'border-gray-200 bg-gray-50 text-gray-600 hover:border-gray-300'"
		@click="$emit('toggle')"
	>
		<button
			type="button"
			class="refund-pick flex h-11 w-11 items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900"
			:aria-pressed="item.selected"
			:aria-label="item.item_name"
			@click.stop="$emit('toggle')"
		>
			<span
				class="flex h-8 w-8 items-center justify-center rounded-full border-2"
				:class="item.selected ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-400 bg-white'"
			>
				<LucideCheck v-if="item.selected" class="h-5 w-5" stroke-width="3" aria-hidden="true" />
			</span>
		</button>
		<div class="refund-name min-w-0 text-start">
			<p class="font-semibold leading-tight">{{ item.item_name }}</p>
			<p class="mt-0.5 text-sm tabular-nums">
				{{ formatQuantity(item.quantity) }}{{ unit }} × {{ formatCurrency(price) }}
				<span v-if="item.already_returned > 0" class="text-amber-700">· {{ __("{0} already given back", [formatQuantity(item.already_returned)]) }}</span>
			</p>
		</div>
		<div class="refund-count flex items-center justify-end gap-2 text-sm">
			<div v-if="item.selected && isCounted" class="flex overflow-hidden rounded-lg border border-gray-400 bg-white" @click.stop>
				<button type="button" data-test="refund-less" class="h-11 w-11 text-xl font-semibold hover:bg-gray-100" :aria-label="__('One less')" @click="$emit('less')">−</button>
				<input
					:value="formatQuantity(item.return_qty)"
					type="text"
					inputmode="decimal"
					data-test="refund-quantity"
					class="h-11 w-12 border-0 border-x border-gray-300 bg-white px-1 text-center text-lg font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-inset focus:ring-gray-900"
					:aria-label="__('Quantity given back')"
					@focus="$event.target.select()"
					@change="$emit('quantity', $event.target.value)"
				/>
				<button
					type="button"
					data-test="refund-more"
					class="h-11 w-11 text-xl font-semibold hover:bg-gray-100 disabled:text-gray-300"
					:disabled="item.return_qty >= item.quantity"
					:aria-label="__('One more')"
					@click="$emit('more')"
				>
					+
				</button>
			</div>
			<span class="whitespace-nowrap tabular-nums" data-test="refund-of">
				{{ item.selected && isCounted ? __("of {0}", [formatQuantity(item.quantity)], "item qty") : __("{0} of {1}", [formatQuantity(item.selected ? item.return_qty : 0), formatQuantity(item.quantity)]) }}
			</span>
		</div>
		<p class="refund-worth text-end text-base tabular-nums" :class="item.selected ? 'text-[1.125rem] font-bold' : 'font-medium'" data-test="refund-worth">
			{{ item.selected ? `− ${formatCurrency(roundGivenBack(price * item.return_qty))}` : formatCurrency(0) }}
		</p>
	</div>
</template>

<script setup>
import { computed } from "vue";
import LucideCheck from "~icons/lucide/check";
import { useFormatters } from "@/composables/useFormatters";
import { roundGivenBack } from "@/utils/ticketRow";

const props = defineProps({
	// A row of the window: { name, item_name, quantity (what may still come back), return_qty, selected, already_returned, rate, rate_with_tax, uom, stock_uom }
	item: { type: Object, required: true },
});
defineEmits(["toggle", "less", "more", "quantity"]);
const { formatCurrency, formatQuantity } = useFormatters();
// What the customer paid for one, the tax in it: it is what one more tap gives back
const price = computed(() => props.item.rate_with_tax || props.item.rate || 0);
// Several units, or a weight: 0.8 of a cheese comes back in part too, as upstream's window takes it (29.12.2026)
const isCounted = computed(() => props.item.quantity > 1 || !Number.isInteger(Number(props.item.quantity)));
const unit = computed(() => (props.item.uom && props.item.stock_uom && props.item.uom !== props.item.stock_uom ? ` ${props.item.uom}` : ""));
</script>

<style scoped>
.refund-line {
	display: grid;
	grid-template-columns: auto minmax(0, 1fr) auto 6.5rem;
	align-items: center;
	column-gap: 0.75rem;
	min-height: 4.75rem;
}
.is-lit {
	border-color: var(--signal-400, #f55d1a);
	background: var(--signal-50, #ffeae2);
}
/* Little room beside the card (a phone, a tablet held upright): the count goes under the name */
@container (max-width: 520px) {
	.refund-line {
		grid-template-columns: auto minmax(0, 1fr) auto;
		row-gap: 0.375rem;
	}
	.refund-pick {
		grid-area: 1 / 1;
	}
	.refund-name {
		grid-area: 1 / 2;
	}
	.refund-worth {
		grid-area: 1 / 3;
	}
	.refund-count {
		grid-area: 2 / 2 / 3 / 4;
		justify-content: flex-start;
	}
	.refund-line:not(.is-lit) .refund-count {
		display: none;
	}
}
</style>
