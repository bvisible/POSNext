<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The options of the dishes: groups of options with their supplements, one choice or several, required or not, given to dishes or to whole
	     groups of articles. "Medium rare", "extra cheese": things a kitchen needs and a retail till like upstream POSNext has no concept of (77267945, 2026-03-23).
	     25.12.2026 (« on voit pas très bien à quel groupe d'articles, etc. on attribue ces options, c'est pas très lisible »): one row per group, with its choices and every dish it is offered on, by
	     the name the dish has now. The cards it replaces (05.11.2026) wrote three article codes in small grey letters, then « +5 », and nothing for a whole group of articles. A row opens where it
	     stands (OptionGroupForm), on a copy; nothing is written before « Save ». -->
	<div v-if="show" data-product-options role="dialog" aria-modal="true" :aria-label="__('Product Options')" class="fixed inset-0 z-[300] flex justify-end bg-black/40" @click.self="close">
		<div class="flex h-full w-full max-w-[1240px] flex-col bg-[#FFFDF8] text-[#141414] shadow-xl dark:bg-[#14161b] dark:text-ds-paper sm:m-3 sm:h-[calc(100%-1.5rem)] sm:rounded-[16px]">
			<header class="flex shrink-0 items-start justify-between gap-3 px-5 pb-3 pt-4">
				<div class="min-w-0">
					<p class="m-0 text-[13px] font-bold uppercase leading-snug tracking-wide" :class="MUTED">{{ __("Restaurant") }}</p>
					<h2 class="m-0 text-[20px] font-bold leading-tight">{{ __("Product Options") }}</h2>
				</div>
				<div class="flex items-center gap-2">
					<button type="button" data-new-group :disabled="changed" :title="waits" :class="ADD" @click="opened = NEW">+ {{ __("New group") }}</button>
					<button type="button" data-options-close :aria-label="__('Close')" class="min-h-target min-w-target shrink-0 rounded-[10px] hover:bg-black/5" :class="MUTED" @click="close"><LucideX class="mx-auto h-5 w-5" aria-hidden="true" /></button>
				</div>
			</header>

			<div class="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
				<p v-if="loading" class="m-0 py-3 text-[14px]" :class="MUTED">{{ __("Loading...") }}</p>
				<template v-else>
					<section v-if="opened === NEW" data-new-group-form class="mb-2" :class="[ROW, OPEN]">
						<OptionGroupForm :dishes="dishes" :busy="busy" @changed="changed = $event" @save="create" @cancel="shut" />
					</section>
					<p v-if="!groups.length && opened !== NEW" data-no-group class="m-0 py-3 text-[15px]" :class="MUTED">{{ __("No option group yet.") }}</p>
					<div v-if="groups.length" class="hidden px-4 pb-1.5 text-[13px] font-bold lg:grid" :class="[COLUMNS, MUTED]" aria-hidden="true">
						<span>{{ __("Option group") }}</span><span>{{ __("Choices") }}</span><span>{{ __("Offered on") }}</span><span class="w-[92px]"></span>
					</div>
					<div class="space-y-2">
						<section v-for="group in groups" :key="group.name" :data-option-group="group.name" :class="[ROW, opened === group.name ? OPEN : LINE]">
							<OptionGroupForm v-if="opened === group.name" v-model:confirming="confirming" :group="group" :dishes="dishes" :busy="busy" @changed="changed = $event" @save="save" @cancel="shut" @remove="remove(group)" />
							<div v-else class="grid items-start px-4 py-3" :class="COLUMNS">
								<div class="min-w-0">
									<h3 class="m-0 break-words text-[17px] font-bold leading-snug">{{ group.group_name }}</h3>
									<p data-group-rule class="m-0 text-[13px] leading-snug" :class="MUTED">{{ ruleOf(group) }}</p>
								</div>
								<ul class="order-3 col-span-2 m-0 flex list-none flex-wrap gap-1.5 p-0 lg:order-none lg:col-span-1">
									<li v-for="option in group.options" :key="option.option_name" data-option-chip :class="[SAID, LINE]">
										<span class="min-w-0 break-words">{{ option.option_name }}</span> <b v-if="option.price_adjustment" class="whitespace-nowrap text-[14px]">{{ option.price_adjustment > 0 ? "+" : "" }}{{ tidyAmount(option.price_adjustment) }}</b> <span v-if="countsOf(option.quantity_value)" class="whitespace-nowrap rounded-[6px] bg-amber-100 px-1 text-[13px] font-bold text-amber-800">{{ __("counts {0} dishes", [countsOf(option.quantity_value)]) }}</span> <span v-if="Number(option.is_default)" class="text-[13px]" :class="MUTED">{{ __("default") }}</span>
									</li>
								</ul>
								<div class="order-4 col-span-2 min-w-0 lg:order-none lg:col-span-1">
									<p class="m-0 mb-1 text-[13px] font-bold lg:hidden" :class="MUTED" aria-hidden="true">{{ __("Offered on") }}</p>
									<p v-if="isNowhere(group)" data-offered-nowhere class="m-0 inline-flex items-center gap-1.5 rounded-[8px] bg-amber-100 px-2 py-0.5 text-[15px] font-bold text-amber-800"><LucideTriangleAlert class="h-4 w-4 shrink-0" aria-hidden="true" />{{ __("On no dish") }}</p>
									<ul v-else class="m-0 flex list-none flex-wrap gap-1.5 p-0">
										<li v-if="on(group).everyDish" :class="[SAID, WHOLE]">{{ __("Every dish") }}</li>
										<li v-for="family in on(group).families" :key="family" data-offered-family :class="[SAID, WHOLE]"><LucideFolder class="h-3.5 w-3.5 shrink-0 self-center" aria-hidden="true" />{{ __('All of "{0}"', [family]) }}</li>
										<li v-for="dish in on(group).dishes" :key="dish" data-offered-dish :class="[SAID, LINE]"><span class="min-w-0 break-words">{{ dish }}</span></li>
									</ul>
								</div>
								<button type="button" data-edit-group :disabled="changed" :title="waits" class="order-2 lg:order-none" :class="QUIET" @click="opened = group.name">{{ __("Edit") }}</button>
							</div>
						</section>
					</div>
				</template>
			</div>
		</div>
	</div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue"
