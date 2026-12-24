<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The menus the till sells now, one tile each, in the place of the card while the « Menus » tab is open (22.12.2026): the name, the price, the -->
	<!-- //// dishes of today course by course, and what the menu asks (its days, its hours, its fewest guests), so that a waiter answers « what is in it? » without opening it. -->
	<div
		data-test="menu-grid"
		class="grid gap-2 sm:gap-3"
		style="grid-template-columns: repeat(auto-fill, minmax(min(240px, 100%), 1fr))"
	>
		<button
			v-for="menu in menus"
			:key="menu.name"
			type="button"
			data-test="menu-tile"
			class="flex flex-col gap-1.5 rounded-xl border border-gray-200 bg-white p-3 text-start touch-manipulation hover:border-amber-400 active:bg-amber-50"
			@click="emit('pick', menu)"
		>
			<span class="flex w-full items-baseline justify-between gap-2">
				<span class="text-sm font-bold text-gray-900">{{ menu.menu_name }}</span>
				<span class="flex-shrink-0 text-sm font-bold text-amber-600">{{ formatPrice(menu.price || 0) }}</span>
			</span>
			<span v-for="course in menu.courses || []" :key="course.course_name" class="text-xs leading-snug text-gray-700" data-test="menu-tile-course">
				<span class="font-semibold text-gray-500">{{ course.course_name }}</span>
				{{ (course.items || []).map((dish) => dish.item_name).join(" · ") }}
			</span>
			<span v-if="saidOf(menu)" class="text-[11px] text-gray-500" data-test="menu-served-line">{{ saidOf(menu) }}</span>
		</button>
	</div>
</template>

<script setup>
import { servedWords } from "@/utils/menuServed";

defineProps({
	menus: { type: Array, default: () => [] },
	formatPrice: { type: Function, default: (value) => String(value) },
});
const emit = defineEmits(["pick"]);

// What a menu says about itself: one price a guest, its days, its hours, its fewest guests
function saidOf(menu) {
	const names = [__("Mon"), __("Tue"), __("Wed"), __("Thu"), __("Fri"), __("Sat"), __("Sun")];
	const { days, hours } = servedWords(menu, names);
	return [
		menu.is_card_menu ? __("per guest") : "",
		days,
		hours,
		menu.min_guests > 1 ? __("from {0} guests", [menu.min_guests]) : "",
	]
		.filter(Boolean)
		.join(" · ");
}
</script>
