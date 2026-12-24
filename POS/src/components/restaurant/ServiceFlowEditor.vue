<template>
	<!-- //// Neoffice — added file (no upstream equivalent). « Stations and flow » (asked on 21.12.2026): the whole way of a dish in one
	     screen, read from the stations themselves: which station prepares, how it says a dish is ready (the till shows it, a runner
	     takes it, a pass), and the rooms where it arrives. A setting is saved as soon as it is changed; the trial writes nothing. -->
	<Transition name="fade">
		<div
			v-if="show"
			class="fixed inset-0 bg-black bg-opacity-50 z-[300]"
			@click.self="handleClose"
		>
			<div class="fixed inset-0 flex items-center justify-center p-4">
				<div
					data-service-flow
					class="w-full h-full max-w-[95vw] max-h-[95vh] bg-[#FAF3EA] rounded-lg shadow-2xl overflow-hidden flex flex-col"
				>
					<div
						class="flex items-center justify-between px-6 py-4 border-b border-gray-200 bg-white"
					>
						<div>
							<h2 class="text-xl font-bold text-gray-900">
								{{ __("Stations and flow") }}
							</h2>
							<p class="text-xs text-gray-500">
								{{
									__(
										"The way of a dish, from the station that prepares it to the room where it arrives. Each setting is saved as soon as you change it."
									)
								}}
							</p>
						</div>
						<div class="flex items-center gap-3">
							<button
								data-open-steps
								class="px-3 py-1.5 text-sm font-medium text-gray-700 bg-white rounded-lg border border-gray-300 hover:bg-gray-50"
								@click="showSteps = true"
							>
								{{ __("Edit the steps of a dish") }}
							</button>
							<button
								@click="handleClose"
								class="text-gray-400 hover:text-gray-600"
								:aria-label="__('Close')"
							>
								<svg
									class="w-6 h-6"
									fill="none"
									stroke="currentColor"
									viewBox="0 0 24 24"
								>
									<path
										stroke-linecap="round"
										stroke-linejoin="round"
										stroke-width="2"
										d="M6 18L18 6M6 6l12 12"
									/>
								</svg>
							</button>
						</div>
					</div>

					<div v-if="loading" class="flex-1 flex justify-center items-center">
						<div
							class="animate-spin rounded-full h-8 w-8 border-b-2 border-gray-900"
						></div>
					</div>

					<div v-else class="flex-1 overflow-y-auto p-6 space-y-6">
						<!-- What does not hold together, in plain words -->
						<div
							v-if="flow.problems.length"
							data-flow-problems
							class="rounded-lg border border-red-200 bg-red-50 px-4 py-3 space-y-1"
						>
							<p
								v-for="problem in flow.problems"
								:key="problem.code + (problem.station || problem.room)"
								class="text-sm text-red-700"
							>
								{{ problem.text }}
							</p>
						</div>

						<!-- //// Neoffice — the stations of the restaurant in one place: in service or not, and one to add (21.12.2026) -->
						<div data-flow-stations class="space-y-3">
							<div class="flex flex-wrap gap-3 items-stretch">
								<div
									v-for="station in flow.stations"
									:key="station.name"
									data-station-card
									:class="[
										'flex items-center gap-3 rounded-xl border-2 bg-white px-4 py-2 cursor-pointer',
										station.active ? '' : 'opacity-60',
										selected === station.name ? 'ring-2 ring-orange-300' : '',
									]"
									:style="{
										borderColor: station.active ? station.color : '#d1d5db',
									}"
									@click="selected = station.name"
								>
									<span
										class="w-3 h-3 rounded-full"
										:style="{ background: station.color }"
									></span>
									<span>
										<span class="block font-semibold text-gray-900">{{
											station.label
										}}</span>
										<span class="block text-xs text-gray-500">{{
											station.active
												? placeText(station)
												: __("Out of service")
										}}</span>
									</span>
									<label class="ms-2 flex items-center" @click.stop>
										<input
											type="checkbox"
											data-station-active
											:checked="station.active"
											:disabled="busy"
											:aria-label="__('In service')"
											@change="toggleActive(station)"
										/>
									</label>
								</div>
								<button
									v-if="!adding"
									type="button"
									data-station-add
									class="rounded-xl border-2 border-dashed border-gray-400 px-4 py-2 text-sm font-semibold text-gray-900"
									@click="adding = true"
								>
									{{ __("+ Add a station") }}
								</button>
								<form
									v-else
									data-station-form
									class="flex items-center gap-2 rounded-xl border-2 border-gray-900 bg-white px-3 py-2"
									@submit.prevent="addStation"
								>
									<input
										v-model="newName"
										data-station-name
										class="px-3 py-1.5 border rounded-lg text-sm"
										:placeholder="__('Name of the station')"
									/>
									<select
										v-model="newType"
										data-station-type
										class="px-2 py-1.5 border rounded-lg text-sm"
									>
										<option value="Kitchen">{{ __("Kitchen") }}</option>
										<option value="Bar">{{ __("Bar") }}</option>
										<option value="Pass">{{ __("Pass") }}</option>
										<option value="Other">{{ __("Other") }}</option>
									</select>
									<Button
										type="submit"
										variant="solid"
										:disabled="busy || !newName.trim()"
										>{{ __("Add") }}</Button
									>
									<Button
										type="button"
										variant="subtle"
										@click="adding = false"
										>{{ __("Cancel") }}</Button
									>
								</form>
							</div>
						</div>

						<!-- The flow, from the left: who prepares, how it is told ready, where it arrives -->
						<div
							:class="[
								'grid gap-x-4 gap-y-3 items-stretch',
								flow.tills_matter ? 'grid-cols-4' : 'grid-cols-3',
							]"
							data-flow-schema
						>
							<!-- //// Neoffice — « Where the order is taken »: only from two tills; with one, the question is not asked (21.12.2026) -->
							<div
								v-if="flow.tills_matter"
								class="text-xs font-semibold uppercase tracking-wide text-orange-600"
							>
								{{ __("Where the order is taken") }}
							</div>
							<div
								class="text-xs font-semibold uppercase tracking-wide text-gray-500"
							>
								{{ __("Who prepares") }}
							</div>
							<div
								class="text-xs font-semibold uppercase tracking-wide text-gray-500"
							>
								{{ __("When it is ready") }}
							</div>
							<div
								class="text-xs font-semibold uppercase tracking-wide text-gray-500"
							>
								{{ __("Where it arrives") }}
							</div>
							<template v-for="station in activeStations" :key="station.name">
								<div
									v-if="flow.tills_matter"
									class="rounded-xl border-2 border-gray-900 bg-white px-4 py-3 flex flex-wrap gap-1.5 items-center"
									data-flow-tills
								>
									<span
										v-for="till in tillsOf(station)"
										:key="till.name"
										class="px-2 py-0.5 text-xs rounded-full bg-gray-100 text-gray-700"
										>{{ till.label }}</span
									>
								</div>
								<button
									type="button"
									data-flow-station
									:class="[
										'text-start rounded-xl border-2 px-4 py-3 bg-white transition-shadow',
										selected === station.name
											? 'shadow-md ring-2 ring-orange-300'
											: 'hover:shadow',
									]"
									:style="{ borderColor: station.color || '#F97316' }"
									@click="selected = station.name"
								>
									<div class="font-semibold text-gray-900">
										{{ station.label }}
									</div>
									<div class="text-xs text-gray-500">
										{{ preparesText(station) }}
									</div>
								</button>
								<div
									class="rounded-xl border border-gray-200 bg-white px-4 py-3 flex flex-col justify-center"
									data-flow-ready
								>
									<div class="font-medium text-gray-900">
										{{ readyTitle(station) }}
									</div>
									<div class="text-xs text-gray-500">
										{{ station.steps.join(" → ") }}
									</div>
								</div>
								<div
									class="rounded-xl border border-gray-200 bg-white px-4 py-3 flex flex-wrap gap-1.5 items-center"
									data-flow-rooms
								>
									<span
										v-for="room in roomsOf(station)"
										:key="room.name"
										class="px-2 py-0.5 text-xs rounded-full bg-gray-100 text-gray-700"
										>{{ room.label }}</span
									>
								</div>
							</template>
							<p
								v-if="!activeStations.length"
								:class="flow.tills_matter ? 'col-span-4' : 'col-span-3'"
								class="text-sm text-gray-500"
							>
								{{ __("No station in service: switch one on above, or add one.") }}
							</p>
						</div>

						<!-- //// Neoffice — the restaurant seen from above: the stations out of the rooms in a strip on top, those in a room inside it; the selected one shows where its dishes go (21.12.2026) -->
						<div
							data-flow-plan
							class="rounded-xl border border-gray-200 bg-white p-4 space-y-3"
						>
							<div
								data-plan-outside
								class="flex flex-wrap items-center gap-2 rounded-lg border-2 border-dashed border-gray-300 bg-orange-50/40 px-3 py-2"
							>
								<span
									class="text-xs font-semibold uppercase tracking-wide text-gray-500"
									>{{ __("Outside the rooms") }}</span
								>
								<button
									v-for="station in outsideStations"
									:key="station.name"
									type="button"
									data-plan-station
									:class="[
										'px-3 py-1 rounded-lg text-sm font-semibold text-white border-2 border-gray-900',
										selected === station.name ? 'ring-2 ring-orange-300' : '',
									]"
									:style="{ background: station.color }"
									@click="selected = station.name"
								>
									{{ station.label }}
									<span v-if="selected === station.name" class="flow-arrows"
										>→→</span
									>
								</button>
								<span
									v-if="!outsideStations.length"
									class="text-xs text-gray-500"
									>{{ __("None") }}</span
								>
							</div>
							<div
								class="grid gap-3"
								:style="{
									gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
								}"
							>
								<div
									v-for="room in flow.rooms"
									:key="room.name"
									:data-plan-room="room.name"
									:class="[
										'rounded-lg border-2 px-3 py-3 min-h-[84px]',
										servedBySelected(room)
											? 'border-orange-500 bg-orange-50'
											: 'border-gray-900 bg-white',
									]"
								>
									<div class="flex items-center justify-between">
										<span class="text-sm font-bold text-gray-900">{{
											room.label
										}}</span>
										<span
											v-if="servedBySelected(room)"
											class="flow-arrows text-orange-600"
											>←←</span
										>
									</div>
									<div class="mt-2 flex flex-wrap gap-2">
										<button
											v-for="station in stationsIn(room)"
											:key="station.name"
											type="button"
											data-plan-station
											:class="[
												'px-3 py-1 rounded-lg text-sm font-semibold text-white border-2 border-gray-900',
												selected === station.name
													? 'ring-2 ring-orange-300'
													: '',
											]"
											:style="{ background: station.color }"
											@click="selected = station.name"
										>
											{{ station.label }}
										</button>
									</div>
								</div>
							</div>
							<!-- //// Neoffice — the way of a dish, step by step: the station, the pass where the runner takes it up, the runner, the rooms (21.12.2026) -->
							<div
								v-if="current && current.active"
								data-flow-path
								class="flex flex-wrap items-center gap-2 text-sm"
							>
								<template v-for="(step, index) in pathOf(current)" :key="index">
									<span v-if="index" class="flow-arrows text-orange-600">→</span>
									<span
										data-path-step
										:class="[
											'px-3 py-1 rounded-lg border-2',
											step.kind === 'station'
												? 'text-white border-gray-900 font-semibold'
												: 'border-gray-300 bg-white text-gray-900',
										]"
										:style="step.color ? { background: step.color } : {}"
										>{{ step.label }}</span
									>
								</template>
							</div>
							<p class="text-xs text-gray-500">
								{{
									__(
										"Pick a station: the arrows show the way its dishes take to the rooms."
									)
								}}
							</p>
						</div>

						<!-- The station touched: its three questions -->
						<div
							v-if="current"
							data-flow-panel
							class="rounded-xl border-2 border-gray-900 bg-white p-5 space-y-5"
						>
							<div class="flex items-center justify-between">
								<h3 class="text-lg font-bold text-gray-900">
									{{ current.label }}
								</h3>
								<div v-if="!confirmingDelete" class="flex">
									<Button
										variant="subtle"
										data-station-delete
										:disabled="busy"
										@click="confirmingDelete = true"
										>{{ __("Delete this station") }}</Button
									>
								</div>
								<div
									v-else
									class="flex items-center gap-2"
									data-station-delete-confirm
								>
									<span class="text-sm text-gray-700">{{
										__(
											"Delete {0}? A station used by sales is only put out of service.",
											[current.label]
										)
									}}</span>
									<Button
										variant="solid"
										:disabled="busy"
										@click="removeStation"
										>{{ __("Yes, delete") }}</Button
									>
									<Button variant="subtle" @click="confirmingDelete = false">{{
										__("Cancel")
									}}</Button>
								</div>
							</div>

							<!-- //// Neoffice — the screens of this place, opened from here (21.12.2026) -->
							<div data-station-screens>
								<p class="font-medium text-gray-900 mb-2">
									{{ __("Its screens") }}
								</p>
								<div
									v-for="screen in screensOf(current)"
									:key="screen.screen"
									:data-screen="screen.screen"
									class="flex items-center gap-3 rounded-lg border border-gray-200 px-3 py-2 mb-2"
								>
									<span class="flex-1">
										<span class="block text-sm font-medium text-gray-900">{{
											screen.title
										}}</span>
										<span class="block text-xs text-gray-500">{{
											screen.text
										}}</span>
									</span>
									<Button
										variant="subtle"
										:disabled="busy"
										@click="openScreen(screen)"
										>{{ __("Open a tablet") }}</Button
									>
								</div>
							</div>
							<OpenTabletDialog
								v-if="tabletStart"
								:key="tabletStart.screen + tabletStart.station"
								v-model="tabletOpen"
								:start="tabletStart"
							/>

							<div data-place-question>
								<p class="font-medium text-gray-900 mb-1">
									{{ __("Where is it?") }}
								</p>
								<p class="text-xs text-gray-500 mb-2">
									{{
										__(
											"In a room, or outside the rooms (a kitchen next door)."
										)
									}}
								</p>
								<div class="flex flex-wrap gap-2">
									<label
										:data-place="''"
										class="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-gray-200 text-sm cursor-pointer"
									>
										<input
											type="radio"
											:name="'place-' + current.name"
											:checked="!current.place"
											:disabled="busy"
											@change="save({ place: '' })"
										/>
										{{ __("Outside the rooms") }}
									</label>
									<label
										v-for="room in flow.rooms"
										:key="room.name"
										:data-place="room.name"
										class="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-gray-200 text-sm cursor-pointer"
									>
										<input
											type="radio"
											:name="'place-' + current.name"
											:checked="current.place === room.name"
											:disabled="busy"
											@change="save({ place: room.name })"
										/>
										{{ room.label }}
									</label>
								</div>
							</div>

							<div>
								<p class="font-medium text-gray-900 mb-2">
									{{ __("When it is ready, how is the waiter told?") }}
								</p>
								<label
									v-for="mode in modes"
									:key="mode.key"
									:data-ready-mode="mode.key"
									:class="[
										'flex items-start gap-3 rounded-lg border px-3 py-2 mb-2 cursor-pointer',
										current.ready === mode.key
											? 'border-orange-500 bg-orange-50'
											: 'border-gray-200',
									]"
								>
									<input
										type="radio"
										class="mt-1"
										:name="'ready-' + current.name"
										:checked="current.ready === mode.key"
										:disabled="busy"
										@change="chooseReady(mode.key)"
									/>
									<span>
										<span class="block text-sm font-medium text-gray-900">{{
											mode.title
										}}</span>
										<span class="block text-xs text-gray-500">{{
											mode.text
										}}</span>
									</span>
								</label>
								<div v-if="current.ready === 'pass'" class="ms-8 mt-1">
									<select
										data-pass-picker
										class="px-3 py-2 border rounded-lg text-sm"
										:value="current.via_pass || ''"
										@change="choosePass($event.target.value)"
									>
										<option value="">{{ __("Pick the pass station") }}</option>
										<option
											v-for="other in otherStations"
											:key="other.name"
											:value="other.name"
										>
											{{ other.label }}
										</option>
									</select>
								</div>
							</div>

							<div v-if="flow.tills_matter" data-tills-question>
								<p class="font-medium text-gray-900 mb-1">
									{{ __("Which tills send their dishes to it?") }}
								</p>
								<p class="text-xs text-gray-500 mb-2">
									{{ __("None ticked: every till.") }}
								</p>
								<div class="flex flex-wrap gap-2">
									<label
										v-for="till in flow.tills"
										:key="till.name"
										:data-till="till.name"
										class="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-gray-200 text-sm cursor-pointer"
									>
										<input
											type="checkbox"
											:checked="current.tills.includes(till.name)"
											:disabled="busy"
											@change="toggleTill(till.name)"
										/>
										{{ till.label }}
									</label>
								</div>
							</div>

							<div>
								<p class="font-medium text-gray-900 mb-1">
									{{ __("Which rooms does it serve?") }}
								</p>
								<p class="text-xs text-gray-500 mb-2">
									{{ __("None ticked: every room.") }}
								</p>
								<div class="flex flex-wrap gap-2">
									<label
										v-for="room in flow.rooms"
										:key="room.name"
										:data-room="room.name"
										class="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-gray-200 text-sm cursor-pointer"
									>
										<input
											type="checkbox"
											:checked="current.areas.includes(room.name)"
											:disabled="busy"
											@change="toggleRoom(room.name)"
										/>
										{{ room.label }}
									</label>
								</div>
							</div>
						</div>

						<!-- The trial: a dish, a room, and what happens; nothing is written -->
						<div
							data-flow-trial
							class="rounded-xl border border-gray-200 bg-white p-5"
						>
							<h3 class="text-lg font-bold text-gray-900 mb-3">
								{{ __("Try this flow") }}
							</h3>
							<div class="grid grid-cols-2 gap-4 mb-3">
								<label
									class="text-xs font-semibold uppercase tracking-wide text-gray-500"
								>
									{{ __("The dish") }}
									<select
										v-model="trialItem"
										data-trial-item
										class="mt-1 w-full px-3 py-2 border rounded-lg text-sm normal-case font-normal text-gray-900"
									>
										<option value="">{{ __("Pick a dish") }}</option>
										<option
											v-for="dish in dishes"
											:key="dish.name"
											:value="dish.name"
										>
											{{ dish.item_name }}
										</option>
									</select>
								</label>
								<label
									v-if="flow.tills_matter"
									class="text-xs font-semibold uppercase tracking-wide text-gray-500"
								>
									{{ __("The till") }}
									<select
										v-model="trialTill"
										data-trial-till
										class="mt-1 w-full px-3 py-2 border rounded-lg text-sm normal-case font-normal text-gray-900"
									>
										<option value="">{{ __("Any till") }}</option>
										<option
											v-for="till in flow.tills"
											:key="till.name"
											:value="till.name"
										>
											{{ till.label }}
										</option>
									</select>
								</label>
								<label
									class="text-xs font-semibold uppercase tracking-wide text-gray-500"
								>
									{{ __("The room") }}
									<select
										v-model="trialRoom"
										data-trial-room
										class="mt-1 w-full px-3 py-2 border rounded-lg text-sm normal-case font-normal text-gray-900"
									>
										<option value="">{{ __("Any room") }}</option>
										<option
											v-for="room in flow.rooms"
											:key="room.name"
											:value="room.name"
										>
											{{ room.label }}
										</option>
									</select>
								</label>
							</div>
							<Button
								variant="solid"
								size="sm"
								:disabled="!trialItem || trying"
								:loading="trying"
								data-trial-run
								@click="runTrial"
							>
								{{ __("Try") }}
							</Button>
							<div v-if="walk" class="mt-4">
								<p
									v-if="walk.warning"
									data-trial-warning
									class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
								>
									{{ walk.warning }}
								</p>
								<ol v-else class="space-y-2">
									<li
										v-for="(step, index) in walk.steps"
										:key="index"
										data-trial-step
										class="flex gap-3"
									>
										<span
											class="flex-shrink-0 w-6 h-6 rounded-full bg-gray-900 text-white text-xs flex items-center justify-center"
											>{{ index + 1 }}</span
										>
										<span>
											<span
												class="block text-sm font-medium text-gray-900"
												>{{ step.title }}</span
											>
											<span class="block text-xs text-gray-500">{{
												step.text
											}}</span>
										</span>
									</li>
								</ol>
							</div>
						</div>
					</div>
				</div>
			</div>
			<WorkflowEditor
				v-if="showSteps"
				v-model="showSteps"
				@update:modelValue="(open) => !open && load()"
			/>
		</div>
	</Transition>
