<!-- //// Neoffice — added file (no upstream equivalent). The order of an open table on a phone, as the waiter mockup -->
<!-- //// draws it (NeoResto lot 1, task 27; product owner, 31.10.2026: « look at your mockup, it is well done… the -->
<!-- //// same for the card as buttons »; mockup WaiterMenu): the ink header (back to the tables, the table, its QR code, the -->
<!-- //// card when the restaurant serves several), the card's types as coloured chips, the card as three buttons per -->
<!-- //// row, and the order one tap away at the bottom. The till decides when it shows (utils/phoneCard.js, -->
<!-- //// phoneOrderShown) and adds the dishes through its own paths: a touch is the card grid's touch, a long press -->
<!-- //// opens the options sheet. Left out until their lot (Ruling 66): the course chips « For: Drinks · Starters · -->
<!-- //// Mains · Desserts » (lot 2, the families of service), « N left » (lot 6, the portions of the day) and the covers -->
<!-- //// of the table, which the till does not record. -->
<!-- //// Neoffice — the covers of the table are in since NeoResto lot 1, covers: the pastille « 3 / 4 » in the ink header and the counter of portions per course under it. -->
<template>
	<Teleport to="body">
		<div
			data-phone-order
			class="phone-order fixed inset-0 z-[290] flex flex-col bg-[#FAF3EA] text-[#141414]"
		>
			<header class="bg-[#141414] text-[#FFFDF8] pt-[env(safe-area-inset-top)]">
				<div class="flex items-center justify-between gap-3 px-4 py-3">
					<button
						type="button"
						data-back
						class="min-h-[44px] -ms-1 ps-1 pe-2 flex items-center text-[15px] text-[#FFFDF8] rounded-[10px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#FFFDF8]"
						@click="askToLeave"
					>
						‹ {{ __("Tables") }}
					</button>
					<div class="flex items-center gap-3 min-w-0">
						<button
							v-if="qrAvailable"
							type="button"
							data-qr
							class="w-11 h-11 shrink-0 flex items-center justify-center rounded-[10px] border border-[#FFFDF8]/40 text-[#FFFDF8] active:bg-[#FFFDF8]/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#FFFDF8]"
							:aria-label="__('Generate QR code for guest ordering')"
							:title="__('Generate QR code for guest ordering')"
							@click="emit('qr')"
						>
							<svg
								width="20"
								height="20"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								stroke-linecap="round"
								stroke-linejoin="round"
								aria-hidden="true"
							>
								<rect width="5" height="5" x="3" y="3" rx="1" />
								<rect width="5" height="5" x="16" y="3" rx="1" />
								<rect width="5" height="5" x="3" y="16" rx="1" />
								<path d="M21 16h-3a2 2 0 0 0-2 2v3" />
								<path d="M21 21v.01" />
								<path d="M12 7v3a2 2 0 0 1-2 2H7" />
								<path d="M3 12h.01" />
								<path d="M12 3h.01" />
								<path d="M12 16v.01" />
								<path d="M16 12h1" />
								<path d="M21 12v.01" />
								<path d="M12 21v-1" />
							</svg>
						</button>
						<!-- //// Neoffice — the people seated at the table (NeoResto lot 1, covers): « 3 / 4 » (people / seats) or a dash while nobody said; a press asks the number (the page opens the dialog). A takeaway has no table to seat people at. -->
						<button
							v-if="!cartStore.isTakeaway"
							type="button"
							data-covers
							class="min-h-[44px] min-w-[44px] shrink-0 px-2.5 flex items-center justify-center gap-1.5 rounded-[10px] border border-[#FFFDF8]/40 text-[14px] font-semibold text-[#FFFDF8] active:bg-[#FFFDF8]/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#FFFDF8]"
							:aria-label="hasCovers ? __('Change the number of people') : __('Set people')"
							:title="hasCovers ? __('Change the number of people') : __('Set people')"
							@click="emit('covers')"
						>
							<svg
								width="18"
								height="18"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								stroke-linecap="round"
								stroke-linejoin="round"
								aria-hidden="true"
							>
								<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
								<circle cx="9" cy="7" r="4" />
								<path d="M23 21v-2a4 4 0 0 0-3-3.87" />
								<path d="M16 3.13a4 4 0 0 1 0 7.75" />
							</svg>
							<span v-if="hasCovers" data-covers-value class="tabular-nums">{{ coversText }}</span>
							<span v-else data-covers-empty aria-hidden="true">&ndash;</span>
						</button>
						<!-- //// Neoffice — the beeper handed to the guest (NeoResto, beepers layer 1): « 12 » with a bell, or a dash while none was given; only when the restaurant hands out beepers, on a table and on a takeaway ticket. A press asks the number (the page opens the window). -->
						<button
							v-if="restaurantStore.useBeepers"
							type="button"
							data-beeper
							class="min-h-[44px] min-w-[44px] shrink-0 px-2.5 flex items-center justify-center gap-1.5 rounded-[10px] border border-[#FFFDF8]/40 text-[14px] font-semibold text-[#FFFDF8] active:bg-[#FFFDF8]/20"
							:aria-label="hasBeeper ? __('Change the beeper') : __('Give a beeper')"
							:title="hasBeeper ? __('Change the beeper') : __('Give a beeper')"
							@click="emit('beeper')"
						>
							<svg
								width="18"
								height="18"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								stroke-linecap="round"
								stroke-linejoin="round"
								aria-hidden="true"
							>
								<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
								<path d="M13.73 21a2 2 0 0 1-3.46 0" />
							</svg>
							<span v-if="hasBeeper" data-beeper-value class="tabular-nums">{{ beeperNumber }}</span>
							<span v-else data-beeper-empty aria-hidden="true">&ndash;</span>
						</button>
						<!-- //// Neoffice — « ＋ Group » (NeoResto lot 1, notes): opens a second group at a table that has one note. Icon only on the phone, where the header is narrow; from two notes on the row of pills has its own ＋. -->
						<button
							v-if="notes.showAddGroup.value"
							type="button"
							data-add-note
							class="min-h-[44px] min-w-[44px] shrink-0 flex items-center justify-center rounded-[10px] border border-dashed border-[#FFFDF8]/50 text-[#FFFDF8] active:bg-[#FFFDF8]/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#FFFDF8]"
							:aria-label="__('Add a group to this table')"
							:title="__('Add a group to this table')"
							@click="emit('note-add')"
						>
							<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
						</button>
						<!-- //// Neoffice — « Move »: the order changes table (asked on 20.12.2026). Icon only on the phone, where the header is narrow; only a table whose order exists has it. -->
						<button
							v-if="canMoveTable"
							type="button"
							data-move-table
							class="min-h-[44px] min-w-[44px] shrink-0 flex items-center justify-center rounded-[10px] border border-dashed border-[#FFFDF8]/50 text-[#FFFDF8] active:bg-[#FFFDF8]/15"
							:aria-label="__('Move this order to another table')"
							:title="__('Move this order to another table')"
							@click="emit('move-table')"
						>
							<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 14 20 9 15 4" /><path d="M4 20v-7a4 4 0 0 1 4-4h12" /></svg>
						</button>
						<div class="text-end min-w-0">
							<div data-table-name class="font-bold text-[16px] leading-tight truncate">{{ orderName }}</div>
						</div>
					</div>
				</div>
				<!-- //// Neoffice — where the order comes from when it is not from the server: not sent yet, or read before the network was cut (24.12.2026) -->
				<div v-if="cartStore.keptOrder || cartStore.readFromTheDevice" class="px-3 pb-2">
					<OrderPlaceChip />
				</div>
				<!-- The card row: the restaurant's cards when it serves several; another card fetched by hand ends it -->
				<div
					v-if="cards.length > 1 || $slots['card-row-end']"
					class="flex items-center gap-1.5 px-3 pb-1 overflow-x-auto phone-order__strip"
				>
					<!-- A finger's target is 44 px high; the pill is drawn inside it -->
					<button
						v-for="one in cards"
						:key="one.name"
						type="button"
						data-card-pill
						:aria-pressed="String(one.name === card?.name)"
						class="min-h-[44px] shrink-0 flex items-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#FFFDF8]"
						@click="emit('update:selectedCard', one.name)"
					>
						<span
							:class="[
								'h-8 px-3 flex items-center rounded-full text-[13px] whitespace-nowrap border transition-colors duration-100',
								one.name === card?.name
									? 'bg-[#FFFDF8] border-[#FFFDF8] text-[#141414] font-bold'
									: 'bg-transparent border-[#FFFDF8]/35 text-[#FFFDF8]',
							]"
							>{{ cardLabel(one) }}</span
						>
					</button>
					<slot name="card-row-end" />
				</div>
				<!-- //// Neoffice — the groups of the table, `[.1 Dupont] [.2] [＋]` (NeoResto lot 1, notes): a row under the ink header, from two notes on. The pills stand on the ink: the current one is paper. -->
				<div v-if="notes.showPills.value" data-notes-strip class="px-3 pb-1">
					<TableNotePills
						:pills="notes.pills.value"
						:can-add="notes.canAdd.value"
						:currency="shiftStore.profileCurrency"
						on-ink
						@select="(rank) => emit('note-select', rank)"
						@add="emit('note-add')"
						@rename="(rank) => emit('note-rename', rank)"
					/>
				</div>
			</header>

			<!-- //// Neoffice — the portions per course against the people seated (NeoResto lot 1, covers): « Starters 3/3 ✓ · Mains 2/3 », only while the number is set and a course has a line -->
			<div v-if="coverChips.length > 0" data-covers-counter class="shrink-0 px-3 pt-2 overflow-x-auto phone-order__strip">
				<CoverCounter :chips="coverChips" />
			</div>

			<!-- Lot 2 (the families of service) puts its row « For: Drinks · Starters · Mains · Desserts » here -->

			<nav
				v-if="sections.chips.length > 0"
				class="flex gap-1.5 px-3 pt-2.5 pb-2 overflow-x-auto phone-order__strip whitespace-nowrap shrink-0"
			>
				<button
					type="button"
					data-type-chip
					:aria-pressed="String(activeChip === null)"
					:class="chipClasses(activeChip === null)"
					:style="chipStyle(null, activeChip === null)"
					@click="chip = null"
				>
					{{ __("All") }}
				</button>
				<button
					v-for="one in topChips"
					:key="one.key"
					type="button"
					data-type-chip
					:aria-pressed="String(activeChip === one.key)"
					:class="chipClasses(activeChip === one.key)"
					:style="chipStyle(one, activeChip === one.key)"
					@click="chip = one.key"
				>
					{{ one.label }}
				</button>
			</nav>
			<!-- //// Neoffice — the sub-categories of the category chosen, one level under its chip (NeoResto lot 1, product owner, 03.11.2026) -->
			<nav
				v-if="subChips.length > 0"
				class="flex gap-1.5 px-3 pb-2 overflow-x-auto phone-order__strip whitespace-nowrap shrink-0"
				data-sub-chips
			>
				<button
					v-for="one in subChips"
					:key="one.key"
					type="button"
					data-sub-chip
					:aria-pressed="String(activeChip === one.key)"
					:class="chipClasses(activeChip === one.key)"
					:style="chipStyle(one, activeChip === one.key)"
					@click="chip = activeChip === one.key ? activeTop : one.key"
				>
					{{ one.label }}
				</button>
			</nav>

			<main class="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 pt-1 pb-3">
				<CardButtonGrid
					v-if="shownButtons.length > 0"
					:buttons="shownButtons"
					:pictures="pictures"
					@tap="(button) => emit('pick', button.entry)"
					@press="(button) => emit('options', button.entry)"
				/>
				<p v-else data-card-empty class="py-10 text-center text-[14px] text-[#6F665A]">{{ __("No items") }}</p>
			</main>

			<footer
				class="shrink-0 bg-[#FFFDF8] border-t border-[#ECE7DE] px-3 pt-2.5 pb-[max(12px,env(safe-area-inset-bottom))]"
			>
				<button
					type="button"
					data-open-order
					class="w-full min-h-[54px] px-4 flex items-center justify-between gap-3 rounded-[12px] bg-[#141414] text-[#FFFDF8] font-bold text-[16px] active:bg-[#000000] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414]"
					@click="emit('open-order')"
				>
					<span data-order-count class="truncate">{{ orderCount }}</span>
					<span data-order-total class="shrink-0 tabular-nums">{{ orderTotal }}</span>
				</button>
				<p data-gesture-hint class="mt-1.5 text-center text-[12px] text-[#6F665A]">
					{{ __("Tap: +1 · long press: options and remark") }}
				</p>
			</footer>

			<!-- Leaving clears the order on this phone: with lines not sent to the kitchen yet, « ‹ Tables » asks first, and -->
			<!-- staying is the default (Ruling 90). Nothing is asked when every line was sent. -->
			<div
				v-if="leaveAsk"
				data-leave-ask
				role="alertdialog"
				aria-modal="true"
				:aria-label="leaveQuestion"
				class="phone-order__overlay absolute inset-0 z-10 flex items-end justify-center px-3 pb-[max(16px,env(safe-area-inset-bottom))]"
				@click.self="stay"
				@keydown.esc.stop="stay"
			>
				<div class="w-full max-w-[420px] rounded-[16px] bg-[#FFFDF8] p-4">
					<p data-leave-question class="m-0 text-[16px] font-bold leading-snug text-[#141414]">{{ leaveQuestion }}</p>
					<div class="mt-4 flex gap-2.5">
						<button
							type="button"
							data-leave-go
							class="flex-1 min-h-[44px] rounded-[12px] border border-[#DCD4C7] bg-[#FFFDF8] text-[#141414] font-bold text-[16px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414]"
							@click="leave"
						>
							{{ __("Leave") }}
						</button>
						<button
							ref="stayButton"
							type="button"
							data-leave-stay
							class="flex-1 min-h-[44px] rounded-[12px] bg-[#141414] text-[#FFFDF8] font-bold text-[16px] active:bg-[#000000] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414]"
							@click="stay"
						>
							{{ __("Stay") }}
						</button>
					</div>
				</div>
			</div>
		</div>
	</Teleport>
