<!--
  //// Neoffice — added file (no upstream equivalent). One amount to count at the closing (22.12.2026), the same row for the closing of one session
  //// and of every session. Asked for by the people who close: a grey 0.00 in every field did not say where to write, and the opening float was
  //// forgotten in the count. The field says « To enter » in orange until it is filled, then the row is green (right) or red (short or over, in
  //// words). The cash says on one line that the float is inside the expected amount, and recognises a count that misses exactly that float.
  //// The row is low on purpose (several people with a float each must fit a screen): the sum is a line of text, not three boxes.
  //// A till that counts blind (`blind`) is told how to count and nothing of the figures it hides.
  //// A drawer holds nothing or more: the minus is refused for the cash (a card terminal can end a day below zero, after refunds).
  //// A drawer kept in another currency (`payment.currency`, pos_next/currency_drawers.py) is counted and told in it; what a gap is worth in the
  //// company's money is said under the verdict, and the rate of its session where the list is of several sessions (`rate`).
  //// Counted in notes and coins (`kinds`, 23.12.2026), the row opens on a tray under it (CashPieces) and its field only says what they make.
-->
<template>
	<div
		data-mode-row
		:data-state="state"
		class="rounded-lg border px-2.5 py-1.5 transition-colors"
		:class="ROW[state] || ROW.todo"
	>
		<div class="flex items-center gap-2">
			<span
				data-mode-icon
				class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md text-base leading-none"
				:class="icon.color"
				>{{ icon.icon }}</span
			>
			<div class="min-w-0 flex-1 text-start">
				<!-- The verdict stands on the line of the name, so that the row keeps its height once the amount is typed; on a phone it goes under a long name, which was cut to « Carte… » -->
				<div class="flex items-baseline justify-between gap-x-2 max-md:flex-wrap">
					<p
						class="min-w-0 text-sm font-semibold leading-tight text-gray-900"
						:class="{ truncate: !(hasFloat && tipsText) }"
					>
						{{ payment.mode_of_payment }}
						<!-- Beside the name where the line under it has no room left: the row does not get taller -->
						<span
							v-if="hasFloat && tipsText"
							data-tips
							class="whitespace-nowrap text-xs font-normal text-gray-600"
							>{{ tipsText }}</span
						>
					</p>
					<p
						v-if="verdict && !hasFloat"
						data-mode-status
						class="flex-shrink-0 whitespace-nowrap text-xs font-semibold leading-tight"
						:class="verdictClass"
					>
						{{ verdict }}
					</p>
				</div>
				<p class="text-xs leading-tight text-gray-600">
					<template v-if="!blind && !hasFloat">
						{{ __("Expected") }}
						<span class="font-semibold tabular-nums text-gray-900">{{
							money(expected)
						}}</span>
						<template v-if="tipsText">
							· <span data-tips>{{ tipsText }}</span></template
						>
						<template v-else-if="howTo"> · </template>
					</template>
					<template v-if="blind || hasFloat || !tipsText">{{ howTo }}</template>
				</p>
			</div>
			<!-- no spin arrows (they hide the figure and move it on a wheel turn); 16 px, or an iPhone zooms the page on entering the field -->
			<!-- In notes and coins, what they make: the fields to fill are those of the tray, under the row -->
			<p
				v-if="kinds"
				data-pieces-total
				class="w-28 flex-shrink-0 px-2.5 text-end text-base font-semibold tabular-nums"
				:class="counted ? TOTAL[state] || 'text-gray-900' : 'text-amber-700'"
			>
				{{ counted ? Number(value).toFixed(2) : __("To enter") }}
			</p>
			<input
				v-else
				data-count-field
				type="number"
				step="0.01"
				:min="cash ? 0 : undefined"
				inputmode="decimal"
				enterkeyhint="next"
				:placeholder="__('To enter')"
				:value="value ?? ''"
				:disabled="disabled"
				:aria-label="label || __('Enter actual amount for {0}', [payment.mode_of_payment])"
				class="h-9 w-28 max-xl:h-11 flex-shrink-0 rounded-md border px-2.5 text-end text-base font-semibold tabular-nums placeholder:font-semibold placeholder:text-amber-700 placeholder:opacity-100 [appearance:textfield] focus:outline-none focus:ring-2 focus:ring-amber-300 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
				:class="FIELD[state] || FIELD.todo"
				@focus="selectAmount"
				@input="(event) => $emit('count', amountIn(event.target))"
				@keydown="refuseAMinus"
				@keydown.enter.prevent="goToNext"
			/>
			<!-- The currency of the drawer; the other rows of a till with two keep its place, so that the fields stay in line -->
			<span
				v-if="symbolPlace"
				class="w-4 flex-shrink-0 text-sm text-gray-500"
				data-test="count-symbol"
				>{{ payment.symbol }}</span
			>
		</div>
		<!-- What the expected cash is made of: the float wears the colour of its column in the table above -->
		<div
			v-if="hasFloat && !blind"
			class="mt-1 flex items-baseline justify-between gap-2 text-xs leading-tight"
		>
			<p data-float-sum class="text-start tabular-nums text-gray-600">
				<span class="rounded bg-orange-100 px-1 font-semibold text-orange-900">{{
					__("Opening float {0}", [money(opening)])
				}}</span>
				{{
					received < 0
						? "− " + __("cash taken out {0}", [money(-received)])
						: "+ " + __("cash received {0}", [money(received)])
				}}
				<!-- The result is one piece: a wide amount goes to the next line whole, never cut from its « = » (22.12.2026) -->
				<span data-float-result class="whitespace-nowrap"
					>=
					<span class="font-semibold text-gray-900">{{
						__("cash expected {0}", [money(expected)])
					}}</span></span
				>
			</p>
			<p
				v-if="verdict"
				data-mode-status
				class="flex-shrink-0 whitespace-nowrap font-semibold"
				:class="verdictClass"
			>
				{{ verdict }}
			</p>
		</div>
		<p
			v-if="worth"
			class="mt-0.5 text-end text-xs leading-tight text-gray-600"
			data-test="closing-worth"
		>
			{{ worth }}
		</p>
		<p
			v-if="rate && !blind"
			class="mt-0.5 text-start text-xs leading-tight text-gray-500"
			data-session-rate
		>
			{{ rate }}
		</p>
		<p
			v-if="!blind && payment.expense_amount > 0"
			class="mt-0.5 text-start text-xs text-amber-700"
		>
			{{ __("Expenses: -{0}", [formatCurrency(payment.expense_amount)]) }}
		</p>
		<CashPieces
			v-if="kinds"
			:kinds="kinds"
			:pieces="pieces"
			:disabled="disabled"
			@change="(count) => $emit('pieces', count)"
		/>
		<p
			v-if="forgotTheFloat"
			data-float-forgotten
			class="mt-1 text-start text-xs font-semibold leading-snug text-red-800"
		>
			{{
				__(
					"That is exactly the opening float: count the {0} the drawer was opened with too.",
					[money(opening)]
				)
			}}
		</p>
	</div>
