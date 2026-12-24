<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The menus of the restaurant as a tab of their own, ahead of its cards (22.12.2026: « un onglet en dehors de la carte », « toujours -->
	<!-- //// affiché »): a menu is on no card any more, so the tab stands whichever card is open. One menu to sell now and a touch opens it straight away (« Menu », its price); several, and it opens the -->
	<!-- //// list of them in the place of the card, a second touch going back to the card. No menu to sell now, no tab. -->
	<button
		v-if="menus.length > 0"
		type="button"
		data-test="menus-tab"
		:aria-pressed="only ? undefined : String(open)"
		:title="only ? only.menu_name : __('Menus')"
		class="flex flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded-neo-sm px-2 py-1.5 text-[10px] font-medium text-gray-900 transition-[background-color,border-color] duration-75 touch-manipulation sm:px-3 sm:py-2 sm:text-xs"
		:class="
			open && !only
				? 'border-2 border-amber-500 bg-amber-50 shadow-neo'
				: 'border border-amber-500 bg-white hover:bg-amber-50 active:bg-amber-100'
		"
		@click="only ? emit('pick', only) : emit('toggle')"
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
		<span data-test="menus-tab-name">{{ only ? __("Menu") : __("Menus") }}</span>
		<span v-if="only" class="font-semibold text-amber-600" data-test="menus-tab-price">{{
			formatPrice(only.price || 0)
		}}</span>
	</button>
</template>

<script setup>
import { computed } from "vue";

/** The menus the till sells now, whether their list is open, and the till's way of writing a price. `pick` carries the only menu there is; `toggle` opens or closes the list. */
const props = defineProps({
	menus: { type: Array, default: () => [] },
	open: { type: Boolean, default: false },
	formatPrice: { type: Function, default: (value) => String(value) },
});
const emit = defineEmits(["pick", "toggle"]);

const only = computed(() => (props.menus.length === 1 ? props.menus[0] : null));
</script>
