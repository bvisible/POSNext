<template>
	<!-- //// Neoffice — added file (no upstream equivalent). Editor for product options -->
	<!-- //// (modifiers): option groups with price supplements, single or multiple selection, -->
	<!-- //// required flag, quantity value, scoped by item or item group. "Medium rare", "extra -->
	<!-- //// cheese" — things a kitchen needs and a retail till like upstream POSNext has no -->
	<!-- //// concept of. (Introduced by d08c57e7, 2026-03-23, whose subject is about the tip -->
	<!-- //// account and not about this file; the feature is 77267945, 2026-03-23 "Product -->
	<!-- //// Options and Card editors in POS"; d96ad42b moves it onto dedicated whitelisted -->
	<!-- //// APIs, c6c81bf1 adds quantity_value, 993392f1 and 3fb0d986 the item and item-group -->
	<!-- //// selectors.) -->
	<!-- //// Neoffice — compact cards, and « New Option Group » at the top (NeoResto lot 1, product owner, 05.11.2026: « c'est des cartes énormes, donc on peut faire plus petit, les faire un peu plus pratique »): the options of a group are chips on a few lines, not one line each; the cards fit three or four to a row; a group being edited takes the whole row. -->
	<Transition name="fade">
		<div v-if="show" class="fixed inset-0 bg-black bg-opacity-50 z-[300]" @click.self="handleClose">
			<div class="fixed inset-0 flex items-center justify-center p-4">
				<div class="w-full h-full max-w-[95vw] max-h-[95vh] bg-white rounded-lg shadow-2xl overflow-hidden flex flex-col">
					<div class="flex items-center justify-between px-6 py-4 border-b bg-gradient-to-r from-teal-50 to-cyan-50">
						<h2 class="text-xl font-bold text-gray-800">{{ __('Product Options') }}</h2>
						<div class="flex items-center gap-3">
							<button v-if="!showNewForm" data-new-group @click="showNewForm = true"
								class="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-gray-700 bg-white rounded-lg border border-gray-300 hover:bg-gray-50 transition-colors">
								<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
									<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" />
								</svg>
								{{ __("New Option Group") }}
							</button>
							<button @click="handleClose" class="text-gray-400 hover:text-gray-600">
								<svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
									<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
								</svg>
							</button>
						</div>
					</div>
					<div class="flex-1 overflow-y-auto p-6">
						<div class="space-y-4">
				<!-- Loading -->
				<div v-if="loading" class="flex justify-center py-8">
					<div class="animate-spin rounded-full h-8 w-8 border-b-2 border-gray-900"></div>
				</div>

				<!-- Option group cards -->
				<div v-else class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 min-[1700px]:grid-cols-4 gap-3 items-start">
					<!-- New group: its name, then its options open for editing -->
					<div v-if="showNewForm" data-new-group-form class="col-span-full border-2 border-dashed border-gray-300 rounded-xl p-3 space-y-3">
						<input v-model="newGroupName" class="w-full px-3 py-2 border rounded-lg text-sm" :placeholder="__('Group name (e.g. Sauce, Cooking)')"
							@keyup.enter="newGroupName && createGroup()" />
						<div class="flex gap-2">
							<Button variant="subtle" size="sm" @click="showNewForm = false; newGroupName = ''">{{ __("Cancel") }}</Button>
							<Button variant="solid" size="sm" @click="createGroup" :loading="creating" :disabled="!newGroupName || creating">{{ __("Create") }}</Button>
						</div>
					</div>
					<div v-for="group in groups" :key="group.name" data-option-group
						class="border rounded-xl p-3 transition-all"
						:class="editingGroup === group.name ? 'col-span-full border-teal-400 shadow-md' : 'border-gray-200 hover:border-gray-300'">

						<!-- Group header -->
						<div class="flex justify-between items-start mb-2">
							<div>
								<h3 class="font-bold text-base">{{ group.group_name }}</h3>
								<div class="flex gap-1.5 mt-1">
									<span class="text-[10px] px-1.5 py-0.5 rounded-full font-bold"
										:class="group.selection_type === 'Single' ? 'bg-blue-100 text-blue-700' : 'bg-purple-100 text-purple-700'">
										{{ group.selection_type === 'Single' ? __('Single choice') : __('Multiple choices') }}
									</span>
									<span v-if="group.required" class="text-[10px] px-1.5 py-0.5 rounded-full font-bold bg-red-100 text-red-700">
										{{ __('Required') }}
									</span>
									<!-- //// Neoffice — the group is not offered when the dish is ordered: it is added from the pencil of the line (asked on 23.12.2026) -->
									<span v-if="!asksWhenOrdering(group)" data-added-afterwards class="text-[10px] px-1.5 py-0.5 rounded-full font-bold bg-[#EFE9DD] text-[#6F665A]">
										{{ __('Added afterwards') }}
									</span>
								</div>
							</div>
							<div class="flex gap-1">
								<button @click="editingGroup = editingGroup === group.name ? null : group.name"
									class="text-xs px-2 py-1 rounded hover:bg-gray-100 text-gray-600">
									{{ editingGroup === group.name ? __("Done") : __("Edit") }}
								</button>
								<!-- //// Neoffice — « Delete » asks to be confirmed (Daniel, 05.11: a click must not delete an option group): the button turns into « Confirm » and « Cancel », and goes back by itself after a few seconds -->
								<template v-if="confirmingDelete === group.name">
									<button data-confirm-delete @click="deleteGroup(group)" class="text-xs px-2 py-1 rounded bg-red-600 text-white font-bold">{{ __("Confirm") }}</button>
									<button data-cancel-delete @click="confirmingDelete = null" class="text-xs px-2 py-1 rounded hover:bg-gray-100 text-gray-600">{{ __("Cancel") }}</button>
								</template>
								<button v-else data-delete-group @click="askToDelete(group.name)" class="text-xs px-2 py-1 rounded hover:bg-red-50 text-red-600">
									{{ __("Delete") }}
								</button>
							</div>
						</div>

						<!-- Options list (view mode) -->
						<div v-if="editingGroup !== group.name" class="flex flex-wrap gap-1" data-option-chips>
							<span v-for="opt in group.options" :key="opt.option_name" data-option-chip
								class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-sm"
								:class="opt.is_default ? 'border-teal-300 bg-teal-50 text-teal-800' : 'border-gray-200 bg-gray-50 text-gray-700'"
								:title="opt.is_default ? __('default') : null">
								<span>{{ opt.option_name }}</span>
								<span v-if="opt.quantity_value" class="text-xs font-medium text-indigo-600">&times;{{ opt.quantity_value }}</span>
								<span v-if="opt.price_adjustment" class="text-xs font-medium"
									:class="opt.price_adjustment > 0 ? 'text-green-600' : 'text-red-600'">
									{{ opt.price_adjustment > 0 ? '+' : '' }}{{ opt.price_adjustment.toFixed(2) }}
								</span>
							</span>
						</div>

						<!-- Edit mode -->
						<div v-else class="mt-3 space-y-3 border-t pt-3">
							<!-- Group settings -->
							<div class="grid grid-cols-2 gap-2">
								<div>
									<label class="text-[10px] font-medium text-gray-500 uppercase">{{ __("Name") }}</label>
									<input v-model="group.group_name" class="w-full px-2 py-1 border rounded text-sm" />
								</div>
								<div>
									<label class="text-[10px] font-medium text-gray-500 uppercase">{{ __("Type") }}</label>
									<div class="flex gap-1 mt-0.5">
										<button @click="group.selection_type = 'Single'"
											class="flex-1 py-1 text-xs font-medium rounded border transition-colors"
											:class="group.selection_type === 'Single' ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200'">
											{{ __("Single") }}
										</button>
										<button @click="group.selection_type = 'Multiple'"
											class="flex-1 py-1 text-xs font-medium rounded border transition-colors"
											:class="group.selection_type === 'Multiple' ? 'border-purple-500 bg-purple-50 text-purple-700' : 'border-gray-200'">
											{{ __("Multiple") }}
										</button>
									</div>
								</div>
							</div>

							<label class="flex items-center gap-2 text-sm cursor-pointer">
								<input type="checkbox" v-model="group.required" class="rounded" />
								{{ __("Required (must choose)") }}
							</label>
							<!-- //// Neoffice — offered when the dish is ordered, or added afterwards from the pencil of its line; a required group is always asked (asked on 23.12.2026) -->
							<div class="flex items-center gap-2 text-sm">
								<label class="flex items-center gap-2" :class="group.required ? 'text-gray-400' : 'cursor-pointer'">
									<input type="checkbox" data-ask-when-ordering class="rounded" :checked="asksWhenOrdering(group)" :disabled="Boolean(group.required)"
										@change="group.ask_when_ordering = $event.target.checked ? 1 : 0" />
									{{ __("Offer when ordering") }}
								</label>
								<HelpBulb v-model:open="offerHelpOpen" :text="offerHelp" />
							</div>
							<p v-if="offerHelpOpen" class="text-xs text-gray-500">{{ offerHelp }}</p>

							<!-- Options editing -->
							<div>
								<label class="text-[10px] font-medium text-gray-500 uppercase mb-1 block">{{ __("Options") }}</label>
								<!-- Column headers -->
								<div class="flex items-center gap-2 mb-1 text-[9px] font-medium text-gray-400 uppercase">
									<span class="flex-1">{{ __("Name") }}</span>
									<span class="w-20 text-right">{{ __("Price \u00B1") }}</span>
									<span class="w-16 text-right">{{ __("Qty") }}</span>
									<span class="w-4"></span>
								</div>
								<div v-for="(opt, idx) in group.options" :key="idx" class="flex items-center gap-2 mb-1">
									<input v-model="opt.option_name" class="flex-1 px-2 py-1 border rounded text-sm" :placeholder="__('Option name')" />
									<input v-model.number="opt.price_adjustment" type="number" step="0.01" class="w-20 px-2 py-1 border rounded text-sm text-right" placeholder="0.00" :title="__('Price adjustment')" />
									<input v-model.number="opt.quantity_value" type="number" step="0.1" min="0" class="w-16 px-2 py-1 border rounded text-sm text-right" placeholder="0" :title="__('Quantity')" />
									<button @click="group.options.splice(idx, 1)" class="text-red-400 hover:text-red-600">
										<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
											<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
										</svg>
									</button>
								</div>
								<button @click="group.options.push({ option_name: '', price_adjustment: 0, quantity_value: 0, is_default: 0 })"
									class="text-xs text-teal-600 hover:text-teal-800 font-medium flex items-center gap-1 mt-1">
									<svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
										<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" />
									</svg>
									{{ __("Add Option") }}
								</button>
							</div>

							<!-- Applicable Item Groups -->
							<div>
								<label class="text-[10px] font-medium text-gray-500 uppercase mb-1 block">{{ __("Applies to item groups") }}</label>
								<div class="flex flex-wrap gap-1 mb-1">
									<span v-for="(ig, idx) in (group.applicable_item_groups || [])" :key="'ig-'+idx"
										class="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200">
										{{ ig }}
										<button @click="group.applicable_item_groups.splice(idx, 1)" class="text-purple-400 hover:text-red-500">&times;</button>
									</span>
								</div>
								<div class="flex gap-1">
									<input v-model="groupSearchInput" class="flex-1 px-2 py-1 border rounded text-xs"
										:placeholder="__('Search item group...')" @input="searchItemGroups" />
								</div>
								<div v-if="groupSearchResults.length" class="mt-1 border rounded max-h-24 overflow-y-auto">
									<div v-for="ig in groupSearchResults" :key="ig.name"
										@click="addItemGroupToGroup(group, ig)"
										class="px-2 py-1 text-xs hover:bg-purple-50 cursor-pointer">
										{{ ig.name }}
									</div>
								</div>
							</div>

							<!-- Applicable Individual Items -->
							<div>
								<label class="text-[10px] font-medium text-gray-500 uppercase mb-1 block">{{ __("Or specific items") }}</label>
								<div class="flex flex-wrap gap-1 mb-1">
									<span v-for="(item, idx) in (group.applicable_items || [])" :key="'it-'+idx"
										class="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
										{{ item }}
										<button @click="group.applicable_items.splice(idx, 1)" class="text-blue-400 hover:text-red-500">&times;</button>
									</span>
								</div>
								<div class="flex gap-1">
									<input v-model="itemSearchInput" class="flex-1 px-2 py-1 border rounded text-xs"
										:placeholder="__('Search item to add...')" @input="searchItemsForGroup" />
								</div>
								<div v-if="itemSearchResults.length" class="mt-1 border rounded max-h-24 overflow-y-auto">
									<div v-for="item in itemSearchResults" :key="item.name"
										@click="addItemToGroup(group, item)"
										class="px-2 py-1 text-xs hover:bg-blue-50 cursor-pointer">
										{{ item.item_name }}
									</div>
								</div>
							</div>

							<div class="flex justify-end">
								<Button variant="solid" size="sm" @click="saveGroup(group)" :loading="saving">
									{{ __("Save") }}
								</Button>
							</div>
						</div>

						<!-- Applicable items (compact) -->
						<div v-if="editingGroup !== group.name && group.applicable_items?.length"
							class="mt-2 pt-2 border-t border-gray-100">
							<span class="text-[10px] text-gray-400">
								{{ __("Applies to") }}: {{ group.applicable_items.slice(0, 3).join(', ') }}
								<span v-if="group.applicable_items.length > 3">+{{ group.applicable_items.length - 3 }}</span>
							</span>
						</div>
					</div>
				</div>
						</div>
					</div>
				</div>
			</div>
		</div>
	</Transition>
