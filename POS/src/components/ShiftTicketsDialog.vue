<!--
  //// Neoffice — added file (no upstream equivalent). The tickets of a session, to search and to filter (14.12.2026): when what a payment
  //// mode holds is not what was counted (a card terminal that is not wired to the till, a mode chosen by mistake), the ticket is found
  //// here by its time, its amount or its number, and the list is narrowed to one payment mode and one cashier. A till manager lists
  //// every session of the till (`openingShifts`), a cashier their own. A cashier also corrects how a ticket of their own session was paid from here, and a till manager any session's: the ticket is
  //// cancelled and sold again with the right payment modes (TicketCorrectionDialog); the list says why a ticket cannot be.
  //// It is the till's wide drawer (NeoDrawer, 20.12.2026; its pieces are shared with the « Tickets » step of the closing drawer): a closing can cover several days, so every ticket shows its day, the list sorts on a click
  //// on a title (the newest first by default), the search and the filters stay in place above the list, and the card at the right adds up what the
  //// list in front of the person holds, mode by mode, to be held against the card terminal's own total.
-->
<template>
	<NeoDrawer v-model="open" :title="model.title" :eyebrow="model.eyebrow">
		<template v-if="model.data && !model.loading && !model.loadError" #tools>
			<ShiftTicketsTools :model="model" />
		</template>

		<ShiftTicketsList :model="model" />

		<!-- What the list in front of the person adds up to, mode by mode: the figure to hold against the card terminal's own total -->
		<template #card>
			<ShiftTicketsCard :model="model" />
		</template>

		<template #foot>
			<button
				type="button"
				class="neo-foot-primary inline-flex items-center justify-center gap-2 rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-gray-900 focus:ring-offset-2"
				@click="open = false"
			>
				{{ __("Close") }}
				<kbd class="rounded bg-white/20 px-1.5 py-0.5 text-xs font-medium">Esc</kbd>
			</button>
		</template>
	</NeoDrawer>
</template>

<script setup>
import { computed, reactive, watch } from "vue";
import { useShiftTickets } from "../composables/useShiftTickets";
import NeoDrawer from "./NeoDrawer.vue";
import ShiftTicketsCard from "./ShiftTicketsCard.vue";
import ShiftTicketsList from "./ShiftTicketsList.vue";
import ShiftTicketsTools from "./ShiftTicketsTools.vue";

const props = defineProps({
	modelValue: { type: Boolean, required: true },
	posProfile: { type: String, required: true },
	// The sessions to list (opening shift names); none: the session of the person who opens the dialog
	openingShifts: { type: Array, default: () => [] },
});
const emit = defineEmits(["update:modelValue", "corrected"]);

const open = computed({
	get: () => props.modelValue,
	set: (value) => emit("update:modelValue", value),
});

const model = reactive(
	useShiftTickets(() => ({ posProfile: props.posProfile, openingShifts: props.openingShifts }), {
		// The expected amounts of the closing windows behind this one have moved with the modes
		onCorrected: (result) => emit("corrected", result),
	})
);

watch(
	() => props.modelValue,
	(isOpen) => {
		if (isOpen) model.load();
	},
	{ immediate: true }
);
</script>
