<template>
	<!-- //// Neoffice — added file (no upstream equivalent). Side panel to edit one item of a -->
	<!-- //// restaurant card: card price against global Item Price (the same dish costs more on -->
	<!-- //// the evening card), active toggle, description, colour and image, badges. Upstream -->
	<!-- //// POSNext has one price per item and no cards. (Introduced by 37746a8f, 2026-03-26, -->
	<!-- //// whose subject "add print-media-type to prevent double margins in PDF" describes -->
	<!-- //// another part of the same commit; redesigned by ed3361f5, 2026-03-27 "redesign item -->
	<!-- //// edit panel with card/global price, active toggle, header cleanup"; e4769383 the clay -->
	<!-- //// retheme.) -->
	<div class="bg-white" style="display: flex; flex-direction: column; height: 100%; max-height: 100%; overflow: hidden;">
		<!-- //// Neoffice — the drawer's head (design system §6.18): the eyebrow, the dish's name as the title, the cross at the right; the ink action is at the foot -->
		<div class="px-5 pt-4 pb-3 border-b border-gray-200" style="flex-shrink: 0;" data-test="drawer-head">
			<div class="flex items-start justify-between gap-3">
				<div class="min-w-0">
					<p class="text-xs uppercase tracking-widest text-gray-500">{{ __('Dish') }}</p>
					<h3 class="text-2xl text-gray-900 truncate" style="font-family: Forum, Georgia, serif; font-weight: 400;">{{ itemName }}</h3>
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
		<div v-else class="p-2.5 space-y-3" style="flex: 1; overflow-y: auto; min-height: 0;">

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

			<!-- Item price: the ERP's price list, for whoever may change it there (the server checks it again).
			     Written « Item price in Management » (product owner, 13.12.2026: « affiche prix de l'article dans gestion »): it is the
			     price the Product Management screen shows; the explanation is a tooltip, not a permanent line -->
			<div v-if="canEditGlobalPrice">
				<label
					class="text-[10px] font-bold text-gray-500 uppercase tracking-wider"
					:title="__('The ERP price list, the same as in Product Management: it applies to every card that serves this item')"
				>{{ __('Item price in Management') }}</label>
				<input
					v-model.number="editData.globalPrice"
					type="number"
					step="0.01"
					class="w-full px-2.5 py-1.5 border rounded-lg text-sm text-right mt-1 focus:ring-2 focus:ring-blue-400 focus:outline-none"
				/>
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
						:class="editData.cardPrice !== editData.globalPrice ? 'border-amber-300 bg-amber-50' : ''"
					/>
				</div>
				<!-- Quick actions -->
				<div class="flex flex-wrap gap-1 mt-1.5">
					<button v-for="adj in priceAdjustments" :key="adj.label"
						@click="applyPriceAdjustment(adj.factor)"
						class="px-1.5 py-0.5 text-[9px] font-medium rounded border border-gray-200 hover:bg-gray-50 text-gray-600 transition-colors"
						type="button"
					>
						{{ adj.label }}
					</button>
					<button
						@click="editData.cardPrice = editData.globalPrice"
						class="px-1.5 py-0.5 text-[9px] font-medium rounded border border-blue-200 hover:bg-blue-50 text-blue-600 transition-colors ml-auto whitespace-nowrap"
						type="button"
					>
						{{ __("= Item price") }}
					</button>
				</div>
				<p v-if="editData.cardPrice !== editData.globalPrice" class="text-[9px] text-amber-600 mt-0.5">
					{{ __("Differs from the item price") }}
				</p>
			</div>

			<!-- Description, image and colour: the ERP's item sheet, for whoever may edit items there -->
			<div v-if="can.edit_items">
				<label class="text-[10px] font-bold text-gray-500 uppercase tracking-wider">{{ __('Description') }}</label>
				<textarea
					data-test="item-description"
					v-model="editData.description"
					rows="2"
					maxlength="500"
					class="w-full px-2.5 py-1.5 border rounded-lg text-xs mt-1 resize-none focus:ring-2 focus:ring-blue-400 focus:outline-none"
					:placeholder="__('Short description...')"
				></textarea>
				<div class="text-[9px] text-gray-400 text-right">{{ (editData.description || '').length }}/500</div>
			</div>

			<!-- //// Neoffice — the web shop's short and long descriptions of the item, where the site has them: the same item, changed from the till as from the desk (asked on 19.12.2026) -->
			<template v-if="can.edit_items && hasWebshopTexts">
				<div>
					<label class="text-[10px] font-bold text-gray-500 uppercase tracking-wider">{{ __('Short description (web shop)') }}</label>
					<textarea
						data-test="item-short-description"
						v-model="editData.short_description"
						rows="2"
						maxlength="500"
						class="w-full px-2.5 py-1.5 border rounded-lg text-xs mt-1 resize-none focus:ring-2 focus:ring-blue-400 focus:outline-none"
					></textarea>
				</div>
				<div>
					<label class="text-[10px] font-bold text-gray-500 uppercase tracking-wider">{{ __('Long description (web shop)') }}</label>
					<textarea
						data-test="item-long-description"
						v-model="editData.long_description"
						rows="5"
						maxlength="5000"
						class="w-full px-2.5 py-1.5 border rounded-lg text-xs mt-1 resize-y focus:ring-2 focus:ring-blue-400 focus:outline-none"
					></textarea>
					<div class="text-[9px] text-gray-400 text-right">{{ (editData.long_description || '').length }}/5000</div>
				</div>
			</template>

			<!-- Image -->
			<div v-if="can.edit_items">
				<label class="text-[10px] font-bold text-gray-500 uppercase tracking-wider">{{ __('Image') }}</label>
				<div class="mt-1">
					<div v-if="editData.image" class="relative inline-block">
						<img :src="editData.image" class="w-16 h-16 rounded-lg object-cover border border-gray-200" />
						<button @click="editData.image = ''"
							class="absolute -top-1.5 -right-1.5 p-0.5 bg-white rounded-full shadow border border-gray-200 hover:bg-red-50"
							type="button">
							<svg class="w-3 h-3 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
							</svg>
						</button>
					</div>
					<div v-else class="flex gap-1.5">
						<label class="flex items-center gap-1 px-2 py-1 text-[10px] text-gray-600 border border-gray-300 rounded-lg hover:bg-gray-50 cursor-pointer">
							<svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
							</svg>
							{{ __("Upload") }}
							<input type="file" accept="image/*" class="hidden" @change="handleImageUpload" />
						</label>
						<button
							v-if="originalData.has_image_search"
							@click="showImageSearch = true"
							class="flex items-center gap-1 px-2 py-1 text-[10px] text-gray-600 border border-gray-300 rounded-lg hover:bg-gray-50"
							type="button"
						>
							<svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
							</svg>
							{{ __("Search") }}
						</button>
					</div>
				</div>
			</div>

			<!-- Color -->
			<div v-if="can.edit_items">
				<label class="text-[10px] font-bold text-gray-500 uppercase tracking-wider">{{ __('Display Color') }}</label>
				<div class="flex flex-wrap gap-1.5 mt-1">
					<!-- //// Neoffice — the colour of the item's family, which the dish takes while it has none of its own; a touch on it gives the family's colour back -->
					<button
						v-if="familyColor"
						@click="editData.color = ''"
						:class="[
							'w-6 h-6 rounded-full border-2 transition-all duration-100',
							!editData.color
								? 'border-gray-900 scale-110 ring-2 ring-offset-1 ring-gray-400'
								: 'border-dashed border-gray-400 hover:scale-105'
						]"
						:style="{ backgroundColor: familyColor }"
						:title="__('Colour of the family {0}', [familyName])"
						data-family-color
						type="button"
					/>
					<button
						v-for="c in colorPalette"
						:key="c.hex"
						@click="editData.color = (editData.color === c.hex ? '' : c.hex)"
						:class="[
							'w-6 h-6 rounded-full border-2 transition-all duration-100',
							editData.color === c.hex
								? 'border-gray-900 scale-110 ring-2 ring-offset-1 ring-gray-400'
								: 'border-transparent hover:scale-105'
						]"
						:style="{ backgroundColor: c.hex }"
						:title="__(c.name)"
						type="button"
					/>
					<button
						v-if="editData.color"
						@click="editData.color = ''"
						class="w-6 h-6 rounded-full border border-dashed border-gray-300 flex items-center justify-center text-gray-400 hover:text-gray-600"
						:title="familyColor ? __('Back to the colour of the family {0}', [familyName]) : __('Clear color')"
						type="button"
					>
						<svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
						</svg>
					</button>
				</div>
				<p v-if="familyColor" class="mt-1 text-[11px] leading-snug text-gray-500" data-family-color-hint>
					{{ editData.color
						? __('This item has its own colour. The family {0} has another.', [familyName])
						: __('By default, the colour of the family {0}. Choose another one for this item only.', [familyName]) }}
				</p>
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
						@click="toggleOptionGroup(g.name)"
						:class="[
							'px-2 py-1 rounded-md text-[10px] font-medium border transition-all',
							editData.option_groups.includes(g.name)
								? 'bg-blue-50 border-blue-400 text-blue-700'
								: 'bg-white border-gray-200 text-gray-500 hover:border-gray-300'
						]"
						type="button"
					>
						{{ g.group_name }}
						<span v-if="g.required" class="text-red-400 ml-0.5">*</span>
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

		<!-- //// Neoffice — the drawer's foot: the way out with its key at the left, the one ink action named by its verb at the right -->
		<div v-if="!loading" class="px-5 py-3 border-t border-gray-200 bg-white flex items-center justify-between" style="flex-shrink: 0;" data-test="drawer-foot">
			<button type="button" @click="$emit('close')" class="text-sm text-gray-600 hover:text-gray-900">
				{{ __('Close') }} <kbd class="ml-1 px-1.5 py-0.5 text-[11px] rounded border border-gray-300 text-gray-500">Esc</kbd>
			</button>
			<button
				@click="handleSave"
				:disabled="saving || !hasChanges"
				data-test="drawer-save"
				class="px-5 py-2 text-sm font-semibold text-white rounded-lg transition-colors"
				:style="{ backgroundColor: saving || !hasChanges ? '#9ca3af' : '#141414' }"
			>
				{{ saving ? '...' : __('Save') }}
			</button>
		</div>

		<!-- Image Search Dialog -->
		<ImageSearchDialog
			v-model="showImageSearch"
			:initial-query="itemName"
			@image-selected="onImageSelected"
		/>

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
import { ITEM_COLOR_PALETTE } from "@/utils/itemColors"
import ImageSearchDialog from "./ImageSearchDialog.vue"
import ItemSaveConfirmDialog from "./ItemSaveConfirmDialog.vue"
import ItemPortionsSection from "./ItemPortionsSection.vue" //// Neoffice — the portions the kitchen makes (NeoResto lot 1, Daniel, 02.11.2026)