</template>

<script setup>
import { computed, nextTick, ref, watch } from "vue"
import { usePOSCartStore } from "@/stores/posCart"
import { usePOSSettingsStore } from "@/stores/posSettings"
import { usePOSShiftStore } from "@/stores/posShift"
import { useRestaurantStore } from "@/stores/restaurant"
import { cardLabel } from "@/utils/cardLabel"
import { formatCurrency, formatCurrencyNumber } from "@/utils/currency"
import { articleCount, cardSections, formatCount, orderedByItem, softTint, unsentLines, withMenus } from "@/utils/phoneCard"
import CardButtonGrid from "./CardButtonGrid.vue"
//// Neoffice — the people seated at the table and the counter of portions per course (NeoResto lot 1, covers)
import CoverCounter from "@/components/restaurant/CoverCounter.vue"
import { courseChips, normalizeCovers } from "@/utils/coverCounts"
import { normalizeBeeper } from "@/utils/beeperNumbers"
//// Neoffice — the groups of the table (.1, .2): the row of pills, and what the cart says of them (NeoResto lot 1, notes)
import TableNotePills from "@/components/restaurant/TableNotePills.vue"
//// Neoffice — see the template
import OrderPlaceChip from "@/components/restaurant/OrderPlaceChip.vue"
import { useTableNotePills } from "@/composables/useTableNotePills"

