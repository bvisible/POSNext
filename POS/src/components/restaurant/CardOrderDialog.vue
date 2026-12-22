<template>
	<!-- //// Neoffice — added file (no upstream equivalent). Ordering from the card (22.12.2026, asked on that day: order what a recipe needs, « les pâtes, les carottes, la viande hachée »,
	     and what the card sells as it is bought, « le café, le thé, les infusions, les boissons »). The card is a catalogue the manager picks from, never poured whole into the list: a drink
	     is asked in packagings, a dish in portions, and an article nobody said where to buy is given a supplier once, on its row. Then the lines the list would get, by supplier, before
	     anything is written. Opened on one dish (from its recipe), only the second part shows. The server works it out and writes it (pos_next/restaurant/card_order.py). -->
	<div
		data-test="card-order"
		role="dialog"
		aria-modal="true"
		:aria-label="title"
		class="fixed inset-0 z-[330] flex justify-end bg-black/40"
		@click.self="close"
		@keydown.esc.stop="close"
	>
		<div
			class="flex h-full w-full max-w-[760px] flex-col bg-[#FFFDF8] dark:bg-[#14161b] text-[#141414] dark:text-ds-paper shadow-xl sm:m-3 sm:h-[calc(100%-1.5rem)] sm:rounded-[16px]"
		>
			<div class="flex shrink-0 items-start justify-between gap-3 px-5 pb-3 pt-4">
				<div class="min-w-0">
					<p
						class="m-0 truncate text-[13px] font-bold uppercase leading-snug tracking-wide text-[#524B41] dark:text-ds-sand-300"
					>
						{{ eyebrow }}
					</p>
					<h2 class="m-0 text-[20px] font-bold leading-tight" data-test="order-title">{{ title }}</h2>
				</div>
				<button
					type="button"
					data-test="order-close"
					:aria-label="__('Close')"
					class="h-10 w-10 shrink-0 rounded-[10px] text-[18px] hover:bg-black/5 dark:hover:bg-[rgba(255,251,245,0.10)]"
					@click="close"
				>
					✕
				</button>
			</div>

			<!-- What to find on the card: it stays while the articles scroll under it -->
			<div v-if="view === 'pick' && overview" class="flex shrink-0 flex-wrap gap-2 px-5 pb-3">
				<input
					v-model="text"
					data-test="order-search"
					type="search"
					:placeholder="__('Search an article or a supplier')"
					:aria-label="__('Search an article or a supplier')"
					:class="[FIELD, 'h-9 min-w-[180px] flex-1 px-3']"
				/>
				<select
					v-model="heading"
					data-test="order-heading"
					:aria-label="__('Category')"
					:class="[FIELD, 'h-9 max-w-[210px] py-0 ps-3']"
				>
					<option value="">{{ __("All categories") }}</option>
					<option v-for="(section, index) in overview.sections" :key="index" :value="String(index)">
						{{ section.label || __("No category") }}
					</option>
				</select>
				<select
					v-model="way"
					data-test="order-way"
					:aria-label="__('How it is ordered')"
					:class="[FIELD, 'h-9 max-w-[230px] py-0 ps-3']"
				>
					<option value="">{{ __("Every article") }}</option>
					<option v-for="one in WAYS" :key="one" :value="one">{{ wayLabel(one) }}</option>
				</select>
			</div>

			<div class="min-h-0 flex-1 overflow-y-auto px-5 pb-4">
				<div v-if="failedText" data-test="order-failed" class="text-[14px]">
					<p class="m-0 text-red-700 dark:text-ds-danger">{{ failedText }}</p>
					<button type="button" :class="[QUIET, 'mt-2 h-9 px-3 text-[14px]']" @click="again">
						{{ __("Try again") }}
					</button>
				</div>

				<!-- Done: where the lines went -->
				<div v-else-if="view === 'done'" data-test="order-done" class="pt-2 text-[15px]">
					<p class="m-0 font-bold">{{ doneText }}</p>
					<p class="m-0 mt-1 text-[14px] text-[#524B41] dark:text-ds-sand-300">
						{{ __("The list holds them by supplier: order there, or tick them while you shop.") }}
					</p>
				</div>

				<!-- The articles of the card -->
				<template v-else-if="view === 'pick'">
					<p v-if="!overview" class="m-0 text-[14px] text-[#524B41] dark:text-ds-sand-300">{{ __("Loading…") }}</p>
					<p
						v-else-if="!shown.length"
						data-test="order-nothing"
						class="m-0 text-[14px] text-[#524B41] dark:text-ds-sand-300"
					>
						{{ overview.sections.length ? __("No article of the card fits.") : __("This card has no article yet.") }}
					</p>
					<p
						v-if="overview && !overview.can_set_supply && someoneMustSay"
						data-test="order-who-says"
						class="m-0 mb-2 text-[13px] text-[#524B41] dark:text-ds-sand-300"
					>
						{{ __("Suppliers are set by whoever manages the purchases.") }}
					</p>
					<section v-for="section in shown" :key="section.key" data-test="order-section" class="mb-3">
						<h3 class="m-0 mb-1 text-[16px] font-bold">{{ section.label || __("No category") }}</h3>
						<div
							v-for="item in section.items"
							:key="item.item"
							data-test="order-article"
							:data-item="item.item"
							class="border-t border-black/5 dark:border-[rgba(255,251,245,0.10)] py-1.5 first:border-t-0"
						>
							<div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
								<div class="min-w-[180px] flex-1">
									<b class="block truncate text-[14px]">{{ item.item_name }}</b>
									<span
										data-test="order-how"
										class="block truncate text-[12px]"
										:class="item.how === 'none' ? 'text-[#AA3700] dark:text-ds-sand-300' : 'text-[#524B41] dark:text-ds-sand-300'"
										>{{ howText(item) }}</span
									>
								</div>
								<span
									v-if="item.sold > 0"
									data-test="order-sold"
									class="text-[12px] tabular-nums text-[#524B41] dark:text-ds-sand-300"
									>{{ soldText(item) }}</span
								>
								<div v-if="item.how !== 'none'" class="flex items-center gap-1.5">
									<button
										v-if="item.how === 'recipe'"
										type="button"
										data-test="order-recipe"
										class="text-[12px] underline text-[#524B41] dark:text-ds-sand-300"
										@click="recipeOf = item.item"
									>
										{{ __("Recipe") }}
									</button>
									<button
										type="button"
										data-test="order-less"
										:aria-label="__('Less')"
										:disabled="!quantityOf(quantities[item.item])"
										:class="[QUIET, 'h-9 w-9 text-[17px] disabled:opacity-40']"
										@click="step(item.item, -1)"
									>
										−
									</button>
									<input
										:value="quantities[item.item] ?? ''"
										data-test="order-quantity"
										type="text"
										inputmode="decimal"
										placeholder="0"
										:aria-label="__('Quantity')"
										:class="[FIELD, 'h-9 w-14 px-1 text-center font-bold tabular-nums placeholder:font-normal placeholder:text-black/30 dark:placeholder:text-white/30']"
										@input="type(item.item, $event.target.value)"
									/>
									<button
										type="button"
										data-test="order-more"
										:aria-label="__('More')"
										:class="[QUIET, 'h-9 w-9 text-[17px]']"
										@click="step(item.item, 1)"
									>
										+
									</button>
									<span class="w-[74px] truncate text-[12px] text-[#524B41] dark:text-ds-sand-300">{{
										item.how === "recipe" ? __("portions") : item.pack?.uom || item.stock_uom
									}}</span>
								</div>
								<div v-else class="flex flex-wrap items-center gap-1.5">
									<button
										v-if="overview.can_set_supply"
										type="button"
										data-test="order-say-supplier"
										:class="[QUIET, 'h-9 px-3 text-[13px]']"
										@click="openSupply(item)"
									>
										{{ __("Say where it is bought") }}
									</button>
									<button
										type="button"
										data-test="order-write-recipe"
										:class="[QUIET, 'h-9 px-3 text-[13px]']"
										@click="recipeOf = item.item"
									>
										{{ __("Its recipe") }}
									</button>
								</div>
							</div>
							<!-- Said once: who sells it, in what, and what one packaging makes -->
							<div
								v-if="supply && supply.item === item.item"
								data-test="supply-form"
								class="mt-2 rounded-[12px] border border-black/10 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent p-3"
							>
								<div class="grid gap-2 sm:grid-cols-2">
									<label class="text-[13px]"
										>{{ __("Supplier") }}
										<select v-model="supply.supplier" data-test="supply-supplier" :class="[FIELD, 'mt-0.5 h-9 w-full py-0 ps-2']">
											<option value="">{{ __("Choose") }}</option>
											<option v-for="one in overview.suppliers" :key="one.name" :value="one.name">
												{{ one.supplier_name }}
											</option>
										</select>
									</label>
									<label class="text-[13px]"
										>{{ __("Packaging") }}
										<input
											v-model="supply.pack_name"
											data-test="supply-pack"
											:placeholder="__('Case of 24, bag of 1 kg…')"
											:class="[FIELD, 'mt-0.5 h-9 w-full px-2']"
										/>
									</label>
									<label class="text-[13px]"
										>{{ __("How many «{0}» does one packaging make?", [item.item_name]) }}
										<input
											v-model="supply.content"
											data-test="supply-content"
											type="text"
											inputmode="decimal"
											:placeholder="__('24 bottles, 120 coffees…')"
											:class="[FIELD, 'mt-0.5 h-9 w-full px-2']"
										/>
									</label>
									<label v-if="overview.can_set_price" class="text-[13px]"
										>{{ __("Price of one packaging, if you know it") }}
										<input
											v-model="supply.price"
											data-test="supply-price"
											type="text"
											inputmode="decimal"
											:class="[FIELD, 'mt-0.5 h-9 w-full px-2']"
										/>
									</label>
								</div>
								<div class="mt-2 flex items-center justify-end gap-2">
									<p v-if="supplyProblem" data-test="supply-problem" class="m-0 flex-1 text-[13px] text-red-700 dark:text-ds-danger">
										{{ supplyProblem }}
									</p>
									<button type="button" :class="[QUIET, 'h-9 px-3 text-[14px]']" @click="supply = null">
										{{ __("Cancel") }}
									</button>
									<button
										type="button"
										data-test="supply-save"
										:disabled="!supplyReady || saving"
										class="h-9 rounded-[10px] border-[1.5px] border-[#141414] dark:border-ds-paper px-4 text-[14px] font-bold disabled:opacity-40"
										@click="saveSupply"
									>
										{{ __("Save the supplier") }}
									</button>
								</div>
							</div>
						</div>
					</section>
				</template>

				<!-- What the list would get -->
				<template v-else>
					<label v-if="dish" class="mb-3 flex items-center gap-3 text-[15px] font-bold">
						{{ __("For how many portions?") }}
						<input
							v-model="quantities[dish]"
							data-test="order-portions"
							type="text"
							inputmode="decimal"
							:class="[FIELD, 'h-9 w-24 px-2 text-end']"
							@input="planSoon"
						/>
					</label>
					<p v-if="!plan" class="m-0 text-[14px] text-[#524B41] dark:text-ds-sand-300">{{ __("Loading…") }}</p>
					<template v-else>
						<p
							v-if="!plan.lines.length"
							data-test="order-empty"
							class="m-0 text-[14px] text-[#524B41] dark:text-ds-sand-300"
						>
							{{ __("Nothing to buy yet.") }}
						</p>
						<section v-for="group in groups" :key="group.supplier" data-test="order-supplier" class="mb-3">
							<h3 class="m-0 mb-1 flex flex-wrap items-baseline gap-x-2 text-[16px] font-bold">
								{{ group.supplier_name || __("No supplier yet") }}
								<span
									v-if="modeLabel(group.mode)"
									class="text-[13px] font-normal text-[#524B41] dark:text-ds-sand-300"
									>{{ modeLabel(group.mode) }}</span
								>
								<span
									v-if="group.total > 0"
									class="ms-auto text-[13px] font-normal tabular-nums text-[#524B41] dark:text-ds-sand-300"
									>{{ __("about {0}", [money(group.total)])
									}}<template v-if="group.partial"> · {{ __("partial") }}</template></span
								>
							</h3>
							<div
								v-for="(line, index) in group.rows"
								:key="index"
								data-test="order-line"
								class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] border-t border-black/5 dark:border-[rgba(255,251,245,0.10)] py-1.5 text-[14px] first:border-t-0"
							>
								<span class="col-span-2 min-w-0 sm:col-span-1"
									><b>{{ line.item_name || line.text }}</b>
									<span
										v-if="line.from?.length"
										class="block truncate text-[12px] text-[#524B41] dark:text-ds-sand-300"
										>{{ line.from.join(", ") }}</span
									></span
								>
								<span class="tabular-nums sm:text-end">{{ countText(line) }}</span>
								<span class="w-20 text-end tabular-nums text-[#524B41] dark:text-ds-sand-300">{{
									line.estimated != null ? money(line.estimated) : ""
								}}</span>
							</div>
						</section>
						<div
							v-if="plan.left_out.length"
							data-test="order-left-out"
							class="rounded-[10px] bg-[#FFEAE2] dark:bg-[rgba(245,93,26,0.18)] px-3 py-2 text-[13px]"
						>
							<b>{{ __("Left off the list, to complete in the recipe:") }}</b>
							<ul class="m-0 mt-1 list-none p-0">
								<li v-for="(left, index) in plan.left_out" :key="index">
									{{ left.dish }} · {{ left.ingredient }} ({{ reasonOf(left) }})
								</li>
							</ul>
						</div>
					</template>
				</template>
			</div>

			<div
				class="flex shrink-0 flex-wrap items-center justify-end gap-3 border-t border-black/10 dark:border-[rgba(255,251,245,0.14)] px-5 py-3"
			>
				<p data-test="order-foot" class="m-0 min-w-[130px] flex-1 text-[13px] text-[#524B41] dark:text-ds-sand-300">
					{{ footText }}
				</p>
				<button
					v-if="view === 'check' && !dish"
					type="button"
					data-test="order-back"
					:class="[QUIET, 'h-10 px-4 text-[15px]']"
					@click="backToTheCard"
				>
					← {{ __("Back") }}
				</button>
				<button v-else type="button" :class="[QUIET, 'h-10 px-4 text-[15px]']" @click="close">
					{{ __("Close") }}
				</button>
				<button
					type="button"
					data-test="order-go"
					:disabled="!canGo"
					class="h-10 rounded-[10px] bg-[#141414] dark:bg-ds-paper px-5 text-[15px] font-bold text-[#FFFDF8] dark:text-ds-ink disabled:opacity-40"
					@click="go"
				>
					{{ goText }}
				</button>
			</div>
		</div>

		<RecipeSheetDialog v-if="recipeOf" :dish="recipeOf" @close="recipeOf = null" @changed="load" />
	</div>
