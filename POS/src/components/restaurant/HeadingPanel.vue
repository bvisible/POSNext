<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The panel of a heading of a restaurant card (a category or a sub-category), a drawer docked at the right like the dish's
	     //// (design system §6.18; asked on 20.12.2026: « il faut faire ça beaucoup plus grand, beaucoup plus visuel, qu'on sache où on est », « faire plutôt sur le tiroir »). It says where
	     //// the heading stands (the category above a sub-category, in its head), shows the structure of the card (every category, its sub-categories and how many items each holds,
	     //// the heading shown marked, a click going to another one), and edits the heading: name, level, the category it sits under, colour, and the items it holds. What is changed here
	     //// is made to the card's list at once and saved by the card's « Save », as everywhere in the editor. -->
	<div class="bg-white" style="display: flex; flex-direction: column; height: 100%; max-height: 100%; overflow: hidden;" data-heading-panel>
		<div class="px-5 pt-4 pb-3 border-b border-gray-200" style="flex-shrink: 0;" data-test="drawer-head">
			<div class="flex items-start justify-between gap-3">
				<div class="min-w-0">
					<p class="text-xs uppercase tracking-widest text-gray-500" data-heading-eyebrow>{{ isSub ? __("Sub-category") : __("Category") }} · {{ cardLabel }}</p>
					<!-- Where it stands: the category above a sub-category, said before its name and a way to it -->
					<h3 class="text-2xl text-gray-900 flex flex-wrap items-baseline gap-x-2" style="font-family: Forum, Georgia, serif; font-weight: 400;" data-heading-trail>
						<template v-if="parent">
							<button type="button" class="text-gray-400 hover:text-gray-700 hover:underline truncate max-w-[40%]" data-heading-parent :title="__('Go to this category')" @click="emit('select', parent.at)">{{ parent.label }}</button>
							<span class="text-gray-300" aria-hidden="true">›</span>
						</template>
						<span class="truncate min-w-0" data-heading-title :title="heading?.label">{{ heading?.label }}</span>
					</h3>
				</div>
				<button type="button" class="w-9 h-9 flex-shrink-0 flex items-center justify-center rounded-full text-gray-500 hover:bg-gray-100" :aria-label="__('Close')" @click="emit('close')">
					<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" /></svg>
				</button>
			</div>
		</div>

		<div class="heading-panel-body p-4" style="flex: 1; overflow-y: auto; min-height: 0;">
			<div class="heading-panel-columns">
				<!-- The structure of the card: where this heading stands among the others, one click from each -->
				<section data-heading-tree>
					<h4 class="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-2">{{ __("Structure of the card") }}</h4>
					<ul class="flex flex-col gap-1">
						<li v-for="entry in tree" :key="entry.at">
							<button
								type="button"
								data-tree-row
								:data-tree-current="entry.at === at ? '' : undefined"
								:aria-current="entry.at === at ? 'true' : undefined"
								class="w-full flex items-center gap-2 rounded-lg border px-2.5 py-2 text-start transition-colors"
								:class="[
									entry.isSub ? 'ms-5 w-[calc(100%-1.25rem)]' : '',
									entry.at === at ? 'border-amber-400 bg-amber-50 text-amber-900 font-semibold' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50',
								]"
								@click="emit('select', entry.at)"
							>
								<span class="h-2.5 w-2.5 flex-shrink-0 rounded-full" :class="entry.color ? '' : 'border border-gray-300'" :style="entry.color ? { backgroundColor: entry.color } : null" />
								<span class="min-w-0 flex-1 truncate" :class="entry.isSub ? 'text-sm' : 'text-sm uppercase tracking-wide'">{{ entry.label }}</span>
								<span class="flex-shrink-0 text-xs font-normal text-gray-500">{{ entry.count }}</span>
							</button>
						</li>
					</ul>
				</section>

				<div class="flex flex-col gap-4">
					<section class="flex flex-col gap-3" data-heading-window>
						<div>
							<label class="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">{{ __("Category Name") }} <span class="text-red-500">*</span></label>
							<input
								:value="name"
								type="text"
								data-heading-name
								:maxlength="HEADING_MAX"
								class="w-full px-3 py-2 border border-gray-300 rounded-lg text-base bg-white focus:outline-none focus:ring-2 focus:ring-blue-400"
								@input="emit('rename', $event.target.value)"
							/>
							<p v-if="problem" class="mt-1 text-start text-sm text-red-600" data-heading-problem>{{ problem }}</p>
						</div>
						<div>
							<label class="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">{{ __("Level") }}</label>
							<div class="inline-flex overflow-hidden rounded-lg border border-gray-300" role="group" data-heading-level>
								<button type="button" :aria-pressed="!isSub" data-level-category class="px-3 py-1.5 text-sm transition-colors" :class="!isSub ? 'bg-amber-100 font-semibold text-amber-800' : 'bg-white text-gray-600 hover:bg-gray-50'" @click="emit('level', false)">{{ __("Category") }}</button>
								<button type="button" :aria-pressed="isSub" data-level-subcategory class="border-s border-gray-300 px-3 py-1.5 text-sm transition-colors" :class="isSub ? 'bg-amber-100 font-semibold text-amber-800' : 'bg-white text-gray-600 hover:bg-gray-50'" @click="emit('level', true)">{{ __("Sub-category") }}</button>
							</div>
						</div>
						<!-- The category a sub-category sits under: changing it moves the sub-category, with its items, to the end of the other one -->
						<div v-if="isSub && categories.length" data-heading-under>
							<label class="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">{{ __("Under the category") }}</label>
							<select :value="parent ? parent.at : -1" data-heading-under-select class="w-full px-3 py-2 border border-gray-300 rounded-lg text-base bg-white focus:outline-none focus:ring-2 focus:ring-blue-400" @change="emit('under', Number($event.target.value))">
								<option v-for="category in categories" :key="category.at" :value="category.at">{{ category.label }}</option>
							</select>
						</div>
						<div data-heading-color>
							<label class="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">{{ __("Colour") }}</label>
							<ColorSwatches :model-value="color" :label="__('Colour of this heading')" :clear-label="__('None')" :clear-title="__('No colour: the dishes keep their own')" @update:model-value="emit('color', $event)" />
						</div>
					</section>

					<!-- What the heading holds: its own items, and, for a category, its sub-categories -->
					<section data-heading-items>
						<h4 class="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-2">{{ __("Items under this heading") }} ({{ dishes.length }})</h4>
						<p v-if="!dishes.length" class="text-sm text-gray-500">{{ __("No item yet. Drag one here from the card, or use « Item » on the heading.") }}</p>
						<ul v-else class="flex flex-col gap-1">
							<li v-for="dish in dishes" :key="dish.at" class="flex items-center gap-2 rounded-lg border border-gray-100 bg-white px-2 py-1.5" data-heading-dish :style="dish.color ? { borderLeft: `4px solid ${dish.color}` } : null">
								<button type="button" class="min-w-0 flex-1 truncate text-start text-sm text-gray-800 hover:underline" data-heading-dish-open @click="emit('open-dish', dish.at)">{{ dish.name }}</button>
								<span class="flex-shrink-0 text-xs tabular-nums text-gray-500">{{ dish.price }}</span>
								<select class="flex-shrink-0 max-w-[10rem] rounded border border-gray-200 bg-white px-1.5 py-1 text-xs text-gray-600" data-heading-dish-move :aria-label="__('Move to')" :value="at" @change="emit('move-dish', { from: dish.at, to: Number($event.target.value) })">
									<option v-for="target in targets" :key="target.at" :value="target.at">{{ target.isSub ? "\u00A0\u00A0" : "" }}{{ target.text }}</option>
								</select>
							</li>
						</ul>
						<div v-if="subs.length" class="mt-3" data-heading-subs>
							<h4 class="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-2">{{ __("Sub-categories") }} ({{ subs.length }})</h4>
							<ul class="flex flex-col gap-1">
								<li v-for="sub in subs" :key="sub.at">
									<button type="button" class="w-full flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-start text-sm text-gray-700 hover:bg-gray-50" data-heading-sub @click="emit('select', sub.at)">
										<span class="h-2.5 w-2.5 flex-shrink-0 rounded-full" :class="sub.color ? '' : 'border border-gray-300'" :style="sub.color ? { backgroundColor: sub.color } : null" />
										<span class="min-w-0 flex-1 truncate">{{ sub.label }}</span>
										<span class="flex-shrink-0 text-xs text-gray-500">{{ sub.count }}</span>
									</button>
								</li>
							</ul>
						</div>
					</section>
				</div>
			</div>
		</div>

		<!-- The drawer's foot: the removals at the left, the one ink action named by its verb at the right -->
		<div class="px-5 py-3 border-t border-gray-200 bg-white flex items-center justify-between gap-3" style="flex-shrink: 0;" data-test="drawer-foot">
			<div class="flex flex-col items-start gap-0.5">
				<button type="button" data-heading-remove class="text-sm text-gray-600 hover:text-red-600 hover:underline" @click="emit('remove', false)">
					{{ held ? __("Remove this heading and keep its {0} items", [held]) : __("Remove this heading") }}
				</button>
				<button v-if="held" type="button" data-heading-remove-all class="text-sm text-gray-600 hover:text-red-600 hover:underline" @click="emit('remove', true)">
					{{ __("Remove this heading and its {0} items", [held]) }}
				</button>
			</div>
			<button type="button" data-test="drawer-save" data-heading-done class="px-5 py-2 text-sm font-semibold text-white rounded-lg" style="background-color: #141414;" @click="emit('close')">
				{{ __("Done") }} <kbd class="ml-1 px-1.5 py-0.5 text-[11px] rounded border border-gray-500 text-gray-300">Esc</kbd>
			</button>
		</div>
	</div>