</template>

<script setup>
import { ref, computed, onMounted } from "vue"
import { Button } from "frappe-ui"
import { call } from "@/utils/apiWrapper"
import { useToast } from "@/composables/useToast"
import HelpBulb from "@/components/settings/HelpBulb.vue"
import { asksWhenOrdering } from "@/utils/optionGroups"

//// Neoffice — what « Offer when ordering » does, behind its lightbulb (asked on 23.12.2026)
const offerHelp = __("Ticked, the till opens the options as soon as the dish is touched. Unticked, the dish goes to the order as it is, and the option is added afterwards with the pencil of its line.")
const offerHelpOpen = ref(false)

const props = defineProps({ modelValue: Boolean })
//// Neoffice — `options-updated`: the till reads its options again at once, it read them when it opened and never after (asked on 23.12.2026)
const emit = defineEmits(["update:modelValue", "options-updated"])

const show = computed({
	get: () => props.modelValue,
	set: (v) => emit("update:modelValue", v),
})

function handleClose() {
	show.value = false
}

const { showSuccess, showError } = useToast()

// What the server said when it refused, else the till's own words
const toldBy = (error, fallback) => error?.messages?.[0] || fallback
const groups = ref([])
const loading = ref(true)
const saving = ref(false)
const editingGroup = ref(null)
const showNewForm = ref(false)
// A group is being made: the form stays, with its button busy, until the list shows the new one (the list can take seconds on a busy server)
const creating = ref(false)
// The group whose « Delete » was pressed and awaits its confirmation, and the timer that takes the question back
const confirmingDelete = ref(null)
let confirmTimer = null
function askToDelete(name) {
	confirmingDelete.value = name
	clearTimeout(confirmTimer)
	confirmTimer = setTimeout(() => (confirmingDelete.value = null), 6000)
}
const newGroupName = ref("")

