<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The « To collect » line of the payment window, ONE line made of words
	     (All, 1/2, 1/3, 1/4, Part, Split) and the amount collected now at its right (asked on 2026-12-20: « c'est plein de chiffres »;
	     reshaped on 2026-12-21, board explorations/cash-window-one-line, idea B). « Part » turns the figure into a field; « Split » (a
	     restaurant) opens ÷2 ÷3 ÷4 N on this same line and, once one is touched, the line becomes « 1/3 − 22.50 + per person ». The
	     currency is written once, here. The dialog owns the amount (v-model, text, "" = the whole of what is left) and the split; this
	     component owns which choice is on. Amounts are in centimes, except the split's, which is in the currency's units. -->
	<div class="till-collect" :class="{ 'till-collect--compact': compact }" data-test="cash-part">
		<div class="till-collect__line">
			<span class="till-collect__label">{{ __("To collect", null, "Cash") }}</span>
			<template v-if="!splitting">
				<button type="button" data-test="cash-part-all" :class="chip(!isPart && !other && !splitOpen)" @click="pickAll">
					{{ __("All", null, "Cash") }}
				</button>
				<template v-if="!restaurant">
					<button
						v-for="n in [2, 3, 4]"
						:key="n"
						type="button"
						data-test="cash-part-share"
						:class="chip(share === n && !other)"
						@click="pickShare(n)"
					>
						1/{{ n }}
					</button>
				</template>
				<button type="button" data-test="cash-part-other" :class="chip(other)" @click="pickOther">
					{{ __("Part", null, "Cash") }}
				</button>
				<button
					v-if="restaurant"
					type="button"
					data-test="split-toggle"
					:aria-expanded="splitOpen"
					:title="__('Split the bill between multiple people')"
					:class="chip(splitOpen)"
					@click="toggleSplit"
				>
					{{ __("Split", null, "Split the bill") }}
				</button>
				<template v-if="splitOpen">
					<button
						v-for="n in [2, 3, 4]"
						:key="n"
						type="button"
						data-test="split-choice"
						:class="chip(false)"
						@click="emit('split', n)"
					>
						<span class="till-collect__div">÷</span>{{ n }}
					</button>
					<input
						type="number"
						min="2"
						max="20"
						:placeholder="__('N')"
						data-test="split-count"
						class="till-collect__count"
						@change="startCount"
					/>
				</template>
				<span v-else class="till-collect__amount">
					<input
						v-if="other"
						ref="field"
						:value="modelValue"
						:inputmode="cashPad.entry === 'pad' ? 'none' : 'decimal'"
						autocomplete="off"
						data-test="cash-part-input"
						class="till-collect__field"
						@input="$emit('update:modelValue', $event.target.value)"
						@focus="takeKeypad"
						@blur="releaseKeypad"
					/>
					<!-- //// Neoffice — paid with the notes of another currency: what is asked is said in it, its worth and the rate on the line under it (asked on 2026-12-21) -->
					<b v-else data-test="cash-part-figure">{{ foreign?.rate ? asked : figure }}</b>
					<small>{{ foreign?.rate && !other ? foreign.symbol : currency }}</small>
				</span>
			</template>
			<!-- The split runs: « 1/3 − 22.50 + per person », the amount can be changed by 1 or typed (rounded to 5 centimes by the dialog) -->
			<div v-else class="till-collect__run" data-test="split-running">
				<b class="till-collect__ratio">{{ splitIndex + 1 }}/{{ splitCount }}</b>
				<button type="button" class="till-collect__step" data-test="split-minus" :aria-label="__('Less', null, 'Split the bill')" @click="emit('adjust-split', -1)">−</button>
				<input
					v-if="editing"
					ref="editField"
					type="number"
					step="0.05"
					min="0.05"
					:value="splitAmount"
					data-test="split-amount-input"
					class="till-collect__edit"
					@blur="commit"
					@keyup.enter="commit"
				/>
				<button v-else type="button" class="till-collect__share" data-test="split-amount" @click="startEdit">
					{{ splitAmount.toFixed(2) }}
				</button>
				<button type="button" class="till-collect__step" data-test="split-plus" :aria-label="__('More', null, 'Split the bill')" @click="emit('adjust-split', 1)">+</button>
				<span class="till-collect__per">{{ __("per person", null, "Split the bill") }}</span>
				<small class="till-collect__unit">{{ currency }}</small>
				<button
					type="button"
					class="till-collect__stop"
					data-test="split-stop"
					:aria-label="__('Stop splitting', null, 'Split the bill')"
					@click="emit('stop-split')"
				>
					✕
				</button>
			</div>
		</div>
		<!-- //// Neoffice — see above -->
		<p v-if="foreign?.rate && !(splitOpen && !splitting)" class="till-collect__worth" data-test="cash-part-worth">{{ worthSaid }}</p>
		<div v-if="splitting" class="till-collect__bar" aria-hidden="true">
			<i :style="{ width: (splitIndex / splitCount) * 100 + '%' }"></i>
		</div>
	</div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { cashPad } from "@/utils/cashPad";
