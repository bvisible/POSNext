<template>
	<!-- //// Neoffice — added file (no upstream equivalent). Restaurant mode: a dish is -->
	<!-- //// ordered with choices (cooking, sauce, side) that move the price, which a retail -->
	<!-- //// POS has no notion of. Modifier groups/options are structured doctypes and the -->
	<!-- //// choice is stored as JSON on posa_item_modifiers. (458d81a9 2026-03-20 brought -->
	<!-- //// the file in; 4df0caf1 2026-03-21 "Phase 4A - structured item modifiers" -->
	<!-- //// rewrote it; 0125e4ec the price showed in hardcoded USD instead of the profile -->
	<!-- //// currency; 135bad1d special instructions must hold the customer's free text -->
	<!-- //// only, never the modifier names; c6c81bf1 quantity_value; f1b2c434 two identical -->
	<!-- //// cart lines corrupted each other's price, hence the index-based lookup in -->
	<!-- //// saveModifiers; 1ff2fba2 hands over to the price numpad when the price is 0.) -->
	<Dialog
		v-model="show"
		:options="{ title: item ? item.item_name : __('Modifiers'), size: 'lg' }"
	>
		<template #body-content>
			<div class="space-y-6 p-4 max-h-[60vh] overflow-y-auto">
				<!-- Modifier Groups -->
				<div v-for="group in applicableGroups" :key="group.name" class="space-y-2">
					<div class="flex items-center gap-2">
						<h3 class="text-sm font-bold text-gray-900">{{ group.group_name }}</h3>
						<span v-if="group.required" class="text-[10px] font-bold text-red-600 bg-red-50 px-1.5 py-0.5 rounded">{{ __("Required") }}</span>
						<!-- //// Neoffice — said only where there is a limit (utils/optionGroups, mostChoices, 25.12.2026) -->
						<span v-if="group.selection_type === 'Multiple' && Number.isFinite(mostChoices(group))" class="text-[10px] text-gray-500">
							{{ __("Max {0}", [group.max_selections]) }}
						</span>
					</div>

					<!-- //// Neoffice — an option was 41 px high, 44 for a finger (26.12.2026) -->
					<div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
						<button
							v-for="option in group.options"
							:key="option.option_name"
							@click="toggleOption(group, option)"
							class="relative min-h-[44px] px-3 py-2.5 text-sm font-medium rounded-lg border-2 transition-all text-left"
							:class="isSelected(group, option)
								? 'border-blue-500 bg-blue-50 text-blue-700'
								: 'border-gray-200 bg-white text-gray-700 hover:border-gray-300'"
						>
							<span>{{ option.option_name }}</span>
							<div class="flex items-center gap-2 mt-0.5">
								<span v-if="option.quantity_value > 0" class="text-[10px] font-bold text-indigo-600">
									&times;{{ option.quantity_value }}
								</span>
								<span v-if="option.price_adjustment > 0" class="text-[10px] font-bold text-green-600">
									+{{ formatPrice(option.price_adjustment) }}
								</span>
								<span v-if="option.price_adjustment < 0" class="text-[10px] font-bold text-red-600">
									{{ formatPrice(option.price_adjustment) }}
								</span>
							</div>
							<!-- Checkmark for selected -->
							<svg v-if="isSelected(group, option)" class="absolute top-1 right-1 w-4 h-4 text-blue-600" fill="currentColor" viewBox="0 0 20 20">
								<path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd"/>
							</svg>
						</button>
					</div>
				</div>

				<!-- //// An option added to a line of several: the units it is for (asked on 23.12.2026) -->
				<OptionUnitsStepper v-if="asksForHowMany" v-model="units" :of="item.quantity" />

				<!-- No modifier groups -->
				<div v-if="applicableGroups.length === 0" class="text-center py-4 text-gray-500">
					<p class="text-sm">{{ __("No modifiers available for this item") }}</p>
				</div>

				<!-- //// The « Service » choice (service families, NeoResto lot 1): the course the line belongs to, the field the chip on the -->
				<!-- //// line and « Edit Item Details » change too. Only a table's order of a restaurant that has set a family. -->
				<div v-if="showServiceChoice" data-service-choice class="pt-4 border-t">
					<label class="block text-sm font-medium text-gray-700 mb-2">{{ serviceLabel() }}</label>
					<ServiceFamilyChoice
						v-model="serviceFamily"
						:disabled="!canChangeServiceFamily"
						:hint="canChangeServiceFamily"
					/>
				</div>

				<!-- Free text instructions -->
				<div class="pt-4 border-t">
					<label class="block text-sm font-medium text-gray-700 mb-2">{{ __("Special Instructions") }}</label>
					<textarea
						v-model="instructions"
						rows="2"
						class="w-full px-3 py-2 border border-gray-300 rounded-lg shadow-sm focus:ring-blue-500 focus:border-blue-500 text-sm resize-none"
						:placeholder="__('Enter any special requests...')"
					></textarea>
				</div>
			</div>
		</template>

		<template #actions>
			<div class="flex justify-between items-center w-full">
				<div v-if="totalPriceAdjustment > 0" class="text-sm font-bold text-green-700">
					+{{ formatPrice(totalPriceAdjustment) }}
				</div>
				<div v-else></div>
				<!-- //// Neoffice — 44 px high, they were 28: a waiter closes this window on a tablet, dish after dish (26.12.2026) -->
				<div class="flex gap-2">
					<Button @click="show = false" variant="subtle" class="min-h-[44px]">{{ __("Cancel") }}</Button>
					<Button @click="saveModifiers" variant="solid" class="min-h-[44px]" :disabled="!isValid">{{ __("Confirm") }}</Button>
				</div>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
