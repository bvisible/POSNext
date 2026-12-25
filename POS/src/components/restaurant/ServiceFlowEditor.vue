<template>
	<!-- //// Neoffice — added file (no upstream equivalent). « Stations and flows » (asked on 21.12.2026, several named flows on 22.12.2026): the way of an order drawn from left to right, as the
	     mock-up of 22.12.2026 shows it — where the order is taken, who prepares, how it is told ready, where it arrives. The flows are tabs; one is drawn, tried, then saved: nothing is written
	     before the ink button. The stations of the restaurant stand under it: what they prepare is theirs, the way of a dish is only here.
	     25.12.2026: the steps of a station are chips of its row, and a station may hand its dishes on to another one, drawn under it, with a way to put one more between the two. The list of
	     workflows and the box « One tap » of the station left with it: one place says how a dish walks. A station may also see nothing of what is typed at a counter: whoever rings it up makes it. -->
	<div
		v-if="show"
		data-service-flow
		role="dialog"
		aria-modal="true"
		:aria-label="__('Stations and flows')"
		class="fixed inset-0 z-[300] flex justify-end bg-black/40"
		@click.self="close"
	>
		<div class="flex h-full w-full max-w-[1240px] flex-col bg-[#FFFDF8] text-[#141414] shadow-xl dark:bg-[#14161b] dark:text-ds-paper sm:m-3 sm:h-[calc(100%-1.5rem)] sm:rounded-[16px]">
			<header class="flex shrink-0 items-start justify-between gap-3 px-5 pb-3 pt-4">
				<div class="min-w-0">
					<p class="m-0 text-[13px] font-bold uppercase leading-snug tracking-wide" :class="MUTED">{{ __("Restaurant") }}</p>
					<h2 class="m-0 text-[20px] font-bold leading-tight">{{ __("Stations and flows") }}</h2>
				</div>
				<button type="button" data-flow-close :aria-label="__('Close')" class="min-h-target min-w-target shrink-0 rounded-[10px] hover:bg-black/5" :class="MUTED" @click="close">
					<svg class="mx-auto h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" /></svg>
				</button>
			</header>

			<!-- The flows as tabs; they wait while a draft has changes -->
			<nav class="flex shrink-0 items-center gap-2 overflow-x-auto border-b px-5 pb-3" :class="LINE">
				<button
					v-for="flow in screen.flows"
					:key="flow.name"
					type="button"
					data-flow-tab
					:aria-pressed="String(draft.name === flow.name)"
					:disabled="changed && draft.name !== flow.name"
					:title="changed && draft.name !== flow.name ? __('Save or cancel your changes first') : flow.flow_name"
					:class="[CHIP, draft.name === flow.name ? ON : OFF]"
					@click="select(flow)"
				>
					<span class="h-2 w-2 shrink-0 rounded-full" :class="flow.is_active ? 'bg-[#F55D1A]' : 'bg-gray-300'" aria-hidden="true" />
					<span class="truncate">{{ flow.flow_name }}</span>
				</button>
				<button type="button" data-flow-new :disabled="changed" :class="ADD" @click="startNew(null)">+ {{ __("New flow") }}</button>
			</nav>

			<div class="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
				<p v-if="loading" class="m-0 text-[14px]" :class="MUTED">{{ __("Loading...") }}</p>
				<template v-else>
					<ul v-if="problems.length" data-flow-problems class="m-0 list-none space-y-1 rounded-[10px] border border-red-200 bg-red-50 px-4 py-3 text-[14px] text-red-700 dark:border-red-900 dark:bg-transparent dark:text-ds-danger">
						<li v-for="problem in problems" :key="problem.text">{{ problem.text }}</li>
					</ul>

					<div class="flex flex-wrap items-end gap-3">
						<label class="block min-w-[220px] flex-1">
							<span class="mb-1 block text-[13px] font-bold" :class="MUTED">{{ __("Name of the flow") }}</span>
							<input v-model="draft.flow_name" data-flow-name maxlength="100" :placeholder="__('Terrace, Takeaway, Brunch…')" :class="FIELD" class="w-full" />
						</label>
						<label v-if="!draft.is_default" class="flex min-h-target items-center gap-2 text-[15px] font-medium">
							<input v-model="draft.is_active" data-flow-active type="checkbox" class="h-5 w-5" />{{ __("In service") }}
						</label>
						<button v-if="draft.name" type="button" data-flow-copy :disabled="changed" :class="QUIET" @click="startNew(saved)">{{ __("Copy this flow") }}</button>
						<button v-if="draft.name && !draft.is_default" type="button" data-flow-delete :class="QUIET" @click="removeFlow">{{ __("Delete") }}</button>
					</div>

					<!-- The flow, from left to right -->
					<div data-flow-schema class="grid grid-cols-1 items-start gap-4 xl:grid-cols-[1fr_auto_3.6fr_auto_1fr]">
						<section :class="PANEL" data-flow-orders>
							<h3 :class="HEAD"><b :class="NUMBER">1</b>{{ __("Where the order is taken") }}</h3>
							<p v-if="draft.is_default" class="m-0 text-[14px]">{{ __("Every order no other flow takes.") }}</p>
							<template v-else>
								<div class="flex flex-wrap gap-2" role="radiogroup" :aria-label="__('Kind of order')">
									<button v-for="kind in KINDS" :key="kind.value" type="button" role="radio" :aria-checked="String(draft.order_type === kind.value)" :data-kind="kind.value" :class="[CHIP, draft.order_type === kind.value ? ON : OFF]" @click="draft.order_type = kind.value">
										{{ kind.label() }}
									</button>
								</div>
								<template v-if="screen.tills.length > 1">
									<p class="mb-1.5 mt-3 text-[13px] font-bold" :class="MUTED">{{ __("Tills") }} · {{ draft.tills.length ? draft.tills.length : __("All") }}</p>
									<div class="flex flex-wrap gap-2">
										<button v-for="till in screen.tills" :key="till.name" type="button" :data-till="till.name" :aria-pressed="String(draft.tills.includes(till.name))" :class="[CHIP, draft.tills.includes(till.name) ? ON : OFF]" @click="toggle(draft.tills, till.name)">
											{{ till.label }}
										</button>
									</div>
								</template>
							</template>
						</section>

						<span :class="ARROW" aria-hidden="true">→</span>

						<section :class="PANEL">
							<div class="hidden grid-cols-[1fr_1.5fr] gap-3 md:grid">
								<h3 :class="HEAD"><b :class="NUMBER">2</b>{{ __("Who prepares") }}</h3>
								<h3 :class="HEAD"><b :class="NUMBER">3</b>{{ __("The steps, then when it is ready") }}</h3>
							</div>
							<p v-if="!draft.stations.length" data-flow-empty class="m-0 text-[14px]" :class="MUTED">{{ __("No station: the dishes of this flow are served as they are, with no ticket.") }}</p>
							<div v-for="(row, at) in draft.stations" :key="`${draft.name}:${row.station}`" class="mb-2" :class="isUnder(draft, at) ? 'ms-6' : ''">
								<div data-flow-station :data-station="row.station" class="space-y-2 rounded-[10px] border bg-white px-3 py-2 dark:bg-transparent" :class="[LINE, stationOf(row.station).active ? '' : 'opacity-50']">
									<div class="grid grid-cols-1 items-center gap-x-3 gap-y-2 md:grid-cols-[1fr_1.5fr]">
										<div class="flex min-w-0 items-center gap-2">
											<span class="h-9 w-1.5 shrink-0 rounded-full" :style="{ background: stationOf(row.station).color || '#F97316' }" aria-hidden="true" />
											<div class="min-w-0 flex-1">
												<p class="m-0 truncate text-[15px] font-bold">{{ stationOf(row.station).label }}</p>
												<p class="m-0 truncate text-[12px]" :class="MUTED" :title="workOf(row)">{{ stationOf(row.station).active ? workOf(row) : __("Out of service") }}</p>
											</div>
											<!-- A station drawn under the one that feeds it follows it: it has no place of its own to be moved to -->
											<template v-if="!isUnder(draft, at)">
												<button type="button" data-station-up :disabled="at === 0" :aria-label="__('Before')" :class="ICON" @click="moveStation(draft, at, -1)">↑</button>
												<button type="button" data-station-down :disabled="groupEnd(draft, at) === draft.stations.length" :aria-label="__('After')" :class="ICON" @click="moveStation(draft, at, 1)">↓</button>
											</template>
											<button type="button" data-station-off :aria-label="__('Take out of this flow')" :title="__('Take out of this flow: the dishes it already holds are finished there, then go on.')" :class="ICON" @click="removeStation(draft, at)">×</button>
										</div>
										<p v-if="stationOf(row.station).paper_only" data-on-paper class="m-0 text-[13px]" :class="MUTED" :title="__('Its tickets are printed: no screen asks for a step there, nor says when a dish is done.')">{{ __("On paper") }}</p>
										<StationSteps v-else-if="row.steps" :steps="row.steps" :label="stationOf(row.station).label" @change="(steps) => (row.steps = steps)" />
									</div>
									<!-- Under the steps, over the whole card: the four ways stand on one line -->
									<div class="flex flex-wrap items-center gap-2" role="radiogroup" :aria-label="__('When it is ready')">
										<span class="font-bold text-[#F55D1A]" aria-hidden="true">→</span>
										<button v-for="mode in MODES" :key="mode.value" type="button" role="radio" :aria-checked="String(row.ready === mode.value)" :data-ready="mode.value" :title="mode.hint()" :disabled="!possible(mode.value, row)" :class="[CHIP, '!px-2.5 !text-[13px]', row.ready === mode.value ? ON : OFF]" @click="choose(row, mode.value)">
											{{ mode.label() }}
										</button>
										<select v-if="row.ready === READY.pass && passes.length > 1" v-model="row.via" data-station-pass :aria-label="__('Pass')" :class="FIELD">
											<option v-for="pass in passes" :key="pass.name" :value="pass.name">{{ pass.label }}</option>
										</select>
									</div>
									<label v-if="counters && isOrderedFor(draft, stationOf(row.station))" class="flex min-h-target w-fit cursor-pointer items-center gap-2 text-[14px] font-medium touch-manipulation" :title="counterHint">
										<input v-model="row.served_at_counter" data-served-at-counter type="checkbox" :true-value="1" :false-value="0" class="h-5 w-5" />{{ __("At the counter, served on the spot") }}
									</label>
									<NextStation v-if="choosing === row.station && row.ready !== READY.station" :after="stationOf(row.station).label" :stations="mayTakeOver(draft, at, screen.stations)" :busy="busy" @choose="(station) => goOn(row, station)" @create="(name) => makeNext(row, name)" @close="choosing = null" />
								</div>
								<div v-if="row.ready === READY.station" data-flow-next class="flex flex-wrap items-center gap-2 ps-3 pt-2 text-[14px] font-medium">
									<span class="text-[20px] font-bold leading-none text-[#F55D1A]" aria-hidden="true">↓</span>
									<template v-if="mayBeNext(draft, at, screen.stations).length > 1">
										<!-- The words around the name, for a language that puts it first or last -->
										<span>{{ __("Then {0}", [""]).trim() }}</span>
										<select v-model="row.via" data-station-next :aria-label="__('Another station')" :class="[FIELD, '!text-[14px]']">
											<option v-for="next in mayBeNext(draft, at, screen.stations)" :key="next.name" :value="next.name">{{ next.label }}</option>
										</select>
									</template>
									<span v-else class="min-w-0 truncate">{{ __("Then {0}", [stationOf(row.via).label]) }}</span>
									<button type="button" data-flow-insert :class="[ADD, '!px-2.5 !text-[13px]']" @click="choosing = row.station">+ {{ __("Put a station in between") }}</button>
								</div>
								<!-- Between the two, where the new one will stand; and under the button, so that a second click of the habit chooses nothing -->
								<NextStation v-if="choosing === row.station && row.ready === READY.station" class="mt-2" :after="stationOf(row.station).label" :stations="mayTakeOver(draft, at, screen.stations)" :busy="busy" @choose="(station) => goOn(row, station)" @create="(name) => makeNext(row, name)" @close="choosing = null" />
							</div>
							<div class="mt-2 flex flex-wrap items-center gap-2">
								<select v-if="placeable.length" data-station-place :aria-label="__('Add a station')" :class="FIELD" value="" @change="placeStation($event)">
									<option value="">+ {{ __("Add a station") }}</option>
									<option v-for="station in placeable" :key="station.name" :value="station.name">{{ station.label }}</option>
								</select>
								<label v-if="draft.stations.length" class="flex items-center gap-2 text-[13px]" :class="MUTED">
									{{ __("A dish no station prepares") }}
									<select v-model="draft.default_station" data-flow-fallback :class="FIELD">
										<option :value="null">{{ __("Served as it is, no ticket") }}</option>
										<option v-for="row in draft.stations" :key="row.station" :value="row.station">{{ stationOf(row.station).label }}</option>
									</select>
								</label>
							</div>
						</section>

						<span :class="ARROW" aria-hidden="true">→</span>

						<section :class="PANEL" data-flow-rooms>
							<h3 :class="HEAD"><b :class="NUMBER">4</b>{{ __("Where it arrives") }}</h3>
							<p v-if="draft.is_default" class="m-0 text-[14px]">{{ __("The table, or the counter for a takeaway.") }}</p>
							<p v-else-if="draft.order_type === 'Takeaway'" class="m-0 text-[14px]">{{ __("The counter") }}</p>
							<template v-else>
								<div class="flex flex-wrap gap-2">
									<button v-for="room in screen.rooms" :key="room.name" type="button" :data-room="room.name" :aria-pressed="String(draft.areas.includes(room.name))" :class="[CHIP, draft.areas.includes(room.name) ? ON : OFF]" @click="toggle(draft.areas, room.name)">
										{{ room.label }}
									</button>
								</div>
								<p v-if="!draft.areas.length" class="m-0 mt-2 text-[13px]" :class="MUTED">{{ __("None chosen: every room.") }}</p>
							</template>
						</section>
					</div>

					<!-- The trial: over the flow as it is drawn; nothing is written -->
					<section :class="PANEL" data-flow-trial>
						<h3 :class="HEAD">{{ __("Try a dish") }}</h3>
						<div class="flex flex-wrap items-end gap-3">
							<select v-model="trial.item" data-trial-item :aria-label="__('The dish')" :class="FIELD" class="min-w-[200px] flex-1">
								<option value="">{{ __("Pick a dish") }}</option>
								<option v-for="dish in dishes" :key="dish.name" :value="dish.name">{{ dish.item_name }}</option>
							</select>
							<select v-if="screen.tills.length > 1" v-model="trial.till" data-trial-till :aria-label="__('The till')" :class="FIELD">
								<option value="">{{ __("Any till") }}</option>
								<option v-for="till in screen.tills" :key="till.name" :value="till.name">{{ till.label }}</option>
							</select>
							<select v-model="trial.room" data-trial-room :aria-label="__('Where it is eaten')" :class="FIELD">
								<option value="">{{ __("No table") }}</option>
								<option v-for="counter in screen.counters || []" :key="counter.name" :value="AT_COUNTER + counter.name">{{ counter.label }}</option>
								<option v-for="room in screen.rooms" :key="room.name" :value="room.name">{{ room.label }}</option>
								<option :value="AWAY">{{ __("Takeaway") }}</option>
							</select>
							<button type="button" data-trial-run :disabled="!trial.item || busy" :class="QUIET" @click="runTrial">{{ __("Try") }}</button>
						</div>
						<div v-if="walk" class="mt-3 text-[14px]">
							<p v-if="walk.warning" data-trial-warning class="m-0 rounded-[10px] border border-red-200 bg-red-50 px-3 py-2 text-red-700 dark:border-red-900 dark:bg-transparent dark:text-ds-danger">{{ walk.warning }}</p>
							<template v-else>
								<p class="m-0 mb-2" :class="MUTED">{{ __("Takes the flow {0}", [walk.flow || "–"]) }}</p>
								<ol class="m-0 flex list-none flex-wrap items-center gap-2 p-0">
									<li v-for="(step, index) in walk.steps" :key="index" data-trial-step class="flex items-center gap-2" :title="step.text">
										<span v-if="index" aria-hidden="true" class="text-[#F55D1A]">→</span>
										<span class="rounded-[10px] border bg-white px-3 py-1.5 font-bold dark:bg-transparent" :class="LINE">{{ step.title }}</span>
									</li>
								</ol>
							</template>
						</div>
					</section>

					<!-- The stations of the restaurant: in service or not, their screens, one to add -->
					<section data-flow-stations>
						<h3 :class="HEAD">{{ __("The stations of the restaurant") }}</h3>
						<div class="flex flex-wrap items-stretch gap-2">
							<div v-for="station in screen.stations" :key="station.name" data-station-card :data-station="station.name" class="flex items-center gap-2 rounded-[10px] border bg-white px-3 py-2 dark:bg-transparent" :class="LINE">
								<span class="h-3 w-3 shrink-0 rounded-full" :style="{ background: station.active ? station.color || '#F97316' : '#d1d5db' }" aria-hidden="true" />
								<span class="text-[14px] font-bold" :class="station.active ? '' : 'opacity-60'">{{ station.label }}</span>
								<button type="button" data-station-screen class="min-h-target" :class="LINK" @click="openScreen(station)">{{ __("Screen") }}</button>
								<label class="flex min-h-target items-center gap-1.5 text-[12px]" :class="MUTED"><input type="checkbox" data-station-active :checked="Boolean(station.active)" :disabled="busy" @change="setActive(station)" />{{ __("In service") }}</label>
								<button type="button" data-station-delete :aria-label="__('Delete {0}', [station.label])" :title="changed ? __('Save or cancel your changes first') : __('Delete {0}', [station.label])" :disabled="busy || changed" :class="ICON" @click="deleteStation(station)">×</button>
							</div>
							<form data-station-form class="flex flex-wrap items-center gap-2" @submit.prevent="addStation">
								<input v-model="fresh.name" data-station-name :placeholder="__('New station')" maxlength="100" :class="[FIELD, '!pe-3']" class="w-[150px]" />
								<select v-model="fresh.type" data-station-type :aria-label="__('Type')" :class="FIELD">
									<option v-for="type in TYPES" :key="type.value" :value="type.value">{{ type.label() }}</option>
								</select>
								<button type="submit" data-station-add :disabled="busy || changed || !fresh.name.trim()" :title="changed ? __('Save or cancel your changes first') : ''" :class="QUIET">{{ __("Add") }}</button>
							</form>
						</div>
					</section>
				</template>
			</div>

			<footer class="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t px-5 py-3" :class="LINE">
				<p v-if="changed && problem" data-flow-problem class="m-0 min-w-0 flex-1 text-[13px] text-red-700 dark:text-ds-danger">{{ PROBLEMS[problem]() }}</p>
				<button v-if="changed" type="button" data-flow-cancel :class="QUIET" @click="select(saved || screen.flows[0])">{{ __("Cancel changes") }}</button>
				<button type="button" data-flow-save :disabled="!changed || Boolean(problem) || busy" class="min-h-target rounded-[10px] bg-[#141414] px-5 text-[15px] font-bold text-[#FFFDF8] disabled:opacity-40 dark:bg-ds-paper dark:text-ds-ink" @click="save">{{ __("Save this flow") }}</button>
			</footer>
		</div>
		<OpenTabletDialog v-if="tablet" :model-value="true" :start="tablet" @update:modelValue="(open) => !open && (tablet = null)" />
	</div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from "vue";