const colorPalette = ITEM_COLOR_PALETTE

const priceAdjustments = [
	{ label: "-20%", factor: 0.8 },
	{ label: "-10%", factor: 0.9 },
	{ label: "-5%", factor: 0.95 },
	{ label: "+5%", factor: 1.05 },
	{ label: "+10%", factor: 1.1 },
	{ label: "+20%", factor: 1.2 },
]

const props = defineProps({
	itemCode: { type: String, required: true },
	itemName: { type: String, default: "" },
	localPrice: { type: Number, default: 0 },
	cardName: { type: String, default: "" },
	cardDisplayName: { type: String, default: "" },
	isDisabled: { type: Boolean, default: false },
})

const emit = defineEmits(["saved", "close"])

const { loadMenuBadges, getBadgesByType, getBadgeIconUrl } = useBadges()
const { showSuccess, showError } = useToast()
const shiftStore = usePOSShiftStore()
// What the server lets the user change (NeoResto lot 1, task 3): the card's price, availability, badges and spice
// level with the cards; the item sheet and the price list with the ERP's own rights on them
const restaurantStore = useRestaurantStore()
const can = computed(() => restaurantStore.can || {})
const canEditGlobalPrice = computed(() => Boolean(can.value.edit_items && can.value.edit_prices))

const loading = ref(true)
const saving = ref(false)
const showImageSearch = ref(false)
const showSaveConfirm = ref(false)
const confirmMode = ref("price") // "price" or "active"
const pendingConfirmQueue = ref([]) // queue of confirmations needed

