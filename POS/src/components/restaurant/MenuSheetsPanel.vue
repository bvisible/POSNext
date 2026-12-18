<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The « Sheets » tab of the menu designer: which groups of -->
	<!-- //// the card stand on which printed page, how full each page is, and in how many columns it is set. The server -->
	<!-- //// estimates the fill (menu_sheets.py) so the page and the PDF agree; this panel only moves groups about. -->
	<!-- //// Asked 18.12.2026: « on a des boissons, le vin et la bière ça va ensemble […] il faut vraiment faire ces -->
	<!-- //// rubriques qui soient ensemble », and the columns of each page. -->
	<div class="h-full flex flex-col bg-white" data-test="menu-sheets-panel">
		<div class="px-4 py-3 border-b bg-gradient-to-r from-purple-50 to-indigo-50 flex-shrink-0 flex items-center justify-between gap-2">
			<h3 class="font-bold text-sm text-gray-800">{{ __("Sheets") }}</h3>
			<button
				type="button"
				class="px-3 py-1.5 text-xs rounded-lg border border-gray-300 bg-white hover:border-gray-400"
				data-test="sheets-propose"
				:title="__('Pack the groups in the card\'s own order, a sheet after the other')"
				@click="$emit('update:sheets', [])"
			>
				{{ __("Suggest") }}
			</button>
		</div>

		<div class="flex-1 overflow-y-auto p-3 space-y-3">
			<p class="text-[11px] text-gray-500">
				{{ __("One sheet is one printed page. Drag a group onto another sheet, or use the arrows.") }}
			</p>

			<div
				v-for="(sheet, si) in sheets"
				:key="si"
				class="rounded-xl border bg-gray-50 p-2"
				:class="sheet.overflow ? 'border-red-300' : 'border-gray-200'"
				data-test="menu-sheet"
				@dragover.prevent
				@drop.prevent="drop(si, sheet.groups.length)"
			>
				<div class="flex items-center justify-between gap-2 mb-1.5">
					<span class="text-xs font-semibold text-gray-700">{{ __("Sheet {0}", [si + 1]) }}</span>
					<div class="flex gap-1" :title="__('Columns')">
						<button
							v-for="n in 3"
							:key="n"
							type="button"
							class="w-7 h-6 text-[11px] rounded-md border transition-colors"
							:class="
								sheet.columns === n
									? 'bg-purple-100 border-purple-400 text-purple-700'
									: 'border-gray-200 bg-white hover:border-gray-300'
							"
							:data-test="`sheet-${si}-columns-${n}`"
							@click="setColumns(si, n)"
						>
							{{ n }}
						</button>
					</div>
				</div>

				<div class="h-2 rounded-full bg-gray-200 overflow-hidden" data-test="sheet-gauge">
					<div
						class="h-full rounded-full"
						:class="sheet.overflow ? 'bg-red-500' : 'bg-purple-500'"
						:style="{ width: Math.min(sheet.fill, 100) + '%' }"
					></div>
				</div>
				<p
					class="mt-1 text-[11px]"
					:class="sheet.overflow ? 'text-red-600 font-semibold' : 'text-gray-500'"
					data-test="sheet-fill"
				>
					{{ sheet.fill }} %
					<template v-if="sheet.overflow">
						· {{ __("Too full: this page would run over onto another one") }}
					</template>
				</p>

				<ul class="mt-2 space-y-1">
					<li
						v-for="(label, gi) in sheet.groups"
						:key="label"
						draggable="true"
						class="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-white border border-gray-200 text-sm cursor-grab"
						data-test="sheet-group"
						:data-group="label"
						@dragstart="dragged = { si, gi }"
						@dragend="dragged = null"
						@dragover.prevent
						@drop.stop.prevent="drop(si, gi)"
					>
						<span class="flex-1 truncate">
							{{ label }}
							<span v-if="parentOf(label)" class="text-[10px] text-gray-400"> · {{ parentOf(label) }}</span>
						</span>
						<button
							type="button"
							class="px-1 text-gray-400 hover:text-red-600"
							:title="__('Do not print this group')"
							data-test="group-hide"
							@click="emit('update:hidden', [...hidden, label])"
						>
							✕
						</button>
						<button
							type="button"
							class="px-1 text-gray-400 hover:text-gray-700 disabled:opacity-30"
							:disabled="si === 0 && gi === 0"
							:title="__('Up')"
							data-test="group-up"
							@click="stepUp(si, gi)"
						>
							▲
						</button>
						<button
							type="button"
							class="px-1 text-gray-400 hover:text-gray-700 disabled:opacity-30"
							:disabled="si === sheets.length - 1 && sheet.groups.length === 1"
							:title="__('Down')"
							data-test="group-down"
							@click="stepDown(si, gi)"
						>
							▼
						</button>
					</li>
				</ul>
			</div>

			<div
				class="rounded-xl border border-dashed border-gray-300 p-3 text-center text-[11px] text-gray-400"
				data-test="sheet-new"
				@dragover.prevent
				@drop.prevent="drop(sheets.length, 0)"
			>
				{{ __("Drop a group here to start a new sheet") }}
			</div>

			<div v-if="hidden.length" class="rounded-xl border border-gray-200 bg-gray-50 p-2" data-test="sheets-hidden">
				<p class="text-xs font-semibold text-gray-700 mb-1.5">{{ __("Not printed") }}</p>
				<ul class="space-y-1">
					<li
						v-for="label in hidden"
						:key="label"
						class="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-white border border-gray-200 text-sm"
						data-test="hidden-group"
					>
						<span class="flex-1 truncate text-gray-500">{{ label }}</span>
						<button
							type="button"
							class="px-2 text-xs text-purple-700 hover:underline"
							data-test="group-show"
							@click="emit('update:hidden', hidden.filter((l) => l !== label))"
						>
							{{ __("Print again") }}
						</button>
					</li>
				</ul>
			</div>
		</div>
	</div>