</template>

<script setup>
import { ref, computed, onMounted, watch } from "vue";
import { Button } from "frappe-ui";
import { call } from "@/utils/apiWrapper";
import { useToast } from "@/composables/useToast";
import WorkflowEditor from "@/components/restaurant/WorkflowEditor.vue";
import OpenTabletDialog from "@/components/restaurant/OpenTabletDialog.vue";

const props = defineProps({ modelValue: Boolean });
const emit = defineEmits(["update:modelValue"]);

const show = computed({
	get: () => props.modelValue,
	set: (value) => emit("update:modelValue", value),
});
const handleClose = () => (show.value = false);

const { showError } = useToast();
const toldBy = (error, fallback) => error?.messages?.[0] || fallback;

const flow = ref({ stations: [], rooms: [], problems: [] });
const loading = ref(true);
const busy = ref(false);
const selected = ref(null);
const showSteps = ref(false);

const current = computed(
	() => flow.value.stations.find((station) => station.name === selected.value) || null
);
const activeStations = computed(() => flow.value.stations.filter((station) => station.active));
const otherStations = computed(() =>
	activeStations.value.filter((station) => station.name !== selected.value)
);
const outsideStations = computed(() => activeStations.value.filter((station) => !station.place));
const stationsIn = (room) => activeStations.value.filter((station) => station.place === room.name);
// The selected station reaches the rooms it names, else every room
const servedBySelected = (room) =>
	!!current.value &&
	!!current.value.active &&
	roomsOf(current.value).some((served) => served.name === room.name);