const doctype = ref("Product Option Group")
const itemSearchInput = ref("")
const itemSearchResults = ref([])
const groupSearchInput = ref("")
const groupSearchResults = ref([])

let searchTimeout = null
function searchItemsForGroup() {
	clearTimeout(searchTimeout)
	searchTimeout = setTimeout(async () => {
		if (!itemSearchInput.value || itemSearchInput.value.length < 2) {
			itemSearchResults.value = []
			return
		}
		try {
			const q = itemSearchInput.value
			const res = await call(
				"pos_next.api.restaurant.search_items_for_options",
				{ query: q },
			)
			itemSearchResults.value = res || []
		} catch {
			itemSearchResults.value = []
		}
	}, 300)
}

let groupSearchTimeout = null
function searchItemGroups() {
	clearTimeout(groupSearchTimeout)
	groupSearchTimeout = setTimeout(async () => {
		if (!groupSearchInput.value || groupSearchInput.value.length < 2) {
			groupSearchResults.value = []
			return
		}
		try {
			//// Neoffice — a word in every way it is written (« roe » finds « Rœsti », utils/spellings.js), asked on 25.12.2026 (it was a Frappe list on the letters as typed)
			const res = await call("pos_next.api.items.find_item_groups", { search: groupSearchInput.value })
			groupSearchResults.value = res || []
		} catch {
			groupSearchResults.value = []
		}
	}, 300)
}

