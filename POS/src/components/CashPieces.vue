<!--
  //// Neoffice — added file (no upstream equivalent). The tray a cash drawer is counted on (asked on 2026-12-23, design system §6.27): each note
  //// and each coin is a button that adds one, with the number under it to type, and what they make. The coins first grow a row of their own under
  //// the notes. Nothing is added up here: the row above (CountRow) says the total.
-->
<template>
	<div class="count-tray" data-cash-pieces>
		<template v-for="group in groups" :key="group.kind">
			<p class="count-tray__title">
				{{ group.title }}
			</p>
			<div class="count-tray__row">
				<div
					v-for="value in group.values"
					:key="value"
					class="count-tray__kind"
					:data-piece="value"
				>
					<!-- For the finger and the mouse: the keyboard goes from number to number -->
					<button
						type="button"
						tabindex="-1"
						:class="['count-tray__piece', `count-tray__piece--${group.kind}`]"
						:disabled="disabled"
						:aria-label="__('Add one piece of {0}', [face(value)])"
						@click="
							$emit('change', withPiece(pieces, value, (pieces[value] || 0) + 1))
						"
					>
						{{ face(value) }}
					</button>
					<input
						type="number"
						inputmode="numeric"
						min="0"
						step="1"
						class="count-tray__count"
						placeholder="0"
						:value="pieces[value] ?? ''"
						:disabled="disabled"
						:data-count-field="value === first && !counted ? '' : undefined"
						:aria-label="__('Number of pieces of {0}', [face(value)])"
						@focus="selectAmount"
						@input="(event) => typed(value, event.target)"
						@keydown="refuseWhatIsNoNumber"
						@keydown.enter.prevent="goToNext"
					/>
					<span class="count-tray__worth">{{
						((value * (pieces[value] || 0)) / 100).toFixed(2)
					}}</span>
				</div>
			</div>
		</template>
	</div>
</template>

<script setup>
import { computed } from "vue";
import { pieceFace as face, withPiece } from "../utils/cashPieces";
import { focusNextToEnter } from "../utils/countFields";
import { selectAmount } from "../utils/selectAmount";

const props = defineProps({
	// { notes: [values in cents], coins: [...] } (utils/cashPieces.piecesOf)
	kinds: { type: Object, required: true },
	// { value in cents: how many }
	pieces: { type: Object, default: () => ({}) },
	disabled: { type: Boolean, default: false },
});
const emit = defineEmits(["change"]);

const groups = computed(() =>
	[
		{ kind: "notes", title: __("Notes", null, "Cash"), values: props.kinds.notes },
		{ kind: "coins", title: __("Coins", null, "Cash"), values: props.kinds.coins },
	].filter((group) => group.values.length)
);
const first = computed(() => groups.value[0]?.values[0]);
const counted = computed(() => Object.keys(props.pieces).length > 0);

function typed(value, field) {
	emit("change", withPiece(props.pieces, value, field.value));
}
function refuseWhatIsNoNumber(event) {
	if (["-", "+", ".", ",", "e", "E"].includes(event.key)) event.preventDefault();
}
// Enter goes to the next piece of the tray, and from the last one to the next amount still to enter
function goToNext(event) {
	const fields = [...event.target.closest("[data-cash-pieces]").querySelectorAll("input")];
	const next = fields[fields.indexOf(event.target) + 1];
	if (next) next.focus();
	else focusNextToEnter(event.target.closest("[data-count-list]"), event.target);
}
</script>

<style scoped>
/* The notes and coins of the « Received » block (CashTender.vue, design system 6.27), on the tray of a closing: the same colours and tokens. */
.count-tray {
	--tray-bg: #f6f3ed;
	--tray-line: #bfb5a4;
	--tray-note: #ffffff;
	--tray-coin: #fdfbf7;
	--tray-ink: #141414;
	--tray-ink-on: #fffdf8;
	display: flex;
	flex-direction: column;
	gap: 8px;
	margin-top: 8px;
	padding: 10px;
	border-radius: 12px;
	background: var(--tray-bg);
	color: var(--pos-ink);
}
:global([data-theme="dark"] .count-tray),
:global(.dark .count-tray) {
	--tray-bg: rgba(255, 251, 245, 0.05);
	--tray-line: rgba(255, 251, 245, 0.28);
	--tray-note: rgba(255, 251, 245, 0.08);
	--tray-coin: rgba(255, 251, 245, 0.06);
	--tray-ink: #f2efe8;
	--tray-ink-on: #141414;
}
.count-tray__title {
	margin: 0;
	font-size: 11px;
	font-weight: 600;
	letter-spacing: 0.05em;
	text-transform: uppercase;
	text-align: start;
	color: var(--pos-ink-muted);
}
.count-tray__row {
	display: grid;
	/* The seven coins on one line in the closing's own column, the notes above them */
	grid-template-columns: repeat(auto-fill, minmax(50px, 1fr));
	gap: 10px 6px;
}
.count-tray__kind {
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: flex-end;
	gap: 5px;
}
.count-tray__piece {
	display: grid;
	place-items: center;
	border: 1px solid var(--tray-line);
	color: var(--pos-ink);
	font-family: "Forum", Georgia, serif;
	cursor: pointer;
	touch-action: manipulation;
}
.count-tray__piece--notes {
	width: min(64px, 100%);
	height: 44px;
	border-radius: 6px;
	background: var(--tray-note);
	font-size: 20px;
}
.count-tray__piece--coins {
	width: 48px;
	height: 48px;
	border-radius: 50%;
	background: var(--tray-coin);
	font-size: 16px;
}
.count-tray__piece:hover {
	border-color: var(--tray-ink);
}
.count-tray__piece:active {
	background: var(--tray-ink);
	color: var(--tray-ink-on);
}
.count-tray__piece:focus-visible,
.count-tray__count:focus {
	outline: none;
	border-color: var(--tray-ink);
	box-shadow: 0 0 0 1px var(--tray-ink);
}
.count-tray__count {
	width: min(56px, 100%);
	height: 36px;
	padding: 0 2px;
	border: 1px solid var(--pos-line);
	border-radius: 8px;
	background: var(--pos-surface);
	color: var(--pos-ink);
	/* 16 px, or an iPhone zooms the page on entering the field */
	font-size: 16px;
	font-weight: 600;
	font-variant-numeric: tabular-nums;
	text-align: center;
	appearance: textfield;
}
.count-tray__count::-webkit-inner-spin-button,
.count-tray__count::-webkit-outer-spin-button {
	appearance: none;
	margin: 0;
}
.count-tray__piece:disabled,
.count-tray__count:disabled {
	opacity: 0.6;
	cursor: not-allowed;
}
.count-tray__worth {
	font-size: 12px;
	line-height: 1.2;
	font-variant-numeric: tabular-nums;
	color: var(--pos-ink-muted);
}
</style>