// The way of a dish from a station: itself, the pass (where the runner takes it up), the runner, the rooms it serves
function pathOf(station) {
	const steps = [{ kind: "station", label: station.label, color: station.color }];
	if (station.ready === "pass") {
		const pass = flow.value.stations.find((other) => other.name === station.via_pass);
		steps.push({ kind: "pass", label: pass ? pass.label : __("Pass") });
	}
	if (station.ready !== "till") steps.push({ kind: "runner", label: __("Runner") });
	else steps.push({ kind: "till", label: __("Shown on the till") });
	const rooms = roomsOf(station);
	steps.push({
		kind: "rooms",
		label: station.areas.length
			? rooms.map((room) => room.label).join(", ")
			: __("Every room"),
	});
	return steps;
}
// The screens of a place: the kitchen's tickets and the runner's dishes to pick up there
const screensOf = (station) => [
	{
		screen: "Kitchen",
		title: __("Kitchen screen: {0}", [station.label]),
		text: __("The tickets to prepare here."),
		station: station.name,
	},
	{
		screen: "Runner",
		title: __("Runner screen: {0}", [station.label]),
		text: __("The dishes to pick up here and carry to the rooms."),
		station: station.name,
	},
];
const tabletOpen = ref(false);
const tabletStart = ref(null);
function openScreen(screen) {
	tabletStart.value = { screen: screen.screen, station: screen.station };
	tabletOpen.value = true;
}
watch(tabletOpen, (open) => {
	if (!open) tabletStart.value = null;
});
function placeText(station) {
	const room = flow.value.rooms.find((one) => one.name === station.place);
	return room ? room.label : __("Outside the rooms");
}