import { ref, computed, watch } from "vue"
import { Dialog, Button } from "frappe-ui"
import { usePOSCartStore } from "@/stores/posCart"
import { useRestaurantStore } from "@/stores/restaurant"
import { usePOSShiftStore } from "@/stores/posShift"
import { formatCurrency as formatCurrencyUtil } from "@/utils/currency"
import { canChangeFamily, hasServiceFamilies, serviceLabel } from "@/utils/serviceFamilies"
import { asksWhenOrdering, canTakeOptionsForSome, choicesOfALine, groupsAskedWhenOrdering, mostChoices } from "@/utils/optionGroups"
import OptionUnitsStepper from "./OptionUnitsStepper.vue"
import ServiceFamilyChoice from "./ServiceFamilyChoice.vue"

const emit = defineEmits(["saved"])

const show = ref(false)
const item = ref(null)
const instructions = ref("")
const selections = ref({}) // { groupName: [optionName, ...] }
const serviceFamily = ref("") // the course of the line while the dialog is open
//// Neoffice — opened by the till on a dish just ordered, or from the pencil of its line: the first shows only the groups asked at the order (23.12.2026)
const atOrder = ref(false)
//// Neoffice — the units of the line the options chosen are for (23.12.2026)
const units = ref(1)

const cartStore = usePOSCartStore()
const restaurantStore = useRestaurantStore()
const shiftStore = usePOSShiftStore()

//// Neoffice — the dialog closed, saved or not: a dish added to be given its options and given none joins its plain line; one given a supplement
//// stays a line of its own (asked on 18.12.2026)
watch(show, (open) => {
	if (!open && item.value) cartStore.settleOptionsLine(item.value)
})

// The Service choice belongs to a table's order of a restaurant that has set a family; a line the kitchen has keeps its course
const showServiceChoice = computed(
	() =>
		Boolean(item.value) &&
		Boolean(cartStore.restaurantTable) &&
		!cartStore.isTakeaway &&
		hasServiceFamilies.value,
)
const canChangeServiceFamily = computed(() => canChangeFamily(item.value))

const applicableGroups = computed(() => {
	if (!item.value) return []
	const groups = restaurantStore.getModifiersForItem(
		item.value.item_code,
		item.value.item_group,
	)
	//// Neoffice — a group that waits to be asked for is not shown when the dish is ordered (23.12.2026)
	return atOrder.value ? groupsAskedWhenOrdering(groups) : groups
})

//// Neoffice — an option chosen for a plain line of several: for how many of them? A remark alone is the whole line's, as before (23.12.2026)
const asksForHowMany = computed(
	() =>
		!atOrder.value &&
		canTakeOptionsForSome(item.value) &&
		Object.values(selections.value).some((chosen) => chosen.length > 0),
)

const totalPriceAdjustment = computed(() => {
	let total = 0
	for (const [groupName, selectedOptions] of Object.entries(selections.value)) {
		const group = applicableGroups.value.find((g) => g.group_name === groupName)
		if (!group) continue
		for (const optName of selectedOptions) {
			const opt = group.options.find((o) => o.option_name === optName)
			if (opt) total += Number(opt.price_adjustment) || 0
		}
	}
	return total
})

// Get quantity value from selected options (use the last non-zero quantity found)
const selectedQuantityValue = computed(() => {
	let qty = 0
	for (const [groupName, selectedOptions] of Object.entries(selections.value)) {
		const group = applicableGroups.value.find((g) => g.group_name === groupName)
		if (!group) continue
		for (const optName of selectedOptions) {
			const opt = group.options.find((o) => o.option_name === optName)
			if (opt && Number(opt.quantity_value) > 0)
				qty = Number(opt.quantity_value)
		}
	}
	return qty
})

const isValid = computed(() => {
	// Check all required groups have a selection
	for (const group of applicableGroups.value) {
		if (group.required) {
			const sel = selections.value[group.group_name]
			if (!sel || sel.length === 0) return false
		}
	}
	return true
})

function isSelected(group, option) {
	const sel = selections.value[group.group_name]
	return sel && sel.includes(option.option_name)
}

function toggleOption(group, option) {
	if (!selections.value[group.group_name]) {
		selections.value[group.group_name] = []
	}

	const sel = selections.value[group.group_name]
	const idx = sel.indexOf(option.option_name)

	if (group.selection_type === "Single") {
		// Single select: replace selection
		selections.value[group.group_name] = idx >= 0 ? [] : [option.option_name]
	} else {
		// Multiple select: toggle
		if (idx >= 0) {
			sel.splice(idx, 1)
		} else if (sel.length < mostChoices(group)) {
			//// Neoffice — several means several: the field is born at 1 (utils/optionGroups, mostChoices, 25.12.2026)
			sel.push(option.option_name)
		}
	}

	// Force reactivity
	selections.value = { ...selections.value }
}