import { sayExchange } from "@/utils/cashDrawers";
import { applyPadKey } from "@/utils/cashTender";
import { dueInCurrency } from "@/utils/currencyTender";

const props = defineProps({
	// What the cashier typed or picked, "" = the whole of what is left
	modelValue: { type: String, default: "" },
	// Centimes still owed, and centimes collected now
	remaining: { type: Number, default: 0 },
	due: { type: Number, default: 0 },
	// A restaurant till splits the bill its own way: no divisions here, but « Split »
	restaurant: { type: Boolean, default: false },
	// The currency symbol, written once, after the amount
	currency: { type: String, default: "" },
	// A short viewport: the same line, a little lower
	compact: { type: Boolean, default: false },
	// A running split (the dialog owns it): who is paying, how many, and the amount of this share, in the currency's units
	splitting: { type: Boolean, default: false },
	// ÷2 ÷3 ÷4 N shown on the line (the dialog owns it: a split that starts or stops closes it)
	splitOpen: { type: Boolean, default: false },
	splitIndex: { type: Number, default: 0 },
	splitCount: { type: Number, default: 0 },
	splitAmount: { type: Number, default: 0 },
	//// Neoffice — the notes of another currency are taken (as CashTender.vue): `{ currency, symbol, rate, home }`, or null
	foreign: { type: Object, default: null },
});
const emit = defineEmits(["update:modelValue", "split", "split-open", "stop-split", "adjust-split", "set-split-amount"]);

const share = ref(null);
const other = ref(false);
const field = ref(null);
// With the cash block's keypad on, this field is typed on that keypad, and the tablet's own keyboard stays closed (asked on 2026-12-21)
function typeKey(key) {
	emit("update:modelValue", applyPadKey(props.modelValue, key));
}
function takeKeypad() {
	if (cashPad.entry === "pad") cashPad.partKey = typeKey;
}
function releaseKeypad() {
	if (cashPad.partKey === typeKey) cashPad.partKey = null;
}
onBeforeUnmount(releaseKeypad);
const editing = ref(false);
const editField = ref(null);
const isPart = computed(() => props.due < props.remaining);
const figure = computed(() => (props.due / 100).toFixed(2));
// What is asked in the other currency; then what stands under it: the company's money and the rate, or the other currency when the line itself
// is about the company's money (a part being typed, a share)
const asked = computed(() => (dueInCurrency(props.due, props.foreign?.rate) / 100).toFixed(2));
const worthSaid = computed(() => {
	const home = `${figure.value}\u00a0${props.foreign.home}`;
	const there = `${asked.value}\u00a0${props.foreign.symbol}`;
	return `${other.value || props.splitting ? there : home} · ${sayExchange(props.foreign)}`;
});

// A split starts or stops: the amount being typed is dropped
watch(
	() => props.splitting,
	() => {
		editing.value = false;
	}
);

function chip(on) {
	return ["till-collect__chip", on && "till-collect__chip--on"];
}
function pickAll() {
	share.value = null;
	other.value = false;
	emit("split-open", false);
	emit("update:modelValue", "");
}
// A share of what is left, rounded to 5 centimes
function pickShare(people) {
	share.value = people;
	other.value = false;
	emit("split-open", false);
	emit("update:modelValue", ((Math.round(props.remaining / people / 5) * 5) / 100).toFixed(2));
}
function pickOther() {
	share.value = null;
	other.value = true;
	emit("split-open", false);
	emit("update:modelValue", "");
	nextTick(() => field.value?.focus());
}
// « Split » opens ÷2 ÷3 ÷4 N where the figure stood; what is collected goes back to the whole until a share is chosen
function toggleSplit() {
	emit("split-open", !props.splitOpen);
	if (props.splitOpen) return;
	share.value = null;
	other.value = false;
	emit("update:modelValue", "");
}
function startCount(event) {
	const people = Number(event.target.value);
	event.target.value = "";
	if (people >= 2) emit("split", people);
}
function startEdit() {
	editing.value = true;
	nextTick(() => editField.value?.select());
}
// Enter and the field losing its focus both end the edit: the second one finds it over
function commit(event) {
	if (!editing.value) return;
	editing.value = false;
	emit("set-split-amount", event);
}

// The dialog starts over (a payment was added, another method was picked, a new sale)
defineExpose({ reset: pickAll });
</script>

<style scoped>
/* //// Neoffice — added file. The « To collect » line and the « Received » row below it are worth the same: one height, one
   font, one label width, one figure size (asked on 2026-12-21: « encaisser est plus petit que reçu, pourtant il a autant de valeur »).
   The numbers are the cash block's (CashTender.vue). */
