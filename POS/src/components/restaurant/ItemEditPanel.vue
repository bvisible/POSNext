<template>
	<!-- //// Neoffice — added file (no upstream equivalent). Side panel to edit one item of a -->
	<!-- //// restaurant card: card price against global Item Price (the same dish costs more on -->
	<!-- //// the evening card), active toggle, description, colour and image, badges. Upstream -->
	<!-- //// POSNext has one price per item and no cards. (Introduced by 37746a8f, 2026-03-26, -->
	<!-- //// whose subject "add print-media-type to prevent double margins in PDF" describes -->
	<!-- //// another part of the same commit; redesigned by ed3361f5, 2026-03-27 "redesign item -->
	<!-- //// edit panel with card/global price, active toggle, header cleanup"; e4769383 the clay -->
	<!-- //// retheme.) Since 23.12.2026 it is the sheet of a dish ON A CARD: the article's own fields are shown and changed on the article page only. -->
	<div class="bg-white" style="display: flex; flex-direction: column; height: 100%; max-height: 100%; overflow: hidden;">
		<!-- //// Neoffice — the drawer's head (design system §6.18): the eyebrow, the dish's name as the title, the cross at the right; the ink action is at the foot -->
		<div class="px-5 pt-4 pb-3 border-b border-gray-200" style="flex-shrink: 0;" data-test="drawer-head">
			<div class="flex items-start justify-between gap-3">
				<div class="min-w-0">
					<p class="text-xs uppercase tracking-widest text-gray-500">{{ __('On the card') }}</p>
					<h3 class="text-2xl text-gray-900 truncate" style="font-family: Forum, Georgia, serif; font-weight: 400;">{{ originalData.item_name || itemName }}</h3>
				</div>
				<button @click="$emit('close')" class="w-9 h-9 flex-shrink-0 flex items-center justify-center rounded-full text-gray-500 hover:bg-gray-100" :aria-label="__('Close')">
					<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
					</svg>
				</button>
			</div>
		</div>

		<!-- Loading -->
		<div v-if="loading" class="flex items-center justify-center py-8">
			<div class="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-500"></div>
		</div>

		<!-- Content -->
		<!-- //// Neoffice — the drawer is wide now (asked on 20.12.2026: « le tiroir n'est pas assez grand »): the sections flow in two columns once the drawer measures 640 px or more, and in one below -->
		<div v-else class="item-panel-body p-4" style="flex: 1; overflow-y: auto; min-height: 0;">
		<!-- //// Neoffice — the article, shown and not changed here (asked on 23.12.2026: « on n'a qu'un seul endroit où on modifie […] on fait que réafficher les champs qui sont dans l'article »): « Edit the article » opens its page -->
		<section data-test="article" class="mb-5 flex items-start gap-3 rounded-xl border border-gray-200 bg-gray-50 p-3" :aria-label="__('Article')">
			<img v-if="originalData.image" :src="originalData.image" alt="" class="h-16 w-16 flex-shrink-0 rounded-lg border border-gray-200 object-cover" />
			<div class="min-w-0 flex-1">
				<p class="text-base font-semibold text-gray-900">{{ originalData.item_name }}</p>
				<p v-if="articleDescription" class="mt-0.5 text-sm text-gray-600">{{ articleDescription }}</p>
				<dl class="mt-2 flex flex-wrap gap-x-6 gap-y-1">
					<div v-for="field in articleFields" :key="field.label">
						<dt class="text-xs text-gray-500">{{ field.label }}</dt>
						<dd class="text-sm text-gray-900 tabular-nums">{{ field.value }}</dd>
					</div>
				</dl>
			</div>
			<button
				v-if="canEditArticle"
				type="button"
				data-test="edit-article"
				class="flex-shrink-0 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-800 hover:border-gray-500"
				@click="emit('edit-article', itemCode)"
			>
				{{ __('Edit the article') }}
			</button>
		</section>

		<div class="item-panel-sections">

			<!-- //// Neoffice — the category of the card the dish sits under (asked on 20.12.2026): changing it moves the dish at the end of the other category, saved with the card -->
			<div v-if="categories.length" data-item-category>
				<label class="text-[10px] font-bold text-gray-500 uppercase tracking-wider">{{ __('Category on this card') }}</label>
				<select
					:value="categoryAt"
					data-test="item-category"
					class="w-full px-2.5 py-1.5 border rounded-lg text-sm mt-1 bg-white focus:ring-2 focus:ring-blue-400 focus:outline-none"
					@change="emit('move-to', Number($event.target.value))"
				>
					<option v-if="categoryAt < 0" :value="-1" disabled>{{ __('No category') }}</option>
					<option v-for="heading in categories" :key="heading.at" :value="heading.at">{{ heading.isSub ? '\u00A0\u00A0\u00A0' : '' }}{{ heading.text }}</option>
				</select>
			</div>

			<!-- Active switch -->
			<div class="flex items-center justify-between p-2 rounded-lg" :class="editData.disabled ? 'bg-red-50' : 'bg-green-50'">
				<div class="flex items-center gap-2">
					<span class="w-2.5 h-2.5 rounded-full" :class="editData.disabled ? 'bg-red-400' : 'bg-green-500'"></span>
					<span class="text-xs font-medium" :class="editData.disabled ? 'text-red-700' : 'text-green-700'">
						{{ editData.disabled ? __('Disabled on this card') : __('Active on this card') }}
					</span>
				</div>
				<button
					@click="editData.disabled = !editData.disabled"
					class="relative inline-flex h-5 w-9 items-center rounded-full transition-colors"
					:class="editData.disabled ? 'bg-red-300' : 'bg-green-500'"
				>
					<span class="inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform shadow-sm"
						:class="editData.disabled ? 'translate-x-1' : 'translate-x-4.5'"
						:style="{ transform: editData.disabled ? 'translateX(3px)' : 'translateX(17px)' }"
					></span>
				</button>
			</div>

			<!-- Card Price -->
			<div>
				<label class="text-[10px] font-bold text-gray-500 uppercase tracking-wider">{{ __('Card Price') }}</label>
				<div class="flex items-center gap-1.5 mt-1">
					<input
						v-model.number="editData.cardPrice"
						type="number"
						step="0.01"
						class="flex-1 px-2.5 py-1.5 border rounded-lg text-sm text-right focus:ring-2 focus:ring-amber-400 focus:outline-none"
						:class="editData.cardPrice !== articlePrice ? 'border-amber-300 bg-amber-50' : ''"
					/>
				</div>
				<!-- Quick actions -->
				<div class="flex flex-wrap gap-1 mt-1.5">
					<button
						@click="editData.cardPrice = articlePrice"
						class="px-1.5 py-0.5 text-[9px] font-medium rounded border border-blue-200 hover:bg-blue-50 text-blue-600 transition-colors ml-auto whitespace-nowrap"
						type="button"
					>
						{{ __("= Item price") }}
					</button>
				</div>
				<!-- //// Neoffice — a dish sold on this card alone has one price: the one typed here is the article's too (asked on 30.12.2026) -->
				<p v-if="editData.cardPrice !== articlePrice" data-test="price-hint" class="text-[9px] text-amber-600 mt-0.5">
					{{ changesTheArticle ? __("The price of the article changes too") : __("Differs from the item price") }}
				</p>
			</div>

			<!-- //// Neoffice — ONE colour (asked on 23.12.2026: « pourquoi on a deux couleurs à choisir ? »): the dish has the colour of the category it stands in on the card, else its item group's, until it is given one of its own -->
			<div v-if="can.edit_items" data-dish-color>
				<label class="text-[10px] font-bold text-gray-500 uppercase tracking-wider">{{ __('Colour') }}</label>
				<div v-if="inherited.color" class="mt-1 mb-1.5">
					<button
						type="button"
						data-same-color
						:aria-pressed="!editData.color"
						@click="editData.color = ''"
						class="inline-flex items-center gap-2 rounded-md border px-2 py-1 text-xs"
						:class="!editData.color ? 'border-gray-900 text-gray-900 ring-2 ring-offset-1 ring-gray-400' : 'border-dashed border-gray-300 text-gray-600 hover:border-gray-500'"
					>
						<span class="inline-block h-4 w-4 rounded border border-gray-300" :style="{ backgroundColor: inherited.color }"></span>
						{{ __('Same as {0}', [inherited.name]) }}
					</button>
				</div>
				<div class="mt-1">
					<ColorSwatches v-model="editData.color" :label="__('Colour')" :clearable="!inherited.color" />
				</div>
			</div>

			<!-- Stock (read-only) -->
			<div v-if="originalData.is_stock_item && originalData.stock?.length">
				<label class="text-[10px] font-bold text-gray-500 uppercase tracking-wider">{{ __('Stock') }}</label>
				<div class="mt-1 space-y-0.5">
					<div v-for="(bin, i) in originalData.stock" :key="i"
						class="flex justify-between text-[10px] px-2 py-0.5 rounded"
						:class="bin.qty <= 0 ? 'text-red-600 bg-red-50' : 'text-gray-600 bg-gray-50'">
						<span>{{ bin.warehouse.split(' - ')[0] }}</span>
						<span class="font-medium">{{ bin.qty }}</span>
					</div>
				</div>
			</div>

			<!-- //// Neoffice — the portions the kitchen makes of this product (NeoResto lot 1, Daniel, 02.11.2026) -->
			<ItemPortionsSection
				v-if="can.manage_cards"
				ref="portionsRef"
				:item-code="itemCode"
				@changed="portionsChanged = $event"
			/>

			<!-- Production Options: for whoever manages the option groups -->
			<div v-if="can.manage_options && originalData.all_option_groups?.length">
				<label class="text-[10px] font-bold text-gray-500 uppercase tracking-wider">{{ __('Product Options') }}</label>
				<div class="flex flex-wrap gap-1 mt-1">
					<button
						v-for="g in originalData.all_option_groups"
						:key="g.name"
						data-option-group
						:aria-pressed="hasOptionGroup(g.name)"
						:disabled="givenByItsGroup(g.name)"
						@click="toggleOptionGroup(g.name)"
						:class="[
							'px-2 py-1 rounded-md text-[10px] font-medium border transition-all',
							givenByItsGroup(g.name) ? 'cursor-default opacity-70' : '',
							hasOptionGroup(g.name)
								? 'bg-blue-50 border-blue-400 text-blue-700'
								: 'bg-white border-gray-200 text-gray-500 hover:border-gray-300'
						]"
						type="button"
					>
						{{ g.group_name }}
						<span v-if="g.required" class="text-red-400 ml-0.5">*</span>
						<!-- //// Neoffice — options given to the whole item group: the till asks for them, and this sheet showed them as not chosen (23.12.2026) -->
						<span v-if="givenByItsGroup(g.name)" class="ml-1 font-normal">{{ __('Same as {0}', [originalData.item_group]) }}</span>
					</button>
				</div>
			</div>

			<!-- Divider -->
			<hr class="border-gray-200" />

			<!-- Spice Level -->
			<div>
				<label class="text-[10px] font-bold text-gray-500 uppercase tracking-wider">{{ __('Spice Level') }}</label>
				<div class="flex gap-1 mt-1">
					<button
						v-for="level in 4"
						:key="level - 1"
						@click="editData.spice_level = level - 1"
						class="w-6 h-6 rounded-md flex items-center justify-center text-xs transition-all"
						:style="level - 1 === editData.spice_level
							? (level === 1 ? { backgroundColor: '#e5e7eb', outline: '2px solid #9ca3af' } : { backgroundColor: '#ef4444', color: '#fff', outline: '2px solid #dc2626', transform: 'scale(1.05)' })
							: { backgroundColor: '#f3f4f6' }"
					>
						{{ level === 1 ? '○' : '🌶' }}
					</button>
				</div>
			</div>

			<!-- Badges -->
			<div v-for="group in badgeGroups" :key="group.type">
				<label class="text-[10px] font-bold text-gray-500 uppercase tracking-wider">{{ __(group.label) }}</label>
				<div class="grid grid-cols-2 gap-1 mt-1">
					<button
						v-for="badge in group.badges"
						:key="badge.name"
						@click="toggleBadge(badge.name)"
						class="flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] transition-all"
						:style="editData.badges.has(badge.name)
							? { backgroundColor: badge.color || '#10b981', color: '#fff', fontWeight: '700', border: '2px solid ' + (badge.color || '#10b981') }
							: { backgroundColor: '#f9fafb', color: '#4b5563', border: '2px solid transparent' }"
					>
						<img
							v-if="badge.icon"
							:src="getBadgeIconUrl(badge.icon)"
							:alt="badgeLabel(badge)"
							class="w-3 h-3 flex-shrink-0"
							:style="editData.badges.has(badge.name) ? { filter: 'brightness(0) invert(1)' } : {}"
						/>
						<!-- //// Neoffice — the badge in the language of the till (utils/badgeLabel.js): the seeded names are English data -->
						<span class="truncate">{{ badgeLabel(badge) }}</span>
					</button>
				</div>
			</div>
		</div>
		</div>

		<!-- //// Neoffice — the drawer's foot: the way out with its key at the left, the one ink action named by its verb at the right -->
		<div v-if="!loading" class="px-5 py-3 border-t border-gray-200 bg-white flex items-center justify-between" style="flex-shrink: 0;" data-test="drawer-foot">
			<button type="button" @click="$emit('close')" class="text-sm text-gray-600 hover:text-gray-900">
				{{ __('Close') }} <kbd class="ml-1 px-1.5 py-0.5 text-[11px] rounded border border-gray-300 text-gray-500">Esc</kbd>
			</button>
			<button
				@click="handleSave"
				:disabled="saving || !(hasChanges || placeChanged)"
				data-test="drawer-save"
				class="px-5 py-2 text-sm font-semibold text-white rounded-lg transition-colors"
				:style="{ backgroundColor: saving || !(hasChanges || placeChanged) ? '#9ca3af' : '#141414' }"
			>
				{{ saving ? '...' : __('Save') }}
			</button>
		</div>

		<!-- Save Confirm Dialog -->
		<ItemSaveConfirmDialog
			v-model="showSaveConfirm"
			:card-name="cardDisplayName"
			:mode="confirmMode"
			:is-disabling="editData.disabled"
			@confirm="onSaveConfirm"
		/>
	</div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from "vue"
