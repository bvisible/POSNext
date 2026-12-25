<template>
	<!-- //// Neoffice — added file (no upstream equivalent). A group of options opened in its row (asked on 25.12.2026): how one chooses, its choices, the dishes it is offered on. It is changed on a copy:
	     « Cancel » gives back what it was, « Save » sends it whole. The edition it replaces kept on showing what « Done » had not saved. -->
	<div data-group-form class="px-4 pt-4">
		<div class="flex flex-wrap items-end gap-x-4 gap-y-3">
			<label class="block w-full sm:w-[260px]">
				<span class="mb-1 block text-[13px] font-bold" :class="MUTED">{{ __("Name") }}</span>
				<input ref="nameField" v-model="draft.group_name" data-group-name maxlength="140" autocomplete="off" :placeholder="__('Sauce, cooking, side…')" :class="FIELD" class="w-full !pe-3" />
			</label>
			<div class="flex gap-2" role="radiogroup" :aria-label="__('Choices')">
				<button type="button" role="radio" data-one-choice :aria-checked="String(!draft.several)" :class="[CHIP, draft.several ? OFF : ON]" @click="draft.several = false">{{ __("One choice") }}</button>
				<button type="button" role="radio" data-several-choices :aria-checked="String(draft.several)" :class="[CHIP, draft.several ? ON : OFF]" @click="draft.several = true">{{ __("Several choices") }}</button>
			</div>
			<label class="flex min-h-target items-center gap-2 text-[15px] font-medium"><input v-model="draft.required" data-group-required type="checkbox" class="h-5 w-5" />{{ __("Required", null, "Option group") }}</label>
			<div class="flex min-h-target items-center gap-2 text-[15px] font-medium">
				<label class="flex items-center gap-2" :class="draft.required ? 'opacity-60' : ''">
					<input data-ask-when-ordering type="checkbox" class="h-5 w-5" :checked="draft.required || draft.asked" :disabled="draft.required" @change="draft.asked = $event.target.checked" />{{ __("Asked for at the order") }}
				</label>
				<HelpBulb v-model:open="told.asked" :text="HELP.asked()" />
			</div>
		</div>
		<p v-if="told.asked" class="m-0 mt-2 max-w-[70ch] text-[13px]" :class="MUTED">{{ HELP.asked() }}</p>

		<div class="mt-4 grid items-start gap-x-8 gap-y-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)]">
			<div>
				<h4 class="m-0 mb-1 flex min-h-target items-center text-[15px] font-bold">{{ __("Choices") }}</h4>
				<div v-if="draft.options.length" class="text-[13px] font-bold" :class="[ROW, MUTED]">
					<span>{{ __("Name") }}</span>
					<span class="text-end">{{ __("Supplement") }}</span>
					<span class="flex items-center justify-end gap-1">{{ __("Counts", null, "Option of a dish") }}<HelpBulb v-model:open="told.counts" :text="HELP.counts()" /></span>
					<span></span>
				</div>
				<p v-if="told.counts" class="m-0 mt-1 text-[13px]" :class="MUTED">{{ HELP.counts() }}</p>
				<div v-for="(row, at) in draft.options" :key="at" data-choice class="mt-1.5 items-center" :class="ROW">
					<input v-model="row.option_name" data-choice-name maxlength="140" autocomplete="off" :aria-label="__('Name')" :class="FIELD" class="w-full min-w-0 !pe-2" @keydown.enter.prevent="next(at)" />
					<input v-model="row.price" data-choice-price inputmode="decimal" autocomplete="off" placeholder="0.00" :aria-label="__('Supplement')" :class="FIELD" class="w-full min-w-0 !px-2 text-end" @blur="row.price = tidyAmount(row.price)" />
					<!-- The number and its unit are one field: the dark theme gives every input a box of its own, by force (index.css) -->
					<label class="flex min-w-0 items-center gap-1 !px-2" :class="countsOf(row.counts) ? FIELD_NEWS : [FIELD, 'dark:!bg-[#23272f]']">
						<input v-model="row.counts" data-choice-counts inputmode="decimal" autocomplete="off" placeholder="1" :aria-label="__('Counts', null, 'Option of a dish')" class="w-full min-w-0 border-0 bg-transparent p-0 text-end text-[15px] focus:outline-none focus:ring-0" style="background-color: transparent !important; color: inherit !important" />
						<span class="shrink-0" :class="countsOf(row.counts) ? '' : MUTED">{{ amountOf(row.counts) >= 2 ? __("dishes", null, "Option of a dish") : __("dish", null, "Option of a dish") }}</span>
					</label>
					<button type="button" data-choice-off :title="__('Remove')" :aria-label="__('Remove {0}', [row.option_name])" class="min-h-target w-full rounded-[8px] hover:bg-black/5" :class="MUTED" @click="draft.options.splice(at, 1)"><LucideX class="mx-auto h-4 w-4" aria-hidden="true" /></button>
				</div>
				<button type="button" data-choice-add class="mt-2" :class="ADD" @click="addOne">+ {{ __("Add a choice") }}</button>
			</div>
			<p v-if="draft.everyDish" class="m-0 text-[15px] font-bold">{{ __("Offered on") }} <span class="font-normal" :class="MUTED">{{ __("Every dish") }}</span></p>
			<OptionGroupDishes v-else v-model:dishes="draft.dishes" v-model:families="draft.families" :known="known" @bring="brought.push($event)" />
		</div>

		<!-- The foot stays in sight while the dishes scroll under it, at the very edge of the window (whose body has 20 px under its last row) -->
		<div class="sticky -bottom-5 -mx-4 mt-3 flex flex-wrap items-center justify-end gap-2 rounded-b-[12px] border-t bg-white px-4 py-3 dark:bg-[#1c1e23]" :class="LINE">
			<!-- One question at a time: while it asks whether to delete, nothing else is to be pressed -->
			<template v-if="confirming">
				<b class="me-auto text-[15px] text-red-600 dark:text-ds-danger">{{ __("Delete this group") }}</b>
				<div class="ms-auto flex items-center gap-2">
					<button type="button" data-cancel-delete :disabled="busy" :class="QUIET" @click="confirming = false">{{ __("Cancel") }}</button>
					<button type="button" data-confirm-delete :disabled="busy" class="min-h-target rounded-[10px] bg-red-600 px-4 text-[15px] font-bold text-white disabled:opacity-40" @click="emit('remove')">{{ __("Confirm") }}</button>
				</div>
			</template>
			<template v-else>
				<button v-if="group" type="button" data-delete-group :disabled="busy" class="me-auto min-h-target rounded-[10px] px-2 text-[15px] font-medium text-red-600 hover:bg-red-50 dark:text-ds-danger dark:hover:bg-transparent" @click="confirming = true">{{ __("Delete this group") }}</button>
				<div class="ms-auto flex flex-wrap items-center justify-end gap-2">
					<p v-if="changed && problem" data-group-problem class="m-0 text-[13px] text-red-700 dark:text-ds-danger">{{ PROBLEMS[problem]() }}</p>
					<button type="button" data-group-cancel :disabled="busy" :class="QUIET" @click="emit('cancel')">{{ __("Cancel") }}</button>
					<button type="button" data-group-save :disabled="!changed || Boolean(problem) || busy" :class="INK" @click="emit('save', payloadOf(draft, groupOf))">{{ __("Save") }}</button>
				</div>
			</template>
		</div>
	</div>