const props = defineProps({
	// The cards the till offers right now (the restaurant store's active cards)
	cards: { type: Array, default: () => [] },
	// The card chosen, shared with the card row of a tablet
	selectedCard: { type: String, default: "" },
	// The stock of a card item, null when not counted: the card grid's rule (POSSale.vue, getCardItemStock)
	stockOf: { type: Function, default: () => null },
	//// Neoffice — a sold-out button is disabled only where the restaurant greys sold-out dishes out (NeoResto lot 1, Daniel, 02.11.2026); otherwise a tap takes the order and the till warns
	greyOut: { type: Boolean, default: true },
	//// Neoffice — whether the kitchen counts an item by portions (an entry of the card answers): a sold-out one stays touchable, the touch asks for more portions
	countedBy: { type: Function, default: () => false },
	//// Neoffice — whether « Move » is offered: the table holds an order that exists (asked on 20.12.2026)
	canMoveTable: { type: Boolean, default: false },
})

//// Neoffice — "covers": the pastille of the people at the table was pressed (NeoResto lot 1, covers)
const emit = defineEmits([
	"update:selectedCard",
	"back",
	"qr",
	"pick",
	"options",
	"open-order",
	"covers",
	//// Neoffice — "beeper": the pastille of the beeper was pressed (NeoResto, beepers layer 1)
	"beeper",
	//// Neoffice — a pill of the table's groups was tapped, the ＋ pressed, a group's name asked (NeoResto lot 1, notes)
	"note-select",
	"note-add",
	"note-rename",
	//// Neoffice — « Move » was pressed: the order changes table (asked on 20.12.2026)
	"move-table",
])

