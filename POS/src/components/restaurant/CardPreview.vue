<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The card as the till shows it, inside the card editor (asked on 18.12.2026: « un côté visuel, voir la carte affichée comme elle est dans la -->
	<!-- //// caisse »). Layer 1 of the visual editor, seeing only: the menu buttons, the families, the sub-families of the family chosen and the tiles are the till's own components, fed with the rows -->
	<!-- //// the editor holds (unsaved edits included; see utils/cardPreview.js), so that the one cannot drift from the other. Nothing here edits or moves: the next layers do. -->
	<div data-card-preview class="overflow-hidden rounded-lg border border-gray-200 bg-white">
		<CardFamilyChips :families="categories" :selected="category" @select="category = $event">
			<template #before>
				<CardMenuButtons :menus="menuRows" :format-price="formatPrice" />
			</template>
		</CardFamilyChips>
		<CardFamilyChips
			v-if="subcategories.length > 0"
			level="sub"
			:families="subcategories"
			:selected="sub"
			@select="sub = $event"
		/>
		<div class="p-3" style="background-color: var(--neo-bg)">
			<RestaurantCardGrid
				:groups="groups"
				:show-categories="!category"
				:show-subcategories="!sub"
				:tiles-per-row="settings.settings.tiles_per_row"
				:tile-height="settings.settings.tile_height"
				:pictures="isOn(settings.settings.till_card_pictures)"
				:colors="isOn(settings.settings.tile_colors)"
				:format-price="formatPrice"
			/>
		</div>
	</div>
</template>

<script setup>
import { computed, ref, watch } from "vue";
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

/**
 * The rows of the card as the till gets them (`rowsAsTheTillGetsThem` of utils/cardPreview.js) and the till's way of writing a price. The tiles follow the till's own
 * settings (tiles per row, their height, pictures, colours).
 */
const props = defineProps({
	rows: { type: Array, default: () => [] },
	formatPrice: { type: Function, default: (value) => String(value) },
});

const settings = usePOSSettingsStore();
// A setting never written is on, as at the till
const isOn = (value) => value === undefined || value === null || Boolean(Number(value));

const lifted = computed(() => liftMenus(props.rows, () => true));
const menuRows = computed(() => lifted.value.menus);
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
</script>
