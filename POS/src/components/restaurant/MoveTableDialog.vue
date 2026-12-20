<template>
	<!-- //// Neoffice — added file (no upstream equivalent). « Move the order of T3 to… » (asked on 20.12.2026: « ils se déplacent sur une autre table […] ça devient un deuxième ticket sur la table »,
	     then: « plus grand, avec le choix liste ou plan de table […] avec la liste, la même présentation que le système normal »). A wide window, so a drawer docked at the right (design system §6.18),
	     with the floor plan of the room (the tables as the waiter knows them) or the list of the till (its own cards). A table that already holds a group says what the order becomes there (« T7.1 »);
	     a table being cleaned is shown but not offered. -->
	<div
		data-test="move-table-dialog"
		role="dialog"
		aria-modal="true"
		:aria-label="title"
		class="fixed inset-0 z-[300] flex justify-end"
		@keydown.esc.stop="emit('cancel')"
	>
		<div class="absolute inset-0 bg-black/30" @click="emit('cancel')"></div>
		<div
			class="relative flex h-full flex-col bg-[#FFFDF8] shadow-2xl"
			data-move-shell
			style="width: min(100vw, clamp(760px, 67vw, 960px)); border-radius: 20px 0 0 20px"
		>
			<div class="flex items-start justify-between gap-3 px-5 pt-4 pb-3">
				<div class="min-w-0">
					<p class="m-0 text-[11px] font-semibold uppercase tracking-wide text-[#6F665A]">{{ __("Move", null, "Table order") }}</p>
					<p data-test="move-table-title" class="m-0 text-[20px] font-bold leading-tight text-[#141414]">{{ title }}</p>
					<p class="m-0 mt-1 text-[13px] text-[#524B41]">{{ __("The kitchen is told. An occupied table gets it as a group of its own, with its own bill.") }}</p>
				</div>
				<div class="flex shrink-0 items-center gap-2">
					<div class="inline-flex overflow-hidden rounded-[10px] border border-[#DCD4C7]" role="group">
						<button
							v-for="mode in VIEWS"
							:key="mode"
							type="button"
							:data-test="`move-view-${mode}`"
							class="min-h-[40px] px-3 text-sm font-semibold"
							:class="view === mode ? 'bg-[#141414] text-white' : 'bg-white text-[#141414]'"
							@click="setView(mode)"
						>
							{{ mode === "plan" ? __("Plan", null, "Floor plan view") : __("List") }}
						</button>
					</div>
					<button
						type="button"
						data-test="move-table-close"
						class="flex h-10 w-10 items-center justify-center rounded-[10px] text-[#141414] hover:bg-[#F6F3ED]"
						:aria-label="__('Cancel')"
						:disabled="busy"
						@click="emit('cancel')"
					>
						<svg class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
					</button>
				</div>
			</div>

			<!-- The rooms: one chip each, as the floor plan and the list have them -->
			<div v-if="rooms.length > 1" class="flex flex-wrap gap-2 px-5 pb-3" data-test="move-rooms">
				<button
					v-for="room in rooms"
					:key="room.name"
					type="button"
					:data-test="`move-room-${room.name}`"
					class="min-h-[36px] rounded-full border px-3 text-sm font-semibold"
					:class="shownRoom === room.name ? 'border-[#141414] bg-[#141414] text-white' : 'border-[#DCD4C7] bg-white text-[#141414]'"
					@click="room_ = room.name"
				>
					{{ room.label }}
				</button>
			</div>

			<div class="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
				<!-- The plan: the tables where the room draws them, scaled to the width of the window -->
				<div v-if="view === 'plan'" ref="planRef" data-test="move-plan" class="relative w-full overflow-hidden rounded-[14px] border border-[#ECE7DE] bg-[#F6F3EC]" :style="{ height: `${planHeight}px` }">
					<button
						v-for="option in planTables"
						:key="option.name"
						type="button"
						:data-test="`move-to-${option.name}`"
						:disabled="busy || option.cleaning"
						class="absolute flex flex-col items-center justify-center overflow-hidden border-2 px-1 text-center leading-tight disabled:opacity-40"
						:class="option.tone"
						:style="option.style"
						@click="emit('pick', option.name)"
					>
						<span class="max-w-full break-words text-[14px] font-bold text-[#141414]">{{ option.label }}</span>
						<span class="max-w-full break-words text-[11px] text-[#524B41]">{{ option.hint }}</span>
					</button>
					<p v-if="!planTables.length" class="absolute inset-0 m-0 flex items-center justify-center text-sm text-[#6F665A]">{{ __("No table in this room") }}</p>
				</div>

				<!-- The list: the cards of the till's own list, a tap picks the table -->
				<div v-else data-test="move-list" class="grid gap-2 sm:grid-cols-2">
					<div
						v-for="entry in listEntries"
						:key="entry.table.name"
						:data-test="`move-to-${entry.table.name}`"
						:class="entry.cleaning || busy ? 'pointer-events-none opacity-40' : ''"
					>
						<TableCard :entry="entry" :room-code="''" @open="emit('pick', entry.table.name)" />
						<p v-if="entry.hint" class="m-0 ps-1 pt-0.5 text-[12px] text-[#6F665A]">{{ entry.hint }}</p>
					</div>
				</div>
			</div>

			<div class="flex justify-end border-t border-[#ECE7DE] px-5 py-3">
				<button
					type="button"
					data-test="move-table-cancel"
					:disabled="busy"
					class="min-h-[48px] rounded-[12px] border border-[#DCD4C7] bg-white px-5 text-[16px] font-bold text-[#141414]"
					@click="emit('cancel')"
				>
					{{ __("Cancel") }}
				</button>
			</div>
		</div>
	</div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue"
