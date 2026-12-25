<!--
  //// Neoffice — added file (no upstream equivalent). In the manager's closing of every session (25.12.2026): the cash movements a colleague made without the network and that this device still holds.
  //// They are in none of the figures, and the site refuses them once her session is closed. Informs, blocks nothing. The form is the one of the sales that wait (pos/ClosingStillOpen.vue).
-->
<template>
	<div
		v-if="lines.length"
		class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 md:px-5 md:py-3"
		data-test="waiting-elsewhere"
	>
		<h3 class="text-sm font-semibold text-amber-900 md:text-base">
			{{ __("Waiting to be sent") }}
		</h3>
		<p class="mt-0.5 text-xs text-amber-900 md:text-sm">
			{{
				__(
					"Cash movements made without the network, still on this device: they are not in these figures. Each one leaves when the person who made it signs in here. Once the session is closed, it is refused."
				)
			}}
		</p>
		<ul class="mt-1 max-h-32 space-y-1 overflow-y-auto">
			<li
				v-for="line in lines"
				:key="line.key"
				class="flex items-center justify-between gap-3 text-sm"
			>
				<span class="min-w-0">
					<span class="font-semibold text-gray-900">{{ line.full_name }}</span>
					<span class="text-xs text-gray-600">
						· {{ line.direction === "in" ? __("Cash In") : __("Cash Out") }}</span
					>
				</span>
				<span class="flex-shrink-0 font-semibold text-gray-900">{{
					formatCurrency(line.amount)
				}}</span>
			</li>
		</ul>
	</div>
</template>

<script setup>
import { useFormatters } from "../composables/useFormatters";

defineProps({
	// [{ key, full_name, direction, amount }] (utils/offline/waitingForColleagues.js, movementsWaitingIn)
	lines: { type: Array, default: () => [] },
});

const { formatCurrency } = useFormatters();
</script>
