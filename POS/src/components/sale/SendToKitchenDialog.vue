<template>
	<!-- //// Neoffice — added file (no upstream equivalent). Restaurant mode: the order is -->
	<!-- //// fired to the preparation stations long before the bill is paid, which a retail -->
	<!-- //// POS never does. Lines are routed per item, or by item group as a fallback; the -->
	<!-- //// title names the station actually concerned (Send to Cuisine / Bar); lines held -->
	<!-- //// back stay "Waiting" instead of being sent. (c7f6932c 2026-03-23, which also -->
	<!-- //// stopped marking a table Occupied before any draft invoice existed; b86559db -->
	<!-- //// dynamic title; 78a6fda7 colour thumbnail; 34ee11a8 item-group fallback.) -->
	<!-- //// The boxes are ticked by the rhythm of the meal (service families, NeoResto lot 1): at a table the drinks and -->
	<!-- //// the first food family present, the rest held back. The rule is the server's; this is its copy for the boxes. -->
	<Dialog
		v-model="show"
		:options="{
			title: dialogTitle,
			size: 'lg',
		}"
	>
		<template #body-content>
			<div class="p-4 space-y-3">
				<!-- Toolbar -->
				<!-- //// Neoffice — was one row: on a phone the sentence had 75 px beside its two buttons, four lines of one word. It keeps its line, they go under it (26.12.2026) -->
				<div class="flex flex-wrap items-center justify-between gap-2">
					<!-- //// Neoffice — where the kitchen prepares ahead everything goes: no boxes, the order of the meal says when (22.12.2026) -->
					<!-- //// Neoffice — nor is it said of drinks served at the counter, which go nowhere (25.12.2026) -->
					<p v-if="sendsEverything" class="text-sm text-gray-600" data-sends-everything>
						{{ allServedThere ? "" : __("Everything goes to the stations, in the order of the meal") }}
					</p>
					<p v-else class="min-w-[12rem] flex-1 text-sm text-gray-600">{{ __("Select items to send to kitchen") }}</p>
					<div v-if="!sendsEverything" class="flex gap-2">
						<button
							@click="selectAll"
							class="min-h-[44px] px-3 py-1 text-xs font-medium bg-white border border-gray-300 rounded-md hover:bg-gray-50 transition-colors"
						>
							{{ __("Select All") }}
						</button>
						<button
							@click="deselectAll"
							class="min-h-[44px] px-3 py-1 text-xs font-medium bg-white border border-gray-300 rounded-md hover:bg-gray-50 transition-colors"
						>
							{{ __("Deselect All") }}
						</button>
					</div>
				</div>

				<!-- //// Neoffice — a dish a station prepares, but none of the flow this order takes, would leave with no ticket: said before it is sent, never lost in silence (22.12.2026) -->
				<p v-if="sentNowhere.length" data-sent-nowhere role="alert" class="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
					{{ __("No station of this order's flow prepares: {0}. Tell the kitchen, or change the flow in « Stations and flows ».", [sentNowhere.join(", ")]) }}
				</p>

				<!-- Items List -->
				<div class="space-y-1.5 max-h-[60vh] overflow-y-auto">
					<!-- //// Neoffice — the whole line is the box's own label: a finger does not have to find its 20 px (26.12.2026) -->
					<component
						:is="hasABox(item) ? 'label' : 'div'"
						v-for="(item, index) in dialogItems"
						:key="index"
						data-send-line
						class="flex items-center gap-3 p-3 rounded-lg border transition-all"
						:class="[itemRowClass(item), hasABox(item) && 'cursor-pointer']"
					>
						<!-- Checkbox -->
						<input
							v-if="hasABox(item)"
							type="checkbox"
							v-model="item.selected"
							class="w-5 h-5 rounded border-gray-300 text-purple-600 focus:ring-purple-500 cursor-pointer flex-shrink-0"
						/>
						<div v-else class="w-5 h-5 flex-shrink-0" />

						<!-- Item Image -->
						<div class="w-10 h-10 rounded-lg flex-shrink-0 flex items-center justify-center overflow-hidden"
							:style="item.image ? {} : item.custom_color ? { backgroundColor: item.custom_color } : { backgroundColor: '#F3F4F6' }">
							<img
								v-if="item.image"
								:src="item.image"
								:alt="item.item_name"
								class="w-full h-full object-cover"
							/>
							<span v-else class="text-[7px] font-bold leading-tight text-center px-0.5"
								:class="item.custom_color && !isLightColor(item.custom_color) ? 'text-white' : 'text-gray-400'">
								{{ (item.item_name || '').substring(0, 6) }}
							</span>
						</div>

						<!-- Item Info -->
						<div class="flex-1 min-w-0">
							<div class="flex items-center gap-2">
								<span data-line-name class="font-medium text-sm text-gray-900 truncate">{{ item.item_name }}</span>
								<span class="text-xs text-gray-500">x{{ item.quantity || item.qty }}</span>
								<span
									v-if="hasServiceFamilies && item.service_family"
									data-service-family-label
									class="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-gray-100 text-gray-700 flex-shrink-0"
								>
									{{ familyLabel(item.service_family) }}
								</span>
								<!-- //// Neoffice — typed at the counter, whoever rings it up makes it: its station sees nothing of it (asked on 25.12.2026) -->
								<span
									v-if="isServedThere(item)"
									data-served-there
									:title="__('Whoever rings it up prepares it and hands it over.')"
									class="inline-flex items-center px-1.5 py-0.5 rounded-full text-[11px] font-bold border border-gray-300 text-gray-700 flex-shrink-0"
								>
									{{ __("Served on the spot") }}
								</span>
							</div>
							<!-- //// Neoffice — two lines of the same drink are told apart by their options (24.12.2026) -->
							<!-- //// Neoffice — on as many lines as they take, the remark too: several options go together, and the last ones were cut (26.12.2026) -->
							<div v-if="optionNamesOf(item).length" data-line-options class="text-xs text-gray-600 mt-0.5 break-words">
								{{ optionNamesOf(item).join(", ") }}
							</div>
							<div v-if="item.posa_special_instructions" data-line-remark class="text-xs text-blue-600 mt-0.5 break-words">
								{{ item.posa_special_instructions }}
							</div>
						</div>

						<!-- //// Neoffice — a line the kitchen has, changed since: the change goes with this send (24.12.2026) -->
						<span
							v-if="changed.has(index)"
							data-line-changed
							class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold flex-shrink-0 bg-amber-100 text-amber-800"
						>
							{{ __("Changed") }}
						</span>
						<!-- Status Badge (for already-sent items) -->
						<span
							v-else-if="!isSendable(item) && item.kds_status"
							class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold flex-shrink-0"
							:class="statusBadgeClass(item.kds_status)"
						>
							{{ kitchenStatusLabel(item.kds_status) }}
						</span>
					</component>

					<div v-if="dialogItems.length === 0" class="text-center py-8 text-gray-400 text-sm">
						{{ __("No items in cart") }}
					</div>
				</div>
			</div>
		</template>

		<template #actions>
			<div class="flex justify-end gap-2 w-full mt-2">
				<!-- //// Neoffice — 44 px high, they were 28: this window comes up at every order (26.12.2026) -->
				<Button @click="show = false" variant="subtle" class="min-h-[44px]">
					{{ __("Cancel") }}
				</Button>
				<Button
					@click="sendSelected"
					variant="solid"
					theme="blue"
					class="min-h-[44px]"
					:disabled="selectedCount === 0 && !hasChanges"
				>
					<template #prefix>
						<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 10V3L4 14h7v7l9-11h-7z" />
						</svg>
					</template>
					<!-- //// Neoffice — the number is that of the lines a station receives; of all of them when nothing leaves the counter (25.12.2026) -->
					{{ selectedCount === 0 && hasChanges ? __("Save Changes") : `${sendButtonLabel} (${toAStation.length || selectedCount})` }}
				</Button>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