import NextStation from "@/components/restaurant/NextStation.vue";
import OpenTabletDialog from "@/components/restaurant/OpenTabletDialog.vue";
import StationSteps from "@/components/restaurant/StationSteps.vue";
import { useToast } from "@/composables/useToast";
import { useRestaurantStore } from "@/stores/restaurant";
import { call } from "@/utils/apiWrapper";
import { READY, draftOf, feedersOf, goOnTo, groupEnd, isChanged, isOrderedFor, isUnder, mayBeNext, mayTakeOver, moveStation, placed, problemOf, removeStation, sayReady, toggle } from "@/utils/serviceFlowDraft";

const props = defineProps({ modelValue: Boolean });
const emit = defineEmits(["update:modelValue"]);
const show = computed(() => props.modelValue);
const { showError, showSuccess } = useToast();
const restaurantStore = useRestaurantStore();

const LINE = "border-black/10 dark:border-[rgba(255,251,245,0.14)]";
const MUTED = "text-[#524B41] dark:text-ds-sand-300";
const PANEL = `rounded-[12px] border bg-[#FAF6EE] p-4 dark:bg-[rgba(255,251,245,0.04)] ${LINE}`;
const HEAD = "m-0 mb-3 flex items-center gap-2 text-[14px] font-bold";
const NUMBER = "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#141414] text-[11px] text-[#FFFDF8] dark:bg-ds-paper dark:text-ds-ink";
// The finger size of the till: 40 px, 44 on a tablet and a phone (index.css, --pos-target)
const CHIP = "inline-flex min-h-target max-w-[220px] shrink-0 items-center gap-1.5 rounded-[10px] border px-3 text-[14px] font-medium touch-manipulation disabled:opacity-40";
const ON = "border-[#141414] bg-[#141414] text-[#FFFDF8] dark:border-ds-paper dark:bg-ds-paper dark:text-ds-ink";
const OFF = "border-black/15 bg-white hover:bg-black/5 dark:border-[rgba(255,251,245,0.14)] dark:bg-transparent";
const ADD = "inline-flex min-h-target shrink-0 items-center rounded-[10px] border border-dashed border-black/30 px-3 text-[14px] font-medium hover:bg-black/5 disabled:opacity-40 dark:border-[rgba(255,251,245,0.24)]";
const QUIET = "min-h-target rounded-[10px] border border-black/15 bg-white px-4 text-[15px] font-medium hover:bg-black/5 disabled:opacity-40 dark:border-[rgba(255,251,245,0.14)] dark:bg-transparent";
const FIELD = "min-h-target rounded-[10px] border border-black/15 bg-white py-0 ps-3 pe-9 text-[15px] dark:border-[rgba(255,251,245,0.14)] dark:bg-[#14161b]";
const ICON = `min-h-target w-8 max-[1100px]:w-11 shrink-0 rounded-[8px] text-[16px] hover:bg-black/5 disabled:opacity-30 ${MUTED}`;
const LINK = `text-[13px] underline underline-offset-2 ${MUTED}`;
const ARROW = "hidden pt-3 text-[22px] font-bold leading-none text-[#F55D1A] xl:block";

