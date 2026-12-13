<template>
	<!-- //// Neoffice — added file (no upstream equivalent). « Which beeper? » (NeoResto, beepers layer 1): the number of the beeper handed to the guest, asked by itself the first time an order is opened empty
	     (when the restaurant hands out beepers) and from the pastille of the header afterwards. A grid of the restaurant's numbers: the free ones are buttons, the ones another order holds are greyed and refused, the
	     order's own one is marked. The primary action is the ink button « Confirm » of the neighbouring dialogs (CoversDialog); the other one is « Later » when the question came by itself (it leaves the beeper
	     unset: ordering is never blocked) and « Cancel » when it was asked from the header, where « Beeper returned » also takes the order's beeper back. -->
	<div
		data-test="beeper-dialog"
		role="dialog"
		aria-modal="true"
		:aria-label="__('Which beeper?')"
		class="fixed inset-0 z-[300] flex items-end justify-center bg-black/40 p-3 sm:items-center"
		@click.self="dismiss"
		@keydown.esc.stop="dismiss"
	>
		<div class="w-full max-w-[420px] rounded-[16px] bg-[#FFFDF8] p-4 shadow-xl">
			<p
				v-if="table"
				data-test="beeper-table"
				class="m-0 mb-0.5 text-[13px] font-bold uppercase leading-snug tracking-wide text-[#524B41]"
			>
				{{ table }}
			</p>
			<p
				data-test="beeper-title"
				class="m-0 text-[16px] font-bold leading-snug text-[#141414]"
			>
				{{ __("Which beeper?") }}
			</p>

			<p
				v-if="nothingFree"
				data-test="beeper-none-free"
				class="m-0 mt-2 text-[14px] leading-snug text-[#524B41]"
			>
				{{ __("Every beeper is with an order") }}
			</p>

			<div
				class="mt-3 grid grid-cols-5 gap-2 sm:grid-cols-6"
				role="group"
				:aria-label="__('Which beeper?')"
			>
				<button
					v-for="choice in choices"
					:key="choice.number"
					type="button"
					:data-test="`beeper-${choice.number}`"
					:data-state="choice.state"
					:disabled="busy || choice.state === 'taken'"
					:aria-pressed="selected === choice.number"
					:title="
						choice.state === 'taken'
							? __('With another order')
							: __('Beeper {0}', [choice.number])
					"
					:class="[
						'h-[52px] min-w-0 touch-manipulation rounded-[12px] border text-[20px] font-bold tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414]',
						selected === choice.number
							? 'border-[#141414] bg-[#141414] text-[#FFFDF8]'
							: choice.state === 'taken'
							? 'cursor-not-allowed border-[#ECE7DE] bg-[#F6F3ED] text-[#A39A8A] line-through'
							: choice.state === 'mine'
							? 'border-[#141414] bg-[#FFFDF8] text-[#141414]'
							: 'border-[#DCD4C7] bg-[#FFFDF8] text-[#141414] active:bg-[#ECE7DE]',
					]"
					@click="select(choice.number)"
				>
					{{ choice.number }}
				</button>
			</div>

			<div class="mt-4 flex flex-wrap gap-2.5">
				<button
					v-if="current !== null"
					type="button"
					data-test="beeper-give-back"
					:disabled="busy"
					class="min-h-[48px] basis-full rounded-[12px] border border-[#DCD4C7] bg-[#FFFDF8] px-3 text-[16px] font-bold text-[#141414] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414]"
					@click="emit('give-back')"
				>
					{{ __("Beeper returned") }}
				</button>
				<button
					v-if="mode === 'open'"
					type="button"
					data-test="beeper-later"
					:disabled="busy"
					class="min-h-[48px] flex-1 rounded-[12px] border border-[#DCD4C7] bg-[#FFFDF8] px-3 text-[16px] font-bold text-[#141414] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414]"
					@click="emit('later')"
				>
					{{ __("Later") }}
				</button>
				<button
					v-else
					type="button"
					data-test="beeper-cancel"
					:disabled="busy"
					class="min-h-[48px] flex-1 rounded-[12px] border border-[#DCD4C7] bg-[#FFFDF8] px-3 text-[16px] font-bold text-[#141414] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414]"
					@click="emit('cancel')"
				>
					{{ __("Cancel") }}
				</button>
				<button
					ref="confirmButton"
					type="button"
					data-test="beeper-confirm"
					:disabled="busy || selected === null"
					class="min-h-[48px] flex-1 rounded-[12px] bg-[#141414] px-3 text-[16px] font-bold text-[#FFFDF8] active:bg-[#000000] disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414]"
					@click="confirm"
				>
					{{ __("Confirm") }}
				</button>
			</div>
		</div>
	</div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref } from "vue";
import { BEEPER_FREE, normalizeBeeper } from "@/utils/beeperNumbers";

/**
 * choices: every number of the restaurant with its state (utils/beeperNumbers `beeperChoices`): "free", "mine" (the order's own one), "taken" (with another order)
 * mode:    "open" when the question came by itself on a first opening (it offers « Later »), "change" when it was asked from the header (it offers « Cancel »)
 * current: the beeper the order holds already, null when none
 * busy:    the number is being saved: the buttons wait for the answer
 */
const props = defineProps({
	// The order the question is about, as its header says it (« Table 5 », « Counter »): nothing is written when none is given
	table: { type: String, default: "" },
	choices: { type: Array, default: () => [] },
	mode: { type: String, default: "change" },
	current: { type: Number, default: null },
	busy: { type: Boolean, default: false },
});
const emit = defineEmits(["confirm", "give-back", "later", "cancel"]);

// The number the waiter pressed, starting at the order's own one
const selected = ref(normalizeBeeper(props.current));
const confirmButton = ref(null);

// No free number is left, the order's own one apart
const nothingFree = computed(
	() =>
		props.choices.length > 0 &&
		!props.choices.some((choice) => choice.state === BEEPER_FREE || choice.state === "mine")
);

function select(number) {
	if (props.busy) return;
	selected.value = number;
	nextTick(() => confirmButton.value?.focus?.());
}

// A tap beside the dialog and Escape are the other answer of the mode: « Later » on a first opening, « Cancel » from the header
function dismiss() {
	emit(props.mode === "open" ? "later" : "cancel");
}

function confirm() {
	if (props.busy || selected.value === null) return;
	emit("confirm", selected.value);
}

// The ink button is the one focused, as in the neighbouring dialogs: Enter confirms
onMounted(() => nextTick(() => confirmButton.value?.focus?.()));
</script>
