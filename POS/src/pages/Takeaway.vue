<template>
	<!-- //// Neoffice — added file (no upstream equivalent). Takeaway counter screen: -->
	<!-- //// the orders to hand over, filtered by status, with a ready / picked-up -->
	<!-- //// action and a numbered ticket (T-XXX). Upstream has no order that outlives -->
	<!-- //// the cart, hence no pickup queue (644ad918, 2026-03-26 "takeaway module - -->
	<!-- //// settings, page, badge, KDS integration"; 4bc7e6c1 2026-03-26 added the -->
	<!-- //// show-completed toggle; 3e25c3b6 Biome pass). -->
	<div class="flex flex-col h-screen bg-gray-50">
		<!-- Header -->
		<div class="bg-white border-b border-gray-200 px-4 py-3 flex items-center justify-between">
			<div class="flex items-center gap-3">
				<svg class="w-6 h-6 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
					<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
				</svg>
				<h1 class="text-lg font-bold text-gray-900">{{ __("Takeaway Orders") }}</h1>
				<span v-if="orders.length" class="bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full text-xs font-bold">
					{{ readyCount }}/{{ orders.length }}
				</span>
			</div>
			<div class="flex items-center gap-3">
				<label class="flex items-center gap-1.5 text-xs text-gray-500 cursor-pointer select-none">
					<input type="checkbox" v-model="showDelivered" class="rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
					{{ __("Show completed") }}
				</label>
				<button @click="loadOrders" class="p-2 rounded-lg hover:bg-gray-100 text-gray-500" :title="__('Refresh')">
					<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
					</svg>
				</button>
				<a href="/pos/" class="px-3 py-1.5 text-sm font-medium text-gray-600 border border-gray-300 rounded-lg hover:bg-gray-50">
					{{ __("Back to POS") }}
				</a>
			</div>
		</div>

		<!-- Status filter tabs -->
		<div class="bg-white border-b border-gray-200 px-4 py-2 flex gap-2">
			<button
				v-for="tab in statusTabs"
				:key="tab.value"
				@click="selectedStatus = tab.value"
				:class="[
					'px-3 py-1.5 rounded-lg text-xs font-medium transition-colors',
					selectedStatus === tab.value
						? 'bg-blue-100 text-blue-700'
						: 'text-gray-500 hover:bg-gray-100'
				]"
			>
				{{ __(tab.label) }}
				<span v-if="tab.count > 0" class="ml-1 bg-white/50 px-1.5 py-0.5 rounded text-[10px]">{{ tab.count }}</span>
			</button>
		</div>

		<!-- Orders grid -->
		<div class="flex-1 overflow-y-auto p-4">
			<div v-if="loading" class="flex justify-center items-center py-12">
				<div class="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
			</div>

			<div v-else-if="filteredOrders.length === 0" class="text-center py-12">
				<svg class="w-16 h-16 text-gray-300 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
					<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
				</svg>
				<p class="text-gray-400 text-sm">{{ __("No takeaway orders") }}</p>
			</div>

			<div v-else class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
				<div
					v-for="order in filteredOrders"
					:key="order.name"
					class="bg-white rounded-xl border border-gray-200 overflow-hidden hover:shadow-md transition-shadow"
				>
					<!-- Order header -->
					<div class="px-4 py-3 flex items-center justify-between"
						:class="getStatusHeaderClass(order.kds_status)">
						<div>
							<!-- //// Neoffice — the ticket number the restaurant gave the order (task 38b, ruling 122), then the takeaway number it has had until now; never the invoice's name: a draft takes it in an order nobody chose -->
							<span class="font-bold text-sm">{{ ticketLabel(order) }}</span>
							<!-- //// Neoffice — the beeper handed to the guest (NeoResto, beepers layer 1): the number the counter calls when the order is ready -->
							<BeeperChip :beeper="order.beeper" class="ml-2 text-sm" />
							<span v-if="order.customer_name" class="ml-2 text-xs opacity-75">{{ order.customer_name }}</span>
						</div>
						<span class="text-xs font-medium px-2 py-0.5 rounded-full"
							:class="getStatusBadgeClass(order.kds_status)">
							{{ kitchenStatusLabel(order.kds_status || 'Pending') }}
						</span>
					</div>

					<!-- Items list -->
					<div class="px-4 py-2 space-y-1 border-b border-gray-100">
						<div v-for="item in order.items" :key="item.item_code" class="flex justify-between text-sm">
							<span class="text-gray-700">{{ item.qty }}x {{ item.item_name }}</span>
							<span class="text-gray-400">{{ formatCurrency(item.amount) }}</span>
						</div>
					</div>

					<!-- Order footer with actions -->
					<div class="px-4 py-2 flex items-center justify-between">
						<span class="text-xs text-gray-400">{{ formatTime(order.creation) }}</span>
						<div class="flex gap-1.5">
							<button
								v-if="order.kds_status !== 'Ready' && order.kds_status !== 'Delivered'"
								@click="markReady(order)"
								class="px-2.5 py-1 bg-green-500 text-white text-xs font-medium rounded-lg hover:bg-green-600 transition-colors"
							>
								{{ __("Ready") }}
							</button>
							<button
								v-if="order.kds_status === 'Ready'"
								@click="markDelivered(order)"
								class="px-2.5 py-1 bg-blue-500 text-white text-xs font-medium rounded-lg hover:bg-blue-600 transition-colors"
							>
								{{ __("Picked Up") }}
							</button>
						</div>
					</div>
				</div>
			</div>
		</div>
	</div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from "vue"