const KINDS = [
	{ value: "On site", label: () => __("On site") },
	{ value: "Takeaway", label: () => __("Takeaway") },
	{ value: "Any", label: () => __("Both", null, "Kind of order") },
];
const MODES = [
	{ value: READY.till, label: () => __("The till shows it"), hint: () => __("A green bubble on the till: the waiter takes the dish.") },
	{ value: READY.runner, label: () => __("A runner"), hint: () => __("The runner is told as soon as it is ready.") },
	{ value: READY.pass, label: () => __("A pass, then a runner"), hint: () => __("The dish is put on the pass, the runner takes it from there.") },
	{ value: READY.station, label: () => __("Another station"), hint: () => __("The dish goes on to another station, which has its own steps.") },
];
const TYPES = [
	{ value: "Kitchen", label: () => __("Kitchen") },
	{ value: "Bar", label: () => __("Bar") },
	{ value: "Pass", label: () => __("Pass") },
	{ value: "Other", label: () => __("Other") },
];
const PROBLEMS = {
	name: () => __("Name the flow."),
	orders: () => __("Say which orders take this flow: a till, a room, or on site or takeaway."),
	pass: () => __("Say which pass takes the dishes."),
	next: () => __("Say which station takes the dishes next."),
};
// Where a dish is eaten, in the trial, when it is taken away or typed at a counter (no room bears such a name)
const AWAY = "@takeaway";
const AT_COUNTER = "@counter:";

