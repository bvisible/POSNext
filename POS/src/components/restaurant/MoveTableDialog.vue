<template>
	<!-- //// Neoffice — added file (no upstream equivalent). « Move the order of T3 to… » (asked on 20.12.2026: « ils se déplacent sur une autre table […] ça devient un deuxième ticket sur la table »):
	     the tables of the restaurant, the free ones first; a table that already holds a group says what the order becomes there (« T7.1 »), a table being cleaned is shown but not offered. -->
	<div
		data-test="move-table-dialog"
		role="dialog"
		aria-modal="true"
		:aria-label="title"
		class="fixed inset-0 z-[300] flex items-end justify-center bg-black/40 p-3 sm:items-center"
		@click.self="emit('cancel')"
		@keydown.esc.stop="emit('cancel')"
	>
		<div class="flex max-h-[85vh] w-full max-w-[460px] flex-col rounded-[16px] bg-[#FFFDF8] p-4 shadow-xl">
			<p data-test="move-table-title" class="m-0 text-[16px] font-bold leading-snug text-[#141414]">{{ title }}</p>
			<p class="m-0 mt-1 text-[13px] text-[#524B41]">{{ __("The kitchen is told. An occupied table gets it as a group of its own, with its own bill.") }}</p>
			<div class="mt-3 grid min-h-0 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3" data-test="move-table-list">
				<button
					v-for="option in options"
					:key="option.name"
					type="button"
					:data-test="`move-to-${option.name}`"
					:disabled="busy || option.cleaning"
					class="flex min-h-[56px] flex-col items-start justify-center rounded-[12px] border px-3 py-2 text-left disabled:opacity-40"
					:class="option.occupied ? 'border-[#D68A59] bg-[#FFF4EA]' : 'border-[#DCD4C7] bg-[#FFFDF8]'"
					@click="emit('pick', option.name)"
				>
					<span class="text-[16px] font-bold text-[#141414]">{{ option.label }}</span>
					<span class="text-[12px] text-[#524B41]">{{ option.hint }}</span>
				</button>
			</div>
			<button
				type="button"
				data-test="move-table-cancel"
				:disabled="busy"
				class="mt-3 min-h-[48px] rounded-[12px] border border-[#DCD4C7] bg-[#FFFDF8] px-3 text-[16px] font-bold text-[#141414]"
				@click="emit('cancel')"
			>
				{{ __("Cancel") }}
			</button>
		</div>
	</div>
</template>

<script setup>
import { computed } from "vue"

/**
 * from:   the table the order is at (its record name)
 * label:  how that table is called on the screen (« T3 »)
 * tables: the tables of the restaurant, as the floor plan holds them ({ name, table_name, status, notes_count })
 */
const props = defineProps({
	from: { type: String, default: "" },
	label: { type: String, default: "" },
	tables: { type: Array, default: () => [] },
	busy: { type: Boolean, default: false },
})
const emit = defineEmits(["pick", "cancel"])

const title = computed(() => __("Move the order of {0} to…", [props.label]))

// Free tables first, then the seated ones; the table the order is at is not offered, a table being cleaned is shown dimmed
const options = computed(() =>
	props.tables
		.filter((table) => table.name !== props.from)
		.map((table) => {
			// The groups a table holds are in its order summary (the floor plan's tile), none when nobody is seated; a table marked Occupied with no summary still holds one
			const groups = Number(table.order_summary?.notes_count) || (table.status === "Occupied" ? 1 : 0)
			const cleaning = ["Cleaning", "Paid"].includes(table.status) && groups === 0
			const occupied = groups > 0
			let hint = __("Free table")
			if (cleaning) hint = __("Being cleaned")
			else if (occupied) hint = __("Becomes {0}.{1}", [table.table_name || table.name, groups])
			return { name: table.name, label: table.table_name || table.name, hint, cleaning, occupied }
		})
		.sort((a, b) => Number(a.occupied) - Number(b.occupied) || String(a.label).localeCompare(String(b.label), undefined, { numeric: true })),
)
</script>