function addItemGroupToGroup(group, ig) {
	if (!group.applicable_item_groups) group.applicable_item_groups = []
	if (!group.applicable_item_groups.includes(ig.name)) {
		group.applicable_item_groups.push(ig.name)
	}
	groupSearchInput.value = ""
	groupSearchResults.value = []
}

function addItemToGroup(group, item) {
	if (!group.applicable_items) group.applicable_items = []
	if (!group.applicable_items.includes(item.name)) {
		group.applicable_items.push(item.name)
	}
	itemSearchInput.value = ""
	itemSearchResults.value = []
}

async function loadGroups() {
	try {
		const res = await call(
			"pos_next.api.restaurant.get_all_product_option_groups",
		)
		if (res) groups.value = res
	} catch (error) {
		console.error("Failed to load:", error)
		showError(__("Failed to load product options"))
	} finally {
		loading.value = false
	}
}

async function saveGroup(group) {
	saving.value = true
	try {
		await call("pos_next.api.restaurant.save_product_option_group", {
			name: group.name,
			group_name: group.group_name,
			selection_type: group.selection_type,
			required: group.required ? 1 : 0,
			//// Neoffice — see « Offer when ordering » in the form (asked on 23.12.2026)
			ask_when_ordering: asksWhenOrdering(group) ? 1 : 0,
			options: JSON.stringify(group.options.filter((o) => o.option_name)),
			applicable_items: JSON.stringify(group.applicable_items || []),
			applicable_item_groups: JSON.stringify(
				group.applicable_item_groups || [],
			),
		})
		showSuccess(__("Options saved"))
		emit("options-updated")
		editingGroup.value = null
		loadGroups()
	} catch (error) {
		showError(toldBy(error, __("Failed to save options")))
	} finally {
		saving.value = false
	}
}

async function createGroup() {
	if (creating.value) return
	creating.value = true
	try {
		const created = await call("pos_next.api.restaurant.create_product_option_group", {
			group_name: newGroupName.value,
		})
		showSuccess(__("Option group created"))
		emit("options-updated")
		await loadGroups()
		showNewForm.value = false
		newGroupName.value = ""
		// Its options are opened, so that it is seen and can be set up at once
		editingGroup.value = created?.name || null
	} catch (error) {
		showError(toldBy(error, __("Failed to create option group")))
	} finally {
		creating.value = false
	}
}

async function deleteGroup(group) {
	clearTimeout(confirmTimer)
	confirmingDelete.value = null
	try {
		await call("pos_next.api.restaurant.delete_product_option_group", {
			name: group.name,
		})
		showSuccess(__("Option group deleted"))
		emit("options-updated")
		loadGroups()
	} catch (error) {
		showError(toldBy(error, __("Failed to delete option group")))
	}
}

onMounted(loadGroups)
</script>

<style scoped>
.fade-enter-active,
.fade-leave-active {
	transition: opacity 0.2s;
}

.fade-enter-from,
.fade-leave-to {
	opacity: 0;
}
</style>