// The three ways a station tells a dish is ready, in the words of the person who sets it up
const modes = computed(() => [
	{
		key: "till",
		title: __("The till shows it"),
		text: __("A green bubble on the till; no more equipment."),
	},
	{
		key: "pass",
		title: __("A pass, then a runner"),
		text: __("The dish is put on a pass, the runner takes it from there."),
	},
	{
		key: "runner",
		title: __("A runner directly"),
		text: __("No pass: the runner is told as soon as it is ready."),
	},
]);

function readyTitle(station) {
	if (station.ready === "pass") {
		const pass = flow.value.stations.find((other) => other.name === station.via_pass);
		return __("Through the pass {0}", [pass ? pass.label : "?"]);
	}
	return station.ready === "runner" ? __("A runner brings it") : __("The till shows it");
}

function preparesText(station) {
	const dishes = station.dishes ? __("{0} dishes", [station.dishes]) : "";
	const families = station.families ? __("{0} families", [station.families]) : "";
	return [dishes, families].filter(Boolean).join(", ") || __("Nothing yet");
}

// The rooms a station reaches: the ones it names, else every room
function roomsOf(station) {
	return station.areas.length
		? flow.value.rooms.filter((room) => station.areas.includes(room.name))
		: flow.value.rooms;
}

async function load() {
	try {
		flow.value = await call("pos_next.api.service_flow.get_service_flow");
		if (!selected.value && flow.value.stations.length)
			selected.value = flow.value.stations[0].name;
	} catch (error) {
		showError(toldBy(error, __("The flow could not be read.")));
	} finally {
		loading.value = false;
	}
}

