<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The families of the open card as buttons (NeoResto lot 1, product owner, 03.11.2026: « aligner les boutons des familles avec le bouton du -->
	<!-- //// dessus des cartes… c'est un petit peu petit, on ne les voit pas très bien »). They were 10-12 px chips, 24 px high, under card buttons of 34 px: they now wear the same size, -->
	<!-- //// the same corner and the same border as a card button (RestaurantCardTabs.vue), so that the two rows read as one family of buttons. One component for both levels: the categories, -->
	<!-- //// then the sub-categories of the category chosen (`level="sub"`, which keeps its colour dot). -->
	<!-- //// Neoffice — the `aside` slot is where the search and the grid / list switch stand, at the end of the row of the families (NeoResto lot 1, product owner, 03.11.2026): side by side where the pane is wide enough, the search under the families where it is not -->
	<div
		v-if="chips.length > 0 || $slots.aside || $slots.before"
		class="px-1.5 sm:px-3 py-1.5 bg-white border-b border-gray-200"
		:data-card-chips="level"
		v-bind="level === 'sub' ? { 'data-card-subchips': '' } : {}"
	>
		<div class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
			<div
				v-if="chips.length > 0 || $slots.before"
				ref="row"
				data-chips-row
				class="flex min-w-0 flex-[1_1_320px] items-center gap-1 sm:gap-2 overflow-x-auto py-1 -my-1 scrollbar-hide [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
			>
				<!-- //// Neoffice — the menus to sell stand at the very left of the row, before « All » (product owner, 13.12.2026): they were a group of tiles that took a line for one article -->
				<slot name="before" />
				<button
					v-if="chips.length > 0"
					type="button"
					data-chip="all"
					:aria-pressed="!selected"
					class="flex flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded-neo-sm px-2 py-1.5 text-[10px] font-medium transition-[background-color,border-color] duration-75 touch-manipulation sm:px-3 sm:py-2 sm:text-xs"
					:class="!selected ? ON : OFF"
					@click="emit('select', null)"
				>
					{{ __("All") }}
				</button>
				<button
					v-for="chip in chips"
					:key="chip.label"
					type="button"
					data-chip="family"
					:aria-pressed="selected === chip.label"
					class="flex flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded-neo-sm px-2 py-1.5 text-[10px] font-medium transition-[background-color,border-color] duration-75 touch-manipulation sm:px-3 sm:py-2 sm:text-xs"
					:class="[
						selected === chip.label ? ON : OFF,
						arrange && dropKey === chipKey(kind, chip.label)
							? 'ring-2 ring-amber-500'
							: '',
					]"
					:style="
						chip.color && selected === chip.label ? { borderColor: chip.color } : null
					"
					:draggable="arrange ? 'true' : undefined"
					@click="emit('select', chip.label)"
					@dragstart="arrange && emit('drag-start', { kind, label: chip.label }, $event)"
					@dragover="arrange && emit('drag-over', { kind, label: chip.label }, $event)"
					@drop="arrange && emit('drop', { kind, label: chip.label }, $event)"
					@dragend="arrange && emit('drag-end', $event)"
				>
					<span
						v-if="chip.color"
						class="h-2.5 w-2.5 flex-shrink-0 rounded-full"
						:style="{ backgroundColor: chip.color }"
					/>
					{{ chip.label }}
				</button>
			</div>
			<!-- //// Neoffice — the end of the row is as wide as what it holds (the search is a magnifier now) and stands at the right, wrapped or not: the families keep the room (13.12.2026) -->
			<div
				v-if="$slots.aside"
				data-test="card-chips-aside"
				class="ms-auto flex flex-none items-center"
			>
				<slot name="aside" />
			</div>
		</div>
	</div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { chipKey } from "@/utils/cardPreview";

/**
 * The families of the card: their labels (or `{ label, color }` for a family with a colour), and the one chosen (null = all). It says which one was picked
 * (`select`, with null for « All »). `level` is « top » for the categories, « sub » for the sub-categories of the one chosen.
 */
const props = defineProps({
	families: { type: Array, default: () => [] },
	selected: { type: String, default: null },
	level: { type: String, default: "top" },
	//// Neoffice — the card editor's card view arranges the card by dragging (asked on 18.12.2026: « déplacer les boutons »): the buttons are dragged and dropped on. The till never sets it.
	arrange: { type: Boolean, default: false },
	dropKey: { type: String, default: null },
});
const emit = defineEmits(["select", "drag-start", "drag-over", "drop", "drag-end"]);
// What these buttons are for a drag (utils/cardPreview.js `decideMove`): the categories, or the sub-categories of the one chosen
const kind = computed(() => (props.level === "sub" ? "sub" : "top"));

// The two looks of a card button of RestaurantCardTabs: the one chosen (2 px border) and the others (1 px)
const ON = "border-2 border-amber-500 bg-amber-100 text-amber-800 shadow-neo";
const OFF = "border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 active:bg-gray-100";

//// Neoffice — the row keeps the family chosen in sight (asked on 18.12.2026): a card that opens on a group its manager chose showed that group with its button off the
//// edge of the row, behind the menu buttons. When the family chosen is out of the visible part of the row, the row slides just far enough to show it.
const row = ref(null);
function showTheChosen() {
	const box = row.value;
	const chip = box?.querySelector('[data-chip="family"][aria-pressed="true"]');
	if (!box || !chip) return;
	const outer = box.getBoundingClientRect();
	const inner = chip.getBoundingClientRect();
	if (inner.left < outer.left) box.scrollLeft -= outer.left - inner.left;
	else if (inner.right > outer.right) box.scrollLeft += inner.right - outer.right;
}
onMounted(showTheChosen);
watch(
	() => props.selected,
	() => nextTick(showTheChosen)
);

const chips = computed(() =>
	props.families.map((family) =>
		typeof family === "string" ? { label: family, color: null } : family
	)
);
</script>
