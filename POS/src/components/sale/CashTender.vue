<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The cash-received block of the payment window (design system readme §6.27,
	     20.12.2026; the desk's copy is neoffice_theme `frappe.neo_cash_tender`, both read cash-tender.contract.json): the amount received in
	     a big field that opens on what is collected, the pills (exact, then the next round amounts), the well « To give back » said in notes
	     then coins rounded to 5 centimes, and the tray of Swiss notes and coins to tap. `due` and every amount below are in CENTIMES. -->
	<div class="till-cash" :class="{ 'till-cash--compact': compact }" data-test="cash-tender">
		<div>
			<div class="till-cash__label">
				<label :for="inputId">{{ __("Amount received") }}</label>
				<button type="button" class="till-cash__clear" data-test="cash-clear" @click="clear">
					{{ __("Clear", null, "Cash") }}
				</button>
			</div>
			<div class="till-cash__field">
				<input
					:id="inputId"
					ref="input"
					data-test="cash-received"
					inputmode="decimal"
					autocomplete="off"
					:value="shown"
					@input="onInput"
					@keydown.enter.prevent.stop="enter"
				/>
				<span dir="ltr">{{ currency }}</span>
			</div>
			<div v-if="made" class="till-cash__made" data-test="cash-made">{{ made }}</div>
		</div>

		<div class="till-cash__quick">
			<button
				v-for="(cents, i) in quick"
				:key="cents"
				type="button"
				:aria-pressed="String(cents === received)"
				@click="pick(cents)"
			>
				{{ i === 0 ? __("Exact amount") : format(cents / 100) }}
			</button>
		</div>

		<div class="till-cash__well" data-test="cash-well">
			<div class="till-cash__sum">
				<div class="till-cash__figure">
					<b>{{ __("To give back", null, "Cash") }}</b>
					<span data-test="cash-change">{{ enough ? format(change / 100) : "–" }}</span>
				</div>
				<div v-if="enough && said.length" class="till-cash__said">
					<span v-for="(kind, i) in said" :key="i" class="till-cash__piece" :class="kind >= 1000 ? 'till-cash__piece--note' : 'till-cash__piece--coin'">{{
						label(kind)
					}}</span>
				</div>
			</div>
			<p v-if="!enough" class="till-cash__below">{{ __("The amount received is below what is owed.") }}</p>
		</div>

		<div class="till-cash__tray">
			<div class="till-cash__kind">
				<div class="till-cash__eyebrow">{{ __("Notes", null, "Cash") }}</div>
				<div class="till-cash__pieces">
					<button v-for="kind in CASH_NOTES" :key="kind" type="button" class="till-cash__piece till-cash__piece--note" :data-piece="kind" @click="tap(kind)">
						{{ label(kind) }}<span v-if="taps[kind]" class="till-cash__count">×{{ taps[kind] }}</span>
					</button>
				</div>
			</div>
			<div class="till-cash__kind">
				<div class="till-cash__eyebrow">{{ __("Coins", null, "Cash") }}</div>
				<div class="till-cash__pieces">
					<button v-for="kind in CASH_COINS" :key="kind" type="button" class="till-cash__piece till-cash__piece--coin" :data-piece="kind" @click="tap(kind)">
						{{ label(kind) }}<span v-if="taps[kind]" class="till-cash__count">×{{ taps[kind] }}</span>
					</button>
				</div>
			</div>
		</div>

	</div>
</template>

<script setup>
import { computed, nextTick, ref, watch } from "vue";
import {
	CASH_COINS,
	CASH_NOTES,
	cashChange,
	cashMadeOf,
	cashPieceLabel,
	cashPieces,
	cashQuickAmounts,
	parseCashAmount,
} from "@/utils/cashTender";

const props = defineProps({
	/** What is collected now, in centimes (a part of the ticket is a first-class case). */
	due: { type: Number, required: true },
	/** The currency symbol shown at the end of the field. */
	currency: { type: String, default: "" },
	/** Formats an amount in the currency's units (not centimes). */
	format: { type: Function, required: true },
	/** A short viewport: the pieces and the field take the till's compact sizes. */
	compact: { type: Boolean, default: false },
	disabled: { type: Boolean, default: false },
});
// « Add » is the payment window's own button, on one line with its main button (it calls `add()` below)
const emit = defineEmits(["add", "enter"]);

const inputId = `till-cash-received-${Math.random().toString(36).slice(2, 8)}`;
const input = ref(null);

// It opens on what is due: one press takes exactly that. The first piece tapped replaces it, the next ones add up.
const received = ref(props.due);
const taps = ref({});
const typed = ref(null);

const quick = computed(() => cashQuickAmounts(props.due));
const enough = computed(() => received.value >= props.due);
const change = computed(() => cashChange(received.value, props.due));
const said = computed(() => {
	const pieces = cashPieces(change.value);
	return [...pieces.notes, ...pieces.coins];
});
// « 50 + 2 × 20 »: said only when more than one piece was tapped (one piece is what the field already shows)
const made = computed(() =>
	Object.values(taps.value).reduce((sum, n) => sum + n, 0) > 1 ? cashMadeOf(taps.value) : ""
);
const shown = computed(() => (typed.value !== null ? typed.value : (received.value / 100).toFixed(2)));
const label = cashPieceLabel;

// What is collected changed (another share, another part): the block starts again on the exact amount.
watch(
	() => props.due,
	(due) => {
		received.value = due;
		taps.value = {};
		typed.value = null;
	}
);

function pick(cents) {
	taps.value = {};
	typed.value = null;
	received.value = cents;
}
function tap(kind) {
	const first = !Object.keys(taps.value).length;
	taps.value = { ...taps.value, [kind]: (taps.value[kind] || 0) + 1 };
	typed.value = null;
	received.value = (first ? 0 : received.value) + kind;
}
function clear() {
	taps.value = {};
	typed.value = null;
	received.value = 0;
}
function onInput(event) {
	taps.value = {};
	typed.value = event.target.value;
	received.value = parseCashAmount(event.target.value);
}
function add() {
	if (!enough.value || props.disabled || props.due <= 0) return;
	emit("add", received.value);
}
// The Enter key does what the window's « Collect » button does: the dialog decides (what covers the rest pays and completes, a part is added)
function enter() {
	if (!enough.value || props.disabled || props.due <= 0) return;
	emit("enter", received.value);
}
// A digit typed with nothing focused starts the field over and goes on in it
function typeIn(char) {
	taps.value = {};
	typed.value = char;
	received.value = parseCashAmount(char);
	nextTick(() => {
		const el = input.value;
		if (!el) return;
		el.focus();
		el.setSelectionRange(el.value.length, el.value.length);
	});
}

defineExpose({
	/** What was handed over, in centimes. */
	received: () => received.value,
	enough: () => enough.value,
	add,
	enter,
	typeIn,
	focus: () => nextTick(() => input.value?.select()),
});
</script>

<style scoped>
/* //// Neoffice — added file. The look of the design system's cash block (cash-tender.contract.json « sizes »), in the till's tokens. */
.till-cash {
	--cash-ink: #141414;
	--cash-ink-on: #fffdf8;
	--cash-signal: #f55d1a;
	--cash-ring: rgba(245, 93, 26, 0.22);
	--cash-well-bg: #ffeae2;
	--cash-tray-bg: #faf8f5;
	--cash-piece-line: #bfb5a4;
	--cash-note-bg: #ffffff;
	--cash-coin-bg: #f6f3ed;
	--cash-field-h: 60px;
	--cash-pill-h: 44px;
	--cash-note-w: 64px;
	--cash-note-h: 44px;
	--cash-coin: 44px;
	--cash-said-note-w: 52px;
	--cash-said-note-h: 36px;
	--cash-said-coin: 36px;
	display: flex;
	flex-direction: column;
	gap: 12px;
	color: var(--pos-ink);
}
.till-cash--compact {
	--cash-field-h: 48px;
	--cash-pill-h: 36px;
	--cash-note-w: 56px;
	--cash-note-h: 36px;
	--cash-coin: 36px;
	--cash-said-note-w: 44px;
	--cash-said-note-h: 30px;
	--cash-said-coin: 30px;
	gap: 8px;
}
:global([data-theme="dark"] .till-cash),
:global(.dark .till-cash) {
	--cash-ink: #f2efe8;
	--cash-ink-on: #141414;
	--cash-ring: rgba(245, 93, 26, 0.4);
	--cash-well-bg: rgba(245, 93, 26, 0.14);
	--cash-tray-bg: rgba(255, 251, 245, 0.05);
	--cash-piece-line: rgba(255, 251, 245, 0.28);
	--cash-note-bg: rgba(255, 251, 245, 0.08);
	--cash-coin-bg: rgba(255, 251, 245, 0.06);
}
.till-cash__label {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	margin-bottom: 4px;
	font-size: 13px;
	font-weight: 600;
}
.till-cash__clear {
	border: 0;
	background: transparent;
	padding: 0;
	color: var(--pos-ink-muted);
	font: inherit;
	font-weight: 500;
	text-decoration: underline;
	cursor: pointer;
}
.till-cash__field {
	position: relative;
}
.till-cash__field input {
	width: 100%;
	height: var(--cash-field-h);
	padding: 0 62px 0 16px;
	border: 1px solid var(--pos-line);
	border-radius: 12px;
	background: var(--pos-surface);
	color: var(--pos-ink);
	font-family: "Forum", Georgia, serif;
	font-size: 28px;
	font-variant-numeric: tabular-nums;
}
.till-cash__field input:focus {
	outline: none;
	border-color: var(--cash-signal);
	box-shadow: 0 0 0 3px var(--cash-ring);
}
.till-cash__field span {
	position: absolute;
	right: 16px;
	top: 50%;
	transform: translateY(-50%);
	color: var(--pos-ink-muted);
}
.till-cash__made {
	margin-top: 4px;
	font-size: 13px;
	color: var(--pos-ink-muted);
	font-variant-numeric: tabular-nums;
}
.till-cash__quick {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
}
.till-cash__quick button {
	height: var(--cash-pill-h);
	padding: 0 16px;
	border: 1px solid var(--pos-line);
	border-radius: 10px;
	background: transparent;
	color: var(--pos-ink);
	font-size: 15px;
	font-weight: 600;
	white-space: nowrap;
	cursor: pointer;
}
.till-cash__quick button[aria-pressed="true"] {
	border-color: var(--cash-ink);
	background: var(--cash-ink);
	color: var(--cash-ink-on);
}
.till-cash__well {
	min-width: 0;
	padding: 12px 16px;
	border-radius: 14px;
	background: var(--cash-well-bg);
	color: var(--pos-ink);
}
/* The figure and the pieces said back share one line (they wrap under it when there are many): the window keeps its height. */
.till-cash__sum {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 6px 16px;
}
.till-cash__figure {
	display: flex;
	align-items: baseline;
	gap: 12px;
}
.till-cash__figure b {
	font-size: 15px;
	font-weight: 600;
}
.till-cash__figure span {
	font-family: "Forum", Georgia, serif;
	font-size: 36px;
	line-height: 1;
	font-variant-numeric: tabular-nums;
}
.till-cash__said {
	display: flex;
	flex-wrap: wrap;
	justify-content: flex-end;
	gap: 6px;
	margin-inline-start: auto;
}
.till-cash__below {
	margin: 6px 0 0;
	font-size: 14px;
	color: var(--pos-ink-muted);
}
.till-cash__tray {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding: 8px 12px;
	border-radius: 12px;
	background: var(--cash-tray-bg);
}
/* The words « Notes » and « Coins » stand at the left of their row, not above it */
.till-cash__kind {
	display: flex;
	align-items: center;
	gap: 10px;
}
.till-cash__eyebrow {
	flex: none;
	width: 56px;
	font-size: 11px;
	font-weight: 600;
	letter-spacing: 0.1em;
	text-transform: uppercase;
	color: var(--pos-ink-muted);
}
.till-cash__pieces {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
}
.till-cash__piece {
	position: relative;
	display: grid;
	place-items: center;
	padding: 0;
	border: 1px solid var(--cash-piece-line);
	color: var(--pos-ink);
	font-family: "Forum", Georgia, serif;
}
button.till-cash__piece {
	cursor: pointer;
}
button.till-cash__piece:focus-visible {
	outline: none;
	box-shadow: 0 0 0 3px var(--cash-ring);
}
.till-cash__piece--note {
	width: var(--cash-note-w);
	height: var(--cash-note-h);
	border-radius: 6px;
	background: var(--cash-note-bg);
	font-size: 21px;
}
.till-cash__piece--coin {
	width: var(--cash-coin);
	height: var(--cash-coin);
	border-radius: 50%;
	background: var(--cash-coin-bg);
	font-size: 16px;
}
/* the pieces said back are smaller than the ones tapped: they are read, not pressed */
.till-cash__said .till-cash__piece--note {
	width: var(--cash-said-note-w);
	height: var(--cash-said-note-h);
	font-size: 15px;
}
.till-cash__said .till-cash__piece--coin {
	width: var(--cash-said-coin);
	height: var(--cash-said-coin);
	font-size: 12px;
}
.till-cash__count {
	position: absolute;
	top: -7px;
	right: -7px;
	min-width: 20px;
	height: 20px;
	padding: 0 5px;
	border-radius: 10px;
	background: var(--cash-ink);
	color: var(--cash-ink-on);
	font: 600 12px/20px system-ui, sans-serif;
	text-align: center;
}
</style>