async function save(args) {
	busy.value = true;
	try {
		flow.value = await call("pos_next.api.service_flow.save_service_flow_station", {
			name: current.value.name,
			...args,
		});
	} catch (error) {
		showError(toldBy(error, __("The change was not saved.")));
		await load();
	} finally {
		busy.value = false;
	}
}

function chooseReady(key) {
	// A pass needs its station: the choice is saved once it is picked
	// the pass is the restaurant's own: put in service, or made, by the server when none is given
	if (key === "pass") {
		const pass = otherStations.value.find((station) => station.type === "Pass");
		return save({
			ready: "pass",
			via_pass: current.value.via_pass || pass?.name || undefined,
		});
	}
	return save({ ready: key });
}
// The tills a station receives: the ones it names, else every till
function tillsOf(station) {
	return station.tills.length
		? flow.value.tills.filter((till) => station.tills.includes(till.name))
		: flow.value.tills;
}
function toggleTill(name) {
	const tills = current.value.tills.includes(name)
		? current.value.tills.filter((till) => till !== name)
		: [...current.value.tills, name];
	return save({ tills: JSON.stringify(tills) });
}
// Adding, switching on or off, removing a station
const adding = ref(false);
const newName = ref("");
const newType = ref("Kitchen");
const confirmingDelete = ref(false);
async function addStation() {
	busy.value = true;
	try {
		const answer = await call("pos_next.api.service_flow.create_service_flow_station", {
			station_name: newName.value,
			station_type: newType.value,
		});
		flow.value = answer;
		selected.value = answer.created;
		newName.value = "";
		adding.value = false;
	} catch (error) {
		showError(toldBy(error, __("The station was not added.")));
	} finally {
		busy.value = false;
	}
}
const toggleActive = (station) => {
	selected.value = station.name;
	return save({ active: station.active ? 0 : 1 });
};
async function removeStation() {
	busy.value = true;
	try {
		flow.value = await call("pos_next.api.service_flow.delete_service_flow_station", {
			name: current.value.name,
		});
		confirmingDelete.value = false;
		selected.value = flow.value.stations[0]?.name || null;
	} catch (error) {
		showError(toldBy(error, __("The station was not deleted.")));
	} finally {
		busy.value = false;
	}
}
const choosePass = (name) => name && save({ ready: "pass", via_pass: name });
function toggleRoom(name) {
	const areas = current.value.areas.includes(name)
		? current.value.areas.filter((area) => area !== name)
		: [...current.value.areas, name];
	return save({ areas: JSON.stringify(areas) });
}

// The trial
const dishes = ref([]);
const trialItem = ref("");
const trialRoom = ref("");
const trialTill = ref("");
const trying = ref(false);
const walk = ref(null);
async function runTrial() {
	trying.value = true;
	try {
		walk.value = await call("pos_next.api.service_flow.try_service_flow", {
			item: trialItem.value,
			area: trialRoom.value || undefined,
			till: trialTill.value || undefined,
		});
	} catch (error) {
		showError(toldBy(error, __("The trial failed.")));
	} finally {
		trying.value = false;
	}
}

onMounted(async () => {
	await load();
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

<style scoped>
/* //// Neoffice — the arrows move three times when a station is picked, then rest: never an endless animation (21.12.2026) */
.flow-arrows {
	display: inline-block;
	font-weight: 700;
	animation: flow-nudge 0.9s ease-in-out 3;
}
@keyframes flow-nudge {
	0%,
	100% {
		transform: translateX(0);
	}
	50% {
		transform: translateX(6px);
	}
}
@media (prefers-reduced-motion: reduce) {
	.flow-arrows {
		animation: none;
	}
}
</style>
