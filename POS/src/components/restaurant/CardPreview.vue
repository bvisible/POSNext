<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The card as the till shows it, inside the card editor (asked on 18.12.2026: « un côté visuel, voir la carte affichée comme elle est dans la -->
	<!-- //// caisse »). The menu buttons, the families, the sub-families of the family chosen and the tiles are the till's own components, fed with the rows the editor holds (unsaved edits -->
	<!-- //// included; see utils/cardPreview.js), so that the one cannot drift from the other. Layer 2 (« déplacer les boutons »): the tiles and the family buttons are dragged; this says -->
	<!-- //// what a drop means (`decideMove`) and the editor makes the move in its list, as it does for the list view. Editing a button is the next layer. -->
	<div data-card-preview class="overflow-hidden rounded-lg border border-gray-200 bg-white">
		<CardFamilyChips
			:families="categories"
			:selected="category"
			arrange
			:drop-key="over"
			@select="category = $event"
			@drag-start="onStart"
			@drag-over="onOver"
			@drop="onDrop"
			@drag-end="onEnd"
		>
			<template #before>
				<CardMenuButtons
					:menus="menuRows"
					:format-price="formatPrice"
					:editable="canEditMenus"
					:pickable="false"
					:menu-of="(row) => row"
					@edit="(row) => emit('edit-menu', row.menu)"
				/>
			</template>
		</CardFamilyChips>
		<CardFamilyChips
			v-if="subcategories.length > 0"
			level="sub"
			:families="subcategories"
			:selected="sub"
			arrange
			:drop-key="over"
			@select="sub = $event"
			@drag-start="onStart"
			@drag-over="onOver"
			@drop="onDrop"
			@drag-end="onEnd"
		/>
		<div ref="room" class="p-3" style="background-color: var(--neo-bg)">
			<!-- //// Neoffice — a card with nothing to sell says so instead of drawing a blank strip (found by the independent test, 18.12.2026) -->
			<p
				v-if="isEmpty"
				data-card-preview-empty
				class="py-6 text-center text-sm text-gray-400"
			>
				{{ __("No dish on this card yet") }}
			</p>
			<RestaurantCardGrid
				:groups="groups"
				:show-categories="!category"
				:show-subcategories="!sub"
				:tiles-per-row="tilesPerRowHere"
				:tile-height="settings.settings.tile_height"
				:pictures="isOn(settings.settings.till_card_pictures)"
				:colors="isOn(settings.settings.tile_colors)"
				:format-price="formatPrice"
				arrange
				editable
				:open-index="openIndex"
				:drag-index="drag?.kind === 'tile' ? drag.row : null"
				:drop-key="over"
				@edit="(item) => emit('edit', item.editor_index)"
				@drag-start="onStart"
				@drag-over="onOver"
				@drop="onDrop"
				@drag-end="onEnd"
			/>
		</div>
	</div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import CardFamilyChips from "@/components/restaurant/CardFamilyChips.vue";
import CardMenuButtons from "@/components/restaurant/CardMenuButtons.vue";
import RestaurantCardGrid from "@/components/restaurant/RestaurantCardGrid.vue";
import { usePOSSettingsStore } from "@/stores/posSettings";
import {
	categoriesOfCard,
	groupsOfCard,
	liftMenus,
	subcategoriesOf,
	visibleGroups,
} from "@/utils/cardGroups";
import {
	chipKey,
	decideMove,
	headingKey,
	headingRowOf,
	tileKey,
	tilesThatFit,
} from "@/utils/cardPreview";

/**
 * The rows of the card as the till gets them (`rowsAsTheTillGetsThem` of utils/cardPreview.js) and the till's way of writing a price. The tiles follow the till's own
 * settings (tiles per row, their height, pictures, colours). It says which move a drop asks for (`move`, with `{ from, to, into }`: rows of the editor's list, `into` for « first of
 * that group »); the editor makes it.
 */
const props = defineProps({
	rows: { type: Array, default: () => [] },
	formatPrice: { type: Function, default: (value) => String(value) },
	// The row (in the editor's list) of the dish whose panel is open: its tile is marked
	openIndex: { type: Number, default: null },
	// Whether the person may write the menus: a menu button then sets its menu; otherwise it does nothing here
	canEditMenus: { type: Boolean, default: false },
});
// `edit` says which dish a double-click or a pencil asks to open (its row in the editor's list)
const emit = defineEmits(["move", "edit", "edit-menu"]);

const settings = usePOSSettingsStore();

// The room the grid has, measured by the grid's own box (the dish panel opening or closing changes it; a media query on the window would not see it)
const room = ref(null);
const roomWidth = ref(0);
let watcher = null;
function measure() {
	const box = room.value;
	if (!box) return;
	const style = typeof getComputedStyle === "function" ? getComputedStyle(box) : null;
	const padding = style ? parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) : 0;
	roomWidth.value = Math.max(0, box.clientWidth - (Number.isFinite(padding) ? padding : 0));
}
onMounted(() => {
	measure();
	if (typeof ResizeObserver !== "undefined" && room.value) {
		watcher = new ResizeObserver(measure);
		watcher.observe(room.value);
	}
});
onBeforeUnmount(() => watcher?.disconnect());
const tilesPerRowHere = computed(() =>
	tilesThatFit(settings.settings.tiles_per_row, roomWidth.value)
);
// A setting never written is on, as at the till
const isOn = (value) => value === undefined || value === null || Boolean(Number(value));