const originalData = ref({})
// //// Neoffice — whether the site has the web shop's short and long descriptions on its items (the server says it when the panel opens)
const hasWebshopTexts = ref(false)
const familyColor = ref("")
const familyName = ref("")
const editData = ref({
	globalPrice: 0,
	cardPrice: 0,
	description: "",
	short_description: "",
	long_description: "",
	image: "",
	color: "",
	spice_level: 0,
	badges: new Set(),
	option_groups: [],
	disabled: false,
})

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
		editData.value.globalPrice !== snap.globalPrice ||
		editData.value.cardPrice !== snap.cardPrice ||
		editData.value.description !== snap.description ||
		editData.value.short_description !== snap.short_description ||
		editData.value.long_description !== snap.long_description ||
		editData.value.image !== snap.image ||
		editData.value.color !== snap.color ||
		editData.value.spice_level !== snap.spice_level ||
		editData.value.disabled !== snap.disabled ||
		!setsEqual(editData.value.badges, snap.badges) ||
		JSON.stringify([...editData.value.option_groups].sort()) !==
			JSON.stringify([...snap.option_groups].sort())
	)
})

const globalPriceChanged = computed(() => {
	if (!originalEditSnapshot.value) return false
	return editData.value.globalPrice !== originalEditSnapshot.value.globalPrice
})

