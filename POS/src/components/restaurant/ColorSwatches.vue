<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The colour choice of the card editor (asked on 20.12.2026: « un choix de couleur un peu plus important »): the 14 hues of the palette in three
	     //// tones, light, medium and deep, a colour of one's own, and a way to give the colour up. Used for the colour of a dish and for the colour of a family, in the dish drawer and in the one that
	     //// creates a dish. -->
	<div data-color-swatches>
		<div class="grid gap-1" :style="{ gridTemplateColumns: `repeat(${hues.length}, minmax(0, 1fr))`, maxWidth: `${hues.length * 30}px` }" role="group" :aria-label="label">
			<template v-for="tone in 3" :key="tone">
				<button
					v-for="hue in hues"
					:key="hue.name + tone"
					type="button"
					data-swatch
					:data-color="hue.tones[tone - 1]"
					:aria-pressed="same(hue.tones[tone - 1])"
					:title="__(hue.name)"
					class="aspect-square w-full rounded-md border-2 transition-transform duration-100"
					:class="same(hue.tones[tone - 1]) ? 'border-gray-900 scale-110 ring-2 ring-offset-1 ring-gray-400 z-10' : 'border-transparent hover:scale-110'"
					:style="{ backgroundColor: hue.tones[tone - 1] }"
					@click="pick(hue.tones[tone - 1])"
				/>
			</template>
		</div>
		<div class="mt-1.5 flex flex-wrap items-center gap-2">
			<!-- A colour of one's own: the browser's own colour picker, written back as a strict #RRGGBB -->
			<label
				data-color-custom
				class="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-gray-300 px-2 py-1 text-xs text-gray-600 hover:bg-gray-50"
				:class="custom ? 'border-gray-900 text-gray-900' : ''"
			>
				<span class="inline-block h-4 w-4 rounded border border-gray-300" :style="{ backgroundColor: custom ? current : 'transparent' }"></span>
				{{ __("Other colour") }}
				<input type="color" class="sr-only" :value="current || '#EF4444'" @input="pick($event.target.value)" />
			</label>
			<span v-if="custom" class="text-xs tabular-nums text-gray-500" data-color-hex>{{ current }}</span>
			<button
				v-if="current && clearable"
				type="button"
				data-color-clear
				class="inline-flex items-center gap-1 rounded-md border border-dashed border-gray-300 px-2 py-1 text-xs text-gray-500 hover:text-gray-800"
				:title="clearTitle || __('Clear color')"
				@click="emit('update:modelValue', '')"
			>
				<svg class="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" /></svg>
				{{ clearLabel || __("None") }}
			</button>
		</div>
	</div>
</template>

<script setup>
import { computed } from "vue"
import { ITEM_COLOR_HUES, isInPalette, normalizeColor } from "@/utils/itemColors"

const props = defineProps({
	modelValue: { type: String, default: "" },
	// What the group of swatches is for, read by a screen reader
	label: { type: String, default: "" },
	// A colour may be given up (the dish then takes its family's; the family then takes its parent's)
	clearable: { type: Boolean, default: true },
	clearLabel: { type: String, default: "" },
	clearTitle: { type: String, default: "" },
})
const emit = defineEmits(["update:modelValue"])

const hues = ITEM_COLOR_HUES
const current = computed(() => normalizeColor(props.modelValue))
// A colour that is not one of the swatches was typed by hand
const custom = computed(() => Boolean(current.value) && !isInPalette(current.value))
const same = (hex) => current.value === hex.toUpperCase()

// The swatch touched is the colour, touched twice as well: a second touch used to give it up without a word, and a double touch saved nothing (asked on 23.12.2026). It is given up by its own button.
function pick(hex) {
	const value = normalizeColor(hex)
	if (value && value !== current.value) emit("update:modelValue", value)
}
</script>
