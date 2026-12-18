<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The menus of the open card as buttons at the left of its families (product owner, 13.12.2026: « ça prend une ligne pour 1 article, -->
	<!-- //// peut-être le bouton pour choisir le menu, tout à gauche, qui disparaît s'il n'y a pas de menu actif »). A menu is a formula at a fixed price, not a family of dishes: one button, -->
	<!-- //// the fork and knife of its tile, its name and its price; a click asks the customer's choices (`pick`). No menu to sell now, no button, and no separator. -->
	<!-- //// Alone it is written « Menu » (product owner, same day: « écris "Menu", on gagne de la place »); with several, each keeps its own name, since « Menu » would not tell them apart. -->
	<template v-if="menus.length > 0">
		<button
			v-for="row in menus"
			:key="row.menu"
			type="button"
			data-test="card-menu-button"
			:title="editable ? `${tipOf(row)} — ${__('Edit this menu')}` : tipOf(row)"
			class="flex flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded-neo-sm border border-amber-500 bg-white px-2 py-1.5 text-[10px] font-medium text-gray-900 transition-[background-color,border-color] duration-75 touch-manipulation sm:px-3 sm:py-2 sm:text-xs"
			:class="
				editable || pickable ? 'hover:bg-amber-50 active:bg-amber-100' : 'cursor-default'
			"
			@click="editable ? emit('edit', row) : pickable && emit('pick', row)"
		>
			<svg
				class="h-3.5 w-3.5 flex-shrink-0 text-amber-500"
				fill="currentColor"
				viewBox="0 0 24 24"
				aria-hidden="true"
			>
				<path
					d="M11 9H9V2H7v7H5V2H3v7c0 2.12 1.66 3.84 3.75 3.97V22h2.5v-9.03C11.34 12.84 13 11.12 13 9V2h-2v7zm5-3v8h2.5v8H21V2c-2.76 0-5 2.24-5 4z"
				/>
			</svg>
			<span data-test="card-menu-name">{{
				menus.length === 1 ? __("Menu") : menuName(row)
			}}</span>
			<span class="font-semibold text-amber-600" data-test="card-menu-price">{{
				formatPrice(row.price || row.default_price || 0)
			}}</span>
			<!-- //// Neoffice — the fewest guests a menu is for, on its button; its days and hours are in the tooltip (gastro menus, layer 2, 13.12.2026) -->
			<span
				v-if="fewestOf(row)"
				class="font-normal text-gray-500 dark:text-ds-sand-300"
				data-test="card-menu-guests"
				>{{ __("from {0} guests", [fewestOf(row)]) }}</span
			>
		</button>
		<span
			class="h-5 w-px flex-shrink-0 bg-gray-200"
			data-test="card-menu-separator"
			aria-hidden="true"
		/>
	</template>
</template>

<script setup>
import { servedWords } from "@/utils/menuServed";

/**
 * The menu rows of the card to sell now (`liftMenus` of utils/cardGroups.js says which) and the till's way of writing a price.
 * It says which menu was picked (`pick`, with its row). A single menu is written « Menu »; several, each by its name.
 */
const props = defineProps({
	menus: { type: Array, default: () => [] },
	formatPrice: { type: Function, default: (value) => String(value) },
	//// Neoffice — the menu a row stands for, as the till knows it (its days, hours and fewest guests): none says nothing more than the name
	menuOf: { type: Function, default: () => null },
	//// Neoffice — in the card editor's card view a click sets the menu (opens the menus window on it) instead of picking it: a menu button stands where the till puts it, there is nothing to move (asked on 18.12.2026)
	editable: { type: Boolean, default: false },
	//// Neoffice — a button that is neither set nor picked (the card view of a person who may not write the menus) does nothing, and is not drawn as one to click
	pickable: { type: Boolean, default: true },
});
const emit = defineEmits(["pick", "edit"]);

// The menu's own name: what the button says when several stand together, and its tooltip when it says « Menu »
const menuName = (row) => row.menu_name || row.item_name || row.label;

//// Neoffice — what a menu says about itself beyond its name (gastro menus, layer 2, 13.12.2026)
const fewestOf = (row) => {
	const minimum = Math.floor(Number(props.menuOf(row)?.min_guests));
	return Number.isFinite(minimum) && minimum >= 2 ? minimum : 0;
};
const tipOf = (row) => {
	const menu = props.menuOf(row);
	if (!menu) return menuName(row);
	const names = [__("Mon"), __("Tue"), __("Wed"), __("Thu"), __("Fri"), __("Sat"), __("Sun")];
	const { days, hours } = servedWords(menu, names);
	const said = [days, hours, fewestOf(row) ? __("from {0} guests", [fewestOf(row)]) : ""]
		.filter(Boolean)
		.join(" · ");
	return said ? `${menuName(row)} — ${said}` : menuName(row);
};
</script>