import { call } from "@/utils/apiWrapper"
import { useToast } from "@/composables/useToast"
import { useBadges } from "@/composables/useBadges"
import { badgeLabel } from "@/utils/badgeLabel"
import { usePOSShiftStore } from "@/stores/posShift"
import { useRestaurantStore } from "@/stores/restaurant"
import ColorSwatches from "./ColorSwatches.vue" //// Neoffice — the colour choice, wider (asked on 20.12.2026)
import ItemSaveConfirmDialog from "./ItemSaveConfirmDialog.vue"
import ItemPortionsSection from "./ItemPortionsSection.vue" //// Neoffice — the portions the kitchen makes (NeoResto lot 1, Daniel, 02.11.2026)

const props = defineProps({
	itemCode: { type: String, required: true },
	itemName: { type: String, default: "" },
	localPrice: { type: Number, default: 0 },
	cardName: { type: String, default: "" },
	cardDisplayName: { type: String, default: "" },
	isDisabled: { type: Boolean, default: false },
	// //// Neoffice — the categories of the card the dish can sit under (cardPlacement.headingsOf), and the one it sits under now (-1: none): the drawer moves it between them
	categories: { type: Array, default: () => [] },
	categoryAt: { type: Number, default: -1 },
	// //// Neoffice — its category was changed on this sheet, or it was just put on the card: the card editor holds that and saves it with the sheet (23.12.2026)
	placeChanged: { type: Boolean, default: false },
	// //// Neoffice — the colour the category gives its dishes, and its name (asked on 23.12.2026)
	headingColor: { type: String, default: "" },
	headingName: { type: String, default: "" },
	// //// Neoffice — the till whose price list is read, named by the editor: the management screen has no open shift
	posProfile: { type: String, default: "" },
})