const cartStore = usePOSCartStore()
const restaurantStore = useRestaurantStore()
const settingsStore = usePOSSettingsStore()
const shiftStore = usePOSShiftStore()

// The card shown: the one chosen, else the first one
const card = computed(() => props.cards.find((one) => one.name === props.selectedCard) || props.cards[0] || null)
// //// Neoffice — a button takes its item group's colour when its item has none, unless the till switched the colours of the tiles off (POS Settings.tile_colors, on by default)
const familyColours = computed(() => {
	const value = settingsStore.settings?.tile_colors
	return value === undefined || value === null || Boolean(Number(value))
})
//// Neoffice — the menus the till sells now (their days and hours): a phone offers no more than the till does (gastro menus, layer 2, 13.12.2026)
const servedMenus = computed(() => restaurantStore.servedMenus || restaurantStore.activeMenus || [])
const sections = computed(() =>
	withMenus(cardSections(card.value?.items || [], { familyColours: familyColours.value }), servedMenus.value, __("Menus")),
)

// The type chosen (null: all); back to all when the card changes
const chip = ref(null)
watch(
	() => card.value?.name,
	() => {
		chip.value = null
	},
)
const activeChip = computed(() => (sections.value.chips.some((one) => one.key === chip.value) ? chip.value : null))
// //// Neoffice — two rows of chips: the categories, then the sub-categories of the one chosen (itself, or the one its sub-category stands under)
const topChips = computed(() => sections.value.chips.filter((one) => !one.parent))
const activeTop = computed(() => sections.value.chips.find((one) => one.key === activeChip.value)?.parent || activeChip.value)
const subChips = computed(() => (activeTop.value ? sections.value.chips.filter((one) => one.parent === activeTop.value) : []))