const screen = ref({ flows: [], stations: [], rooms: [], tills: [], problems: [] });
const loading = ref(true);
const busy = ref(false);
const saved = ref(null);
const draft = ref(draftOf(null));
const changed = computed(() => isChanged(draft.value, saved.value));
const problem = computed(() => problemOf(draft.value));
const problems = computed(() => screen.value.problems.filter((one) => one.flow === draft.value.name));

const stationOf = (name) => screen.value.stations.find((station) => station.name === name) || { label: name, families: [], dishes: 0 };
const passes = computed(() => screen.value.stations.filter((station) => station.type === "Pass" && station.active));
const placeable = computed(() => screen.value.stations.filter((station) => station.type !== "Pass" && !draft.value.stations.some((row) => row.station === station.name)));
function preparesText(station) {
	const dishes = station.dishes ? (station.dishes === 1 ? __("1 dish") : __("{0} dishes", [station.dishes])) : "";
	return [...(station.families || []), dishes].filter(Boolean).join(", ");
}
// What a station has to do in the flow drawn: the dishes others hand on to it, and those it prepares itself
function workOf(row) {
	const from = feedersOf(draft.value, row.station).map((one) => stationOf(one.station).label);
	return [from.length ? __("Receives from {0}", [from.join(", ")]) : "", preparesText(stationOf(row.station))].filter(Boolean).join(" · ") || __("Nothing yet");
}

