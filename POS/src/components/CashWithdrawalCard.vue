<!--
  //// Neoffice — added file (no upstream equivalent). The money taken out of the drawers at the closing, the same card for the closing of one
  //// session and of every session (they had each their own copy of it until 23.12.2026). A till that takes euros has a row per drawer, each in
  //// its currency: what was counted, what is taken out, what stays and is proposed at the next opening. The euros have « Take it all out »
  //// while the change is given in francs, so none of them is needed the next day; a till that gives change in euros keeps some (24.12.2026).
-->
<template>
	<div
		data-withdrawal
		class="overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm"
	>
		<div class="border-b border-amber-200 bg-amber-50 px-3 py-2.5 md:px-5 md:py-3">
			<h3 class="text-sm font-medium text-amber-900 md:text-lg">
				{{ __("Cash Withdrawal") }}
			</h3>
			<p class="mt-1 text-xs text-amber-700">
				{{
					several
						? __("What stays is proposed at the next opening.")
						: __(
								"Withdraw cash from the register. The remaining amount will be suggested as opening balance for the next shift."
						  )
				}}
			</p>
		</div>
		<div class="flex flex-col gap-3 p-3 md:p-4">
			<section v-for="(row, index) in rows" :key="row.mode" :data-drawer="row.mode">
				<h4 v-if="several" class="mb-1.5 text-sm font-semibold text-gray-900">
					{{ row.mode }}
				</h4>
				<div class="grid grid-cols-1 gap-3 sm:grid-cols-3 md:gap-4">
					<div class="rounded-lg border border-gray-200 bg-gray-50 p-3 text-start">
						<span class="mb-1 block text-xs font-medium uppercase text-gray-500">{{
							several ? __("Counted") : __("Cash Counted")
						}}</span>
						<CashCountedFigure
							:counted="row.counted"
							:tips="row.tips"
							:symbol="row.symbol"
							:hint="!several"
						/>
					</div>
					<div class="rounded-lg border border-amber-300 bg-white p-3 text-start">
						<label
							:for="`${id}-${index}`"
							class="mb-1 block text-xs font-medium uppercase text-amber-700"
							>{{ __("Withdraw") }}</label
						>
						<div class="flex items-center gap-1.5">
							<!-- No grey 0.00 in the empty field: it read as an amount already entered (22.12.2026) -->
							<input
								:id="`${id}-${index}`"
								data-withdrawal-input
								type="number"
								step="0.01"
								min="0"
								inputmode="decimal"
								:value="row.typed"
								:max="row.available"
								:disabled="disabled"
								class="w-full min-w-0 max-xl:min-h-[2.75rem] rounded-lg border border-gray-300 bg-white px-2.5 py-2 text-lg text-gray-900 [appearance:textfield] focus:outline-none focus:ring-2 focus:ring-blue-500 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
								@focus="selectAmount"
								@input="(event) => $emit('take', row.mode, event.target.value)"
							/>
							<span v-if="row.symbol" class="flex-shrink-0 text-lg text-gray-900">{{
								row.symbol
							}}</span>
						</div>
						<button
							v-if="!row.givesChange && row.available > 0"
							type="button"
							data-withdraw-all
							class="mt-1 min-h-[28px] text-xs font-semibold text-gray-900 underline underline-offset-2 focus:outline-none focus:ring-2 focus:ring-amber-300 disabled:opacity-50"
							:disabled="disabled"
							@click="$emit('take', row.mode, String(row.available))"
						>
							{{ __("Take it all out") }}
						</button>
						<div v-else class="mt-1 text-xs text-amber-600">
							{{ __("Leave it empty if you take nothing out") }}
						</div>
					</div>
					<div
						class="rounded-lg border p-3 text-start"
						:class="
							row.left > 0
								? 'border-green-200 bg-green-50'
								: 'border-gray-200 bg-gray-50'
						"
					>
						<span
							class="mb-1 block text-xs font-medium uppercase"
							:class="row.left > 0 ? 'text-green-600' : 'text-gray-500'"
							>{{ __("Remaining") }}</span
						>
						<div
							class="text-lg font-bold tabular-nums md:text-xl"
							:class="row.left > 0 ? 'text-green-700' : 'text-gray-900'"
							data-cash-remaining
						>
							<!-- A dash until the drawer is counted: 0.00 read as an empty one (22.12.2026) -->
							{{
								row.counted === null
									? "–"
									: sayMoney(row.left, row.symbol, formatCurrency)
							}}
						</div>
						<div
							class="mt-1 text-xs"
							:class="row.left > 0 ? 'text-green-600' : 'text-gray-500'"
						>
							{{ __("Next opening balance") }}
						</div>
					</div>
				</div>
				<div
					v-if="row.refused"
					class="mt-3 rounded-lg border border-red-200 bg-red-50 p-3"
					data-withdrawal-warning
				>
					<p class="text-xs font-medium text-red-700 md:text-sm">
						{{
							row.refused === NEGATIVE
								? __("The amount taken out cannot be less than zero.")
								: row.tips
								? __(
										"The withdrawal is larger than the cash the tips leave in the drawer."
								  )
								: __("Withdrawal amount cannot exceed the counted cash amount.")
						}}
					</p>
				</div>
			</section>
		</div>
	</div>
</template>

<script setup>
import { computed, useId } from "vue";
import { useFormatters } from "../composables/useFormatters";
import { sayMoney } from "../utils/cashDrawers";
import { NEGATIVE } from "../utils/cashWithdrawal";
import { selectAmount } from "../utils/selectAmount";
import CashCountedFigure from "./CashCountedFigure.vue";

const props = defineProps({
	// One per drawer (utils/cashWithdrawal.js, withdrawalRows)
	rows: { type: Array, required: true },
	disabled: { type: Boolean, default: false },
});
defineEmits(["take"]);

const { formatCurrency } = useFormatters();
const id = useId();
const several = computed(() => props.rows.length > 1);
</script>
