<!--
  //// Neoffice — added file (no upstream equivalent). The total of an invoice in the other currency its till takes (asked on 2026-12-25), read
  //// under the one in the company's money: « 13.45 € ». `worded` makes it a line of a summary: « That is in euros … 13.45 € ». Nothing at a
  //// till that takes no other currency, which is what the setting of the till says (the server sends no such total then).
-->
<template>
	<template v-if="worded">
		<div
			v-for="total in sale?.in_currencies || []"
			:key="total.currency"
			data-test="total-in-currency"
			class="flex justify-between text-sm"
		>
			<span class="text-gray-600">{{ thatIsIn(total.currency) }}</span>
			<span class="font-medium tabular-nums text-gray-900">{{ sayTotalsInCurrency({ in_currencies: [total] }) }}</span>
		</div>
	</template>
	<div
		v-else-if="sayTotalsInCurrency(sale)"
		data-test="total-in-currency"
		class="whitespace-nowrap text-xs font-normal tabular-nums text-gray-600"
	>
		{{ sayTotalsInCurrency(sale) }}
	</div>
</template>

<script setup>
import { sayTotalsInCurrency, thatIsIn } from "@/utils/currencyTender";

defineProps({
	sale: { type: Object, default: null },
	worded: { type: Boolean, default: false },
});
</script>