// The tables of direct service: what is typed there may be served by whoever rings it up. None, and the box is not drawn
const counters = computed(() => (screen.value.counters || []).map((counter) => counter.label).join(", "));
const counterHint = computed(() => __("{0}: a sale typed there does not come to this station. Whoever rings it up prepares it and hands it over.", [counters.value]));

function select(flow) {
	saved.value = flow || null;
	draft.value = draftOf(flow);
	walk.value = null;
	choosing.value = null;
}
function startNew(from) {
	select(null);
	// A copy is a flow of its own, still to be told which orders it takes: two flows never take the same
	if (from) draft.value = { ...draftOf(from), name: null, is_default: false, flow_name: __("{0} (copy)", [from.flow_name]), order_type: "Any", tills: [], areas: [] };
}
function placeStation(event) {
	const name = event.target.value;
	event.target.value = "";
	if (!name) return;
	const rows = draft.value.stations.length ? draft.value.stations : screen.value.flows.flatMap((flow) => flow.stations);
	draft.value.stations.push(placed(stationOf(name), rows));
}

// The station that comes after another: chosen among those of the restaurant, or made on the spot. `choosing`: the one it is being chosen for
const choosing = ref(null);
const possible = (ready, row) => (ready === READY.pass ? passes.value.length > 0 : ready !== READY.station || !stationOf(row.station).paper_only);
function choose(row, ready) {
	if (ready !== READY.station) {
		choosing.value = null;
		sayReady(row, ready, passes.value);
	} else if (row.ready !== ready) {
		choosing.value = choosing.value === row.station ? null : row.station;
	}
}
function goOn(row, station) {
	goOnTo(draft.value, draft.value.stations.indexOf(row), station);
	choosing.value = null;
}
async function makeNext(row, name) {
	// `placed`: its place is in the flow being drawn, once that one is saved, not at the end of the default flow
	if (!(await ask("create_service_flow_station", { station_name: name, station_type: "Other", placed: 0 }, __("The station was not added.")))) return;
	if (draft.value.name) saved.value = again(draft.value.name);
	goOn(row, stationOf(screen.value.created));
	tellTheTill();
}