</template>

<script setup>
/**
 * Ordering from the card, or what one dish needs (see pos_next/restaurant/card_order.py).
 * Emits `close`, and `added` with the server's answer once the lines are on the shopping list.
 */
import { computed, onMounted, ref } from "vue";
import RecipeSheetDialog from "./RecipeSheetDialog.vue";
import { useToast } from "@/composables/useToast";
import { call } from "@/utils/apiWrapper";
import {
	WAYS,
	linesBySupplier,
	modeLabel,
	priceOf,
	quantityOf,
	reasonOf,
	rowsAsked,
	sectionsShown,
	wayLabel,
} from "@/utils/cardOrder";
import { formatCurrency } from "@/utils/currency";
import { parseError } from "@/utils/errorHandler";

const props = defineProps({
	// The card to pick from; or `dish`, the code of the one dish whose ingredients are ordered
	card: { type: String, default: "" },
	cardName: { type: String, default: "" },
	dish: { type: String, default: "" },
	dishName: { type: String, default: "" },
	portions: { type: Number, default: 10 },
});
const emit = defineEmits(["close", "added"]);
const { showError, showSuccess } = useToast();

const API = "pos_next.api.card_order.";
const FIELD =
	"rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent text-[14px]";
const QUIET =
	"rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent font-medium";

