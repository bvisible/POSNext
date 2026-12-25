<template>
	<!-- //// Neoffice — added file (no upstream equivalent). Another dish, or another amount, for a guest of a menu (gastro menus, layer 3b, 14.12.2026): -->
	<!-- //// which dish is changed (when several are taken), the dishes of the card offered in its place, then the amount (proposed, changed or offered) -->
	<!-- //// and the note for the kitchen. It is a step of the menu window, never a window over it. The rules are in utils/menuChange.js. -->
	<div data-test="menu-change">
		<button
			type="button"
			data-test="change-back"
			class="mb-2 text-sm font-medium text-gray-500 hover:text-gray-800"
			@click="back"
		>
			← {{ step === "price" && !priceOnly ? __("Another dish") : __("Back to the menu") }}
		</button>

		<template v-if="step === 'which'">
			<h3 class="text-lg font-bold text-gray-900">{{ __("Which dish is changed?") }}</h3>
			<p v-if="who" class="mb-3 text-sm text-gray-500">{{ who }}</p>
			<div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
				<button
					v-for="dish in candidates"
					:key="dish.item"
					type="button"
					data-test="change-which"
					class="px-3 py-3 text-sm font-medium rounded-lg border-2 border-gray-200 bg-white text-left text-gray-700 hover:border-gray-300"
					@click="replaced = dish"
				>
					{{ dish.item_name }}
				</button>
			</div>
		</template>

		<template v-else-if="step === 'choose'">
			<h3 class="text-lg font-bold text-gray-900">{{ __("Change the dish") }}</h3>
			<p class="mb-3 text-sm text-gray-500">
				{{ __("Instead of {0}", [replaced.item_name])
				}}<span v-if="who"> · {{ who }}</span>
			</p>
			<input
				v-model="query"
				type="search"
				data-test="change-search"
				class="w-full rounded-lg border-gray-300 text-sm"
				:placeholder="__('Find a dish')"
				:aria-label="__('Find a dish')"
			/>
			<p v-if="!groups.length" class="mt-4 text-sm text-gray-500">
				{{ __("No dish to offer.") }}
			</p>
			<div v-for="group in groups" :key="group.category" class="mt-4">
				<h4 v-if="group.category" class="mb-2 text-xs font-bold uppercase text-gray-900">
					{{ group.category }}
				</h4>
				<div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
					<button
						v-for="dish in group.dishes"
						:key="dish.item"
						type="button"
						data-test="change-dish"
						:disabled="unavailable(dish.item)"
						class="px-3 py-3 text-sm font-medium rounded-lg border-2 border-gray-200 bg-white text-left text-gray-700 hover:border-gray-300 disabled:opacity-50 disabled:cursor-not-allowed"
						@click="choose(dish)"
					>
						{{ dish.item_name }}
						<span class="block text-xs font-bold text-amber-700 dark:text-amber-300">{{
							proposalFor(dish) > 0
								? `+ ${formatPrice(proposalFor(dish))}`
								: unpriced(dish)
								? __("price to set")
								: __("no supplement")
						}}</span>
						<span v-if="dish.price > 0" class="block text-xs text-gray-500">{{
							__("{0} on the card", [formatPrice(dish.price)])
						}}</span>
						<span
							v-if="unavailable(dish.item)"
							class="block text-xs font-bold text-red-600"
							>{{ __("Sold out") }}</span
						>
					</button>
				</div>
			</div>
		</template>

		<template v-else>
			<h3 class="text-lg font-bold text-gray-900">
				{{
					to
						? __("{0} instead of {1}", [to.item_name, replaced.item_name])
						: replaced.item_name
				}}
			</h3>
			<p v-if="cardLine" data-test="change-card-line" class="text-sm text-gray-500">
				{{ cardLine }}
			</p>

			<label class="mt-4 block text-sm font-bold text-gray-900" for="menu-change-amount">{{
				__("Supplement")
			}}</label>
			<div class="mt-1 flex flex-wrap gap-2">
				<input
					id="menu-change-amount"
					v-model="amount"
					type="text"
					inputmode="decimal"
					data-test="change-amount"
					class="min-w-0 flex-1 rounded-lg border-gray-300 text-right text-base tabular-nums"
					@focus="$event.target.select()"
					@keydown.enter.prevent="apply"
				/>
				<Button variant="subtle" data-test="change-offer" @click="amount = fixed(0)">{{
					__("Offer it")
				}}</Button>
				<Button
					v-if="differs"
					variant="subtle"
					data-test="change-reset"
					@click="amount = fixed(proposal)"
					>{{ __("Set {0} again", [formatPrice(proposal)]) }}</Button
				>
			</div>
			<p
				v-if="problem"
				role="alert"
				data-test="change-problem"
				class="mt-1 text-sm font-medium text-red-600"
			>
				{{ problem }}
			</p>

			<template v-if="to">
				<label class="mt-4 block text-sm font-bold text-gray-900" for="menu-change-note">{{
					__("Note for the kitchen")
				}}</label>
				<input
					id="menu-change-note"
					v-model="note"
					type="text"
					maxlength="140"
					data-test="change-note"
					class="mt-1 w-full rounded-lg border-gray-300 text-sm"
					@keydown.enter.prevent="apply"
				/>
			</template>

			<div class="mt-5 flex justify-end gap-2">
				<Button variant="subtle" data-test="change-cancel" @click="emit('cancel')">{{
					__("Cancel")
				}}</Button>
				<Button
					variant="solid"
					data-test="change-apply"
					:disabled="!!problem"
					@click="apply"
					>{{ to ? __("Replace") : __("Apply") }}</Button
				>
			</div>
		</template>
	</div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { Button } from "frappe-ui";