const told = (error, fallback) => error?.messages?.[0] || fallback;
// Every call of the screen answers the screen read again; the flow on screen stays the one it was
async function ask(method, params, fallback) {
	busy.value = true;
	try {
		screen.value = await call(`pos_next.api.service_flow.${method}`, { ...restaurantStore.ofTheRestaurant(), ...params });
		return true;
	} catch (error) {
		showError(told(error, fallback));
		return false;
	} finally {
		busy.value = false;
	}
}
const again = (name) => screen.value.flows.find((flow) => flow.name === name) || screen.value.flows[0] || null;
// What the till itself routes by is read again, and whether the restaurant has a pass screen: the next order follows the change
function tellTheTill() {
	restaurantStore.fetchStationItemsMap?.();
	restaurantStore.fetchRestaurantSettings?.();
}

async function load() {
	if (await ask("get_service_flow", {}, __("The flows could not be read."))) {
		if (!changed.value) select(again(draft.value.name));
	}
	loading.value = false;
}
async function save() {
	if (!changed.value || problem.value || busy.value) return;
	if (!(await ask("save_service_flow", { flow: JSON.stringify(draft.value) }, __("The flow was not saved.")))) return;
	select(again(screen.value.saved));
	showSuccess(__("Flow saved"));
	tellTheTill();
}
async function removeFlow() {
	if (!window.confirm(__("Delete the flow {0}? Its orders will take the default flow.", [draft.value.flow_name]))) return;
	if (await ask("delete_service_flow", { name: draft.value.name }, __("The flow was not deleted."))) {
		select(again(null));
		tellTheTill();
	}
}
// The stations; the flow drawn keeps its changes, except the place of a station that is gone
const fresh = reactive({ name: "", type: "Kitchen" });
async function addStation() {
	if (!(await ask("create_service_flow_station", { station_name: fresh.name, station_type: fresh.type }, __("The station was not added.")))) return;
	fresh.name = "";
	select(again(draft.value.name));
	tellTheTill();
}
async function setActive(station) {
	if (await ask("set_service_flow_station", { name: station.name, active: station.active ? 0 : 1 }, __("The change was not saved."))) tellTheTill();
}
async function deleteStation(station) {
	if (!window.confirm(__("Delete {0}? A station sales already used is put out of service instead.", [station.label]))) return;
	if (!(await ask("delete_service_flow_station", { name: station.name }, __("The station was not deleted.")))) return;
	select(again(draft.value.name));
	tellTheTill();
}