// Pictures only where the till asks for them (POS Settings.phone_card_pictures, off by default)
const pictures = computed(() => Boolean(Number(settingsStore.settings?.phone_card_pictures)))

const ordered = computed(() => orderedByItem(cartStore.invoiceItems))
const menus = computed(() => new Map(servedMenus.value.map((menu) => [menu.name, menu])))

function detailOf(entry) {
	if (entry.item_type === "Menu") {
		const menu = menus.value.get(entry.menu)
		const courses = menu?.courses?.length || 0
		// //// Neoffice — one course in the singular, and the fewest guests a menu is for (gastro menus, layers 1 and 2, 13.12.2026)
		const minimum = Math.floor(Number(menu?.min_guests))
		const said = [
			courses === 1 ? __("1 course", null, "Menu courses") : courses ? __("{0} courses", [courses], "Menu courses") : "",
			minimum >= 2 ? __("from {0} guests", [minimum]) : "",
		].filter(Boolean)
		return said.length ? said.join(" · ") : null
	}
	const groups = restaurantStore.getModifiersForItem?.(entry.item, entry.item_group) || []
	return groups.length > 0 ? __("options", null, "Card button") : null
}

const buttons = computed(() =>
	sections.value.buttons.map(({ key, entry, chip: chipKey, color }) => {
		const isItem = entry.item_type === "Item"
		const stock = isItem ? props.stockOf(entry) : null
		return {
			key,
			entry,
			chip: chipKey,
			color,
			name: entry.item_name || entry.menu_name || entry.label || "",
			price: formatCurrencyNumber(Number(entry.price || entry.default_price || 0)),
			detail: detailOf(entry),
			count: isItem ? ordered.value.get(entry.item) || 0 : 0,
			soldOut: props.greyOut && stock !== null && stock !== undefined && Number(stock) <= 0,
			addable: isItem && props.greyOut && stock !== null && stock !== undefined && Number(stock) <= 0 && props.countedBy(entry),
			image: entry.image || null,
		}
	}),
)
// A category chosen shows its own dishes and those of its sub-categories; a sub-category chosen, its own
const topOf = computed(() => new Map(sections.value.buttons.map(({ key, top }) => [key, top])))
const shownButtons = computed(() => {
	const isSub = sections.value.chips.some((one) => one.key === activeChip.value && one.parent)
	const shown =
		activeChip.value === null
			? buttons.value
			: buttons.value.filter((button) =>
					isSub ? button.chip === activeChip.value : topOf.value.get(button.key) === activeChip.value,
				)
	// //// Neoffice — a sub-category chosen needs no heading (its chip says it); otherwise each sub-category opens with its own, over its first button (NeoResto lot 1, product owner, 03.11.2026)
	if (isSub) return shown
	const subs = new Map(sections.value.chips.filter((one) => one.parent).map((one) => [one.key, one]))
	if (subs.size === 0) return shown
	let last = null
	return shown.map((button) => {
		const heading = button.chip !== last && subs.has(button.chip) ? subs.get(button.chip) : null
		last = button.chip
		return heading ? { ...button, heading: { label: heading.label, color: heading.color } } : button
	})
})