import TableCard from "@/components/restaurant/TableCard.vue"
import { ALL_ROOMS, tablesOfTheService } from "@/utils/tablesOfTheService"

/**
 * from:   the table the order is at (its record name)
 * label:  how that table is called on the screen (« T3 »)
 * tables: the tables of the restaurant, as the floor plan holds them (name, table_name, area, status, pos_x, pos_y, width, height, shape, order_summary)
 * areas:  the rooms of the plan, in its order
 */
const props = defineProps({
	from: { type: String, default: "" },
	label: { type: String, default: "" },
	tables: { type: Array, default: () => [] },
	areas: { type: Array, default: () => [] },
	busy: { type: Boolean, default: false },
	siteTimezone: { type: String, default: "" },
})
const emit = defineEmits(["pick", "cancel"])

const VIEWS = ["plan", "list"]
const VIEW_KEY = "pos_move_table_view"
const title = computed(() => __("Move the order of {0} to…", [props.label]))

// The waiter's last choice stays: the plan is the first one he sees
const view = ref("plan")
try {
	const kept = globalThis.localStorage?.getItem(VIEW_KEY)
	if (VIEWS.includes(kept)) view.value = kept
} catch {
	// no storage: the plan
}
function setView(mode) {
	view.value = mode
	try {
		globalThis.localStorage?.setItem(VIEW_KEY, mode)
	} catch {
		// nothing to keep
	}
}

// What a table holds: the groups of its order summary, none when nobody is seated; a table marked Occupied with no summary still holds one
function groupsOf(table) {
	return Number(table.order_summary?.notes_count) || (table.status === "Occupied" ? 1 : 0)
}
function isBeingCleaned(table) {
	return ["Cleaning", "Paid"].includes(table.status) && groupsOf(table) === 0
}
function hintOf(table) {
	if (isBeingCleaned(table)) return __("Being cleaned")
	const groups = groupsOf(table)
	if (groups > 0) return __("Becomes {0}.{1}", [table.table_name || table.name, groups])
	return __("Free table")
}

const others = computed(() => props.tables.filter((table) => table.name !== props.from))

// The rooms, and the one shown: the room of the table the order leaves, else the first
const rooms = computed(() => props.areas.map((area) => ({ name: area.name, label: area.area_name || area.name })))
const room_ = ref("")
const shownRoom = computed(() => {
	if (rooms.value.some((room) => room.name === room_.value)) return room_.value
	const here = props.tables.find((table) => table.name === props.from)?.area
	if (rooms.value.some((room) => room.name === here)) return here
	return rooms.value[0]?.name || ""
})

const TONES = {
	Empty: "border-green-500 bg-green-100 hover:border-green-600",
	Occupied: "border-red-400 bg-red-100 hover:border-red-500",
	Reserved: "border-yellow-300 bg-yellow-50 hover:border-yellow-400",
	Paid: "border-blue-300 bg-blue-50 hover:border-blue-400",
	Cleaning: "border-emerald-300 bg-emerald-50",
}

// The plan: the room's tables at their own places, the whole drawing scaled to the width of the window
const planRef = ref(null)
const planWidth = ref(0)
function measure() {
	planWidth.value = planRef.value?.clientWidth || 0
}
onMounted(() => {
	measure()
	globalThis.addEventListener?.("resize", measure)
})
onBeforeUnmount(() => globalThis.removeEventListener?.("resize", measure))

const inRoom = computed(() =>
	others.value.filter((table) => !rooms.value.length || table.area === shownRoom.value),
)
const bounds = computed(() => {
	const all = props.tables.filter((table) => !rooms.value.length || table.area === shownRoom.value)
	return {
		width: Math.max(1, ...all.map((table) => (table.pos_x || 0) + (table.width || 100))),
		height: Math.max(1, ...all.map((table) => (table.pos_y || 0) + (table.height || 100))),
	}
})
const scale = computed(() => {
	const wide = planWidth.value || 800
	return Math.min(1.4, Math.max(0.3, (wide - 16) / bounds.value.width))
})
const planHeight = computed(() => Math.max(240, Math.round(bounds.value.height * scale.value) + 16))
const planTables = computed(() =>
	inRoom.value.map((table) => {
		const k = scale.value
		const cleaning = isBeingCleaned(table)
		return {
			name: table.name,
			label: table.table_name || table.name,
			hint: hintOf(table),
			cleaning,
			tone: TONES[table.status] || TONES.Empty,
			style: {
				left: `${Math.round((table.pos_x || 0) * k) + 8}px`,
				top: `${Math.round((table.pos_y || 0) * k) + 8}px`,
				width: `${Math.max(56, Math.round((table.width || 100) * k))}px`,
				height: `${Math.max(48, Math.round((table.height || 100) * k))}px`,
				borderRadius: table.shape === "Round" ? "50%" : "0.75rem",
			},
		}
	}),
)

// The list: the till's own cards, the tables with something going on first, then the others, as the list of the floor says it
const listEntries = computed(() => {
	const model = tablesOfTheService({
		tables: others.value,
		areas: props.areas,
		now: new Date(),
		timezone: props.siteTimezone,
		room: rooms.value.length ? shownRoom.value : ALL_ROOMS,
	})
	const entries = [...model.busy, ...model.others]
	return entries.map((entry) => ({ ...entry, cleaning: isBeingCleaned(entry.table), hint: hintOf(entry.table) }))
})
</script>
