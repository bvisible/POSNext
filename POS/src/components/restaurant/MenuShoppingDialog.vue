<template>
	<!-- //// Neoffice — added file (no upstream equivalent). What a menu needs from the shops, worked out from the recipes of its dishes and put on the shopping list (22.12.2026, asked
	     on that day: the recipes « remontent dans la liste de courses et dans les achats »). A drawer at the right: the number of guests, the portions of each dish (a choice among
	     dishes shares the guests, and the manager may type better), then the lines the list would get with what they cost. The server works it out and writes it; nothing is written
	     until the ink button is pressed, and the lines are worked out again then. -->
	<div
		data-test="menu-shopping"
		role="dialog"
		aria-modal="true"
		:aria-label="__('Shopping list of the menu')"
		class="fixed inset-0 z-[330] flex justify-end bg-black/40"
		@click.self="emit('close')"
		@keydown.esc.stop="emit('close')"
	>
		<div
			class="flex h-full w-full max-w-[680px] flex-col bg-[#FFFDF8] dark:bg-[#14161b] text-[#141414] dark:text-ds-paper shadow-xl sm:m-3 sm:h-[calc(100%-1.5rem)] sm:rounded-[16px]"
		>
			<div class="flex shrink-0 items-start justify-between gap-3 px-5 pb-3 pt-4">
				<div class="min-w-0">
					<p
						class="m-0 text-[13px] font-bold uppercase leading-snug tracking-wide text-[#524B41] dark:text-ds-sand-300"
					>
						{{ __("Restaurant") }} · {{ menuName }} · {{ __("Purchases") }}
					</p>
					<h2 class="m-0 text-[20px] font-bold leading-tight">{{ __("Shopping list of the menu") }}</h2>
				</div>
				<button
					type="button"
					data-test="shopping-close"
					:aria-label="__('Close')"
					class="h-10 w-10 shrink-0 rounded-[10px] text-[18px] hover:bg-black/5 dark:hover:bg-[rgba(255,251,245,0.10)]"
					@click="emit('close')"
				>
					✕
				</button>
			</div>

			<div class="min-h-0 flex-1 overflow-y-auto px-5 pb-4">
				<label class="flex items-center gap-3 text-[15px] font-bold">
					{{ __("For how many guests?") }}
					<input
						v-model="covers"
						data-test="shopping-covers"
						type="number"
						min="1"
						class="h-9 w-24 rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent px-2 text-end text-[15px]"
						@input="plan"
					/>
				</label>
				<p class="m-0 mt-1 text-[13px] text-[#524B41] dark:text-ds-sand-300">
					{{
						__(
							"A guest takes one dish of each course: where there is a choice, the guests are shared among the dishes. Change a dish's portions if you know better."
						)
					}}
				</p>

				<p v-if="failed" data-test="shopping-failed" class="mt-3 text-[14px] text-red-700 dark:text-ds-danger">
					{{ failedText }}
				</p>
				<template v-else-if="worked">
					<h3 class="m-0 mb-2 mt-4 text-[17px] font-bold">{{ __("Portions of each dish") }}</h3>
					<div
						v-for="dish in worked.dishes"
						:key="dish.item + dish.course_name"
						data-test="shopping-dish"
						class="grid grid-cols-[minmax(0,1fr)_96px] items-center gap-3 border-t border-black/5 py-1.5 text-[14px] first:border-t-0"
					>
						<span class="min-w-0 truncate"
							>{{ dish.item_name }}
							<span class="text-[12px] text-[#524B41] dark:text-ds-sand-300">{{ dish.course_name }}</span
							><span
								v-if="!dish.has_recipe"
								data-test="shopping-no-recipe"
								class="ms-2 text-[12px] text-[#AA3700]"
								>{{ __("No recipe") }}</span
							></span
						>
						<input
							:value="typed[dish.item] ?? dish.portions"
							data-test="shopping-portions"
							type="number"
							min="0"
							step="any"
							:disabled="!dish.has_recipe"
							class="h-8 rounded-[8px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent px-2 text-end text-[14px] disabled:opacity-40"
							@input="typePortions(dish.item, $event.target.value)"
						/>
					</div>
					<p
						v-if="worked.without_recipe.length"
						data-test="shopping-left-out"
						class="mt-2 rounded-[10px] bg-[#FFEAE2] dark:bg-[rgba(245,93,26,0.18)] px-3 py-2 text-[13px]"
					>
						{{ __("Without a recipe, left out: {0}.", [worked.without_recipe.join(", ")]) }}
					</p>

					<h3 class="m-0 mb-2 mt-4 flex items-baseline gap-2 text-[17px] font-bold">
						{{ __("What the list gets") }}
						<span
							v-if="worked.plan && worked.plan.estimated_total > 0"
							data-test="shopping-total"
							class="text-[13px] font-normal text-[#524B41] dark:text-ds-sand-300"
							>{{ __("about {0}", [money(worked.plan.estimated_total)])
							}}<template v-if="worked.plan.estimated_partial"> · {{ __("partial") }}</template></span
						>
					</h3>
					<p
						v-if="!worked.plan || !worked.plan.lines.length"
						data-test="shopping-empty"
						class="m-0 text-[14px] text-[#524B41] dark:text-ds-sand-300"
					>
						{{ __("Nothing to buy yet.") }}
					</p>
					<div
						v-for="(line, index) in worked.plan?.lines || []"
						:key="index"
						data-test="shopping-line"
						class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] border-t border-black/5 py-1.5 text-[14px] first:border-t-0"
					>
						<span class="col-span-2 min-w-0 sm:col-span-1"
							><b>{{ line.item_name || line.text }}</b>
							<span v-if="line.from" class="block truncate text-[12px] text-[#524B41] dark:text-ds-sand-300">{{
								line.from.join(", ")
							}}</span></span
						>
						<span class="tabular-nums sm:text-end">{{ line.qty }} {{ line.unit || "" }}</span>
						<span class="w-20 text-end tabular-nums text-[#524B41] dark:text-ds-sand-300">{{
							line.estimated != null ? money(line.estimated) : ""
						}}</span>
					</div>
					<p
						v-if="worked.plan?.left_out?.length"
						data-test="shopping-open"
						class="mt-2 rounded-[10px] bg-[#FFEAE2] dark:bg-[rgba(245,93,26,0.18)] px-3 py-2 text-[13px]"
					>
						{{
							__(
								"{0} ingredients cannot be worked out yet (no quantity, no unit that fits the article).",
								[worked.plan.left_out.length]
							)
						}}
					</p>
				</template>
				<p v-else class="mt-3 text-[14px] text-[#524B41] dark:text-ds-sand-300">{{ __("Loading…") }}</p>
			</div>

			<div
				class="flex shrink-0 items-center justify-end gap-3 border-t border-black/10 dark:border-[rgba(255,251,245,0.14)] px-5 py-3"
			>
				<button
					type="button"
					class="h-10 rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent px-4 text-[15px] font-medium"
					@click="emit('close')"
				>
					{{ __("Close") }}
				</button>
				<button
					type="button"
					data-test="shopping-add"
					:disabled="!canAdd"
					class="h-10 rounded-[10px] bg-[#141414] dark:bg-ds-paper px-5 text-[15px] font-bold text-[#FFFDF8] dark:text-ds-ink disabled:opacity-40"
					@click="add"
				>
					{{ __("Add to the shopping list") }}
				</button>
			</div>
		</div>
	</div>
