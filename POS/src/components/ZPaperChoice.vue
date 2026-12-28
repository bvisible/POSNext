<!-- //// Neoffice — added file (no upstream equivalent). What the Z prints (22.12.2026): the sheet alone, or the sheet and the list of its tickets. -->
<!-- //// The same two cards as the window of the desk (pos_closing_shift.js, print_the_z), the drawing saying what comes out before it is printed. -->
<template>
	<div
		class="grid grid-cols-1 gap-2 sm:grid-cols-2"
		role="radiogroup"
		:aria-label="__('What to print')"
	>
		<button
			v-for="choice in choices"
			:key="String(choice.value)"
			type="button"
			role="radio"
			data-z-tickets
			:data-with="choice.value ? '1' : '0'"
			:aria-checked="modelValue === choice.value"
			:disabled="disabled"
			class="rounded-lg border-2 bg-white p-2.5 text-start transition-colors disabled:cursor-not-allowed disabled:opacity-50"
			:class="
				modelValue === choice.value
					? 'border-gray-900'
					: 'border-gray-200 hover:border-gray-400'
			"
			@click="$emit('update:modelValue', choice.value)"
		>
			<svg
				viewBox="0 0 120 74"
				class="mb-2 hidden h-20 w-full rounded bg-gray-100 sm:block"
				:class="plainWhenShort ? '[@media(max-height:800px)]:!hidden' : ''"
				aria-hidden="true"
			>
				<g
					v-for="(page, index) in choice.pages"
					:key="index"
					:transform="`translate(${page.x} 6)`"
				>
					<rect width="46" height="62" rx="2.5" class="fill-white stroke-gray-300" />
					<rect
						v-for="(line, at) in page.lines"
						:key="at"
						x="6"
						:y="line[0]"
						:width="line[1]"
						:height="line[2]"
						rx="1"
						class="fill-gray-300"
					/>
				</g>
			</svg>
			<span class="block text-sm font-semibold text-gray-900">{{ choice.label }}</span>
			<span class="block text-xs text-gray-600">{{ choice.text }}</span>
		</button>
	</div>
</template>

<script setup>
defineProps({
	modelValue: { type: Boolean, default: false },
	disabled: { type: Boolean, default: false },
	// In a page that must hold on a tablet: the words alone where the screen is short (28.12.2026)
	plainWhenShort: { type: Boolean, default: false },
});
defineEmits(["update:modelValue"]);

// The lines drawn on a page, as [top, width, height]
const SHEET = [
	[7, 22, 3],
	[14, 34, 8],
	[27, 34, 1.6],
	[32, 34, 1.6],
	[40, 15, 1.6],
	[45, 15, 1.6],
	[50, 15, 1.6],
];
const LIST = [8, 14, 20, 26, 32, 38, 44, 50].map((top) => [top, 34, 1.6]);

const choices = [
	{
		value: false,
		label: __("Without the tickets"),
		text: __("One page: totals, cash drawer, payments, VAT"),
		pages: [{ x: 37, lines: SHEET }],
	},
	{
		value: true,
		label: __("With the tickets"),
		text: __("The same page, then the list of the tickets"),
		pages: [
			{ x: 58, lines: LIST },
			{ x: 22, lines: SHEET },
		],
	},
];
</script>