const emit = defineEmits(["saved", "close", "move-to", "edit-article"])

const { loadMenuBadges, getBadgesByType, getBadgeIconUrl } = useBadges()
const { showSuccess, showError, handleError } = useToast()
const shiftStore = usePOSShiftStore()
// What the server lets the user change (NeoResto lot 1, task 3): the card's price, availability, badges and spice
// level with the cards; the dish's colour with the ERP's right on items; the article page with the rights it asks for
const restaurantStore = useRestaurantStore()
const can = computed(() => restaurantStore.can || {})
const canEditArticle = computed(() => Boolean(can.value.edit_items && can.value.edit_prices))

const loading = ref(true)
const saving = ref(false)
const showSaveConfirm = ref(false)
const confirmMode = ref("active") // the question asked: "active"
const pendingConfirmQueue = ref([]) // queue of confirmations needed

const originalData = ref({})
const editData = ref({
	cardPrice: 0,
	color: "",
	spice_level: 0,
	badges: new Set(),
	option_groups: [],
	disabled: false,
})

//// Neoffice — the article as the sheet shows it: read from the server, never written from here
const articlePrice = computed(() => originalData.value.price_list_rate || originalData.value.standard_rate || 0)
//// Neoffice — the server says whose price it is, and writes it (`item_prices.is_the_articles`): the sheet only tells it
const changesTheArticle = computed(
	() => Boolean(originalData.value.price_is_the_articles) && editData.value.cardPrice > 0 && editData.value.cardPrice !== originalEditSnapshot.value?.cardPrice,
)
const same = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase()
// The ERP fills an empty description with the name: said once is enough
const articleDescription = computed(() => (same(originalData.value.description, originalData.value.item_name) ? "" : originalData.value.description))
const articleFields = computed(() =>
	[
		{ label: __("Item Group"), value: originalData.value.item_group },
		{ label: __("Price"), value: Number(articlePrice.value).toFixed(2) },
		{ label: __("UOM"), value: __(originalData.value.stock_uom || "") },
		{ label: __("Reference"), value: originalData.value.item_code },
	].filter((field) => field.value),
)
// The colour the dish has while it has none of its own, and whose it is
const inherited = computed(() =>
	props.headingColor ? { color: props.headingColor, name: props.headingName } : { color: originalData.value.service_color || "", name: originalData.value.item_group || "" },
)

