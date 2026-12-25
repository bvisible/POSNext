<template>
	<!-- //// Neoffice — added file (no upstream equivalent). The steps of a station in a flow (asked on 21 and 22.12.2026: "at the kitchen we put steps, as many as we want, and we can set them"; built on
	     25.12): one chip each from « to do » to « ready ». A chip touched is renamed, moved or taken out where it stands, « + » adds one; the two ends are the kitchen's own and stay. -->
	<div data-steps role="group" :aria-label="__('The steps of {0}', [label])" class="flex flex-wrap items-center gap-1.5 text-[13px]">
		<span data-step-end :class="END">{{ kitchenStatusLabel("Pending", { board: true }) }}</span>
		<!-- The arrow stays with what it leads to when the line is full -->
		<span v-for="(step, at) in shown" :key="at" :class="LED">
			<span :class="ARROW" aria-hidden="true">→</span>
			<span v-if="at === open" class="inline-flex min-w-0 items-center rounded-[10px] border-2 border-[#141414] bg-white dark:border-ds-paper dark:bg-[#14161b]" @focusout="left">
				<button v-if="shown.length > 1" type="button" data-step-earlier :disabled="at === 0" :aria-label="__('Before')" :title="__('Before')" :class="ICON" @mousedown.prevent @click="move(-1)">←</button>
				<input
					ref="field"
					data-step-name
					:value="text"
					maxlength="40"
					:aria-label="__('Name of the step')"
					:placeholder="__('Cooking, plating, check…')"
					class="h-[calc(var(--pos-target)-4px)] w-[180px] min-w-0 border-0 bg-transparent px-2 py-0 text-[14px] font-medium focus:outline-none focus:ring-0"
					@input="typed($event.target.value)"
					@keydown.enter.prevent.stop="close"
					@keydown.esc.prevent.stop="giveBack"
				/>
				<button v-if="shown.length > 1" type="button" data-step-later :disabled="at === shown.length - 1" :aria-label="__('After')" :title="__('After')" :class="ICON" @mousedown.prevent @click="move(1)">→</button>
				<button type="button" data-step-off :aria-label="__('Take the step out')" :title="__('Take the step out')" :class="ICON" @mousedown.prevent @click="takeOut">×</button>
			</span>
			<button v-else type="button" data-step :title="__('Rename, move or take out this step')" :class="STEP" @click="edit(at)">
				<span class="truncate">{{ kitchenStepLabel(step) }}</span>
			</button>
		</span>
		<button v-if="shown.length < MOST" type="button" data-step-add :aria-label="__('Add a step')" :title="__('Add a step')" :class="PLUS" @mousedown.prevent @click="edit(shown.length)">+</button>
		<span :class="LED">
			<span :class="ARROW" aria-hidden="true">→</span>
			<span data-step-end :class="END">{{ __("Ready", null, "Step of a station") }}</span>
		</span>
		<span v-if="!shown.length" data-one-tap :class="MUTED" :title="__('Its tickets leave the screen in one tap, without « in preparation » first.')">{{ __("One tap") }}</span>
	</div>
</template>

<script setup>
import { computed, nextTick, ref } from "vue"
import { afterThePress } from "@/utils/afterThePress"
import { kitchenStatusLabel, kitchenStepLabel } from "@/utils/kitchenStatus"
import { stepsOf } from "@/utils/stationSteps"

// `steps`: as the flow holds them, « Pending » first and « Ready » last; `change` gives them back the same way
const props = defineProps({ steps: { type: Array, required: true }, label: { type: String, default: "" } })
const emit = defineEmits(["change"])

// What the server takes between the two ends (pos_next/restaurant/station_steps.py)
const MOST = 6
const MUTED = "text-[#524B41] dark:text-ds-sand-300"
const LED = "inline-flex min-w-0 items-center gap-1.5"
const END = `inline-flex min-h-target items-center rounded-[10px] px-2 ${MUTED}`
const STEP = "inline-flex min-h-target max-w-[180px] items-center rounded-[10px] border border-black/15 bg-white px-2.5 font-medium touch-manipulation hover:bg-black/5 dark:border-[rgba(255,251,245,0.14)] dark:bg-transparent"
const PLUS = `inline-flex min-h-target min-w-target items-center justify-center rounded-[10px] border border-dashed border-black/30 text-[16px] hover:bg-black/5 dark:border-[rgba(255,251,245,0.24)] ${MUTED}`
const ICON = `h-[calc(var(--pos-target)-4px)] w-9 max-[1100px]:w-10 shrink-0 text-[16px] hover:bg-black/5 disabled:opacity-30 ${MUTED}`
const ARROW = "text-[#F55D1A]"

const between = computed(() => stepsOf({ steps: props.steps }))
// The step being changed, and the names as they stood when it was opened: one emptied on the way keeps its place among the others until it is left
const open = ref(-1)
const names = ref([])
const text = ref("")
const field = ref(null)
const shown = computed(() => (open.value < 0 ? between.value : names.value))
let before = []
let drawnAgain = false
let opening = 0

// The field is drawn where its step stands: the keyboard goes with it
async function follow(chosen) {
	drawnAgain = true
	await nextTick()
	const input = [field.value].flat()[0]
	input?.focus()
	if (chosen) input?.select()
	drawnAgain = false
}
function edit(at) {
	opening += 1
	// The step left without a name for this one goes, and those after it move up
	at -= names.value.slice(0, at).filter((name) => !name).length
	before = [...between.value]
	names.value = [...before]
	if (at >= before.length) names.value.push("")
	open.value = Math.min(at, names.value.length - 1)
	text.value = names.value[open.value] && kitchenStepLabel(names.value[open.value])
	follow(true)
}

const tell = (steps) => emit("change", ["Pending", ...steps.filter(Boolean), "Ready"])
// The kitchen's own word, typed by hand, is the usual step itself: it is said to each in their language
function asKept(typedName) {
	const name = typedName.trim().replace(/\s+/g, " ")
	return name.toLowerCase() === kitchenStepLabel().toLowerCase() ? "Preparing" : name
}
function typed(value) {
	text.value = value
	names.value[open.value] = asKept(value)
	tell(names.value)
}
function move(by) {
	const [step] = names.value.splice(open.value, 1)
	open.value += by
	names.value.splice(open.value, 0, step)
	tell(names.value)
	follow()
}
function takeOut() {
	const [step] = names.value.splice(open.value, 1)
	if (step) tell(names.value)
	close()
}
function giveBack() {
	tell(before)
	close()
}
function close() {
	open.value = -1
	names.value = []
}
// The focus that goes from the name to its own buttons, or that a field drawn elsewhere loses on the way, has not left the step. What stands after the name moves when it closes: the press that takes the
// focus away still finds its button where it was
function left(event) {
	if (drawnAgain || event.currentTarget.contains(event.relatedTarget)) return
	const mine = opening
	afterThePress(() => mine === opening && close())
}
</script>