import { ref, computed, toRaw } from "vue"
import { Dialog, Button } from "frappe-ui"
import { usePOSCartStore } from "@/stores/posCart"
import { useRestaurantStore } from "@/stores/restaurant"
//// Neoffice — see sendSelected: the marks of a send the server refuses are put back
import { holdUnsentMarks } from "@/utils/closedSession"
//// Neoffice — see the list: the options of a line, and the lines changed since they were sent (24.12.2026)
import { optionNamesOf } from "@/utils/changedSentLines"
import { isLightColor } from "@/utils/itemColors"
import { isPreparedAhead } from "@/utils/serviceRhythm"
//// Neoffice — what chooses the flow of the order (22.12.2026)
import { orderPlace } from "@/utils/stationRouting"
import { kitchenStatusLabel } from "@/utils/kitchenStatus"
import {
	familyLabel,
	hasServiceFamilies,
	isTableService,
	planKitchenSend,
} from "@/utils/serviceFamilies"
// An offered row (« Offert », NeoResto lot 1, task 24) is part of a dish: it goes to the kitchen with its paid line
import { followsItsPaidLine, isOfferedRow, kitchenFollowers } from "@/utils/offeredRows"

const emit = defineEmits(["items-sent"])

const show = ref(false)
const dialogItems = ref([])
//// Neoffice — the positions of the lines changed since they were sent
const changed = ref(new Set())
// Whether anything of the saved order was changed, a dish held back taken off it included: it can be saved with nothing chosen to send
const hasChanges = ref(false)
const cartStore = usePOSCartStore()
const restaurantStore = useRestaurantStore()

