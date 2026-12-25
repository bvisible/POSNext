<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The station that comes after another in a flow (asked on 22.12.2026: "all of a sudden I want to add something in the middle"; built on
	     25.12): one of the restaurant, or one made on the spot, without leaving the flow being drawn. -->
	<div data-next-chooser role="group" :aria-label="title" class="flex flex-wrap items-center gap-2 rounded-[10px] border border-dashed border-black/30 bg-[#FAF6EE] p-2 dark:border-[rgba(255,251,245,0.24)] dark:bg-transparent" @keydown.esc.stop="emit('close')">
		<p class="m-0 text-[13px] font-bold">{{ title }}</p>
		<button v-for="station in stations" :key="station.name" type="button" data-next-station :data-name="station.name" :disabled="busy" :class="CHIP" @click="emit('choose', station)">
			<span class="h-2.5 w-2.5 shrink-0 rounded-full" :style="{ background: station.color || '#16A34A' }" aria-hidden="true" />
			<span class="truncate">{{ station.label }}</span>
		</button>
		<form data-next-form class="flex items-center gap-2" @submit.prevent="add">
			<input v-model="name" data-next-name maxlength="100" :aria-label="__('New station')" :placeholder="__('New station')" class="min-h-target w-[170px] rounded-[10px] border border-black/15 bg-white px-3 py-0 text-[14px] dark:border-[rgba(255,251,245,0.14)] dark:bg-[#14161b]" />
			<button type="submit" data-next-add :disabled="busy || !name.trim()" :class="CHIP">{{ __("Add") }}</button>
		</form>
		<button type="button" data-next-close :aria-label="__('Cancel')" :title="__('Cancel')" class="min-h-target min-w-target rounded-[8px] text-[16px] text-[#524B41] hover:bg-black/5 dark:text-ds-sand-300" @click="emit('close')">×</button>
	</div>
</template>

<script setup>
import { computed, ref } from "vue"

// `after`: the name of the station it comes after; `stations`: those of the restaurant that can (utils/serviceFlowDraft.js, `mayTakeOver`)
const props = defineProps({ after: { type: String, required: true }, stations: { type: Array, default: () => [] }, busy: Boolean })
const emit = defineEmits(["choose", "create", "close"])

const CHIP =
	"inline-flex min-h-target max-w-[220px] shrink-0 items-center gap-1.5 rounded-[10px] border border-black/15 bg-white px-3 text-[14px] font-medium touch-manipulation hover:bg-black/5 disabled:opacity-40 dark:border-[rgba(255,251,245,0.14)] dark:bg-transparent"
const title = computed(() => __("Which station comes after {0}?", [props.after]))
const name = ref("")
const add = () => name.value.trim() && emit("create", name.value.trim())
</script>
