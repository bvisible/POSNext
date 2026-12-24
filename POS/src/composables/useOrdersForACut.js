//// Neoffice — added file (no upstream equivalent). The open orders of the tables are kept on this device each time the floor was read, so that a table opens without the network (24.12.2026;
//// utils/offline/tableOrders.js keeps them, composables/useOpenTable opens from them).
import { onUnmounted, watch } from "vue"
import { usePOSShiftStore } from "@/stores/posShift"
import { useRestaurantStore } from "@/stores/restaurant"
import { call } from "@/utils/apiWrapper"
import { keepTheOrders } from "@/utils/offline/tableOrders"

export function useOrdersForACut() {
	const restaurant = useRestaurantStore()
	const shift = usePOSShiftStore()
	const orders = keepTheOrders({
		ask: (known) => call("pos_next.api.restaurant.get_orders_for_a_cut", { pos_profile: shift.profileName, known }),
	})
	watch(
		() => restaurant.tables,
		() => {
			if (restaurant.isEnabled && shift.profileName) orders.askSoon()
		},
	)
	onUnmounted(orders.stop)
}