//// Neoffice — the rhythm « Prepared ahead »: every line leaves at once and the courses only order the ticket (asked on 22.12.2026, « tout part »)
const sendsEverything = computed(() => isPreparedAhead(restaurantStore.serviceRhythm))

const selectedCount = computed(
	() => dialogItems.value.filter((i) => i.selected).length,
)

//// Neoffice — a line not sent yet that is served at the counter where it is typed (asked on 25.12.2026, utils/stationRouting.js), and the lines ticked that do go to a station
const isServedThere = (item) => isSendable(item) && Boolean(restaurantStore.isServedOnTheSpot?.(item, orderPlace(cartStore)))
const toAStation = computed(() => dialogItems.value.filter((item) => item.selected && !isServedThere(item)))
const allServedThere = computed(() => selectedCount.value > 0 && !toAStation.value.length)

// Resolve station name for an item (individual item > item group fallback)
function getStationName(item) {
	// A station is shown by its label, never by its name
	if (item.preparation_station)
		return restaurantStore.stationLabel(item.preparation_station)
	const stationInfo = restaurantStore.getStationForItem(
		item.item_code,
		item.item_group,
		orderPlace(cartStore),
	)
	return stationInfo?.station_name || ""
}

// Dynamic title and button label based on selected items' stations
const selectedStationNames = computed(() => {
	const names = new Set()
	//// Neoffice — was every line ticked: one served at the counter goes to no station (25.12.2026)
	for (const item of toAStation.value) {
		const name = getStationName(item)
		if (name) names.add(name)
	}
	return [...names]
})

//// Neoffice — the dishes ticked that the flow of this order sends nowhere, by name (22.12.2026)
const sentNowhere = computed(() => [
	...new Set(
		dialogItems.value
			.filter(
				(item) =>
					item.selected &&
					!item.preparation_station &&
					restaurantStore.routeItem?.(item.item_code, item.item_group, orderPlace(cartStore)).status === "unrouted",
			)
			.map((item) => item.item_name || item.item_code),
	),
])

const dialogTitle = computed(() => {
	//// Neoffice — nothing leaves the counter (25.12.2026)
	if (allServedThere.value) return __("Served on the spot")
	const stations = selectedStationNames.value
	if (stations.length === 1) return __("Send to {0}", [stations[0]])
	if (stations.length > 1) return __("Send to Preparation Stations")
	return __("Send to Preparation")
})

const sendButtonLabel = computed(() => {
	//// Neoffice — idem
	if (allServedThere.value) return __("Validate")
	const stations = selectedStationNames.value
	if (stations.length === 1) return __("Send to {0}", [stations[0]])
	if (stations.length > 1) return __("Send to Preparation")
	return __("Send to Preparation")
})

function isSendable(item) {
	// Can send items that are new (no kds_status) or Waiting
	return !item.kds_status || item.kds_status === "Waiting"
}

//// Neoffice — whether a line has a box to tick: not one its station has, nor any where everything goes (26.12.2026)
const hasABox = (item) => isSendable(item) && !sendsEverything.value

function shouldDefaultCheck(item) {
	// New items (no status) are checked by default
	// Previously Waiting items are NOT checked (they were explicitly held back)
	return !item.kds_status
}

function open() {
	// An offered row (« Offert », task 24) is listed through its paid line, sent with it, held back with it; a whole line offered
	// (no paid line of its dish) is listed on its own, like any dish
	const rows = cartStore.invoiceItems
	const lines = rows.filter((item) => !item.is_free_item && !followsItsPaidLine(rows, item))
	// The boxes of the lines not sent yet are ticked by the rhythm of the meal: at a table the drinks and the first food family
	// present go, the rest is held back; at the counter and on a takeaway everything goes (service families, NeoResto lot 1)
	//// Neoffice — where the kitchen prepares ahead (NeoResto lot 1, the service rhythm, Daniel, 01.11), a line the room would have held is ticked too and leaves marked ahead ("ahead" in the plan)
	const plan = planKitchenSend(
		lines,
		isTableService({
			restaurantTable: cartStore.restaurantTable,
			isTakeaway: cartStore.isTakeaway,
		}),
		[],
		restaurantStore.serviceRhythm,
	)
	const sinceSent = cartStore.changedSentLines || []
	hasChanges.value = sinceSent.length > 0
	changed.value = new Set(lines.flatMap((item, index) => (sinceSent.includes(item) ? [index] : [])))
	dialogItems.value = lines.map((item, index) => ({
		...item,
		// The cart row this line is a copy of: the dish can sit twice (the line the kitchen has, the line that waits)
		_row: item,
		//// Neoffice — whether the plan sends this line ahead; kept with the line so that sending it marks the cart row
		_ahead: plan[index] === "ahead",
		//// Neoffice — where everything goes, a line held by an earlier send goes now too
		selected: isSendable(item)
			? sendsEverything.value ||
				(shouldDefaultCheck(item) && (plan[index] === "send" || plan[index] === "ahead"))
			: false,
	}))
	//// Neoffice — nothing to choose when every line is served at the counter where it is typed: the ticket is validated at once (25.12.2026)
	const unsent = dialogItems.value.filter(isSendable)
	if (unsent.length && !hasChanges.value && unsent.every((item) => item.selected && isServedThere(item))) return sendSelected()
	show.value = true
}

