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
							<template v-for="station in flow.stations" :key="station.name">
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
								v-if="!flow.stations.length"
								:class="flow.tills_matter ? 'col-span-4' : 'col-span-3'"
								class="text-sm text-gray-500"
							>
								{{
									__(
										"No station yet: add one on the floor plan, then come back here."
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
							<h3 class="text-lg font-bold text-gray-900">{{ current.label }}</h3>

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
import { ref, computed, onMounted } from "vue";
import { Button } from "frappe-ui";
import { call } from "@/utils/apiWrapper";
import { useToast } from "@/composables/useToast";
import WorkflowEditor from "@/components/restaurant/WorkflowEditor.vue";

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
const otherStations = computed(() =>
	flow.value.stations.filter((station) => station.name !== selected.value)
);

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
	if (key === "pass") {
		const first = otherStations.value[0];
		if (first) return save({ ready: "pass", via_pass: current.value.via_pass || first.name });
		return showError(__("Add a second station to use as a pass."));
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