</template>

<script setup>
import { computed, ref } from "vue";

//// What the server says of the card's sheets (get_menu_sheets): { sheets: [{ columns, fill, overflow, groups: [label] }], groups: [{ label, parent }] }
const props = defineProps({
	summary: { type: Object, default: () => ({ sheets: [], groups: [] }) },
});
const emit = defineEmits(["update:sheets", "update:hidden"]);

const dragged = ref(null);
const sheets = computed(() => props.summary?.sheets || []);
const parents = computed(() => Object.fromEntries((props.summary?.groups || []).map((g) => [g.label, g.parent])));
const parentOf = (label) => parents.value[label] || "";
// The groups the restaurant leaves off the printed card
const hidden = computed(() => props.summary?.hidden || []);

// The arrangement as the server will read it back: sheets of group labels, each with its columns; empty sheets vanish
function commit(next) {
	emit(
		"update:sheets",
		next.filter((s) => s.groups.length).map((s) => ({ groups: [...s.groups], columns: s.columns })),
	);
}
const model = () => sheets.value.map((s) => ({ groups: [...s.groups], columns: s.columns }));

// Take the group at (from, gi) and put it in sheet `to` before position `pos` (`to` one past the last sheet opens a new one)
function move(from, gi, to, pos) {
	const next = model();
	const [label] = next[from].groups.splice(gi, 1);
	if (to === next.length) next.push({ groups: [], columns: next[from].columns });
	if (from === to && pos > gi) pos -= 1;
	next[to].groups.splice(pos, 0, label);
	commit(next);
}

function drop(to, pos) {
	const from = dragged.value;
	dragged.value = null;
	if (!from) return;
	move(from.si, from.gi, to, pos);
}

function stepUp(si, gi) {
	if (gi > 0) move(si, gi, si, gi - 1);
	else if (si > 0) move(si, gi, si - 1, sheets.value[si - 1].groups.length);
}

function stepDown(si, gi) {
	const sheet = sheets.value[si];
	if (gi < sheet.groups.length - 1) move(si, gi, si, gi + 2);
	else if (si < sheets.value.length - 1) move(si, gi, si + 1, 0);
	else if (sheet.groups.length > 1) move(si, gi, sheets.value.length, 0);
}

function setColumns(si, n) {
	const next = model();
	next[si].columns = n;
	commit(next);
}
</script>