function formatPrice(amount) {
	return formatCurrencyUtil(amount, shiftStore.profileCurrency)
}

//// Neoffice — `atOrder`: the till opens the dialog on the dish it has just added (23.12.2026)
function open(cartItem, { atOrder: justOrdered = false } = {}) {
	atOrder.value = justOrdered
	units.value = 1
	item.value = cartItem
	serviceFamily.value = cartItem.service_family || ""

	// Parse existing modifiers if any
	const existingModNames = []
	try {
		const existing = cartItem.posa_item_modifiers
			? JSON.parse(cartItem.posa_item_modifiers)
			: []
		for (const mod of existing) {
			existingModNames.push(...mod.options.map((o) => o.name))
		}
		//// Neoffice — under the name each group has now: one renamed since the order opened with nothing ticked, and « Confirm » took the option off the line (asked on 25.12.2026)
		selections.value = choicesOfALine(existing, applicableGroups.value)
	} catch {
		selections.value = {}
	}

	// Strip old modifier names from instructions (legacy cleanup)
	// Previously, modifier choices were stored in special_instructions as "Béarnaise · À point | Sans sel"
	let rawInstructions = cartItem.posa_special_instructions || ""
	if (existingModNames.length > 0 && rawInstructions) {
		// Remove the modifier summary prefix (everything before the last " | ")
		const parts = rawInstructions.split(" | ")
		if (parts.length > 1) {
			// Check if the first part is just modifier names
			const firstPart = parts[0]
			const allModNames = existingModNames.join(", ")
			const modSummary = firstPart.replace(/ · /g, ", ")
			if (
				modSummary === allModNames ||
				existingModNames.some((n) => firstPart.includes(n))
			) {
				rawInstructions = parts.slice(1).join(" | ")
			}
		} else if (
			existingModNames.every((n) => rawInstructions.includes(n)) &&
			!rawInstructions
				.replace(/[·,\s]/g, "")
				.replace(new RegExp(existingModNames.join("|"), "g"), "")
		) {
			// Instructions is ONLY modifier names — clear it
			rawInstructions = ""
		}
	}
	instructions.value = rawInstructions

	// Pre-select defaults
	for (const group of applicableGroups.value) {
		//// Neoffice — an option that waits to be asked for is never chosen by itself (23.12.2026)
		if (!asksWhenOrdering(group)) continue
		if (!selections.value[group.group_name]) {
			const defaults = group.options
				.filter((o) => o.is_default)
				.map((o) => o.option_name)
			if (defaults.length > 0) {
				selections.value[group.group_name] = defaults
			}
		}
	}

	show.value = true
}

function saveModifiers() {
	if (!item.value) return

	// Build structured modifier JSON
	const modifiers = []
	for (const [groupName, selectedOptions] of Object.entries(selections.value)) {
		if (selectedOptions.length === 0) continue
		const group = applicableGroups.value.find((g) => g.group_name === groupName)
		if (!group) continue

		modifiers.push({
			group: groupName,
			options: selectedOptions.map((optName) => {
				const opt = group.options.find((o) => o.option_name === optName)
				const entry = {
					name: optName,
					price_adjustment: Number(opt?.price_adjustment) || 0,
				}
				if (Number(opt?.quantity_value) > 0) {
					entry.quantity_value = Number(opt.quantity_value)
				}
				return entry
			}),
		})
	}

	// Special Instructions = only the free text typed by the user (not modifier choices)
	// Modifier choices are stored separately in posa_item_modifiers JSON
	const freeTextOnly = instructions.value.trim()

	// Find the exact index of this item in the cart (avoids matching wrong duplicate)
	//// Neoffice — the units the options are for leave the line first, when they are not for all of it (23.12.2026)
	const forSome = asksForHowMany.value
	const target = forSome ? cartStore.takeUnitsForOptions(item.value, units.value) || item.value : item.value
	const itemIdx = cartStore.invoiceItems.indexOf(target)

	// Update cart item
	cartStore.updateItemModifiers(
		item.value.item_code,
		item.value.uom,
		JSON.stringify(modifiers),
		freeTextOnly,
		totalPriceAdjustment.value,
		//// Neoffice — an option that sets a quantity (a glass of 3 dl) sets it once per unit (23.12.2026)
		selectedQuantityValue.value * (forSome ? units.value : 1),
		itemIdx,
	)

	// Use direct reference (already the cart item)
	const cartItem = itemIdx >= 0 ? cartStore.invoiceItems[itemIdx] : target
	// The course chosen, when the line can still change it (service families, NeoResto lot 1)
	if (cartItem && showServiceChoice.value && serviceFamily.value !== (cartItem.service_family || "")) {
		cartStore.setServiceFamily(cartItem, serviceFamily.value)
	}
	if (cartItem) {
		emit("saved", cartItem)
	}

	show.value = false
}

defineExpose({ open })
</script>