// `pick` the articles, `check` the lines, then `done`
const view = ref(props.dish ? "check" : "pick");
const overview = ref(null);
const plan = ref(null);
const failedText = ref("");
const saving = ref(false);
const done = ref(null);
const text = ref("");
const heading = ref("");
const way = ref("");
// What is typed for an article, by its code: packagings for a drink, portions for a dish
const quantities = ref(props.dish ? { [props.dish]: props.portions > 0 ? props.portions : 10 } : {});
// The form of the article being given a supplier
const supply = ref(null);
const recipeOf = ref(null);

const title = computed(() => (props.dish ? __("Order the ingredients") : __("Order from the card")));
const eyebrow = computed(() =>
	[__("Restaurant"), props.dishName || props.cardName, __("Purchases")].filter(Boolean).join(" · ")
);
const shown = computed(() =>
	sectionsShown(overview.value?.sections, { text: text.value, heading: heading.value, way: way.value })
);
const asked = computed(() => rowsAsked(quantities.value));
const groups = computed(() => linesBySupplier(plan.value));
const money = (amount) => formatCurrency(amount, (plan.value || overview.value)?.currency || undefined);
const plain = (number) => String(Math.round(Number(number) * 1000) / 1000);
// « 2 × Carton de 24 » for packagings, « 5 kg » for what is counted in its own unit
const countText = (line) => `${plain(line.qty)}${line.pack?.uom ? " ×" : ""} ${line.unit || ""}`.trim();
const doneText = computed(() => {
	const count = (done.value?.articles || 0) + (done.value?.free || 0);
	return count === 1 ? __("1 line is on the shopping list.") : __("{0} lines are on the shopping list.", [count]);
});