const tablet = ref(null);
const openScreen = (station) => {
	tablet.value = { screen: station.type === "Pass" ? "Runner" : "Kitchen", station: station.name };
};

const dishes = ref([]);
const trial = reactive({ item: "", till: "", room: "" });
const walk = ref(null);
async function runTrial() {
	busy.value = true;
	const table = trial.room.startsWith(AT_COUNTER) ? trial.room.slice(AT_COUNTER.length) : undefined;
	try {
		walk.value = await call("pos_next.api.service_flow.try_service_flow", {
			...restaurantStore.ofTheRestaurant(),
			item: trial.item,
			till: trial.till || undefined,
			table,
			area: trial.room && trial.room !== AWAY && !table ? trial.room : undefined,
			takeaway: trial.room === AWAY ? 1 : 0,
			flow: JSON.stringify(draft.value),
		});
	} catch (error) {
		showError(told(error, __("The trial failed.")));
	} finally {
		busy.value = false;
	}
}

function close() {
	if (busy.value) return;
	if (changed.value && !window.confirm(__("Close without saving your changes?"))) return;
	emit("update:modelValue", false);
}

// A button that greys once it is pressed gives the focus back to the page: the key is heard there, not in the window
function onEscape(event) {
	if (event.key !== "Escape" || event.defaultPrevented || !show.value || tablet.value) return;
	event.stopPropagation();
	close();
}
onMounted(() => document.addEventListener("keydown", onEscape));
onBeforeUnmount(() => document.removeEventListener("keydown", onEscape));

onMounted(async () => {
	await load();
	// What the restaurant sells is on its cards; without a card, every article for sale
	const onCards = new Map();
	for (const card of restaurantStore.activeCards || [])
		for (const row of card.items || []) if (row.item_type === "Item" && row.item) onCards.set(row.item, { name: row.item, item_name: row.item_name || row.item });
	if (onCards.size) {
		dishes.value = [...onCards.values()].sort((a, b) => a.item_name.localeCompare(b.item_name));
		return;
	}
	try {
		dishes.value = await call("frappe.client.get_list", {
			doctype: "Item",
			filters: { is_sales_item: 1, disabled: 0 },
			fields: ["name", "item_name"],
			order_by: "item_name asc",
			limit_page_length: 500,
		});
	} catch {
		dishes.value = [];
	}
});
</script>