</template>

<script setup>
import { computed } from "vue";
import { useFormatters } from "../composables/useFormatters";
import { drawerAmount, hasAmount, holdsCash, sayMoney, worthOfGap } from "../utils/cashDrawers";
import { focusNextToEnter } from "../utils/countFields";
import { getPaymentIcon } from "../utils/paymentIcon";
import { selectAmount } from "../utils/selectAmount";
import CashPieces from "./CashPieces.vue";

const props = defineProps({
	// { mode_of_payment, opening_amount, expected_amount, expense_amount? }, and for a drawer in another currency what utils/cashDrawers reads
	payment: { type: Object, required: true },
	// The mode the drawer holds: told by the server (its type), never guessed from its name
	isCash: { type: Boolean, default: false },
	// What was typed, as a text: an empty field is not a counted zero
	value: { type: [String, Number], default: "" },
	difference: { type: Number, default: 0 },
	// next | todo (still to enter) | balanced | over | short | typed (a blind till: entered, nothing more is said)
	state: { type: String, default: "todo" },
	blind: { type: Boolean, default: false },
	disabled: { type: Boolean, default: false },
	// The tips the expected amount holds: they are in the drawer with the cash, in the bank with a card (22.12.2026)
	tips: { type: Number, default: 0 },
	label: { type: String, default: "" },
	// A till with two currencies: each row keeps the place of the sign of the currency after its field
	symbolPlace: { type: Boolean, default: false },
	// The company's currency, for what a gap in another one is worth
	home: { type: String, default: "" },
	// « 1 € = 0.93 CHF »: the rate this session took the currency at, to read only
	rate: { type: String, default: "" },
	// The notes and coins this drawer is counted in, { notes, coins } (utils/cashPieces.js); none: it is counted as a total
	kinds: { type: Object, default: null },
	pieces: { type: Object, default: () => ({}) },
});
defineEmits(["count", "pieces"]);