// The item sheet (the ERP's Item): description, image, colour
const itemSheetChanged = computed(() => {
	const snap = originalEditSnapshot.value
	if (!snap) return false
	return (
		editData.value.description !== snap.description ||
		editData.value.short_description !== snap.short_description ||
		editData.value.long_description !== snap.long_description ||
		editData.value.image !== snap.image ||
		editData.value.color !== snap.color
	)
})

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

function toggleOptionGroup(name) {
	const idx = editData.value.option_groups.indexOf(name)
	if (idx >= 0) editData.value.option_groups.splice(idx, 1)
	else editData.value.option_groups.push(name)
}

function applyPriceAdjustment(factor) {
	const base = editData.value.globalPrice || 0
	editData.value.cardPrice = Math.round(base * factor * 100) / 100
}

async function loadData() {
	loading.value = true
	try {
		await loadMenuBadges()
		const data = await call("pos_next.api.restaurant.get_item_edit_data", {
			item_code: props.itemCode,
			pos_profile: shiftStore.profileName,
		})
		originalData.value = data
		// //// Neoffice — the colour the dish takes from its item group while it has none, and the group's name (see get_item_edit_data)
		familyColor.value = data.service_color || ""
		familyName.value = data.item_group || ""
		hasWebshopTexts.value = Boolean(data.has_webshop_texts)

		const globalPrice = data.price_list_rate || data.standard_rate || 0
		editData.value = {
			globalPrice,
			cardPrice: props.localPrice || globalPrice,
			description: data.description || "",
			short_description: data.short_description || "",
			long_description: data.long_description || "",
			image: data.image || "",
			color: data.custom_color || "",
			spice_level: data.spice_level || 0,
			badges: new Set(data.badges.map((b) => b.menu_badge)),
			option_groups: [...(data.linked_option_groups || [])],
			disabled: props.isDisabled,
		}

		originalEditSnapshot.value = {
			globalPrice: editData.value.globalPrice,
			cardPrice: editData.value.cardPrice,
			description: editData.value.description,
			short_description: editData.value.short_description,
			long_description: editData.value.long_description,
			image: editData.value.image,
			color: editData.value.color,
			spice_level: editData.value.spice_level,
			badges: new Set(editData.value.badges),
			option_groups: [...editData.value.option_groups],
			disabled: editData.value.disabled,
		}
	} catch (e) {
		console.error("[ItemEditPanel] Load failed:", e)
		showError(__("Failed to load item data"))
	}
	loading.value = false
}