</template>

<script setup>
import { computed } from "vue"
import ColorSwatches from "@/components/restaurant/ColorSwatches.vue"
import { categoryStart, dishesIn, groupEnd } from "@/utils/cardGroupMoves"
import { HEADING_MAX, endOfOwnDishes, headingsOf } from "@/utils/cardPlacement"
import { cardColor } from "@/utils/phoneCard"

const props = defineProps({
	// The rows of the card as the editor holds them, and the place of the heading shown in them
	rows: { type: Array, default: () => [] },
	at: { type: Number, default: -1 },
	cardLabel: { type: String, default: "" },
	// What is typed in the name field, and what is wrong with it
	name: { type: String, default: "" },
	problem: { type: String, default: "" },
	// How the editor names, prices and colours the dish of a row (it knows what the server said of it)
	dishName: { type: Function, default: (row) => row.label || row.item || "" },
	dishColor: { type: Function, default: () => null },
	dishPrice: { type: Function, default: () => "" },
})
const emit = defineEmits(["close", "select", "rename", "level", "under", "color", "remove", "open-dish", "move-dish"])

const heading = computed(() => props.rows[props.at])
const isSub = computed(() => Boolean(heading.value?.is_subcategory))
const color = computed(() => cardColor(heading.value?.color) || "")

