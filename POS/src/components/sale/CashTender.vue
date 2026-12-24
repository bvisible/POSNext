<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The cash-received block of the payment window (design system readme §6.27,
	     20.12.2026; the desk's copy is neoffice_theme `frappe.neo_cash_tender`, both read cash-tender.contract.json): what was received, small,
	     with the pills on ONE row (exact, then the next round amounts), the well « To give back » rounded to 5
	     centimes (the change is a figure, no longer said in round pieces that looked like buttons: asked on 2026-12-21), and the notes and the coins to tap on ONE row. The currency is written once, on the « To collect » line (asked on 2026-12-21,
	     board explorations/cash-window-one-line, idea B). `due` and every amount below are in CENTIMES. -->
	<!-- With `foreign` (a payment in the notes of another currency, asked on 2026-12-21), what is received is counted in that currency, in notes only and
	     never filled in ahead; what they are worth, what is still to pay and what goes back are in the company's money.
	     A till that gives its change in that currency (`foreign.givesChange`, 2026-12-24) takes its coins too, opens on what is asked, and says what goes back
	     in it; one word turns it to the company's money, for the sale at hand only: the drawer may be short of small money. -->
	<div class="till-cash" :class="{ 'till-cash--compact': compact, 'till-cash--foreign': foreign }" data-test="cash-tender">
		<div class="till-cash__row">
			<label class="till-cash__label" :for="inputId">{{ __("Received", null, "Cash") }}</label>
			<span class="till-cash__money">
			<input
				:id="inputId"
				ref="input"
				class="till-cash__field"
				:disabled="Boolean(foreign && !foreign.rate)"
				:placeholder="foreign ? '0.00' : null"
				data-test="cash-received"
				:inputmode="entry === 'pad' ? 'none' : 'decimal'"
				autocomplete="off"
				:value="shown"
				@input="onInput"
				@keydown.enter.prevent.stop="enter"
			/>
			<small v-if="foreign" class="till-cash__unit" data-test="cash-unit">{{ foreign.symbol }}</small>
			</span>
			<div class="till-cash__quick">
				<button
					v-for="(cents, i) in quick"
					:key="cents"
					type="button"
					:aria-pressed="String(cents === received)"
					@click="pick(cents)"
				>
					{{ i === 0 && !foreign ? __("Exact", null, "Cash") : plain(cents) }}
				</button>
			</div>
			<HelpBulb v-if="notesOnly" v-model:open="whyNotes" :text="notesReason" data-test="cash-why-notes" />
			<button type="button" class="till-cash__clear" data-test="cash-clear" @click="clear">
				{{ __("Clear", null, "Cash") }}
			</button>
		</div>
		<p v-if="notesOnly && whyNotes" class="till-cash__why" data-test="cash-notes-reason">{{ notesReason }}</p>
		<div v-if="made" class="till-cash__made" data-test="cash-made">{{ made }}</div>

		<div class="till-cash__well" data-test="cash-well">
			<!-- The notes of another currency that do not cover what is owed: what they are worth, and what is left to pay another way -->
			<div v-if="foreign && !enough" class="till-cash__sum">
				<div v-if="!foreign.rate" class="till-cash__said" data-test="cash-no-drawer">
					{{ __("This session was opened without a drawer in {0}. Close it and open a new one to take {0}.", [foreign.currency]) }}
				</div>
				<div v-else-if="received && !ready" class="till-cash__said" data-test="cash-not-in-notes">
					{{ __("Only notes are taken: {0} cannot be made with notes.", [said(received)]) }}
				</div>
				<div v-else-if="received" class="till-cash__figure" data-test="cash-worth">
					<b>{{ __("{0} are worth {1}", [said(received), `${fixed(worth)}\u00a0${foreign.home}`]) }}</b>
					<small>{{ __("still to pay", null, "Cash") }}</small>
					<span data-test="cash-still-to-pay">{{ fixed(due - worth) }}</span>
					<small>{{ foreign.home }}</small>
				</div>
				<div v-else class="till-cash__said">{{ entry === "pad" ? __("Enter the amount received.") : foreign.givesChange ? __("Tap the notes and coins received.") : __("Tap the notes received.") }}</div>
			</div>
			<div v-else class="till-cash__sum">
				<div class="till-cash__figure">
					<b v-if="backInCurrency">{{ foreign.currency === "EUR" ? __("To give back in euros") : __("To give back in {0}", [foreign.currency]) }}</b>
					<b v-else-if="foreign">{{ foreign.home === "CHF" ? __("To give back in francs") : __("To give back in {0}", [foreign.home]) }}</b>
					<b v-else>{{ __("To give back", null, "Cash") }}</b>
					<!-- //// Neoffice — a till that takes tips (asked on 2026-12-21): what goes back is a field. The whole change by default, and the
					     cashier lowers it when the customer keeps some: the rest is the tip. The change said here is never a tip by itself. -->
					<input
						v-if="canKeepATip"
						class="till-cash__back"
						data-test="cash-give-back"
						inputmode="decimal"
						autocomplete="off"
						:aria-label="__('To give back', null, 'Cash')"
						:value="backShown"
						@input="onBack"
						@blur="settleBack"
						@keydown.enter.prevent.stop="enter"
					/>
					<span v-else data-test="cash-change">{{ enough ? fixed(change) : "–" }}</span>
					<small v-if="foreign" data-test="cash-change-unit">{{ backInCurrency ? foreign.symbol : foreign.home }}</small>
				</div>
				<div v-if="canKeepATip || mayTurnTheChange" class="till-cash__tip">
					<span v-if="tipCents > 0" data-test="cash-tip"><b>{{ __("Tip") }}</b> {{ fixed(tipCents) }}{{ backInCurrency ? `\u00a0${foreign.home}` : "" }}</span>
					<button v-else-if="canKeepATip" type="button" data-test="cash-keep-as-tip" @click="keepAsTip">{{ __("Keep as tip", null, "Cash") }}</button>
					<!-- //// Neoffice — the change of this sale in the other money (2026-12-24) -->
					<button v-if="mayTurnTheChange" type="button" data-test="cash-turn-change" @click="turnTheChange">{{ turnLabel }}</button>
				</div>
			</div>
			<p v-if="!enough && !foreign" class="till-cash__below">{{ __("The amount received is below what is owed.") }}</p>
		</div>

		<!-- //// Neoffice — the notes on a row of their own and the coins on the next one (asked on 2026-12-21), without a title of their own (the words stay for a screen reader). -->
		<div v-if="entry === 'notes'" class="till-cash__tray">
			<div class="till-cash__pieces">
				<span class="till-cash__eyebrow">{{ __("Notes", null, "Cash") }}</span>
				<button v-for="kind in notes" :key="kind" type="button" class="till-cash__piece till-cash__piece--note" :data-piece="kind" @click="tap(kind)">
					{{ label(kind) }}<span v-if="taps[kind]" class="till-cash__count">×{{ taps[kind] }}</span>
				</button>
				<span class="till-cash__gap" aria-hidden="true"></span>
				<span v-if="coins.length" class="till-cash__eyebrow">{{ __("Coins", null, "Cash") }}</span>
				<button v-for="kind in coins" :key="kind" type="button" class="till-cash__piece till-cash__piece--coin" :class="{ 'till-cash__piece--under': coins.length < 7 }" :data-piece="kind" @click="tap(kind)">
					{{ label(kind) }}<span v-if="taps[kind]" class="till-cash__count">×{{ taps[kind] }}</span>
				</button>
			</div>
		</div>
		<!-- //// Neoffice — the keypad, in the place of the tray (asked on 2026-12-21 on a restaurant tablet: the notes come back as pills beside « Received ») -->
		<div v-else class="till-cash__pad" data-test="cash-pad">
			<button
				v-for="key in PAD_KEYS"
				:key="key"
				type="button"
				class="till-cash__key"
				:data-key="key"
				:aria-label="key === 'back' ? __('Delete the last digit', null, 'Cash') : null"
				@mousedown.prevent
				@click="press(key)"
			>
				<svg v-if="key === 'back'" class="till-cash__back-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
					<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2M3 12l6.414 6.414a2 2 0 001.414.586H19a2 2 0 002-2V7a2 2 0 00-2-2h-8.172a2 2 0 00-1.414.586L3 12z" />
				</svg>
				<template v-else>{{ key }}</template>
			</button>
		</div>
		<div class="till-cash__entry">
			<button type="button" class="till-cash__switch" data-test="cash-entry-switch" @click="toggleEntry">
				{{ entry === "notes" ? __("Keypad", null, "Cash") : notesOnly ? __("Notes", null, "Cash") : __("Notes and coins", null, "Cash") }}
			</button>
		</div>
	</div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import HelpBulb from "@/components/settings/HelpBulb.vue";
import { cashPad } from "@/utils/cashPad";
import { changeInCurrency, coinsOf, dueInCurrency, isTaken, notesOf, roundsInNotes, tipInCurrency, worthOf } from "@/utils/currencyTender";
import {
	CASH_COINS,
	CASH_NOTES,
	applyPadKey,
	cashChange,
	cashMadeOf,
	cashPieceLabel,
	cashQuickAmounts,
	cashTip,
	parseCashAmount,
	typedFigure,
} from "@/utils/cashTender";

const props = defineProps({
	/** What is collected now, in centimes (a part of the ticket is a first-class case). */
	due: { type: Number, required: true },
	/** A short viewport: the pieces and the field take the till's compact sizes. */
	compact: { type: Boolean, default: false },
	disabled: { type: Boolean, default: false },
	/** The till takes tips: what goes back can be lowered, and what stays is the tip (asked on 2026-12-21). */
	tips: { type: Boolean, default: false },
	/**
	 * The notes of another currency are taken (asked on 2026-12-21): `{ currency, symbol, rate, home, givesChange }`, `rate` what one unit is worth in
	 * the company's money (0: the session has no drawer for it), `home` how the company's money is written, `givesChange` whether the till gives the
	 * change in that currency, its coins taken then too (2026-12-24). Null for the company's own money.
	 */
	foreign: { type: Object, default: null },
});
// « Add » is the payment window's own button, on one line with its main button (it calls `add()` below)
const emit = defineEmits(["add", "enter"]);

const inputId = `till-cash-received-${Math.random().toString(36).slice(2, 8)}`;
const input = ref(null);

// It opens on what is due: one press takes exactly that. The first piece tapped replaces it, the next ones add up.
// The notes of another currency never make exactly what is due: it opens on nothing. With its coins they do.
const opening = () => {
	if (!props.foreign) return props.due;
	return props.foreign.givesChange ? dueInCurrency(props.due, props.foreign.rate) : 0;
};
const received = ref(opening());
const taps = ref({});
const typed = ref(null);

//// Neoffice — two ways to say what was handed over, one at a time, kept per device: the tray of notes and coins (the default) or a keypad
const ENTRY_KEY = "pos_next_cash_entry";
// four columns on three rows (validated on 2026-12-21): the 7 8 9 / 4 5 6 / 1 2 3 of a till, with delete, the point and 0 in the fourth column
const PAD_KEYS = ["7", "8", "9", "back", "4", "5", "6", ".", "1", "2", "3", "0"];
function readEntry() {
	try {
		return localStorage.getItem(ENTRY_KEY) === "pad" ? "pad" : "notes";
	} catch {
		return "notes";
	}
}
const entry = ref(readEntry());
// The « Part » field of « To collect » (another component) needs to know whether the keypad is on, to leave the tablet's keyboard closed
watch(entry, (value) => (cashPad.entry = value), { immediate: true });
onBeforeUnmount(() => {
	cashPad.entry = "notes";
	cashPad.partKey = null;
});
function toggleEntry() {
	entry.value = entry.value === "pad" ? "notes" : "pad";
	try {
		localStorage.setItem(ENTRY_KEY, entry.value);
	} catch {
		// a window that keeps nothing keeps the choice for this visit only
	}
}
// The first key starts the field over, the next ones add up; one point, two decimals at most; « back » deletes the last digit
function press(key) {
	// While the « Part » field is the one in use, the keys type there (asked on 2026-12-21)
	if (cashPad.partKey) {
		cashPad.partKey(key);
		return;
	}
	taps.value = {};
	typed.value = applyPadKey(typed.value === null ? "" : typed.value, key);
	received.value = parseCashAmount(typed.value);
}

const notesOnly = computed(() => Boolean(props.foreign && !props.foreign.givesChange));
const asked = computed(() => (props.foreign ? dueInCurrency(props.due, props.foreign.rate) : props.due));
const quick = computed(() => {
	const withNotes = entry.value === "pad";
	if (!props.foreign) return cashQuickAmounts(props.due, { withNotes });
	const rounds = roundsInNotes(asked.value, props.foreign.currency, { withNotes });
	// What is asked can be handed over to the cent once the coins are taken
	return notesOnly.value || !asked.value ? rounds : [...new Set([asked.value, ...rounds])];
});
// What was handed over, in the company's money
const worth = computed(() => (props.foreign ? worthOf(received.value, props.foreign.rate, props.due) : received.value));
// Whether « Collect » has something to take: the whole of what is due, or any notes of another currency (the rest is paid another way)
const ready = computed(() =>
	props.foreign ? props.foreign.rate > 0 && isTaken(received.value, props.foreign) : received.value >= props.due
);
const enough = computed(() => ready.value && worth.value >= props.due);
//// Neoffice — the change in the other currency (2026-12-24), unless the cashier turned it to the company's money for this sale
const turnedHome = ref(false);
const backInCurrency = computed(() => Boolean(props.foreign?.givesChange) && !turnedHome.value);
const mayTurnTheChange = computed(() => Boolean(props.foreign?.givesChange) && enough.value && received.value > asked.value);
const turnLabel = computed(() => {
	const { currency, home } = props.foreign;
	if (!backInCurrency.value) return currency === "EUR" ? __("Give back in euros") : __("Give back in {0}", [currency]);
	return home === "CHF" ? __("Give back in francs") : __("Give back in {0}", [home]);
});
function turnTheChange() {
	turnedHome.value = !turnedHome.value;
	backTyped.value = null;
}
const change = computed(() =>
	backInCurrency.value ? changeInCurrency(received.value, props.due, props.foreign.rate) : cashChange(worth.value, props.due)
);
const notes = computed(() => (props.foreign ? notesOf(props.foreign.currency) : CASH_NOTES));
const coins = computed(() => {
	if (!props.foreign) return CASH_COINS;
	return props.foreign.givesChange ? coinsOf(props.foreign.currency) : [];
});
const whyNotes = ref(false);
const notesReason = computed(() =>
	__("Notes only, no coins: a bank takes back the notes of another currency, not its coins. The change is given in {0}.", [props.foreign?.home])
);
//// Neoffice — what goes back: the whole change, or the figure the cashier typed (never more than the change). What stays is the tip.
const backTyped = ref(null);
//// Neoffice — a field without a figure says nothing: the whole change goes back until one is typed, « 0 » keeps all of it (2026-12-24)
const givenBack = computed(() =>
	!/\d/.test(backTyped.value || "") ? change.value : Math.min(change.value, parseCashAmount(backTyped.value))
);
const tipCents = computed(() => {
	if (!props.tips || !enough.value) return 0;
	if (backInCurrency.value) return tipInCurrency(received.value, props.due, props.foreign.rate, givenBack.value);
	return cashTip(worth.value, props.due, givenBack.value);
});
// The field and the tip are offered when there is change to give back (or to keep) on a till that takes tips
const canKeepATip = computed(() => props.tips && enough.value && change.value > 0);
const backShown = computed(() => (backTyped.value !== null ? backTyped.value : (change.value / 100).toFixed(2)));
// « 50 + 2 × 20 »: said only when more than one piece was tapped (one piece is what the field already shows)
const made = computed(() =>
	Object.values(taps.value).reduce((sum, n) => sum + n, 0) > 1 ? cashMadeOf(taps.value) : ""
);
const shown = computed(() => {
	if (typed.value !== null) return typed.value;
	return props.foreign && !received.value ? "" : (received.value / 100).toFixed(2);
});
const label = cashPieceLabel;
//// Neoffice — an amount without its currency (the currency is written once, on the « To collect » line): « 70 » for a round pill, « 30.50 » for a figure
const plain = (cents) => (Number.isInteger(cents / 100) ? String(cents / 100) : (cents / 100).toFixed(2));
const fixed = (cents) => (cents / 100).toFixed(2);
const said = (cents) => `${fixed(cents)}\u00a0${props.foreign.symbol}`;

// The block starts again on the exact amount (on nothing, with the notes of another currency): what is collected changed (another share, another
// part), or the window took what it held. The second half of a ticket is as much as the first: the amount alone would not say it (seen on 2026-12-23).
function restart() {
	received.value = opening();
	taps.value = {};
	typed.value = null;
	backTyped.value = null;
	turnedHome.value = false;
}
watch(() => props.due, restart);
// Another amount received: the whole change goes back again
watch(received, () => {
	backTyped.value = null;
});

function pick(cents) {
	taps.value = {};
	typed.value = null;
	received.value = cents;
}
function tap(kind) {
	// A finger on the tray lets go of the field: the tablet's keyboard closes and the tray stays in sight (asked on 2026-12-21)
	if (window.matchMedia?.("(pointer: coarse), (any-pointer: coarse)").matches) input.value?.blur();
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
	typed.value = typedFigure(event.target);
	received.value = parseCashAmount(typed.value);
}
// What the window is told: what was handed over, the tip, and what goes back in the other currency when the change is in it
const handed = () => [received.value, tipCents.value, ...(backInCurrency.value ? [givenBack.value] : [])];
function add() {
	if (!ready.value || props.disabled || props.due <= 0) return;
	emit("add", ...handed());
}
// The Enter key does what the window's « Collect » button does: the dialog decides (what covers the rest pays and completes, a part is added)
function enter() {
	if (!ready.value || props.disabled || props.due <= 0) return;
	emit("enter", ...handed());
}
function onBack(event) {
	backTyped.value = typedFigure(event.target);
}
// Left alone, the figure is said as an amount: « 30.5 » reads « 30.50 », and never more than the change
function settleBack() {
	if (backTyped.value === null) return;
	backTyped.value = (givenBack.value / 100).toFixed(2);
}
// The customer keeps all of it: nothing goes back
function keepAsTip() {
	backTyped.value = "0.00";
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
	/** What was handed over, in centimes (of the other currency, with its notes). */
	received: () => received.value,
	/** « Collect » has something to take. */
	enough: () => ready.value,
	/** What « Collect » takes, said in the other currency: « 20.00 € »; "" in the company's own money, and while nothing is there to take. */
	said: () => (props.foreign && ready.value ? said(received.value) : ""),
	add,
	enter,
	restart,
	typeIn,
	focus: () => nextTick(() => input.value?.select()),
});
</script>

