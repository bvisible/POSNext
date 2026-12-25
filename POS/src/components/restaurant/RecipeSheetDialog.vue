<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The recipe behind a dish of a menu, read and written at the till (22.12.2026, asked on that day: « on doit
	     pouvoir remplir les ingrédients depuis la caisse », and the allergens of the dish and of its recipe are the same list, both ways). A drawer at the right, like the
	     other wide windows: the state of the recipe, its portions, its ingredients with the article each one is bought as, its steps, and the allergens, diets and
	     qualities of the dish (the item sheet's own selector). A dish with no recipe offers to take a fiche of the free library, to write one, or to follow one that exists.
	     One scroll for the window; the ink button saves. The rules are the server's (pos_next/restaurant/menu_sheet.py). -->
	<div
		data-test="recipe-sheet"
		role="dialog"
		aria-modal="true"
		:aria-label="__('Recipe')"
		class="fixed inset-0 z-[330] flex justify-end bg-black/40"
		@click.self="close"
		@keydown.esc.stop="close"
	>
		<div
			class="flex h-full w-full max-w-[720px] flex-col bg-[#FFFDF8] dark:bg-[#14161b] text-[#141414] dark:text-ds-paper shadow-xl sm:m-3 sm:h-[calc(100%-1.5rem)] sm:rounded-[16px]"
		>
			<div class="flex shrink-0 items-start justify-between gap-3 px-5 pb-3 pt-4">
				<div class="min-w-0">
					<p
						class="m-0 text-[13px] font-bold uppercase leading-snug tracking-wide text-[#524B41] dark:text-ds-sand-300"
					>
						{{ eyebrow }}
					</p>
					<h2 class="m-0 text-[20px] font-bold leading-tight" data-test="recipe-title">
						{{ sheet?.dish_name || dish }}
					</h2>
				</div>
				<button
					type="button"
					data-test="recipe-close"
					:aria-label="__('Close')"
					class="h-10 w-10 shrink-0 rounded-[10px] text-[18px] hover:bg-black/5 dark:hover:bg-[rgba(255,251,245,0.10)]"
					@click="close"
				>
					✕
				</button>
			</div>

			<div class="min-h-0 flex-1 overflow-y-auto px-5 pb-4">
				<p v-if="loading" class="text-[14px] text-[#524B41] dark:text-ds-sand-300">
					{{ __("Loading…") }}
				</p>
				<div v-else-if="failed" data-test="recipe-failed" class="text-[14px]">
					<p class="m-0 text-red-700 dark:text-ds-danger">{{ __("The recipe could not be read.") }}</p>
					<button
						type="button"
						class="mt-2 h-9 rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] px-3 font-medium"
						@click="load"
					>
						{{ __("Try again") }}
					</button>
				</div>

				<!-- A dish with no recipe: three ways to have one -->
				<div v-else-if="mode === 'choose'" data-test="recipe-choose" class="flex flex-col gap-3">
					<h3 class="m-0 text-[17px] font-bold">{{ __("This dish has no recipe yet") }}</h3>
					<button
						type="button"
						data-test="recipe-write"
						:disabled="!sheet.can.create_recipe"
						class="rounded-[12px] border-[1.5px] border-black/20 dark:border-[rgba(255,251,245,0.24)] bg-white dark:bg-transparent p-3 text-start disabled:opacity-40"
						@click="startWriting"
					>
						<b class="block text-[15px]">{{ __("Write it") }}</b>
						<span class="text-[13px] text-[#524B41] dark:text-ds-sand-300">{{
							__("Ingredients, quantities and steps, from what the kitchen knows.")
						}}</span>
					</button>
					<div
						class="rounded-[12px] border-[1.5px] border-black/20 dark:border-[rgba(255,251,245,0.24)] bg-white dark:bg-transparent p-3"
					>
						<b class="block text-[15px]">{{ __("Take it from the free library") }}</b>
						<span class="text-[13px] text-[#524B41] dark:text-ds-sand-300">{{
							__("A fiche to review, with its author and its licence: nobody has cooked it for you.")
						}}</span>
						<input
							v-model="libraryText"
							data-test="library-search"
							:placeholder="__('Search a fiche')"
							class="mt-2 h-9 w-full rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent px-3 text-[14px]"
							@input="searchLibrary"
						/>
						<p v-if="libraryLoading" class="mt-2 text-[13px] text-[#524B41] dark:text-ds-sand-300">
							{{ __("Loading…") }}
						</p>
						<p
							v-else-if="!fichesShown.length"
							data-test="library-none"
							class="mt-2 text-[13px] text-[#524B41] dark:text-ds-sand-300"
						>
							{{ __("No fiche fits.") }}
						</p>
						<div
							v-for="fiche in fichesShown"
							:key="fiche.id"
							data-test="library-fiche"
							class="mt-2 flex items-center gap-3 rounded-[10px] border border-black/10 dark:border-[rgba(255,251,245,0.14)] px-3 py-2"
						>
							<div class="min-w-0 flex-1">
								<b class="block truncate text-[14px]">{{ fiche.title }}</b>
								<span class="block truncate text-[12px] text-[#524B41] dark:text-ds-sand-300">{{
									ficheLine(fiche)
								}}</span>
							</div>
							<span
								v-if="fiche.state === 'name_taken'"
								class="text-[12px] text-[#524B41] dark:text-ds-sand-300"
								>{{ __("A recipe has this name") }}</span
							>
							<button
								v-else
								type="button"
								data-test="library-take"
								:disabled="!sheet.can.create_recipe || saving"
								class="h-8 rounded-[8px] border border-black/20 dark:border-[rgba(255,251,245,0.24)] px-3 text-[13px] font-bold disabled:opacity-40"
								@click="takeFiche(fiche)"
							>
								{{ __("Take this fiche") }}
							</button>
						</div>
						<p v-if="libraryNote" class="mt-2 text-[12px] text-[#524B41] dark:text-ds-sand-300">
							{{ libraryNote }}
						</p>
					</div>
					<div
						class="rounded-[12px] border-[1.5px] border-black/20 dark:border-[rgba(255,251,245,0.24)] bg-white dark:bg-transparent p-3"
					>
						<b class="block text-[15px]">{{ __("Link a recipe the restaurant already has") }}</b>
						<span class="text-[13px] text-[#524B41] dark:text-ds-sand-300">{{
							__("The recipe of another dish, or one written earlier.")
						}}</span>
						<input
							v-model="ownText"
							data-test="own-search"
							:placeholder="__('Search a recipe')"
							class="mt-2 h-9 w-full rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent px-3 text-[14px]"
							@input="searchOwn"
						/>
						<div
							v-for="found in ownFound"
							:key="found.name"
							data-test="own-recipe"
							class="mt-2 flex items-center gap-3 rounded-[10px] border border-black/10 dark:border-[rgba(255,251,245,0.14)] px-3 py-2"
						>
							<b class="min-w-0 flex-1 truncate text-[14px]">{{ found.recipe }}</b>
							<button
								type="button"
								data-test="own-link"
								:disabled="!sheet.can.write_dish || saving"
								class="h-8 rounded-[8px] border border-black/20 dark:border-[rgba(255,251,245,0.24)] px-3 text-[13px] font-bold disabled:opacity-40"
								@click="linkOwn(found)"
							>
								{{ __("Link") }}
							</button>
						</div>
					</div>
				</div>

				<!-- The recipe -->
				<div v-else data-test="recipe-edit" class="flex flex-col gap-4">
					<div
						v-if="sheet.recipe"
						data-test="recipe-summary"
						class="grid grid-cols-2 gap-x-5 gap-y-1 text-[13.5px]"
					>
						<div class="flex justify-between border-b border-black/5 py-1">
							<span class="text-[#524B41] dark:text-ds-sand-300">{{ __("State") }}</span
							><b>{{ stateLabel(sheet.recipe.status) }}</b>
						</div>
						<div class="flex justify-between border-b border-black/5 py-1">
							<span class="text-[#524B41] dark:text-ds-sand-300">{{ __("Cost per portion") }}</span
							><b data-test="recipe-cost">{{ costText }}</b>
						</div>
						<div class="flex justify-between border-b border-black/5 py-1">
							<span class="text-[#524B41] dark:text-ds-sand-300">{{ __("Ingredients linked") }}</span
							><b>{{ linkedCount }} / {{ sheet.recipe.ingredients.length }}</b>
						</div>
						<div class="flex justify-between border-b border-black/5 py-1">
							<span class="text-[#524B41] dark:text-ds-sand-300">{{ __("Origin") }}</span
							><b>{{ originText }}</b>
						</div>
						<div v-if="otherDishes.length" class="col-span-2 flex justify-between py-1">
							<span class="text-[#524B41] dark:text-ds-sand-300">{{ __("Also the recipe of") }}</span
							><b>{{ otherDishes.join(", ") }}</b>
						</div>
					</div>

					<section>
						<h3 class="m-0 mb-2 flex items-baseline gap-2 text-[17px] font-bold">
							{{ __("Ingredients") }}
							<span class="text-[13px] font-normal text-[#524B41] dark:text-ds-sand-300"
								>{{ __("for") }}
								<input
									v-model="state.base_portions"
									data-test="recipe-portions"
									type="number"
									min="1"
									class="mx-1 h-7 w-16 rounded-[8px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent px-2 text-end text-[14px]"
								/>
								{{ __("portions") }}</span
							>
						</h3>
						<div
							v-for="(row, index) in state.rows"
							:key="index"
							data-test="ingredient-row"
							class="mb-1.5 rounded-[10px] border border-black/10 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent p-2"
						>
							<div class="flex flex-wrap items-center gap-2">
								<input
									v-model="row.name"
									data-test="ingredient-name"
									:placeholder="__('Ingredient')"
									:aria-label="__('Ingredient')"
									class="h-8 min-w-[130px] flex-1 rounded-[8px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent px-2 text-[14px] font-bold"
								/>
								<input
									v-model="row.qty"
									data-test="ingredient-qty"
									type="text"
									inputmode="decimal"
									:placeholder="__('Quantity')"
									:aria-label="__('Quantity')"
									:disabled="!!row.to_taste"
									class="h-8 w-[76px] rounded-[8px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent px-2 text-end text-[14px] disabled:opacity-40"
								/>
								<input
									v-model="row.unit"
									data-test="ingredient-unit"
									list="recipe-units"
									:placeholder="__('Unit')"
									:aria-label="__('Unit')"
									:disabled="!!row.to_taste"
									class="h-8 w-[108px] rounded-[8px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent px-2 text-[14px] disabled:opacity-40"
								/>
								<label
									class="flex items-center gap-1 text-[12px] text-[#524B41] dark:text-ds-sand-300"
									:title="__('Without quantity')"
								>
									<input
										type="checkbox"
										data-test="ingredient-to-taste"
										:checked="!!row.to_taste"
										@change="row.to_taste = $event.target.checked ? 1 : 0"
									/>
									{{ __("To taste") }}
								</label>
								<button
									type="button"
									data-test="ingredient-remove"
									:aria-label="__('Remove the ingredient')"
									:title="__('Remove the ingredient')"
									class="h-8 w-8 rounded-[8px] text-red-700 dark:text-ds-danger hover:bg-red-50 dark:hover:bg-[rgba(255,99,105,0.14)]"
									@click="removeRow(index)"
								>
									✕
								</button>
							</div>
							<div class="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12px]">
								<template v-if="row.item">
									<span
										data-test="ingredient-article"
										class="rounded-full bg-[#E9F7EE] px-2.5 py-0.5 font-bold text-[#11663A]"
										>{{ row.item_name || row.item }}</span
									>
									<button
										type="button"
										data-test="ingredient-unlink"
										class="text-[#524B41] dark:text-ds-sand-300 underline"
										@click="unlink(row)"
									>
										{{ __("Unlink") }}
									</button>
								</template>
								<template v-else>
									<span class="text-[#524B41] dark:text-ds-sand-300">{{
										__("No article bought")
									}}</span>
									<button
										v-for="found in suggestionsOf(row)"
										:key="found.item"
										type="button"
										data-test="ingredient-suggest"
										class="rounded-full border border-black/20 dark:border-[rgba(255,251,245,0.24)] px-2.5 py-0.5 font-bold"
										@click="link(row, found)"
									>
										{{ found.item_name }}
									</button>
									<button
										type="button"
										data-test="ingredient-find"
										:disabled="!String(row.name || '').trim()"
										class="text-[#524B41] dark:text-ds-sand-300 underline disabled:opacity-40"
										@click="findArticle(row)"
									>
										{{ __("Find the article") }}
									</button>
								</template>
							</div>
						</div>
						<datalist id="recipe-units">
							<option v-for="unit in UNITS" :key="unit" :value="unit" />
						</datalist>
						<button
							type="button"
							data-test="ingredient-add"
							class="mt-1 h-9 w-full rounded-[10px] border-[1.5px] border-dashed border-black/30 dark:border-[rgba(255,251,245,0.24)] text-[14px] font-bold text-[#524B41] dark:text-ds-sand-300"
							@click="state.rows.push(blankRow())"
						>
							+ {{ __("Add an ingredient") }}
						</button>
					</section>

					<section>
						<h3 class="m-0 mb-2 flex items-baseline gap-2 text-[17px] font-bold">
							{{ __("Steps") }}
							<span class="text-[13px] font-normal text-[#524B41] dark:text-ds-sand-300">{{
								__("one step per line")
							}}</span>
						</h3>
						<textarea
							v-model="state.steps"
							data-test="recipe-steps"
							rows="5"
							class="w-full rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent p-2 text-[14px]"
						/>
					</section>

					<!-- The dish's own allergens, diets and qualities: the list of the item sheet, shared with the recipe -->
					<section data-test="recipe-badges">
						<h3 class="m-0 mb-2 flex items-baseline gap-2 text-[17px] font-bold">
							{{ __("Allergens and diets") }}
							<span class="text-[13px] font-normal text-[#524B41] dark:text-ds-sand-300">{{
								__("the same list as on the card")
							}}</span>
						</h3>
						<div
							v-if="namedByRecipe.length"
							data-test="badges-from-recipe"
							class="mb-1.5 flex flex-wrap items-center gap-2 rounded-[10px] bg-[#FFEAE2] dark:bg-[rgba(245,93,26,0.18)] px-3 py-2 text-[13px]"
						>
							<span>{{
								__("The recipe names {0}, which the dish does not carry.", [labelsOf(namedByRecipe)])
							}}</span>
							<button
								type="button"
								data-test="badges-take"
								:disabled="!sheet.can.manage_badges"
								class="h-7 rounded-[8px] border border-black/20 dark:border-[rgba(255,251,245,0.24)] px-2.5 font-bold disabled:opacity-40"
								@click="takeNamed"
							>
								{{ __("Add to the dish") }}
							</button>
						</div>
						<div
							v-if="missingInRecipe.length"
							data-test="badges-for-recipe"
							class="mb-1.5 flex flex-wrap items-center gap-2 rounded-[10px] bg-[#FFEAE2] dark:bg-[rgba(245,93,26,0.18)] px-3 py-2 text-[13px]"
						>
							<span>{{
								__("The dish carries {0}, which the recipe does not name.", [labelsOf(missingInRecipe)])
							}}</span>
							<button
								type="button"
								data-test="badges-name"
								class="h-7 rounded-[8px] border border-black/20 dark:border-[rgba(255,251,245,0.24)] px-2.5 font-bold"
								@click="nameInRecipe"
							>
								{{ __("Add to the recipe") }}
							</button>
						</div>
						<div v-for="group in badgeGroups" :key="group.type" class="mb-2">
							<label class="text-[10px] font-bold uppercase tracking-wider text-gray-500">{{
								group.label()
							}}</label>
							<div class="mt-1 grid grid-cols-2 gap-1 sm:grid-cols-3">
								<button
									v-for="badge in group.badges"
									:key="badge.name"
									type="button"
									data-test="badge"
									:aria-pressed="state.badges.includes(badge.name)"
									:disabled="!sheet.can.manage_badges"
									class="flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] transition-all disabled:opacity-60"
									:style="
										state.badges.includes(badge.name)
											? {
													backgroundColor: badge.color || '#10b981',
													color: '#fff',
													fontWeight: '700',
													border: '2px solid ' + (badge.color || '#10b981'),
												}
											: { backgroundColor: '#f9fafb', color: '#4b5563', border: '2px solid transparent' }
									"
									@click="state.badges = toggled(state.badges, badge.name)"
								>
									<img
										v-if="badge.icon"
										:src="getBadgeIconUrl(badge.icon)"
										:alt="badgeLabel(badge)"
										class="h-3 w-3 shrink-0"
										:style="
											state.badges.includes(badge.name)
												? { filter: 'brightness(0) invert(1)' }
												: {}
										"
									/>
									<span class="truncate">{{ badgeLabel(badge) }}</span>
								</button>
							</div>
						</div>
						<div class="mb-2">
							<label class="text-[10px] font-bold uppercase tracking-wider text-gray-500">{{
								__("Spice")
							}}</label>
							<div class="mt-1 flex gap-1">
								<button
									v-for="level in SPICE_LEVELS"
									:key="level"
									type="button"
									data-test="spice"
									:aria-pressed="state.spice === level"
									:disabled="!sheet.can.manage_badges"
									class="h-7 min-w-[34px] rounded-md px-1.5 text-[12px] disabled:opacity-60"
									:style="
										state.spice === level
											? { backgroundColor: '#141414', color: '#fff', fontWeight: '700' }
											: { backgroundColor: '#f3f4f6', color: '#4b5563' }
									"
									@click="state.spice = level"
								>
									{{ level ? "🌶".repeat(level) : __("Not spicy") }}
								</button>
							</div>
						</div>
						<label class="text-[12px] text-[#524B41] dark:text-ds-sand-300">{{
							__("Allergens as the recipe writes them")
						}}</label>
						<textarea
							v-model="state.allergens"
							data-test="recipe-allergens"
							rows="2"
							class="w-full rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent p-2 text-[14px]"
						/>
					</section>

					<section v-if="sheet.recipe" class="flex flex-wrap items-center gap-4 text-[14px]">
						<label class="flex items-center gap-2"
							>{{ __("State of the recipe") }}
							<select
								v-model="state.status"
								data-test="recipe-status"
								class="h-8 rounded-[8px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent px-2 py-0 text-[14px]"
							>
								<option v-for="status in RECIPE_STATES" :key="status" :value="status">
									{{ stateLabel(status) }}
								</option>
							</select>
						</label>
						<label class="flex items-center gap-2">
							<input v-model="state.tested" data-test="recipe-tested" type="checkbox" />
							{{ __("Cooked and tested") }}
						</label>
					</section>
				</div>
			</div>

			<div
				class="flex shrink-0 items-center gap-3 border-t border-black/10 dark:border-[rgba(255,251,245,0.14)] px-5 py-3"
				data-test="recipe-foot"
			>
				<p
					v-if="problemText"
					data-test="recipe-problem"
					class="m-0 min-w-0 flex-1 text-[13px] leading-snug text-red-700 dark:text-ds-danger"
				>
					{{ problemText }}
				</p>
				<span v-else class="flex-1" />
				<button
					type="button"
					class="h-10 rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent px-4 text-[15px] font-medium"
					@click="close"
				>
					{{ __("Close") }}
				</button>
				<button
					v-if="orderable && mode === 'edit' && sheet?.recipe"
					type="button"
					data-test="recipe-order"
					class="h-10 rounded-[10px] border border-black/15 dark:border-[rgba(255,251,245,0.14)] bg-white dark:bg-transparent px-4 text-[15px] font-medium"
					@click="order"
				>
					{{ __("Order the ingredients") }}
				</button>
				<button
					v-if="mode === 'edit'"
					type="button"
					data-test="recipe-save"
					:disabled="!canSave"
					class="h-10 rounded-[10px] bg-[#141414] dark:bg-ds-paper px-5 text-[15px] font-bold text-[#FFFDF8] dark:text-ds-ink disabled:opacity-40"
					@click="save"
				>
					{{ __("Save the recipe") }}
				</button>
			</div>
		</div>
	</div>
</template>

<script setup>
/**
 * The recipe behind one dish, at the till (see pos_next/restaurant/menu_sheet.py for the rules the server holds to).
 * Emits `changed` after the recipe or the dish's badges are written (the menu's chips read again), `order` with the dish when its
 * ingredients are to be ordered, and `close`.
 */
import { computed, onMounted, ref } from "vue";
import { useBadges } from "@/composables/useBadges";
import { useToast } from "@/composables/useToast";
import { call } from "@/utils/apiWrapper";
import { badgeLabel } from "@/utils/badgeLabel";
import { formatCurrency } from "@/utils/currency";
import { parseError } from "@/utils/errorHandler";
import { bestFirst, lookingFor } from "@/utils/spellings";
import {
	RECIPE_STATES,
	SPICE_LEVELS,
	badgesChanged,
	blankRow,
	payloadOf,
	problemOf,
	stateLabel,
	stateOf,
	toggled,
} from "@/utils/menuSheet";

const props = defineProps({
	// The code of the dish
	dish: { type: String, required: true },
	// The menu the dish is read from, for the heading
	menuName: { type: String, default: "" },
	// Whether « Order the ingredients » shows: the window around answers `order`
	orderable: { type: Boolean, default: false },
});
const emit = defineEmits(["close", "changed", "order"]);
const { showSuccess, showError } = useToast();
const { getBadgeIconUrl } = useBadges();

const UNITS = ["g", "kg", "ml", "dl", "l", "pce", "c. à s.", "c. à c."];
const API = "pos_next.api.menu_sheet.";

const loading = ref(true);
const failed = ref(false);
const saving = ref(false);
const sheet = ref(null);
const state = ref(null);
const mode = ref("edit");
// The articles each ingredient could be bought as, by the ingredient's name (what the server proposes, nothing is applied)
const suggested = ref({});
const fiches = ref([]);
const libraryNote = ref("");
const libraryText = ref("");
const libraryLoading = ref(false);
let wholeLibrary = null;
const ownText = ref("");
const ownFound = ref([]);

const eyebrow = computed(() =>
	[__("Restaurant"), props.menuName, __("Dish")].filter(Boolean).join(" · ")
);
const creating = computed(() => !sheet.value?.recipe);
const linkedCount = computed(() => (state.value?.rows || []).filter((row) => row.item).length);
const otherDishes = computed(() =>
	(sheet.value?.recipe?.dishes || []).filter((d) => d.item !== props.dish).map((d) => d.item_name)
);
const originText = computed(() => {
	const source = sheet.value?.recipe?.source;
	if (source?.origin === "Library") return [__("Free library"), source.author].filter(Boolean).join(" · ");
	return __("Written here");
});
const costText = computed(() => {
	const cost = sheet.value?.recipe?.cost;
	if (!cost || cost.per_portion == null || cost.partial) return "—";
	return formatCurrency(cost.per_portion, sheet.value.currency || undefined);
});

const catalogue = computed(() => sheet.value?.catalogue || []);
const BADGE_GROUPS = [
	{ type: "Allergen", label: () => __("Allergens") },
	{ type: "Dietary", label: () => __("Diets") },
	{ type: "Quality", label: () => __("Qualities") },
];
const badgeGroups = computed(() =>
	BADGE_GROUPS.map((group) => ({
		...group,
		badges: catalogue.value.filter((badge) => badge.badge_type === group.type),
	})).filter((group) => group.badges.length)
);
const byName = computed(() => Object.fromEntries(catalogue.value.map((badge) => [badge.name, badge])));
const labelsOf = (names) =>
	names
		.filter((name) => byName.value[name])
		.map((name) => badgeLabel(byName.value[name]))
		.join(", ");
// What the recipe names and the dish does not carry (offered, never applied), and the other way round
const namedByRecipe = computed(() =>
	(sheet.value?.named_by_recipe || []).filter((name) => !state.value.badges.includes(name))
);
const missingInRecipe = ref([]);

const PROBLEMS = {
	name: () => __("Name the recipe."),
	portions: () => __("The portions are a whole number of one or more."),
	many: () => __("A recipe holds at most {0} ingredients.", [200]),
	quantity: () => __("A quantity is a number of zero or more."),
};
const problem = computed(() => (state.value ? problemOf(state.value, creating.value) : ""));
const problemText = computed(() => (mode.value === "edit" && problem.value ? PROBLEMS[problem.value]() : ""));
const canSave = computed(() => {
	if (saving.value || problem.value || !sheet.value) return false;
	const can = sheet.value.can;
	return creating.value ? can.create_recipe : can.write_recipe;
});

function take(answer) {
	sheet.value = answer;
	state.value = stateOf(answer);
	missingInRecipe.value = [...(answer.missing_in_recipe || [])];
	mode.value = answer.recipe ? "edit" : "choose";
	suggested.value = {};
}

async function load() {
	loading.value = true;
	failed.value = false;
	try {
		take(await call(API + "get_dish_sheet", { dish: props.dish }));
		if (mode.value === "choose") await loadFits();
		else if (sheet.value.recipe.ingredients.some((row) => !row.item)) loadSuggestions();
	} catch {
		failed.value = true;
	} finally {
		loading.value = false;
	}
}

async function loadSuggestions() {
	try {
		const answer = await call("pos_next.api.recipes.get_link_suggestions", { recipe: sheet.value.recipe.name });
		const found = {};
		for (const row of answer?.ingredients || []) {
			if (!row.item && row.suggestions?.length) found[row.name] = row.suggestions.slice(0, 3);
		}
		suggested.value = found;
	} catch {
		// The suggestions are a help: without them the ingredients are linked by « Find the article »
	}
}

const suggestionsOf = (row) => suggested.value[row.name] || [];

async function findArticle(row) {
	try {
		const found = await call(API + "get_article_suggestions", { text: row.name });
		if (!found?.length) showError(__("No article bought matches «{0}».", [row.name]));
		suggested.value = { ...suggested.value, [row.name]: (found || []).slice(0, 4) };
	} catch (error) {
		showError(parseError(error).message || __("The articles could not be read."));
	}
}

function link(row, found) {
	row.item = found.item;
	row.item_name = found.item_name;
}
function unlink(row) {
	row.item = "";
	row.item_name = "";
}
function removeRow(index) {
	state.value.rows.splice(index, 1);
	if (!state.value.rows.length) state.value.rows.push(blankRow());
}

function takeNamed() {
	state.value.badges = [...new Set([...state.value.badges, ...(sheet.value.named_by_recipe || [])])];
}
function nameInRecipe() {
	const names = labelsOf(missingInRecipe.value.filter((name) => state.value.badges.includes(name)));
	state.value.allergens = [state.value.allergens, names].filter(Boolean).join(", ");
	missingInRecipe.value = [];
}

function startWriting() {
	mode.value = "edit";
}

// ── A dish with no recipe ──
const ficheLine = (fiche) =>
	[fiche.subtitle, __("{0} ingredients", [fiche.ingredients]), fiche.author].filter(Boolean).join(" · ");
const fichesShown = computed(() => fiches.value);

async function loadFits() {
	libraryLoading.value = true;
	try {
		const answer = await call(API + "get_library_fits", { dish: props.dish });
		fiches.value = answer?.fits || [];
		libraryNote.value = answer?.note || "";
	} catch {
		fiches.value = [];
	} finally {
		libraryLoading.value = false;
	}
}

let libraryTimer = null;
function searchLibrary() {
	clearTimeout(libraryTimer);
	const typed = libraryText.value;
	if (!typed.trim()) {
		loadFits();
		return;
	}
	libraryTimer = setTimeout(async () => {
		libraryLoading.value = true;
		try {
			if (!wholeLibrary) wholeLibrary = (await call("pos_next.api.recipes.get_library", {}))?.recipes || [];
			//// Neoffice — a word in every way it is written (« roe » finds « Rœsti », utils/spellings.js), asked on 25.12.2026; the best titles before the eight are cut
			const { finds } = lookingFor(typed);
			const found = wholeLibrary.filter((row) => finds(row.title, row.family, row.subtitle));
			fiches.value = bestFirst(found, typed, (row) => row.title).slice(0, 8);
		} catch {
			fiches.value = [];
		} finally {
			libraryLoading.value = false;
		}
	}, 250);
}

async function takeFiche(fiche) {
	saving.value = true;
	try {
		take(await call(API + "adopt_fiche", { dish: props.dish, fiche: fiche.id }));
		showSuccess(__("The fiche is the recipe of this dish. Read it before relying on it."));
		emit("changed");
		loadSuggestions();
	} catch (error) {
		showError(parseError(error).message || __("The fiche could not be taken."));
	} finally {
		saving.value = false;
	}
}

let ownTimer = null;
function searchOwn() {
	clearTimeout(ownTimer);
	const query = ownText.value.trim();
	if (query.length < 2) {
		ownFound.value = [];
		return;
	}
	ownTimer = setTimeout(async () => {
		try {
			const answer = await call("pos_next.api.recipes.search_recipes", { query, limit: 6 });
			if (ownText.value.trim() === query) ownFound.value = answer?.recipes || [];
		} catch {
			ownFound.value = [];
		}
	}, 250);
}

async function linkOwn(found) {
	saving.value = true;
	try {
		await call("pos_next.api.recipes.set_dish_recipe", { dish: props.dish, recipe: found.name });
		take(await call(API + "get_dish_sheet", { dish: props.dish }));
		showSuccess(__("The dish follows this recipe."));
		emit("changed");
		loadSuggestions();
	} catch (error) {
		showError(parseError(error).message || __("The recipe could not be linked."));
	} finally {
		saving.value = false;
	}
}

// ── The recipe ──
async function save() {
	if (!canSave.value) return;
	saving.value = true;
	try {
		const args = payloadOf(state.value, sheet.value);
		take(await call(API + "save_dish_recipe", args));
		showSuccess(__("Recipe saved"));
		emit("changed");
		loadSuggestions();
	} catch (error) {
		const told = error?._server_messages || error?.messages?.length;
		showError((told && parseError(error).message) || __("The recipe could not be saved."));
	} finally {
		saving.value = false;
	}
}

function dirty() {
	if (!sheet.value || !state.value || mode.value !== "edit") return false;
	if (badgesChanged(state.value, sheet.value)) return true;
	const before = stateOf(sheet.value);
	return JSON.stringify({ ...before, badges: [], spice: 0 }) !== JSON.stringify({ ...state.value, badges: [], spice: 0 });
}

// The ingredients ordered are the ones that are saved: changes still on the screen are saved first
function order() {
	if (saving.value) return;
	if (dirty()) {
		showError(__("Save the recipe first: what is ordered is what is saved."));
		return;
	}
	emit("order", { item: props.dish, item_name: sheet.value.dish_name, portions: Number(state.value.base_portions) || 4 });
}

function close() {
	if (saving.value) return;
	if (dirty() && !window.confirm(__("Close without saving your changes?"))) return;
	emit("close");
}

onMounted(load);
</script>
