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
	/** The till whose orders are kept: none in a shop, nor once the session is closed or the person gone. */
	const openTill = () => (restaurant.isEnabled && shift.profileName) || null
	const orders = keepTheOrders({
		// The till is read when the question leaves, not when the floor moved: the session may have been closed since (25.12.2026, the server was asked for the orders of no till at all). And what comes
		// back for a till that was closed meanwhile is not kept: the one that is open now is asked for.
		ask: async (known) => {
			for (let till = openTill(); till; till = openTill()) {
				const answer = await call("pos_next.api.restaurant.get_orders_for_a_cut", { pos_profile: till, known })
				if (openTill() === till) return answer
			}
			return null
		},
	})
	watch(
		() => restaurant.tables,
		() => {
			if (openTill()) orders.askSoon()
		},
	)
	onUnmounted(orders.stop)
}