const tree = computed(() => {
	const out = []
	props.rows.forEach((row, at) => {
		if (row.item_type !== "Category") return
		out.push({ at, label: row.label || "", isSub: Boolean(row.is_subcategory), color: cardColor(row.color), count: dishesIn(props.rows, at) })
	})
	return out
})
const categories = computed(() => tree.value.filter((entry) => !entry.isSub))
// The category above a sub-category (null for a category, and for a sub-category with none above it)
const parent = computed(() => {
	if (!isSub.value) return null
	const start = categoryStart(props.rows, props.at)
	return start < props.at && props.rows[start]?.item_type === "Category" && !props.rows[start].is_subcategory ? { at: start, label: props.rows[start].label || "" } : null
})
// The items the heading holds itself, before any heading under it
const dishes = computed(() => {
	const out = []
	for (let at = props.at + 1; at < endOfOwnDishes(props.rows, props.at); at++) {
		const row = props.rows[at]
		out.push({ at, name: props.dishName(row), color: props.dishColor(row, at), price: props.dishPrice(row) })
	}
	return out
})
// The sub-categories of a category
const subs = computed(() => {
	if (isSub.value || !heading.value) return []
	const end = groupEnd(props.rows, props.at)
	return tree.value.filter((entry) => entry.isSub && entry.at > props.at && entry.at < end)
})
// Where an item may be moved to
const targets = computed(() => headingsOf(props.rows))
// Everything the heading takes along when it goes
const held = computed(() => (heading.value ? dishesIn(props.rows, props.at) : 0))
</script>

<style scoped>
.heading-panel-body {
	container-type: inline-size;
}
.heading-panel-columns {
	display: grid;
	gap: 1.5rem;
}
@container (min-width: 640px) {
	.heading-panel-columns {
		grid-template-columns: minmax(240px, 320px) 1fr;
	}
}
</style>