const originalEditSnapshot = ref(null)

const badgeGroups = computed(() =>
	[
		{
			type: "Allergen",
			label: "Allergens",
			badges: getBadgesByType("Allergen"),
		},
		{ type: "Dietary", label: "Dietary", badges: getBadgesByType("Dietary") },
		{ type: "Quality", label: "Quality", badges: getBadgesByType("Quality") },
	].filter((g) => g.badges.length > 0),
)

//// Neoffice — ticking or unticking « Count the portions » is a change of the panel, saved with the others (product owner, 13.12.2026: « ça ne propose pas d'enregistrer »)
const portionsRef = ref(null)
const portionsChanged = ref(false)

const hasChanges = computed(() => {
	if (!originalEditSnapshot.value) return false
	const snap = originalEditSnapshot.value
	return (
		portionsChanged.value ||
		editData.value.cardPrice !== snap.cardPrice ||
		editData.value.color !== snap.color ||
		editData.value.spice_level !== snap.spice_level ||
		editData.value.disabled !== snap.disabled ||
		!setsEqual(editData.value.badges, snap.badges) ||
		JSON.stringify([...editData.value.option_groups].sort()) !==
			JSON.stringify([...snap.option_groups].sort())
	)
})

const colorChanged = computed(() => Boolean(originalEditSnapshot.value) && editData.value.color !== originalEditSnapshot.value.color)