<style scoped>
/* //// Neoffice — added file. The look of the design system's cash block (cash-tender.contract.json « sizes »), in the till's tokens.
   One row for what was received and its pills, the well, one row of notes and coins (board explorations/cash-window-one-line, idea B). */
.till-cash {
	--cash-ink: #141414;
	--cash-ink-on: #fffdf8;
	--cash-signal: #f55d1a;
	--cash-ring: rgba(245, 93, 26, 0.22);
	--cash-well-bg: #ffeae2;
	--cash-piece-line: #bfb5a4;
	--cash-note-bg: #ffffff;
	--cash-coin-bg: #f6f3ed;
	/* the height, the font and the label of the « To collect » line above are the same: both rows are worth the same */
	--cash-row-h: 44px;
	--cash-row-font: 15px;
	--cash-figure-font: 26px;
	--cash-label-w: 88px;
	--cash-note-w: 48px;
	--cash-note-h: 40px;
	--cash-coin: 48px;
	--cash-piece-gap: 6px;
	--cash-switch-h: 32px;
	display: flex;
	flex-direction: column;
	gap: 10px;
	color: var(--pos-ink);
}
/* the small till screen (1366 × 768 with the loyalty card and the change): the same rows, a little lower */
.till-cash--compact {
	--cash-row-h: 36px;
	--cash-row-font: 14px;
	--cash-figure-font: 22px;
	--cash-note-w: 44px;
	--cash-note-h: 34px;
	--cash-coin: 40px;
	gap: 8px;
}
:global([data-theme="dark"] .till-cash),
:global(.dark .till-cash) {
	--cash-ink: #f2efe8;
	--cash-ink-on: #141414;
	--cash-ring: rgba(245, 93, 26, 0.4);
	--cash-well-bg: rgba(245, 93, 26, 0.14);
	--cash-piece-line: rgba(255, 251, 245, 0.28);
	--cash-note-bg: rgba(255, 251, 245, 0.08);
	--cash-coin-bg: rgba(255, 251, 245, 0.06);
}
.till-cash__row {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px;
}
.till-cash__label {
	flex: none;
	width: var(--cash-label-w);
	font-size: 14px;
	font-weight: 500;
	color: var(--pos-ink-muted);
	white-space: nowrap;
}
.till-cash__field {
	width: 112px;
	height: var(--cash-row-h);
	padding: 0 12px;
	border: 1px solid var(--pos-line);
	border-radius: 10px;
	background: var(--pos-surface);
	color: var(--pos-ink);
	font-family: "Forum", Georgia, serif;
	font-size: var(--cash-figure-font);
	font-variant-numeric: tabular-nums;
	text-align: end;
}
.till-cash__field:focus {
	outline: none;
	border-color: var(--cash-signal);
	box-shadow: 0 0 0 3px var(--cash-ring);
}
/* //// Neoffice — the notes of another currency: its sign stands in the field, after the amount */
.till-cash__money {
	position: relative;
	display: inline-flex;
}
.till-cash--foreign .till-cash__field {
	width: 132px;
	padding-inline-end: 32px;
}
.till-cash__field:disabled {
	opacity: 0.5;
}
.till-cash__unit {
	position: absolute;
	inset-inline-end: 12px;
	top: 50%;
	transform: translateY(-50%);
	font-size: 13px;
	color: var(--pos-ink-muted);
	pointer-events: none;
}
.till-cash__why {
	margin: 0;
	font-size: 13px;
	line-height: 1.4;
	color: var(--pos-ink-muted);
}
.till-cash__said {
	min-height: 30px;
	display: flex;
	align-items: center;
	font-size: 14px;
}
.till-cash__figure small {
	font-size: 13px;
	color: var(--pos-ink-muted);
}
.till-cash--foreign .till-cash__figure {
	flex-wrap: wrap;
	gap: 4px 10px;
}
.till-cash__clear {
	margin-inline-start: auto;
	border: 0;
	background: transparent;
	padding: 0 2px;
	color: var(--pos-ink-muted);
	font: inherit;
	font-size: 13px;
	font-weight: 500;
	text-decoration: underline;
	cursor: pointer;
}
.till-cash__made {
	margin-inline-start: var(--cash-label-w);
	font-size: 13px;
	color: var(--pos-ink-muted);
	font-variant-numeric: tabular-nums;
}
.till-cash__quick {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
}
.till-cash__quick button {
	height: var(--cash-row-h);
	padding: 0 14px;
	border: 1px solid var(--pos-line);
	border-radius: 10px;
	background: transparent;
	color: var(--pos-ink);
	font-size: var(--cash-row-font);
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
	padding: 8px 14px;
	border-radius: 12px;
	background: var(--cash-well-bg);
	color: var(--pos-ink);
}
/* The figure and the tip share one line (they wrap under it when the window is narrow): the window keeps its height. */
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
	font-size: 14px;
	font-weight: 600;
}
.till-cash__figure span {
	font-family: "Forum", Georgia, serif;
	font-size: 30px;
	line-height: 1;
	font-variant-numeric: tabular-nums;
}
.till-cash--compact .till-cash__figure span,
.till-cash--compact .till-cash__back {
	font-size: 26px;
}
/* //// Neoffice — what goes back as a field (a till that takes tips): the figure's look, a line under it that says it can be typed. */
.till-cash__back {
	width: 7ch;
	padding: 0;
	border: 0;
	border-bottom: 1px dashed var(--cash-piece-line);
	background: transparent;
	color: var(--pos-ink);
	font-family: "Forum", Georgia, serif;
	font-size: 30px;
	line-height: 1;
	font-variant-numeric: tabular-nums;
}
.till-cash__back:focus {
	outline: none;
	border-bottom: 1px solid var(--cash-signal);
	box-shadow: 0 2px 0 var(--cash-ring);
}
.till-cash__tip {
	display: flex;
	flex-wrap: wrap;
	align-items: baseline;
	gap: 4px 16px;
	font-size: 14px;
}
.till-cash__tip b {
	margin-inline-end: 6px;
	font-weight: 600;
}
.till-cash__tip button {
	padding: 0;
	border: 0;
	background: transparent;
	color: var(--pos-ink-muted);
	font: inherit;
	font-weight: 500;
	text-decoration: underline;
	cursor: pointer;
}
.till-cash__below {
	margin: 6px 0 0;
	font-size: 14px;
	color: var(--pos-ink-muted);
}
/* 42 columns for every pointer (asked on 2026-12-21): six notes of seven columns fill the first row, so the seven coins of six start the
   next one. The sizes (a note's height, a coin's diameter) are the variables of the block. No gap between the columns: 41 gaps of 8 px are 328 px,
   more than the width of a phone, and the last note left the window (23.12.2026). The space is the pieces' own, taken back at the two ends. */