function selectAll() {
	dialogItems.value.forEach((i) => {
		if (isSendable(i)) i.selected = true
	})
}

function deselectAll() {
	dialogItems.value.forEach((i) => {
		i.selected = false
	})
}

// The cart line a dialog line stands for: the row itself, found again by the item and its unit only for a line that has none
function cartLineOf(dialogItem) {
	//// Neoffice — compared as raw objects: the dialog's copy holds the row through a reactive proxy, which a plain list of rows
	//// does not recognise, and a whole line offered (no paid line of its code and unit) has no other way back (task 24).
	const row = dialogItem._row ? toRaw(dialogItem._row) : null
	const own = row ? cartStore.invoiceItems.find((ci) => toRaw(ci) === row) : null
	if (own) return own
	// An offered row shares its paid line's code and unit: the line looked up by them is the paid one (task 24)
	return cartStore.invoiceItems.find(
		(ci) =>
			!isOfferedRow(ci) &&
			ci.item_code === dialogItem.item_code &&
			(ci.uom || "") === (dialogItem.uom || ""),
	)
}

function sendSelected() {
	//// Neoffice — what the lines read before this send, handed to the page: it puts them back if the server refuses it (a closed session)
	const putBack = holdUnsentMarks(cartStore.invoiceItems)
	const selectedItems = dialogItems.value.filter((i) => i.selected)
	const waitingItems = dialogItems.value.filter(
		(i) => isSendable(i) && !i.selected,
	)

	// Update statuses and resolve stations in cart store
	for (const di of selectedItems) {
		const cartItem = cartLineOf(di)
		if (cartItem) {
			cartItem.kds_status = "Pending"
			//// Neoffice — a line the plan sent ahead is marked so on the cart row; the server keeps the mark only where it would have sent the line ahead itself
			if (di._ahead) cartItem.kds_ahead = 1
			// Its offered rows not sent yet go in the same send: never a ticket of their own
			for (const follower of kitchenFollowers(cartStore.invoiceItems, cartItem)) {
				follower.kds_status = "Pending"
				if (di._ahead) follower.kds_ahead = 1
			}
			// Ensure preparation_station is set (individual item > item group fallback)
			if (!cartItem.preparation_station) {
				const stationInfo = restaurantStore.getStationForItem(
					cartItem.item_code,
					cartItem.item_group,
					orderPlace(cartStore),
				)
				if (stationInfo) {
					cartItem.preparation_station = stationInfo.station
				}
			}
		}
	}

	for (const di of waitingItems) {
		const cartItem = cartLineOf(di)
		if (cartItem && !cartItem.kds_status) {
			cartItem.kds_status = "Waiting"
		}
		// Held back with its dish
		for (const follower of cartItem ? kitchenFollowers(cartStore.invoiceItems, cartItem) : []) {
			if (!follower.kds_status) follower.kds_status = "Waiting"
		}
	}

	show.value = false
	emit("items-sent", putBack)
}

function itemRowClass(item) {
	if (!isSendable(item)) {
		return "bg-gray-50 border-gray-200 opacity-60"
	}
	if (item.selected) {
		return "bg-purple-50 border-purple-300"
	}
	return "bg-white border-gray-200 hover:border-gray-300"
}

function statusBadgeClass(status) {
	if (status === "Waiting") return "bg-gray-100 text-gray-600"
	if (status === "Pending") return "bg-yellow-100 text-yellow-700"
	if (status === "Preparing") return "bg-blue-100 text-blue-700"
	if (status === "Ready") return "bg-green-100 text-green-700"
	if (status === "Delivered") return "bg-gray-200 text-gray-500"
	return "bg-indigo-100 text-indigo-700"
}

defineExpose({ open })
</script>