// What the card prints of the dish: its badges and spice level
const badgesChanged = computed(() => {
	const snap = originalEditSnapshot.value
	if (!snap) return false
	return (
		editData.value.spice_level !== snap.spice_level ||
		!setsEqual(editData.value.badges, snap.badges)
	)
})

const optionGroupsChanged = computed(() => {
	const snap = originalEditSnapshot.value
	if (!snap) return false
	return (
		JSON.stringify([...editData.value.option_groups].sort()) !==
		JSON.stringify([...snap.option_groups].sort())
	)
})

const activeChanged = computed(() => {
	if (!originalEditSnapshot.value) return false
	return editData.value.disabled !== originalEditSnapshot.value.disabled
})

function setsEqual(a, b) {
	if (a.size !== b.size) return false
	for (const item of a) if (!b.has(item)) return false
	return true
}

function toggleBadge(badgeName) {
	const s = new Set(editData.value.badges)
	if (s.has(badgeName)) s.delete(badgeName)
	else s.add(badgeName)
	editData.value.badges = s
}

//// Neoffice — the options the dish has through its item group: changed for the group, in the options, not here
const givenByItsGroup = (name) => (originalData.value.group_option_groups || []).includes(name)
const hasOptionGroup = (name) => givenByItsGroup(name) || editData.value.option_groups.includes(name)

