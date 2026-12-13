<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The search of the open card and its grid / list switch, taken out of POSSale.vue (NeoResto lot 1, product owner, 03.11.2026: « on a une, deux, trois, -->
	<!-- //// quatre lignes au sommet avant d'avoir les articles »). They are no longer a row of their own: they sit at the end of the row of the card buttons (RestaurantCardTabs.vue, `aside` slot), -->
	<!-- //// at the height of a card button, and wrap under it where the pane is too narrow for both. -->
	<!-- //// Neoffice — the search is a magnifier at rest, as in the desk's lists (product owner, 13.12.2026: the wide field took the room of the families, and « Boissons » and the groups after it were hidden): -->
	<!-- //// it opens over the row, to the left, when the pointer is on it or it is tapped, and goes back to the magnifier when it loses focus. What is typed is kept, and the magnifier says so (signal colours). -->
	<div class="ms-auto flex flex-none items-center gap-1 sm:gap-2" data-test="card-search-bar">
		<div
			class="relative h-[29px] w-[29px] flex-none sm:h-[34px] sm:w-[34px]"
			data-test="card-search"
			@mouseenter="open = true"
			@mouseleave="onLeave"
			@click="onSlotClick"
		>
			<button
				v-if="!expanded"
				type="button"
				data-test="card-search-toggle"
				:aria-label="__('Search in card...')"
				:title="query || __('Search in card...')"
				class="relative flex h-full w-full touch-manipulation items-center justify-center rounded-neo-sm text-gray-600 transition-[background-color,border-color] duration-75"
				:class="
					query
						? 'border-2 border-amber-500 bg-amber-100 text-amber-800'
						: 'border border-gray-200 bg-white hover:bg-gray-50 active:bg-gray-100'
				"
			>
				<svg
					class="h-3.5 w-3.5 sm:h-4 sm:w-4"
					fill="none"
					stroke="currentColor"
					viewBox="0 0 24 24"
					aria-hidden="true"
				>
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="2"
						d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
					/>
				</svg>
			</button>
			<div
				v-else
				class="absolute end-0 top-0 z-20 flex h-full w-60 max-w-[70vw] items-center rounded-neo-sm border border-amber-500 bg-white shadow-lg"
				data-test="card-search-open"
			>
				<svg
					class="pointer-events-none absolute start-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400 sm:start-3 sm:h-4 sm:w-4"
					fill="none"
					stroke="currentColor"
					viewBox="0 0 24 24"
					aria-hidden="true"
				>
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="2"
						d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
					/>
				</svg>
				<input
					ref="input"
					:value="query"
					type="text"
					data-test="card-search-input"
					:placeholder="__('Search in card...')"
					class="h-full w-full rounded-neo-sm border-0 bg-transparent px-2 ps-7 pe-7 text-[11px] focus:outline-none focus:ring-0 sm:px-3 sm:ps-10 sm:pe-8 sm:text-xs"
					@input="emit('update:query', $event.target.value)"
					@focus="focused = true"
					@blur="onBlur"
					@keydown.esc="onEscape"
				/>
				<!-- mousedown is held back so that the field keeps its focus and does not close before the click lands -->
				<button
					v-if="query"
					type="button"
					data-test="card-search-clear"
					:aria-label="__('Clear')"
					class="absolute end-1 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 hover:text-gray-700"
					@mousedown.prevent
					@click="clear"
				>
					<svg
						class="h-3.5 w-3.5"
						fill="none"
						stroke="currentColor"
						viewBox="0 0 24 24"
						aria-hidden="true"
					>
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M6 18L18 6M6 6l12 12"
						/>
					</svg>
				</button>
			</div>
		</div>
		<div
			class="flex flex-shrink-0 items-center gap-0.5 rounded-neo-sm bg-gray-100 p-0.5"
			role="group"
			:aria-label="__('Display')"
		>
			<button
				type="button"
				data-view="grid"
				:aria-pressed="view === 'grid'"
				:aria-label="__('Grid')"
				class="touch-manipulation rounded p-1.5 transition-[background-color,box-shadow] duration-75 sm:p-[7px]"
				:class="view === 'grid' ? 'bg-white shadow-sm' : 'hover:bg-gray-200'"
				@click="emit('update:view', 'grid')"
			>
				<svg
					class="h-3.5 w-3.5 text-gray-600 sm:h-4 sm:w-4"
					fill="currentColor"
					viewBox="0 0 20 20"
					aria-hidden="true"
				>
					<path
						d="M5 3a2 2 0 00-2 2v2a2 2 0 002 2h2a2 2 0 002-2V5a2 2 0 00-2-2H5zM5 11a2 2 0 00-2 2v2a2 2 0 002 2h2a2 2 0 002-2v-2a2 2 0 00-2-2H5zM11 5a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V5zM11 13a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z"
					/>
				</svg>
			</button>
			<button
				type="button"
				data-view="list"
				:aria-pressed="view === 'list'"
				:aria-label="__('List')"
				class="touch-manipulation rounded p-1.5 transition-[background-color,box-shadow] duration-75 sm:p-[7px]"
				:class="view === 'list' ? 'bg-white shadow-sm' : 'hover:bg-gray-200'"
				@click="emit('update:view', 'list')"
			>
				<svg
					class="h-3.5 w-3.5 text-gray-600 sm:h-4 sm:w-4"
					fill="currentColor"
					viewBox="0 0 20 20"
					aria-hidden="true"
				>
					<path
						fill-rule="evenodd"
						d="M3 4a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zm0 4a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zm0 4a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zm0 4a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1z"
						clip-rule="evenodd"
					/>
				</svg>
			</button>
		</div>
	</div>
</template>

<script setup>
import { computed, nextTick, ref } from "vue";

/**
 * The search text of the card (`v-model:query`) and how it is laid out, « grid » or « list » (`v-model:view`). The search is a magnifier
 * that opens into a field over the row of the families; the pointer on it opens it, a tap or a click puts the cursor in it.
 */
defineProps({
	query: { type: String, default: "" },
	view: { type: String, default: "grid" },
});
const emit = defineEmits(["update:query", "update:view"]);

const open = ref(false);
const focused = ref(false);
const input = ref(null);
const expanded = computed(() => open.value || focused.value);

async function openAndFocus() {
	open.value = true;
	await nextTick();
	input.value?.focus();
}

// A click or a tap anywhere on the slot puts the cursor in the field, also when the pointer's arrival opened it a moment before: the
// magnifier was swapped for the field under the finger, and the click then lands on the slot and not on the button it began on
async function onSlotClick() {
	if (!focused.value) await openAndFocus();
}

// The pointer leaving closes the field unless the person is typing in it
function onLeave() {
	if (!focused.value) open.value = false;
}

// Out of the field it goes back to the magnifier, with what was typed kept
function onBlur() {
	focused.value = false;
	open.value = false;
}

function clear() {
	emit("update:query", "");
	input.value?.focus();
}

// Escape empties the search and closes it
function onEscape() {
	emit("update:query", "");
	input.value?.blur();
}
</script>