import { cardPriceOf, dishesInPlaceOf, noPriceToCompare, supplementOfChange } from "@/utils/menuChange";
import { chargedSupplement } from "@/utils/menuCompose";
import { amountOf } from "@/utils/menuEditor";

// No supplement costs more than the price a menu can have (menu_edit.MOST_PRICE)
const MOST = 100000;

const props = defineProps({
	menu: { type: Object, required: true },
	course: { type: Object, required: true },
	// The dishes of the course the guest takes: the one changed is chosen among them when there are several
	candidates: { type: Array, required: true },
	// What was already changed on the dish, to open on its amount and note
	current: { type: Object, default: null },
	// Only the amount of a dish of the menu is changed, not the dish
	priceOnly: { type: Boolean, default: false },
	cardDishes: { type: Array, default: () => [] },
	// Whose dish it is, said under the title
	who: { type: String, default: "" },
	formatPrice: { type: Function, required: true },
	unavailable: { type: Function, default: () => false },
});
const emit = defineEmits(["apply", "cancel"]);

const replaced = ref(props.candidates.length === 1 ? props.candidates[0] : null);
const to = ref(props.current?.to || null);
const query = ref("");
const amount = ref("");
const note = ref(props.current?.note || "");

const step = computed(() => {
	if (!replaced.value) return "which";
	return !props.priceOnly && !to.value ? "choose" : "price";
});

const fixed = (value) => (Number(value) || 0).toFixed(2);
const replacedPrice = computed(() => cardPriceOf(props.cardDishes, replaced.value));
const listed = computed(() =>
	replaced.value ? chargedSupplement(props.course, replaced.value) : 0
);

function proposalFor(dish) {
	return supplementOfChange(props.menu, {
		replacedPrice: replacedPrice.value,
		replacedSupplement: listed.value,
		newPrice: Number(dish.price || 0),
	});
}

// The till cannot make the difference it was asked to make: it says so, the waiter sets the amount (tester, 14.12.2026)
const unpriced = (dish) =>
	noPriceToCompare(props.menu, {
		replacedPrice: replacedPrice.value,
		newPrice: Number(dish.price || 0),
	});

// What the till proposes: the menu's own amount for a dish of the menu, the difference (or nothing) for another dish
const proposal = computed(() => (to.value ? proposalFor(to.value) : listed.value));
const differs = computed(() => {
	const typed = amountOf(amount.value);
	return Number.isFinite(typed) && Math.round(typed * 100) !== Math.round(proposal.value * 100);
});

const cardLine = computed(() => {
	if (!to.value)
		return listed.value > 0
			? __("Supplement of the menu: {0}", [props.formatPrice(listed.value)])
			: "";
	if (unpriced(to.value)) return __("No card price to compare: set the supplement yourself.");
	if (!(replacedPrice.value > 0) || !(to.value.price > 0)) return "";
	return __("On the card: {0} instead of {1}", [
		props.formatPrice(to.value.price),
		props.formatPrice(replacedPrice.value),
	]);
});

const problem = computed(() => {
	const typed = amountOf(amount.value);
	// An emptied field is not an amount of zero: « Offer it » is how a dish is offered (tester, 14.12.2026)
	const emptied = !String(amount.value).trim();
	if (emptied || !Number.isFinite(typed) || typed < 0) return __("Write an amount of zero or more.");
	if (typed > MOST) return __("A supplement is {0} at most.", [props.formatPrice(MOST)]);
	return "";
});

// The amount the step opens with: what was agreed for this dish, else what the till proposes
watch(
	step,
	(now) => {
		if (now !== "price") return;
		const agreed =
			props.current && (props.current.to?.item || null) === (to.value?.item || null);
		amount.value = fixed(agreed ? props.current.supplement : proposal.value);
	},
	{ immediate: true }
);

function choose(dish) {
	to.value = {
		item: dish.item,
		item_name: dish.item_name,
		stock_uom: dish.stock_uom,
		item_uoms: dish.item_uoms,
		price: dish.price,
	};
}

const groups = computed(() =>
	replaced.value
		? dishesInPlaceOf(props.cardDishes, {
				course: props.course,
				replaced: replaced.value,
				query: query.value,
		  })
		: []
);

function back() {
	if (step.value === "price" && !props.priceOnly) {
		to.value = null;
		note.value = "";
		return;
	}
	if (step.value === "choose" && props.candidates.length > 1) {
		replaced.value = null;
		return;
	}
	emit("cancel");
}

//// Neoffice — Escape goes back one step, as the arrow above does: the change is a step of the menu window, and the window closed with the
//// whole menu being composed (25.12.2026). Heard before the window hears it, wherever the focus is: the button pressed to come here is gone.
function onEscape(event) {
	if (event.key !== "Escape" || event.isComposing) return;
	event.preventDefault();
	event.stopPropagation();
	back();
}
onMounted(() => window.addEventListener("keydown", onEscape, true));
onBeforeUnmount(() => window.removeEventListener("keydown", onEscape, true));

function apply() {
	if (step.value !== "price" || problem.value) return;
	const supplement = Math.round(amountOf(amount.value) * 100) / 100;
	if (!to.value) {
		// The menu's own amount again is no change at all
		emit("apply", replaced.value.item, supplement === listed.value ? null : { supplement });
		return;
	}
	const written = note.value.trim();
	emit("apply", replaced.value.item, {
		to: to.value,
		supplement,
		...(written ? { note: written } : {}),
	});
}
</script>