import OptionGroupForm from "@/components/restaurant/OptionGroupForm.vue"
import { useToast } from "@/composables/useToast"
import { call } from "@/utils/apiWrapper"
import { ADD, LINE, MUTED, QUIET } from "@/utils/drawerLook"
import { countsOf, proposedOn, tidyAmount } from "@/utils/optionGroupDraft"
import { asksWhenOrdering, mostChoices } from "@/utils/optionGroups"
import LucideFolder from "~icons/lucide/folder"
import LucideTriangleAlert from "~icons/lucide/triangle-alert"
import LucideX from "~icons/lucide/x"

const props = defineProps({ modelValue: Boolean })
//// Neoffice — `options-updated`: the till reads its options again at once, it read them when it opened and never after (asked on 23.12.2026)
const emit = defineEmits(["update:modelValue", "options-updated"])
const show = computed(() => props.modelValue)
const { showSuccess, showError } = useToast()

const COLUMNS = "grid-cols-[minmax(0,1fr)_auto] gap-x-5 gap-y-2.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)_minmax(0,2.5fr)_auto]"
const ROW = "rounded-[12px] border bg-white dark:bg-[rgba(255,251,245,0.04)]"
const OPEN = "border-[#141414] shadow-md dark:border-ds-paper"
// In a narrow column what a choice counts goes under its name, which is not cut in two
const SAID = "inline-flex min-w-0 max-w-full flex-wrap items-baseline gap-x-1.5 rounded-[8px] border px-2 py-0.5 text-[15px]"
const WHOLE = "border-transparent bg-[#EFE9DD] font-bold dark:bg-[rgba(255,251,245,0.14)]"

const groups = ref([])
const dishes = ref([])
const loading = ref(true)
const busy = ref(false)
// The group opened to be changed, by its record's name; no record bears this one
const NEW = "\u0000new"
const opened = ref(null)
const changed = ref(false)
const confirming = ref(false)
const waits = computed(() => (changed.value ? __("Save or cancel your changes first") : null))

const articleGroupOf = (code) => dishes.value.find((dish) => dish.name === code)?.item_group || ""
const on = (group) => proposedOn(group, articleGroupOf)
const isNowhere = (group) => {
	const { everyDish, families, dishes: single } = on(group)
	return !everyDish && !families.length && !single.length
}
function ruleOf(group) {
	const several = group.selection_type === "Multiple"
	return [
		several ? __("Several choices") : __("One choice"),
		several && Number.isFinite(mostChoices(group)) && __("{0} at most", [mostChoices(group)]),
		Number(group.required) ? __("required", null, "Option group") : !asksWhenOrdering(group) && __("added afterwards", null, "Option group"),
	]
		.filter(Boolean)
		.join(" · ")
}

// What the server said when it refused, else the till's own words
const toldBy = (error, fallback) => error?.messages?.[0] || fallback
async function readGroups() {
	try {
		const read = (await call("pos_next.api.restaurant.get_all_product_option_groups")) || []
		// By name: the site gives them by their last change, and the one just saved would jump to the top
		groups.value = read.sort((a, b) => a.group_name.localeCompare(b.group_name))
	} catch (error) {
		showError(toldBy(error, __("Failed to load product options")))
	} finally {
		loading.value = false
	}
}
async function readDishes() {
	try {
		dishes.value = (await call("pos_next.api.restaurant.get_option_dishes")) || []
	} catch (error) {
		showError(toldBy(error, __("The dishes could not be read.")))
	}
}

function shut() {
	opened.value = null
	changed.value = false
	confirming.value = false
}
// One change of the options: told to the till, read again, and the row closes; refused, it stays open as it was typed
async function write(method, params, done, refused) {
	busy.value = true
	try {
		await call(`pos_next.api.restaurant.${method}`, params)
		showSuccess(done)
		emit("options-updated")
		await readGroups()
		shut()
	} catch (error) {
		showError(toldBy(error, refused))
	} finally {
		busy.value = false
	}
}
const save = (group) => write("save_product_option_group", group, __("Options saved"), __("Failed to save options"))
const create = (group) => write("create_product_option_group", group, __("Option group created"), __("Failed to create option group"))
const remove = (group) => write("delete_product_option_group", { name: group.name }, __("Option group deleted"), __("Failed to delete option group"))

const mayLeave = () => !busy.value && (!changed.value || window.confirm(__("Close without saving your changes?")))
function close() {
	if (mayLeave()) emit("update:modelValue", false)
}
// Escape goes back one step: off the question, out of the group, then out of the window. It is heard on the page: a button that greys once it is pressed gives the focus back to it
function onEscape(event) {
	if (event.key !== "Escape" || event.defaultPrevented || !show.value) return
	event.stopPropagation()
	if (!opened.value) close()
	else if (confirming.value) confirming.value = busy.value
	else if (mayLeave()) shut()
}
onMounted(() => {
	document.addEventListener("keydown", onEscape)
	readGroups()
	readDishes()
})
onBeforeUnmount(() => document.removeEventListener("keydown", onEscape))
</script>