const footText = computed(() => {
	if (view.value === "done") return "";
	if (view.value === "pick") {
		if (overview.value && !overview.value.can_order) return __("You may read the card, not write the shopping list.");
		const count = asked.value.length;
		return count === 1 ? __("1 article chosen") : __("{0} articles chosen", [count]);
	}
	if (!plan.value?.lines.length || !(plan.value.estimated_total > 0)) return "";
	const about = __("about {0}", [money(plan.value.estimated_total)]);
	return plan.value.estimated_partial ? `${about} · ${__("partial")}` : about;
});
const goText = computed(
	() =>
		({
			pick: __("See what to buy"),
			check: __("Add to the shopping list"),
			done: __("Open the shopping list"),
		})[view.value]
);
const canGo = computed(() => {
	if (view.value === "done") return true;
	if (saving.value || failedText.value || !asked.value.length) return false;
	return view.value === "pick" ? !!overview.value?.can_order : !!plan.value?.lines.length;
});

// Some article waits for a supplier that this person may not name: who does is said once
const someoneMustSay = computed(() =>
	(overview.value?.sections || []).some((section) => section.items.some((item) => item.how === "none"))
);
const soldText = (item) =>
	item.sold === 1
		? __("1 sold in {0} days", [overview.value.sold_days])
		: __("{0} sold in {1} days", [plain(item.sold), overview.value.sold_days]);