function toggleOptionGroup(name) {
	const idx = editData.value.option_groups.indexOf(name)
	if (idx >= 0) editData.value.option_groups.splice(idx, 1)
	else editData.value.option_groups.push(name)
}

const readServer = () =>
	call("pos_next.api.restaurant.get_item_edit_data", {
		item_code: props.itemCode,
		pos_profile: props.posProfile || shiftStore.profileName,
		card_name: props.cardName,
	})

async function loadData() {
	loading.value = true
	try {
		await loadMenuBadges()
		const data = await readServer()
		originalData.value = data
		editData.value = {
			cardPrice: props.localPrice || articlePrice.value,
			color: data.custom_color || "",
			spice_level: data.spice_level || 0,
			badges: new Set(data.badges.map((b) => b.menu_badge)),
			option_groups: [...(data.linked_option_groups || [])],
			disabled: props.isDisabled,
		}
		originalEditSnapshot.value = {
			...editData.value,
			badges: new Set(editData.value.badges),
			option_groups: [...editData.value.option_groups],
		}
	} catch (e) {
		console.error("[ItemEditPanel] Load failed:", e)
		showError(__("Failed to load item data"))
	}
	loading.value = false
}

//// Neoffice — the article was changed on its page: it is read again, and what was changed here and not saved stays. A card price that was the article's follows it, as it does on the server
//// (item_prices.follow): there is nothing to save for that.
async function readArticle() {
	const before = articlePrice.value
	try {
		originalData.value = await readServer()
	} catch (e) {
		console.error("[ItemEditPanel] The article could not be read again:", e)
		showError(__("Failed to load item data"))
		return
	}
	for (const side of [editData.value, originalEditSnapshot.value]) if (side?.cardPrice === before) side.cardPrice = articlePrice.value
}

// Save flow: check what needs confirmation
function handleSave() {
	pendingConfirmQueue.value = []

	// //// Neoffice — the item's price no longer asks a question (asked on 19.12.2026): the buttons that carried the old price follow it,
	// //// a button with a price of its own keeps it, on this panel as on the product screen (item_prices.follow, server side)
	// Check if active state changed → needs confirmation
	if (activeChanged.value) {
		pendingConfirmQueue.value.push("active")
	}

	if (pendingConfirmQueue.value.length > 0) {
		// Show first confirmation
		confirmMode.value = pendingConfirmQueue.value[0]
		showSaveConfirm.value = true
	} else {
		// No confirmations needed, save directly
		doSave({})
	}
}

const confirmResults = ref({})

