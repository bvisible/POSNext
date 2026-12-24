<!--
  //// Neoffice — added file (no upstream equivalent). A till closed by mistake, in the opening window (asked on 2026-12-23): the closings made
  //// since the till was last opened, each with « Reopen the day ». The server lists them to a till manager only (pos_next/reopening.py), and says
  //// why one of them stays closed.
-->
<template>
	<div v-if="days.length" class="flex flex-col gap-2" data-test="closed-day">
		<div
			v-for="day in days"
			:key="day.closing"
			class="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3"
			:data-closing="day.closing"
		>
			<div class="min-w-0 flex-1 basis-60 text-start">
				<p class="text-sm font-semibold text-gray-900">
					{{ __("Closed on {0} by {1}", [formatDateTime(day.closed_on), day.person]) }}
				</p>
				<p class="mt-0.5 text-xs leading-snug text-gray-600">
					<template v-if="day.refused">{{ day.refused }}</template>
					<template v-else-if="!day.tickets">{{ __("Closed by mistake?") }}</template>
					<template v-else-if="day.tickets === 1">
						{{ __("Closed by mistake? The day opens again with its ticket.") }}
					</template>
					<template v-else>
						{{
							__("Closed by mistake? The day opens again with its {0} tickets.", [
								day.tickets,
							])
						}}
					</template>
				</p>
			</div>
			<button
				v-if="!day.refused"
				type="button"
				class="min-h-[2.75rem] flex-shrink-0 rounded-lg border border-gray-300 bg-white px-4 text-sm font-semibold text-gray-900 hover:border-gray-900 focus:outline-none focus:ring-2 focus:ring-gray-900"
				@click="$emit('ask', day)"
			>
				{{ __("Reopen the day") }}
			</button>
		</div>
	</div>
</template>

<script setup>
import { useFormatters } from "../composables/useFormatters";

defineProps({
	// [{ closing, person, mine, closed_on, tickets, refused }] (pos_next.reopening.get_the_closed_day)
	days: { type: Array, default: () => [] },
});
defineEmits(["ask"]);

const { formatDateTime } = useFormatters();
</script>