// Save flow: check what needs confirmation
function handleSave() {
	pendingConfirmQueue.value = []

	// Check if global price changed → needs confirmation
	if (canEditGlobalPrice.value && globalPriceChanged.value) {
		pendingConfirmQueue.value.push("price")
	}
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
// The question about the price or the availability was closed without an answer: the save is cancelled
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
defineExpose({ hasChanges, saving, save })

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
		// 1. The item sheet (the ERP's Item) and the option groups, only what changed and what the user may change:
		// a manager without the ERP's item rights still saves the rest of the panel
		const details = {}
		if (can.value.edit_items && itemSheetChanged.value) {
			Object.assign(details, {
				description: editData.value.description,
				image: editData.value.image,
				color: editData.value.color,
			})
			// //// Neoffice — the web shop's two texts go only where the site has them, and only when they changed (a long text is stored as paragraphs)
			const snap = originalEditSnapshot.value
			if (hasWebshopTexts.value && editData.value.short_description !== snap.short_description) {
				details.short_description = editData.value.short_description
			}
			if (hasWebshopTexts.value && editData.value.long_description !== snap.long_description) {
				details.long_description = editData.value.long_description
			}
		}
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

		// 3. Handle global price change
		if (canEditGlobalPrice.value && globalPriceChanged.value) {
			const priceScope = confirmations.price || "only_global"
			await call("pos_next.api.restaurant.update_item_price", {
				item_code: props.itemCode,
				price: editData.value.globalPrice,
				scope: priceScope === "global" ? "global" : "global_only",
				card_name: props.cardName,
				pos_profile: shiftStore.profileName,
			})
		}

		// 4. Handle card price (local override) — always local, no confirmation needed
		if (editData.value.cardPrice !== originalEditSnapshot.value.cardPrice) {
			await call("pos_next.api.restaurant.update_item_price", {
				item_code: props.itemCode,
				price: editData.value.cardPrice,
				scope: "local",
				card_name: props.cardName,
				pos_profile: shiftStore.profileName,
			})
		}

		// 5. Handle active/inactive change
		if (activeChanged.value) {
			const activeScope = confirmations.active || "local"
			await call("pos_next.api.restaurant.update_item_active", {
				item_code: props.itemCode,
				disabled: editData.value.disabled ? 1 : 0,
				scope: activeScope,
				card_name: props.cardName,
			})
		}

		// 6. The portions: whether the kitchen counts the dish (the quantity made today is set by its own button)
		if (portionsChanged.value) {
			const saved = await portionsRef.value?.saveCounted?.()
			if (saved === false) throw new Error("The portions could not be saved")
		}

		showSuccess(__("Item updated"))
		confirmResults.value = {}
		emit("saved", {
			cardPrice: editData.value.cardPrice,
			globalPrice: editData.value.globalPrice,
			disabled: editData.value.disabled,
			description: editData.value.description,
			short_description: editData.value.short_description,
			long_description: editData.value.long_description,
			image: editData.value.image,
			color: editData.value.color,
		})
		finishSave(true)
	} catch (e) {
		console.error("[ItemEditPanel] Save error:", e)
		showError(__("Failed to save item"))
		finishSave(false)
	}
	saving.value = false
}

function onImageSelected(imageUrl) {
	editData.value.image = imageUrl
}

async function handleImageUpload(event) {
	const file = event.target.files?.[0]
	if (!file) return
	try {
		const formData = new FormData()
		formData.append("file", file)
		formData.append("is_private", "0")
		formData.append("doctype", "Item")
		formData.append("docname", props.itemCode)
		const res = await fetch("/api/method/upload_file", {
			method: "POST",
			body: formData,
			headers: { "X-Frappe-CSRF-Token": window.csrf_token },
		})
		const data = await res.json()
		if (data.message?.file_url) {
			editData.value.image = data.message.file_url
		}
	} catch (err) {
		showError(__("Failed to upload image"))
	}
	event.target.value = ""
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