import { call } from "@/utils/apiWrapper"
import { useRestaurantStore } from "@/stores/restaurant"
import { initSocket } from "@/socket"
import { kitchenStatusLabel } from "@/utils/kitchenStatus"
import { formatTicketNo } from "@/utils/ticketNumber"
//// Neoffice — the beeper handed to the guest, beside the order's number (NeoResto, beepers layer 1)
import BeeperChip from "@/components/restaurant/BeeperChip.vue"
//// Neoffice — takeaway amounts in the site's number format (formatCurrency below).
import { formatCurrencyNumber } from "@/utils/currency"

const restaurantStore = useRestaurantStore()
// The restaurant whose orders this screen shows: the one in the address (the counter is opened from a till in a tab of
// its own, with no till settings loaded), else the till's restaurant, else the server picks the user's open till.
const urlRestaurant = new URLSearchParams(window.location.search).get("restaurant")
const ofTheRestaurant = () => ({
	restaurant: urlRestaurant || restaurantStore.tillRestaurant,
})
const orders = ref([])
const loading = ref(true)
const selectedStatus = ref("")
const showDelivered = ref(
	localStorage.getItem("pos_takeaway_show_delivered") === "true",
)

watch(showDelivered, (val) => {
	localStorage.setItem("pos_takeaway_show_delivered", val ? "true" : "false")
})

const readyCount = computed(
	() => orders.value.filter((o) => o.kds_status === "Ready").length,
)

const statusTabs = computed(() => [
	{ value: "", label: "All", count: orders.value.length },
	{
		value: "Pending",
		label: "Pending",
		count: orders.value.filter(
			(o) => !o.kds_status || o.kds_status === "Pending",
		).length,
	},
	{
		value: "Preparing",
		label: "Preparing",
		count: orders.value.filter((o) => o.kds_status === "Preparing").length,
	},
	{ value: "Ready", label: "Ready", count: readyCount.value },
])

const filteredOrders = computed(() => {
	let result = orders.value
	if (!showDelivered.value) {
		result = result.filter((o) => o.kds_status !== "Delivered")
	}
	if (selectedStatus.value) {
		result = result.filter(
			(o) => (o.kds_status || "Pending") === selectedStatus.value,
		)
	}
	return result
})

async function loadOrders() {
	try {
		// The takeaway orders of the restaurant of this screen
		const res = await call("pos_next.api.restaurant.get_takeaway_orders", {
			_: Date.now(),
			...ofTheRestaurant(),
		})
		orders.value = res || []
	} catch (err) {
		console.error("Failed to load takeaway orders:", err)
	} finally {
		loading.value = false
	}
}

async function markReady(order) {
	await call("pos_next.api.restaurant.update_takeaway_status", {
		invoice_name: order.name,
		status: "Ready",
	})
	loadOrders()
}

async function markDelivered(order) {
	await call("pos_next.api.restaurant.update_takeaway_status", {
		invoice_name: order.name,
		status: "Delivered",
	})
	loadOrders()
}

//// Neoffice — what the header of an order reads (task 38b, ruling 122): the ticket number the restaurant gave it, else the takeaway
//// number it has had until now, else the word. The invoice's own name is never read aloud.
function ticketLabel(order) {
	return (
		formatTicketNo(order.ticket_no, order.ticket_digits) ||
		order.takeaway_number ||
		__("Takeaway")
	)
}

function getStatusHeaderClass(status) {
	switch (status) {
		case "Ready":
			return "bg-green-50"
		case "Preparing":
			return "bg-amber-50"
		case "Delivered":
			return "bg-gray-50"
		default:
			return "bg-blue-50"
	}
}

function getStatusBadgeClass(status) {
	switch (status) {
		case "Ready":
			return "bg-green-100 text-green-700"
		case "Preparing":
			return "bg-amber-100 text-amber-700"
		case "Delivered":
			return "bg-gray-100 text-gray-500"
		default:
			return "bg-blue-100 text-blue-700"
	}
}

function formatCurrency(amount) {
	//// Neoffice — the site's number format (System Settings, CHF 1'234.50 on a Swiss site) as everywhere on the till, see utils/currency.js (product owner, 2026-10-28), not fr-CH.
	return formatCurrencyNumber(Number(amount) || 0)
}

function formatTime(creation) {
	if (!creation) return ""
	const d = new Date(creation)
	return d.toLocaleTimeString("fr-CH", { hour: "2-digit", minute: "2-digit" })
}

// Realtime updates
let socket = null
let pollInterval = null

onMounted(() => {
	loadOrders()
	socket = window.frappe?.realtime || initSocket()
	if (socket) {
		socket.on("takeaway_update", loadOrders)
		socket.on("kds_update", loadOrders)
	}
	// Fallback polling every 30s
	pollInterval = setInterval(loadOrders, 30000)
})

onUnmounted(() => {
	if (socket) {
		socket.off("takeaway_update", loadOrders)
		socket.off("kds_update", loadOrders)
	}
	if (pollInterval) clearInterval(pollInterval)
})
</script>
