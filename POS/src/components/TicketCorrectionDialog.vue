<!--
  //// Neoffice — added file (no upstream equivalent). Correcting how a ticket was paid (14.12.2026): a card terminal that is not wired to the
  //// till takes its amount from the person, who then chose the wrong mode in the till. The till manager types the modes the ticket was really
  //// paid with; the ticket is cancelled and sold again, the same, in the same session at the same time, and both keep who did it and why.
  //// Nobody is refunded here: a ticket a payment provider took is refunded with a return (the server refuses it, and the list says so).
-->
<template>
	<Dialog
		v-model="open"
		:options="{
			title: __('Correct how a ticket was paid'),
			size: 'lg',
		}"
	>
		<template #body-content>
			<form
				v-if="ticket"
				class="flex flex-col gap-4"
				@submit.prevent="submit"
				@keydown.enter="onEnter"
			>
				<p class="text-sm text-gray-700">
					{{
						__(
							"Ticket {0} of {1} is cancelled and sold again, the same, with the payments below. Nobody is refunded: a ticket paid through a payment provider is refunded with a return instead.",
							[ticket.name, ticket.time]
						)
					}}
				</p>

				<div class="flex flex-col gap-2">
					<div v-for="(row, index) in rows" :key="index" class="flex items-center gap-2">
						<select
							v-model="row.mode_of_payment"
							:aria-label="__('Payment mode')"
							class="min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-2.5 py-2 text-base text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
						>
							<option value="" disabled>{{ __("Payment mode") }}</option>
							<option v-for="name in choices" :key="name" :value="name">
								{{ name }}
							</option>
						</select>
						<input
							v-model.number="row.amount"
							type="number"
							step="0.05"
							min="0"
							inputmode="decimal"
							:aria-label="__('Amount')"
							class="w-32 rounded-lg border border-gray-300 bg-white px-2.5 py-2 text-end text-base tabular-nums text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
						/>
						<Button
							type="button"
							variant="ghost"
							:disabled="rows.length < 2"
							:title="__('Remove')"
							:aria-label="__('Remove')"
							@click="rows.splice(index, 1)"
						>
							×
						</Button>
					</div>
					<div>
						<Button type="button" variant="subtle" @click="addRow">
							{{ __("Add a payment") }}
						</Button>
					</div>
				</div>

				<!-- Where the lines stand against what the ticket took: the sale is sent only when they add up -->
				<p
					class="rounded-lg px-3 py-2 text-sm"
					:class="
						state.difference === 0
							? 'bg-green-50 text-green-800'
							: 'bg-yellow-50 text-yellow-800'
					"
					role="status"
				>
					<template v-if="state.difference === 0">
						{{ __("Ticket paid {0}.", [formatCurrency(state.paid)]) }}
					</template>
					<template v-else-if="state.difference < 0">
						{{
							__("Ticket paid {0}: {1} still to place.", [
								formatCurrency(state.paid),
								formatCurrency(Math.abs(state.difference)),
							])
						}}
					</template>
					<template v-else>
						{{
							__("Ticket paid {0}: {1} too much.", [
								formatCurrency(state.paid),
								formatCurrency(state.difference),
							])
						}}
					</template>
				</p>

				<label class="flex flex-col gap-1 text-sm text-gray-700">
					{{ __("Why is it corrected?") }}
					<input
						v-model="reason"
						type="text"
						maxlength="140"
						autocomplete="off"
						:placeholder="__('For example: chosen by mistake on the card terminal')"
						class="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
					/>
				</label>

				<div
					v-if="error"
					class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
					role="alert"
				>
					{{ error }}
				</div>
			</form>
		</template>

		<template #actions>
			<div class="flex w-full items-center justify-between gap-2">
				<Button variant="subtle" :disabled="busy" @click="open = false">
					{{ __("Close") }}
				</Button>
				<Button variant="solid" :loading="busy" :disabled="!canSend" @click="submit">
					{{ __("Cancel the ticket and sell it again") }}
				</Button>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
import { Button, Dialog } from "frappe-ui";
import { computed, ref, watch } from "vue";
import { useFormatters } from "../composables/useFormatters";
import { call } from "@/utils/apiWrapper";
import {
	correctionState,
	failureSentence,
	modesFor,
	nextRow,
	payloadOf,
	startingRows,
} from "@/utils/ticketCorrection";

const props = defineProps({
	modelValue: { type: Boolean, required: true },
	// The ticket of the list (name, time, total, payments)
	ticket: { type: Object, default: null },
	// The modes a ticket may be moved to (the till's ordinary modes)
	modes: { type: Array, default: () => [] },
});
// `refused`: the server said why this ticket is not corrected, so the list behind shows it as it no longer is
const emit = defineEmits(["update:modelValue", "corrected", "refused"]);

const { formatCurrency } = useFormatters();

const open = computed({
	get: () => props.modelValue,
	set: (value) => emit("update:modelValue", value),
});

const rows = ref([]);
const reason = ref("");
const error = ref("");
const busy = ref(false);

const choices = computed(() => modesFor(props.ticket, props.modes));
const state = computed(() => correctionState(props.ticket, rows.value));
const canSend = computed(() => state.value.valid && reason.value.trim() !== "" && !busy.value);

function addRow() {
	rows.value.push(nextRow(props.ticket, rows.value, props.modes));
}

// Enter in a field sends a correction that can be sent and does nothing else (it never adds a line); on a button it keeps its own meaning
function onEnter(event) {
	if (event.target?.tagName !== "INPUT" && event.target?.tagName !== "SELECT") return;
	event.preventDefault();
	submit();
}

function unwrap(response) {
	return response?.message ?? response;
}

async function submit() {
	if (!canSend.value) return;
	busy.value = true;
	error.value = "";
	try {
		const done = unwrap(
			await call("pos_next.api.ticket_correction.correct_ticket", {
				invoice: props.ticket.name,
				payments: JSON.stringify(payloadOf(rows.value)),
				reason: reason.value.trim(),
			})
		);
		emit("corrected", done);
		open.value = false;
	} catch (failure) {
		// The server's own sentence: it says what is refused and why
		const said = failureSentence(failure, "");
		error.value = said || __("Unable to correct the ticket. Please try again.");
		if (said) emit("refused");
	} finally {
		busy.value = false;
	}
}

watch(
	() => [props.modelValue, props.ticket?.name],
	([isOpen]) => {
		if (!isOpen || !props.ticket) return;
		rows.value = startingRows(props.ticket);
		reason.value = "";
		error.value = "";
		busy.value = false;
	},
	{ immediate: true }
);
</script>
