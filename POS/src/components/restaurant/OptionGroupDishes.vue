<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The dishes a group of options is offered on, ticked under their group of articles (asked on 25.12.2026: « on voit pas très bien à quel
	     groupe d'articles, etc. on attribue ces options »): the dishes of the cards, and any other article once it is searched. One tick gives a whole group of articles. -->
	<div>
		<div class="mb-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
			<h4 class="m-0 text-[15px] font-bold">
				{{ __("Offered on") }} <span v-if="count" data-dishes-count class="font-normal" :class="MUTED">{{ count === 1 ? __("1 dish") : __("{0} dishes", [count]) }}</span>
			</h4>
			<span class="relative w-full sm:w-[260px]">
				<LucideSearch class="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2" :class="MUTED" aria-hidden="true" />
				<input v-model="search" data-dish-search type="text" autocomplete="off" :placeholder="__('Find a dish')" :aria-label="__('Find a dish')" :class="FIELD" class="w-full !pe-3 !ps-9" @keydown.esc="clear" />
			</span>
		</div>
		<p v-if="!shown.length" data-no-dish class="m-0 py-3 text-[14px]" :class="MUTED">{{ __("No dish found") }}</p>
		<div v-for="family in shown" :key="family.name" :data-family="family.name" class="border-t py-1" :class="LINE">
			<div class="flex items-center gap-2">
				<button type="button" data-family-fold :aria-expanded="String(isUnfolded(family))" :disabled="searching || !family.dishes.length" class="flex min-h-target min-w-0 flex-1 items-center gap-2 rounded-[8px] text-start" @click="folds.set(family.name, !isUnfolded(family))">
					<component :is="isUnfolded(family) ? LucideChevronDown : LucideChevronRight" class="h-4 w-4 shrink-0" :class="[MUTED, family.dishes.length ? '' : 'invisible']" aria-hidden="true" />
					<b class="truncate text-[15px]">{{ family.name || __("Other dishes") }}</b>
					<span class="text-[14px]" :class="MUTED">{{ family.dishes.length || "" }}</span>
				</button>
				<label v-if="family.name" class="flex min-h-target shrink-0 items-center gap-2 text-[14px]">
					<input data-whole-family type="checkbox" class="h-5 w-5" :checked="families.includes(family.name)" @change="giveTheWhole(family)" />{{ __("The whole group") }}
				</label>
			</div>
			<div v-if="isUnfolded(family)" class="flex flex-wrap gap-1.5 pb-2 pt-1">
				<button v-for="dish in family.dishes" :key="dish.name" type="button" :data-dish="dish.name" :aria-pressed="String(isGiven(dish))" :title="dish.item_name" :class="[DISH, isGiven(dish) ? ON : OFF]" @click="touch(dish, family)">
					<LucideCheck v-if="isGiven(dish)" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span class="truncate">{{ dish.item_name }}</span>
				</button>
			</div>
		</div>
	</div>
</template>

<script setup>
import { computed, onBeforeUnmount, reactive, ref, watch } from "vue"
import { call } from "@/utils/apiWrapper"
import { FIELD, LINE, MUTED, OFF, ON } from "@/utils/drawerLook"
import { familiesOf } from "@/utils/optionGroupDraft"
import { lookingFor } from "@/utils/spellings"
import LucideCheck from "~icons/lucide/check"
import LucideChevronDown from "~icons/lucide/chevron-down"
import LucideChevronRight from "~icons/lucide/chevron-right"
import LucideSearch from "~icons/lucide/search"

// `known`: the dishes to choose among, `{ name, item_name, item_group }`; an article the search finds elsewhere is told by `bring` once it is given, and is known from then on
const props = defineProps({ known: { type: Array, required: true } })
const emit = defineEmits(["bring"])
const dishes = defineModel("dishes", { type: Array, required: true })
const families = defineModel("families", { type: Array, required: true })

const DISH = "inline-flex min-h-target max-w-full items-center gap-1 rounded-[10px] border px-2.5 text-[14px] font-medium touch-manipulation"

const isGiven = (dish) => families.value.includes(dish.item_group) || dishes.value.includes(dish.name)
const count = computed(() => props.known.filter(isGiven).length)

// What the group has when it is opened, and what the search brings: listed first. What is ticked in the list moves nothing.
const first = reactive({ dishes: [...dishes.value], families: [...families.value] })
const search = ref("")
const searching = computed(() => Boolean(search.value.trim()))
const found = ref({ dishes: [], families: [] })
const listed = computed(() => {
	const elsewhere = searching.value ? found.value : { dishes: [], families: [] }
	const names = new Set(props.known.map((dish) => dish.name))
	return familiesOf([...props.known, ...elsewhere.dishes.filter((dish) => !names.has(dish.name))], first, elsewhere.families)
})
const shown = computed(() => {
	if (!searching.value) return listed.value
	const { finds } = lookingFor(search.value)
	return listed.value
		.map((family) => (finds(family.name) ? family : { ...family, dishes: family.dishes.filter((dish) => finds(dish.item_name, dish.name)) }))
		.filter((family) => family.dishes.length || finds(family.name))
})

// A group of articles is unfolded where the options have one of its dishes, until somebody folds it; and on what a search finds
const folds = reactive(new Map())
const isUnfolded = (family) => family.dishes.length > 0 && (searching.value || (folds.get(family.name) ?? family.dishes.some((dish) => first.dishes.includes(dish.name))))

function touch(dish, family) {
	if (families.value.includes(family.name)) {
		// One of a whole group: all of them but that one
		const others = listed.value.find((one) => one.name === family.name).dishes.map((one) => one.name)
		families.value = families.value.filter((name) => name !== family.name)
		dishes.value = [...new Set([...dishes.value, ...others])].filter((code) => code !== dish.name)
	} else if (dishes.value.includes(dish.name)) {
		dishes.value = dishes.value.filter((code) => code !== dish.name)
	} else {
		dishes.value = [...dishes.value, dish.name]
		if (props.known.some((one) => one.name === dish.name)) return
		first.dishes.push(dish.name)
		emit("bring", dish)
	}
}
function giveTheWhole(family) {
	if (families.value.includes(family.name)) families.value = families.value.filter((name) => name !== family.name)
	else {
		families.value = [...families.value, family.name]
		if (!props.known.some((dish) => dish.item_group === family.name)) first.families.push(family.name)
	}
}

function clear(event) {
	if (!search.value) return
	event.preventDefault()
	search.value = ""
}
// What the cards do not have is asked of the site; what it finds stands beside what is known
let waiting = null
watch(search, (typed) => {
	clearTimeout(waiting)
	if (typed.trim().length < 2) return
	waiting = setTimeout(async () => {
		const [articles, groups] = await Promise.all([
			call("pos_next.api.restaurant.search_items_for_options", { query: typed }).catch(() => []),
			call("pos_next.api.items.find_item_groups", { search: typed }).catch(() => []),
		])
		// The till compares the article's own group: one that only holds other groups would give the options to nothing
		if (typed === search.value) found.value = { dishes: articles || [], families: (groups || []).filter((group) => !group.is_group).map((group) => group.name) }
	}, 300)
})
onBeforeUnmount(() => clearTimeout(waiting))
</script>
