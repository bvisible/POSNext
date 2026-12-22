<!--
  //// Neoffice — added file (no upstream equivalent). The first of the three figures of the cash withdrawal, in both closings: the cash that
  //// was counted, and, where tips are handed out, what is left of it once they are out (asked on 22.12.2026). The withdrawal comes off that one.
-->
<template>
	<div>
		<div
			class="font-bold tabular-nums text-gray-900"
			:class="tips ? 'text-sm' : 'text-lg md:text-xl'"
			data-cash-counted
		>
			{{ counted === null ? "–" : formatCurrency(counted) }}
		</div>
		<div v-if="!tips" class="mt-1 text-xs text-gray-500">{{ __("From reconciliation") }}</div>
		<template v-else>
			<div class="text-xs tabular-nums text-gray-600" data-cash-tips>
				− {{ __("tips {0}", [formatCurrency(tips)]) }}
			</div>
			<div
				v-if="counted !== null"
				class="mt-1 border-t border-gray-300 pt-1 text-lg font-bold tabular-nums text-gray-900 md:text-xl"
				data-cash-after-tips
			>
				= {{ formatCurrency(Math.round((counted - tips) * 100) / 100) }}
			</div>
		</template>
	</div>
</template>

<script setup>
import { useFormatters } from "../composables/useFormatters";

defineProps({
	// The cash counted; null until it is
	counted: { type: Number, default: null },
	// The tips handed out of it before the withdrawal
	tips: { type: Number, default: 0 },
});

const { formatCurrency } = useFormatters();
</script>
