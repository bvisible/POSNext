<!--
  //// Neoffice — added file (no upstream equivalent). The buttons of the main till's closing, in the footer of the closing dialog
  //// (20.12.2026): « ← Back » to the person's own closing before anything is closed, « Close » once it is; the tickets, the X recap
  //// and the closing of every session as before.
  //// It lives in the foot of the closing drawer's card (20.12.2026): the ink action on top, the other buttons under it; « Tickets » opens the
  //// « Tickets » step of the same drawer (it emits `tickets`), no longer a second window.
-->
<template>
	<div class="flex w-full flex-col-reverse gap-2">
		<div class="flex flex-wrap items-center gap-2">
			<!-- Before the closing: back to one's own closing, in the same window. After it: the end of the closing of every session. -->
			<Button v-if="result" variant="subtle" :disabled="closing" @click="$emit('finish')">
				{{ __("Close") }}
			</Button>
			<Button v-else variant="subtle" :disabled="closing" data-back @click="$emit('back')">
				{{ __("← Back") }}
			</Button>
			<!-- The tickets of the sessions, to search and to filter by payment mode and by cashier (14.12.2026): what to look through when a mode is off -->
			<Button
				v-if="ticketShifts.length"
				variant="subtle"
				:title="__('Searchable list of the tickets of these sessions')"
				:disabled="closing"
				@click="$emit('tickets')"
			>
				{{ __("Tickets") }}
			</Button>
			<!-- The X recap: every session so far on one sheet, before anything is closed -->
			<Button
				v-if="!result && recap?.shifts.length"
				variant="subtle"
				:title="__('Prints every open session so far, without closing any')"
				:disabled="closing"
				@click="showRecapPrint = true"
			>
				{{ __("X recap") }}
			</Button>
		</div>
		<Button
			v-if="result?.closed.length"
			variant="solid"
			theme="gray"
			class="w-full"
			@click="showRecapPrint = true"
		>
			{{ __("Print the recap") }}
		</Button>
		<div v-else-if="!result && recap?.shifts.length" class="flex flex-col gap-2">
			<span v-if="!everyoneCounted" class="text-xs font-medium text-yellow-600 md:text-sm">
				{{ __("Please enter all closing amounts") }}
			</span>
			<Button
				variant="solid"
				theme="gray"
				class="w-full"
				:loading="closing"
				:disabled="!everyoneCounted || closing"
				@click="closeAll"
			>
				{{ __("Close {0} sessions", [recap.shifts.length]) }}
			</Button>
		</div>
	</div>
</template>

<script setup>
import { Button } from "frappe-ui";

const props = defineProps({
	// What useAllShiftsClosing gives: the sessions, the counts, the answer of the closing.
	model: { type: Object, required: true },
});
defineEmits(["back", "finish", "tickets"]);

// Refs of the model stay refs: the template reads them as plain values.
const {
	recap,
	result,
	closing,
	showRecapPrint,
	ticketShifts,
	everyoneCounted,
	closeAll,
} = props.model;
</script>