//// Neoffice — the groups of the table and the table's label, « Table 5.2 · Dupont » once it has a second note (NeoResto lot 1, notes)
const notes = useTableNotePills()
const orderName = computed(() =>
	cartStore.isTakeaway
		? cartStore.takeawayNumber || ""
		: notes.label.value || cartStore.restaurantTable?.table_name || cartStore.restaurantTable?.name || "",
)
//// Neoffice — the people at the table, « 3 / 4 » with the seats when known (NeoResto lot 1, covers)
const coversCount = computed(() => normalizeCovers(cartStore.restaurantCovers))
const hasCovers = computed(() => coversCount.value !== null)
//// Neoffice — the beeper handed to the guest, shown when it is a valid number (NeoResto, beepers layer 1)
const beeperNumber = computed(() => normalizeBeeper(cartStore.restaurantBeeper))
const hasBeeper = computed(() => beeperNumber.value !== null)
const seats = computed(() => Number(cartStore.restaurantTable?.capacity) || 0)
const coversText = computed(() =>
	seats.value > 0
		? `${coversCount.value} / ${seats.value}`
		: String(coversCount.value),
)
const coverChips = computed(() =>
	hasCovers.value ? courseChips(cartStore.invoiceItems, coversCount.value) : [],
)
const qrAvailable = computed(() =>
	Boolean(restaurantStore.restaurantSettings?.enable_qr_ordering && cartStore.restaurantTable && !cartStore.isTakeaway),
)

const orderCount = computed(() => {
	const count = articleCount(cartStore.invoiceItems)
	if (count === 0) return __("Order · no items")
	if (count === 1) return __("Order · 1 item")
	return __("Order · {0} items", [formatCount(count)])
})
const orderTotal = computed(
	() => `${formatCurrency(Number(cartStore.roundedGrandTotal) || 0, shiftStore.profileCurrency)} ›`,
)

// « ‹ Tables »: the till's closeTable clears the order, so lines not sent to the kitchen yet would be lost in one tap.
// This screen asks first (Ruling 90; the tablet's way back and closeTable itself are left as they are)
const leaveAsk = ref(false)
const stayButton = ref(null)
//// Neoffice — and the lines changed since they were sent (an option given afterwards, 24.12.2026): the way back would lose them too
const changedCount = computed(() => (cartStore.changedSentLines || []).length)
const unsentCount = computed(() => unsentLines(cartStore.invoiceItems).length + changedCount.value)
const leaveQuestion = computed(() => {
	const count = unsentCount.value
	if (changedCount.value > 0 && changedCount.value === count) return __("Leave without validating? What you changed on the order will be lost.")
	if (cartStore.isTakeaway) {
		return count === 1
			? __("Leave this order? 1 line not sent will be lost.")
			: __("Leave this order? {0} lines not sent will be lost.", [count])
	}
	return count === 1
		? __("Leave this table? 1 line not sent will be lost.")
		: __("Leave this table? {0} lines not sent will be lost.", [count])
})

function askToLeave() {
	if (unsentCount.value === 0) {
		emit("back")
		return
	}
	leaveAsk.value = true
	nextTick(() => stayButton.value?.focus?.())
}

function stay() {
	leaveAsk.value = false
}

function leave() {
	leaveAsk.value = false
	//// Neoffice — says that the question about the lines not sent was asked, so that the page does not ask it again (the tablet's question, Daniel, 03.11.2026)
	emit("back", { unsentAsked: true })
}

function chipClasses(active) {
	return [
		"min-h-[36px] shrink-0 px-2.5 rounded-[8px] border-b-[3px] text-[13px] leading-none transition-colors duration-100",
		active ? "font-bold text-[#FFFDF8]" : "text-[#141414]",
	]
}

// A chip in its colour (the mockup: a soft background, a 3 px bottom border); the chosen one in ink
function chipStyle(one, active) {
	const color = one?.color || null
	if (active) return { backgroundColor: "#141414", borderBottomColor: color || "#141414" }
	return color
		? { backgroundColor: softTint(color), borderBottomColor: color }
		: { backgroundColor: "#FFFDF8", borderBottomColor: "#DCD4C7" }
}
</script>

<style scoped>
/* A row that scrolls sideways (the cards, the types) shows no scrollbar: a finger moves it */
.phone-order__strip {
	scrollbar-width: none;
	-ms-overflow-style: none;
}

.phone-order__strip::-webkit-scrollbar {
	display: none;
}

/* The design system's overlay (--surface-overlay); the till does not load the tokens yet, so its value backs it */
.phone-order__overlay {
	background: var(--surface-overlay, rgba(24, 20, 16, 0.55));
}
</style>