//// Neoffice — the card editor asks this panel to save before it moves to another dish, and waits for the answer: true when saved,
//// false when the save was cancelled or failed (asked on 18.12.2026: the edits of a dish were lost when another dish was opened)
let saveWaiter = null
let confirmAnswered = false
function save() {
	if (!hasChanges.value) return Promise.resolve(true)
	return new Promise((resolve) => {
		saveWaiter = resolve
		handleSave()
	})
}
function finishSave(saved) {
	const waiter = saveWaiter
	saveWaiter = null
	if (waiter) waiter(saved)
}
// The question about the availability was closed without an answer: the save is cancelled
watch(showSaveConfirm, (open) => {
	if (open) return
	if (confirmAnswered) {
		confirmAnswered = false
		return
	}
	pendingConfirmQueue.value = []
	confirmResults.value = {}
	finishSave(false)
})
defineExpose({ hasChanges, saving, save, readArticle })

function onSaveConfirm(result) {
	confirmAnswered = true
	showSaveConfirm.value = false
	confirmResults.value[result.action] = result.scope

	// Remove processed item from queue
	pendingConfirmQueue.value.shift()

	if (pendingConfirmQueue.value.length > 0) {
		// Show next confirmation
		confirmMode.value = pendingConfirmQueue.value[0]
		setTimeout(() => {
			showSaveConfirm.value = true
		}, 200)
	} else {
		// All confirmations done, proceed with save
		doSave(confirmResults.value)
	}
}

async function doSave(confirmations) {
	saving.value = true
	try {
		// 1. The dish's colour (the ERP's Item) and the option groups, only what changed and what the user may change:
		// a manager without the ERP's item rights still saves the rest of the panel
		const details = {}
		if (can.value.edit_items && colorChanged.value) details.color = editData.value.color
		if (can.value.manage_options && optionGroupsChanged.value) {
			details.option_groups = JSON.stringify(editData.value.option_groups)
		}
		if (Object.keys(details).length) {
			await call("pos_next.api.restaurant.update_item_details", {
				item_code: props.itemCode,
				...details,
			})
		}

		// 2. The dish's badges and spice level: what its card prints, the cards' data
		if (badgesChanged.value) {
			await call("pos_next.api.restaurant.update_item_badges", {
				item_code: props.itemCode,
				badges: JSON.stringify(Array.from(editData.value.badges)),
				spice_level: editData.value.spice_level,
			})
		}

		// 3. Handle card price (local override) — always local, no confirmation needed
		if (editData.value.cardPrice !== originalEditSnapshot.value.cardPrice) {
			await call("pos_next.api.restaurant.update_item_price", {
				item_code: props.itemCode,
				price: editData.value.cardPrice,
				scope: "local",
				card_name: props.cardName,
				pos_profile: props.posProfile || shiftStore.profileName,
			})
		}

		// 4. Handle active/inactive change
		if (activeChanged.value) {
			const activeScope = confirmations.active || "local"
			await call("pos_next.api.restaurant.update_item_active", {
				item_code: props.itemCode,
				disabled: editData.value.disabled ? 1 : 0,
				scope: activeScope,
				card_name: props.cardName,
			})
		}

		// 5. The portions: whether the kitchen counts the dish (the quantity made today is set by its own button)
		if (portionsChanged.value) {
			const saved = await portionsRef.value?.saveCounted?.()
			if (saved === false) throw new Error("The portions could not be saved")
		}

		showSuccess(__("Item updated"))
		confirmResults.value = {}
		emit("saved", {
			cardPrice: editData.value.cardPrice,
			disabled: editData.value.disabled,
		})
		finishSave(true)
	} catch (e) {
		console.error("[ItemEditPanel] Save error:", e)
		handleError(e, __("Failed to save item"))
		finishSave(false)
	}
	saving.value = false
}

watch(
	() => props.itemCode,
	() => {
		if (props.itemCode) loadData()
	},
)

onMounted(() => {
	if (props.itemCode) loadData()
})
</script>

<style scoped>
/* //// Neoffice — the sections of the drawer flow in two columns once the drawer is wide (asked on 20.12.2026); the drawer is the container, not the screen, because it is docked and its width is its own */
.item-panel-body {
	container-type: inline-size;
}
.item-panel-sections > * {
	margin-bottom: 0.875rem;
	break-inside: avoid;
}
@container (min-width: 640px) {
	.item-panel-sections {
		column-count: 2;
		column-gap: 1.75rem;
	}
}
</style>
