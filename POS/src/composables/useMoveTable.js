//// Neoffice — added file (no upstream equivalent). « Move » (asked on 20.12.2026: « ils se déplacent sur une autre table […] ça devient un deuxième ticket sur la table […] tu dois aviser la cuisine »):
//// the waiter moves the order of the table he is on to another table of the restaurant. The order must exist on the server and have nothing unsent (a line not sent would be left behind), the
//// server does the move (`move_order_to_table`: the next group of a table that holds one, the kitchen's cards and the floor plan told), and the till goes back to the floor plan, where the
//// table has changed.
import { computed, ref } from "vue"
import { useToast } from "@/composables/useToast"
import { usePOSCartStore } from "@/stores/posCart"
import { useRestaurantStore } from "@/stores/restaurant"
import { call } from "@/utils/apiWrapper"
//// Neoffice — a move needs the server: said before the waiter chooses the table (24.12.2026)
import { offlineState } from "@/utils/offline/offlineState"

export function useMoveTable() {
	const cartStore = usePOSCartStore()
	const restaurantStore = useRestaurantStore()
	const { showError, showSuccess, showWarning } = useToast()
	const asking = ref(false)
	const busy = ref(false)

	// Offered when the order of the table exists on the server: an empty table has nothing to move
	const canMove = computed(() => Boolean(cartStore.currentDraftId && cartStore.restaurantTable && !cartStore.isTakeaway))

	function ask() {
		if (!canMove.value) return
		//// Neoffice — see the import (24.12.2026)
		if (offlineState.isOffline) {
			showWarning(__("The till could not reach the site."))
			return
		}
		if (cartStore.hasUnsentChanges) {
			showError(__("Send the new lines to the kitchen first, then move the order."))
			return
		}
		asking.value = true
	}

	function cancel() {
		if (!busy.value) asking.value = false
	}

	async function pick(table) {
		if (busy.value || !table) return
		busy.value = true
		try {
			const answer = await call("pos_next.api.restaurant.move_order_to_table", { invoice: cartStore.currentDraftId, table })
			asking.value = false
			showSuccess(__("Order moved to {0}. The kitchen is told.", [answer?.label || table]))
			cartStore.markChangesSent()
			cartStore.clearCart()
			restaurantStore.fetchFromNetwork()
		} catch (error) {
			console.error("Failed to move the order:", error)
			showError(error?.messages?.[0] || error?.message || __("The order could not be moved"))
		} finally {
			busy.value = false
		}
	}

	return { asking, busy, canMove, ask, cancel, pick }
}