</template>

<script setup>
/**
 * What a menu needs from the shops, from the recipes of its dishes (see pos_next/restaurant/menu_sheet.py).
 * Emits `close`, and `added` with the server's answer once the lines are on the shopping list.
 */
import { computed, onMounted, ref } from "vue";
import { useToast } from "@/composables/useToast";
import { call } from "@/utils/apiWrapper";
import { formatCurrency } from "@/utils/currency";
import { parseError } from "@/utils/errorHandler";
import { portionsAsked } from "@/utils/menuSheet";

const props = defineProps({
	// The name of the menu's document
	menu: { type: String, required: true },
	menuName: { type: String, default: "" },
	// The guests to start from: the menu's own service size when it says one
	guests: { type: Number, default: 10 },
});
const emit = defineEmits(["close", "added"]);
const { showSuccess, showError } = useToast();

const API = "pos_next.api.menu_sheet.";
const covers = ref(props.guests > 0 ? props.guests : 10);
// The portions the manager typed for a dish, by its code
const typed = ref({});
const worked = ref(null);
const failed = ref(false);
const failedText = ref("");
const saving = ref(false);

const money = (amount) => formatCurrency(amount, worked.value?.currency || undefined);
const canAdd = computed(() => !saving.value && !!worked.value?.plan?.lines?.length);

let timer = null;
let asked = 0;
function plan() {
	clearTimeout(timer);
	timer = setTimeout(run, 250);
}

async function run() {
	const guests = Number(covers.value);
	if (!Number.isInteger(guests) || guests < 1) return;
	const mine = ++asked;
	try {
		const answer = await call(API + "get_menu_shopping", {
			menu: props.menu,
			covers: guests,
			portions: portionsAsked(typed.value),
		});
		// Only the answer to what is asked now
		if (mine !== asked) return;
		worked.value = answer;
		failed.value = false;
	} catch (error) {
		if (mine !== asked) return;
		failed.value = true;
		failedText.value = parseError(error).message || __("The shopping of the menu could not be worked out.");
	}
}

function typePortions(item, value) {
	typed.value = { ...typed.value, [item]: value };
	plan();
}

async function add() {
	if (!canAdd.value) return;
	saving.value = true;
	try {
		const done = await call(API + "add_menu_to_shopping_list", {
			menu: props.menu,
			covers: Number(covers.value),
			portions: portionsAsked(typed.value),
		});
		const count = (done?.articles || 0) + (done?.free || 0);
		showSuccess(
			count === 1 ? __("1 line is on the shopping list.") : __("{0} lines are on the shopping list.", [count])
		);
		emit("added", done);
		emit("close");
	} catch (error) {
		showError(parseError(error).message || __("The shopping list could not be written."));
	} finally {
		saving.value = false;
	}
}

onMounted(run);
</script>