function howText(item) {
	if (item.how === "recipe") return __("Made from its ingredients");
	if (item.how === "none") return __("Not said where it is bought");
	const pack = item.pack;
	return [pack.uom, pack.supplier, pack.price == null ? __("no price yet") : money(pack.price)]
		.filter(Boolean)
		.join(" · ");
}

function type(item, value) {
	quantities.value = { ...quantities.value, [item]: value };
}
function step(item, by) {
	const next = Math.max(0, quantityOf(quantities.value[item]) + by);
	type(item, next || "");
}

async function load() {
	if (props.dish) return run();
	failedText.value = "";
	try {
		overview.value = await call(API + "get_card_order_overview", { card: props.card });
	} catch (error) {
		failedText.value = parseError(error).message || __("The card could not be read.");
	}
}

let timer = null;
let mine = 0;
function planSoon() {
	clearTimeout(timer);
	timer = setTimeout(run, 250);
}
async function run() {
	const number = ++mine;
	if (!asked.value.length) {
		plan.value = { lines: [], groups: [], left_out: [] };
		return;
	}
	failedText.value = "";
	try {
		const answer = await call(API + "get_card_order_plan", { rows: JSON.stringify(asked.value) });
		// Only the answer to what is asked now
		if (number === mine) plan.value = answer;
	} catch (error) {
		if (number === mine) failedText.value = parseError(error).message || __("What to buy could not be worked out.");
	}
}
// A refusal of the lines is about what was asked: the card is there to change it
function backToTheCard() {
	failedText.value = "";
	view.value = "pick";
}
const again = () => (view.value === "check" ? run() : load());