.till-collect {
	--collect-ink: #141414;
	--collect-ink-on: #fffdf8;
	--collect-signal: #f55d1a;
	--collect-ring: rgba(245, 93, 26, 0.22);
	--collect-row-h: 44px;
	--collect-font: 15px;
	--collect-figure-font: 26px;
	--collect-label-w: 88px;
	color: var(--pos-ink);
}
.till-collect--compact {
	--collect-row-h: 36px;
	--collect-font: 14px;
	--collect-figure-font: 22px;
}
:global([data-theme="dark"] .till-collect),
:global(.dark .till-collect) {
	--collect-ink: #f2efe8;
	--collect-ink-on: #141414;
	--collect-ring: rgba(245, 93, 26, 0.4);
}
.till-collect__line {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px;
	min-height: var(--collect-row-h);
}
.till-collect__label {
	flex: none;
	width: var(--collect-label-w);
	font-size: 14px;
	font-weight: 500;
	color: var(--pos-ink-muted);
	white-space: nowrap;
}
.till-collect__chip {
	height: var(--collect-row-h);
	padding: 0 14px;
	border: 1px solid var(--pos-line);
	border-radius: 10px;
	background: transparent;
	color: var(--pos-ink);
	font-size: var(--collect-font);
	font-weight: 600;
	white-space: nowrap;
	cursor: pointer;
}
.till-collect__chip--on {
	border-color: var(--collect-ink);
	background: var(--collect-ink);
	color: var(--collect-ink-on);
}
.till-collect__div {
	margin-inline-end: 2px;
	font-size: 1.15em;
	font-weight: 500;
}
.till-collect__amount {
	display: inline-flex;
	align-items: baseline;
	gap: 5px;
	margin-inline-start: auto;
}
.till-collect__amount b {
	font-family: "Forum", Georgia, serif;
	font-size: var(--collect-figure-font);
	font-weight: 400;
	line-height: 1;
	font-variant-numeric: tabular-nums;
}
.till-collect__amount small,
.till-collect__unit {
	font-size: 11px;
	color: var(--pos-ink-muted);
}
.till-collect__worth {
	margin: 2px 0 0;
	font-size: 13px;
	color: var(--pos-ink-muted);
	font-variant-numeric: tabular-nums;
	text-align: end;
}
.till-collect__field {
	align-self: center;
	box-sizing: border-box;
	width: 112px;
	height: var(--collect-row-h);
	padding: 0 12px;
	border: 2px solid var(--collect-ink);
	border-radius: 10px;
	background: var(--pos-surface);
	color: var(--pos-ink);
	font-family: "Forum", Georgia, serif;
	font-size: var(--collect-figure-font);
	font-variant-numeric: tabular-nums;
	text-align: end;
}
.till-collect__field:focus,
.till-collect__count:focus,
.till-collect__edit:focus {
	outline: none;
	border-color: var(--collect-signal);
	box-shadow: 0 0 0 3px var(--collect-ring);
}
.till-collect__count {
	box-sizing: border-box;
	width: 52px;
	height: var(--collect-row-h);
	border: 1px solid var(--pos-line);
	border-radius: 10px;
	background: var(--pos-surface);
	font-size: var(--collect-font);
	text-align: center;
}
.till-collect__run {
	display: inline-flex;
	align-items: center;
	gap: 8px;
	height: var(--collect-row-h);
	padding: 0 10px 0 14px;
	border: 1px solid var(--pos-line);
	border-radius: 10px;
	background: var(--pos-surface);
}
.till-collect__ratio {
	font-family: "Forum", Georgia, serif;
	font-size: calc(var(--collect-figure-font) - 4px);
	font-weight: 400;
}
.till-collect__step {
	display: grid;
	place-items: center;
	width: 26px;
	height: 26px;
	border: 1px solid var(--pos-line);
	border-radius: 7px;
	background: transparent;
	color: var(--pos-ink);
	font-size: 15px;
	font-weight: 700;
	cursor: pointer;
}
.till-collect__share {
	min-width: 64px;
	padding: 2px 4px;
	border: 0;
	border-radius: 6px;
	background: transparent;
	color: var(--pos-ink);
	font-size: var(--collect-font);
	font-weight: 700;
	font-variant-numeric: tabular-nums;
	text-align: center;
	cursor: text;
}
.till-collect__edit {
	box-sizing: border-box;
	width: 80px;
	padding: 2px 4px;
	border: 1px solid var(--pos-line);
	border-radius: 6px;
	background: var(--pos-surface);
	font-size: var(--collect-font);
	font-weight: 700;
	text-align: center;
}
.till-collect__per {
	font-size: 12px;
	color: var(--pos-ink-muted);
}
.till-collect__stop {
	border: 0;
	background: transparent;
	padding: 0 2px;
	color: var(--pos-ink-muted);
	font-size: 15px;
	cursor: pointer;
}
.till-collect__stop:hover {
	color: #dc2626;
}
.till-collect__bar {
	position: relative;
	height: 3px;
	margin-top: 8px;
	border-radius: 2px;
	background: var(--pos-line);
}
.till-collect__bar i {
	position: absolute;
	inset: 0 auto 0 0;
	border-radius: 2px;
	background: var(--collect-ink);
	transition: width 0.3s;
}
/* //// Neoffice — added file. A finger needs more than a mouse: the same row as « Received » (cash-tender.contract.json « sizes.touch »). */
@media (pointer: coarse), (any-pointer: coarse) {
	.till-collect,
	.till-collect--compact {
		--collect-row-h: 52px;
		--collect-font: 16px;
		--collect-figure-font: 28px;
	}
}
</style>