</template>

<script setup>
import { computed, nextTick, onMounted, reactive, ref, watch } from "vue"
import OptionGroupDishes from "@/components/restaurant/OptionGroupDishes.vue"
import HelpBulb from "@/components/settings/HelpBulb.vue"
import { ADD, CHIP, FIELD, FIELD_NEWS, INK, LINE, MUTED, OFF, ON, QUIET } from "@/utils/drawerLook"
import { amountOf } from "@/utils/menuEditor"
import { addChoice, countsOf, draftOf, isChanged, payloadOf, problemOf, tidyAmount, withItsOwn } from "@/utils/optionGroupDraft"
import LucideX from "~icons/lucide/x"

// `group`: as the site tells it, or null for a new one; `dishes`: those of the cards; `busy`: the site is answering
const props = defineProps({ group: { type: Object, default: null }, dishes: { type: Array, required: true }, busy: Boolean })
// `changed`: whether something would be lost; `save`: what the site is sent
const emit = defineEmits(["changed", "save", "cancel", "remove"])

const ROW = "grid grid-cols-[minmax(0,1fr)_84px_88px_32px] gap-2 max-[1100px]:grid-cols-[minmax(0,1fr)_80px_84px_44px]"
const HELP = {
	asked: () => __("Ticked, the till opens the options as soon as the dish is touched. Unticked, the dish goes to the order as it is, and the option is added afterwards with the pencil of its line."),
	counts: () => __("How many dishes this choice puts on the order: 1 when nothing is written. A glass of 3 dl of a wine sold by the decilitre counts 3; a second egg on the same dish counts nothing more."),
}
const PROBLEMS = {
	name: () => __("Give the group a name."),
	nothing: () => __("Add at least one choice."),
	choice: () => __("A choice has no name."),
	amount: () => __("A supplement or a number is not written in figures."),
}

const draft = reactive(draftOf(props.group))
const changed = computed(() => isChanged(draft, props.group))
const problem = computed(() => problemOf(draft))
watch(changed, (value) => emit("changed", value))
const told = reactive({ asked: false, counts: false })
// Asked whether to delete it: the window knows, Escape takes the question back first
const confirming = defineModel("confirming", { type: Boolean, default: false })

// The articles the search brought from elsewhere are known here too: a dish whose whole group is given is not sent again by itself
const brought = ref([])
const known = computed(() => withItsOwn([...props.dishes, ...brought.value], props.group))
const groupOf = (code) => known.value.find((dish) => dish.name === code)?.item_group || ""

const nameField = ref(null)
async function addOne() {
	addChoice(draft)
	await focusOn(draft.options.length - 1)
}
const next = (at) => (at === draft.options.length - 1 ? addOne() : focusOn(at + 1))
async function focusOn(at) {
	await nextTick()
	nameField.value?.closest("[data-group-form]")?.querySelectorAll("[data-choice-name]")[at]?.focus()
}
onMounted(() => {
	if (!props.group) nameField.value?.focus()
})
</script>