async function go() {
	if (!canGo.value) return;
	if (view.value === "done") {
		window.open("/app/neoresto-shopping", "_blank", "noopener");
		emit("close");
	} else if (view.value === "pick") {
		plan.value = null;
		view.value = "check";
		await run();
	} else await add();
}

async function add() {
	saving.value = true;
	try {
		done.value = await call(API + "add_card_order_to_shopping_list", { rows: JSON.stringify(asked.value) });
		quantities.value = {};
		view.value = "done";
		emit("added", done.value);
	} catch (error) {
		showError(parseError(error).message || __("The shopping list could not be written."));
	} finally {
		saving.value = false;
	}
}

// ── Where an article is bought, said once ──
const supplyReady = computed(
	() => !!supply.value?.supplier && !!String(supply.value.pack_name).trim() && quantityOf(supply.value.content) > 0
);
const supplyProblem = ref("");
function openSupply(item) {
	supplyProblem.value = "";
	supply.value =
		supply.value?.item === item.item
			? null
			: { item: item.item, supplier: "", pack_name: "", content: "", price: "" };
}
async function saveSupply() {
	if (!supplyReady.value) return;
	supplyProblem.value = "";
	const { item, supplier, pack_name, content } = supply.value;
	const price = priceOf(supply.value.price);
	if (Number.isNaN(price)) {
		supplyProblem.value = __("The price is a number of zero or more.");
		return;
	}
	saving.value = true;
	try {
		await call(API + "set_supply_pack", {
			item,
			supplier,
			pack_name: pack_name.trim(),
			content: quantityOf(content),
			price,
		});
		const saved = overview.value.sections.flatMap((section) => section.items).find((one) => one.item === item);
		supply.value = null;
		showSuccess(__("«{0}» can be ordered now.", [saved?.item_name || item]));
		await load();
	} catch (error) {
		supplyProblem.value = parseError(error).message || __("The supplier could not be saved.");
	} finally {
		saving.value = false;
	}
}

function close() {
	if (saving.value) return;
	if (!props.dish && asked.value.length && !window.confirm(__("Close without putting your choice on the list?"))) return;
	emit("close");
}

onMounted(load);
</script>