const { formatCurrency } = useFormatters();

const ROW = {
	next: "border-amber-500 bg-amber-50 ring-2 ring-amber-200",
	todo: "border-dashed border-amber-400 bg-white",
	balanced: "border-green-300 bg-green-50",
	over: "border-red-300 bg-red-50",
	short: "border-red-300 bg-red-50",
	typed: "border-gray-300 bg-gray-50",
};
const FIELD = {
	next: "border-amber-500 bg-white text-gray-900",
	todo: "border-amber-400 bg-amber-50 text-gray-900",
	balanced: "border-green-400 bg-white text-green-800",
	over: "border-red-400 bg-white text-red-700",
	short: "border-red-400 bg-white text-red-700",
	typed: "border-gray-300 bg-white text-gray-900",
};

// The same colours for a total nobody types: it is a text, not a field
const TOTAL = { balanced: "text-green-800", over: "text-red-700", short: "text-red-700" };

const counted = computed(() => hasAmount(props.value));
const opening = computed(() => Number(drawerAmount(props.payment, "opening")) || 0);
const cash = computed(() => holdsCash(props.payment, props.isCash));
const expected = computed(() => Number(drawerAmount(props.payment, "expected")) || 0);
const money = (value) => sayMoney(value, props.payment.symbol, formatCurrency);
const icon = computed(() => getPaymentIcon(props.payment.mode_of_payment, cash.value));
const hasFloat = computed(() => cash.value && opening.value > 0);
// What the day added to the float: sales in cash, money put in and taken out
const received = computed(() => Math.round((expected.value - opening.value) * 100) / 100);
const howTo = computed(() => {
	if (!cash.value) return icon.value.terminal ? __("The total of the terminal") : "";
	// A blind till hears of the float too, without its figure
	return hasFloat.value
		? __("Count the whole drawer, opening float included")
		: __("All the cash in the drawer");
});
const tipsText = computed(() =>
	!props.blind && props.tips > 0
		? // The tips are in the company's money: said beside a drawer held in another one
		  `${__("of which tips")} ${sayMoney(
				props.tips,
				props.payment.currency ? props.home : "",
				formatCurrency
		  )}`
		: ""
);
const verdict = computed(() => {
	if (props.blind) return "";
	if (props.state === "balanced") return __("✓ Right");
	const amount = money(Math.abs(props.difference));
	if (props.state === "short") return __("Short by {0}", [amount]);
	return props.state === "over" ? __("Over by {0}", [amount]) : "";
});
const worth = computed(() => {
	if (!props.payment.currency || !["short", "over"].includes(props.state) || !verdict.value)
		return "";
	const gap = Math.abs(worthOfGap(props.payment, props.difference));
	return __("that is {0}", [sayMoney(gap, props.home, formatCurrency)]);
});
const verdictClass = computed(() =>
	props.state === "balanced" ? "text-green-700" : "text-red-700"
);
// The takings of the day were counted alone: exactly the float is missing
const forgotTheFloat = computed(
	() =>
		!props.blind &&
		hasFloat.value &&
		props.state === "short" &&
		Math.abs(props.difference + opening.value) < 0.005
);

function refuseAMinus(event) {
	if (cash.value && event.key === "-") event.preventDefault();
}
// The same for an amount that was pasted: the field asks again
function amountIn(field) {
	if (cash.value && Number(field.value) < 0) field.value = "";
	return field.value;
}

function goToNext(event) {
	focusNextToEnter(event.target.closest("[data-count-list]"), event.target);
}
</script>