.till-cash__pieces {
	display: grid;
	grid-template-columns: repeat(42, 1fr);
	column-gap: 0;
	row-gap: var(--cash-piece-gap);
	margin-inline: calc(var(--cash-piece-gap) / -2);
}
/* the keypad: four columns on three rows, as wide as the tray, its keys as tall as a note */
.till-cash__pad {
	display: grid;
	grid-template-columns: repeat(4, 1fr);
	gap: 6px;
}
.till-cash__gap {
	display: none;
}
.till-cash__eyebrow {
	position: absolute;
	width: 1px;
	height: 1px;
	overflow: hidden;
	clip: rect(0 0 0 0);
	white-space: nowrap;
}
.till-cash__piece {
	position: relative;
	display: grid;
	place-items: center;
	min-width: 0;
	margin-inline: calc(var(--cash-piece-gap) / 2);
	padding: 0;
	border: 1px solid var(--cash-piece-line);
	color: var(--pos-ink);
	font-family: "Forum", Georgia, serif;
	white-space: nowrap;
}
button.till-cash__piece {
	cursor: pointer;
}
button.till-cash__piece:focus-visible {
	outline: none;
	box-shadow: 0 0 0 3px var(--cash-ring);
}
.till-cash__piece--note {
	grid-column: span 7;
	height: var(--cash-note-h);
	border-radius: 6px;
	background: var(--cash-note-bg);
	font-size: 18px;
}
.till-cash__piece--coin {
	grid-column: span 6;
	justify-self: center;
	width: min(var(--cash-coin), calc(100% - var(--cash-piece-gap)));
	aspect-ratio: 1;
	border-radius: 50%;
	background: var(--cash-coin-bg);
	font-size: 14px;
}
/* six coins (euros) or fewer: each stands under a note, in its seven columns */
.till-cash__piece--under {
	grid-column: span 7;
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
/* the keypad takes the tray's place (above); the switch sits at the right under it */
.till-cash__key {
	display: grid;
	place-items: center;
	height: var(--cash-note-h);	padding: 0;
	border: 1px solid var(--cash-piece-line);
	border-radius: 10px;
	background: var(--cash-note-bg);
	color: var(--pos-ink);
	font-family: "Forum", Georgia, serif;
	font-size: 18px;
	cursor: pointer;
}
.till-cash__key:active {
	background: var(--cash-ink);
	color: var(--cash-ink-on);
}
.till-cash__key:focus-visible {
	outline: none;
	box-shadow: 0 0 0 3px var(--cash-ring);
}
.till-cash__back-icon {
	width: 20px;
	height: 20px;
}
.till-cash__entry {
	display: flex;
	justify-content: flex-end;
}
.till-cash__switch {
	height: var(--cash-switch-h);
	padding: 0 14px;
	border: 1px solid var(--pos-line);
	border-radius: 10px;
	background: transparent;
	color: var(--pos-ink);
	font: inherit;
	font-size: 13px;
	font-weight: 600;
	cursor: pointer;
}
.till-cash__switch:focus-visible {
	outline: none;
	box-shadow: 0 0 0 3px var(--cash-ring);
}

/* //// Neoffice — added file. A finger needs more than a mouse (asked on 2026-12-21 after a try on a restaurant tablet: « avec les doigts,
   c'est petit »): rows of 52 px, notes of 56 px and coins of 64 px, the notes on one row and the coins on the next one, the window had 250 px to spare.
   The numbers are the design system's (cash-tender.contract.json « sizes.touch »). A mouse keeps the one-row tray above. */
@media (pointer: coarse), (any-pointer: coarse) {
	.till-cash,
	.till-cash--compact {
		--cash-row-h: 52px;
		--cash-row-font: 16px;
		--cash-figure-font: 28px;
		--cash-note-h: 56px;
		--cash-coin: 64px;
		--cash-piece-gap: 8px;
		--cash-switch-h: 44px;
		gap: 12px;
	}
	/* the grid is the block's own (above); a finger only makes the pieces taller and the gaps wider */
	.till-cash__pad {
		gap: 8px;
	}
	.till-cash__piece--note,
	.till-cash__key {
		font-size: 20px;
	}
	.till-cash__piece--coin {
		font-size: 16px;
	}
	.till-cash__quick button {
		padding: 0 18px;
	}
	.till-cash__clear,
	.till-cash__tip button {
		min-height: 44px;
		padding: 0 12px;
	}
}
</style>