const lifted = computed(() => liftMenus(props.rows, () => true));
const menuRows = computed(() => lifted.value.menus);
// Nothing to sell: no dish and no menu left on it (the headings and the rows that are off draw nothing)
const isEmpty = computed(
	() => !props.rows.some((row) => row.item_type !== "Category" && !row.disabled)
);
const allGroups = computed(() => groupsOfCard(lifted.value.rows));
const categories = computed(() => categoriesOfCard(lifted.value.rows));

const category = ref(null);
const sub = ref(null);
const subcategories = computed(() => subcategoriesOf(allGroups.value, category.value));
watch(category, () => {
	sub.value = null;
});

const groups = computed(() =>
	visibleGroups(allGroups.value, { category: category.value, subcategory: sub.value })
);

// --- Dragging ---
// What is held: `{ kind, row }` (see `decideMove`); and the key of the button aimed at, for the mark the components draw on it
const drag = ref(null);
const over = ref(null);

// What a component says it holds or aims at (a tile's row, a family button's name, a title's names), as `{ kind, row }` in the editor's list
function resolve(raw) {
	if (raw.kind === "tile") return { kind: "tile", row: raw.row };
	if (raw.kind === "heading")
		return {
			kind: "heading",
			row: headingRowOf(props.rows, raw.category || category.value, raw.subcategory),
		};
	return {
		kind: raw.kind,
		row:
			raw.kind === "sub"
				? headingRowOf(props.rows, category.value, raw.label)
				: headingRowOf(props.rows, raw.label, null),
	};
}

function keyOf(raw) {
	if (raw.kind === "tile") return tileKey(raw.row);
	if (raw.kind === "heading") return headingKey(raw.category, raw.subcategory);
	return chipKey(raw.kind, raw.label);
}

function onStart(raw, event) {
	const held = resolve(raw);
	drag.value = held.row >= 0 ? held : null;
	if (!drag.value || !event?.dataTransfer) return;
	event.dataTransfer.effectAllowed = "move";
	// Firefox starts no drag without some data
	event.dataTransfer.setData?.("text/plain", String(held.row));
}

function onOver(raw, event) {
	if (!drag.value || !decideMove(drag.value, resolve(raw))) {
		over.value = null;
		return;
	}
	// Preventing the default says « dropping here is allowed »
	event.preventDefault();
	if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
	over.value = keyOf(raw);
}

function onDrop(raw, event) {
	const move = drag.value ? decideMove(drag.value, resolve(raw)) : null;
	if (move) {
		event.preventDefault();
		emit("move", move);
	}
	onEnd();
}

function onEnd() {
	drag.value = null;
	over.value = null;
}
</script>
