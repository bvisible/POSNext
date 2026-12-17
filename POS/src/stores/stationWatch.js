//// Neoffice — added file (no upstream equivalent). What waits at the stations whose screen opens over the till, and the panel itself (NeoResto lot 1, Daniel, 17.12.2026:
//// « comment on interagit pour que celui qui est derrière la caisse se rende compte qu'il y a quelque chose au bar »). The orders are read where the preparation screens read them
//// (`get_kds_orders`, again on the server's `kds_update`), once for the whole till, and counted by station (utils/stationScreen). The strip of the till, the chips of the floor
//// plan and the panel all read from here, so that they never disagree and the till does not read the orders three times.
import { defineStore } from "pinia"
import { ref } from "vue"
import { initSocket } from "@/socket"
import { call } from "@/utils/apiWrapper"
import { followLiveReading } from "@/utils/followLiveReading"
import { kitchenStatusOf } from "@/utils/kitchenBands"
import { ticketsWaitingByStation } from "@/utils/stationScreen"
import { useRestaurantStore } from "./restaurant"

export const useStationWatchStore = defineStore("stationWatch", () => {
	const restaurantStore = useRestaurantStore()

	// The tickets waiting, by station (its document name)
	const waiting = ref({})
	// The station whose panel is open, none when it is closed
	const panel = ref(null)
	let stopFollowing = null
	let watched = []
	let reading = false

	async function read() {
		if (reading || !watched.length) return
		reading = true
		try {
			const orders = await call("pos_next.api.restaurant.get_kds_orders", { _: Date.now(), ...restaurantStore.ofTheRestaurant() })
			if (orders) waiting.value = ticketsWaitingByStation(orders, watched, kitchenStatusOf)
		} catch {
			// A reading that fails leaves the last count: the strip says nothing rather than a wrong thing
		} finally {
			reading = false
		}
	}

	/** Starts reading for these stations (their document names); a call with another list reads for the new one, none stops. */
	function watch(stationNames) {
		const names = [...stationNames]
		if (names.join("|") === watched.join("|") && (stopFollowing || !names.length)) return
		stop()
		watched = names
		if (!names.length) return
		const socket = window.frappe?.realtime || initSocket()
		if (socket?.disconnected) socket.connect()
		stopFollowing = followLiveReading({ socket, events: ["kds_update"], read, everyMs: 15000 })
		read()
	}

	function stop() {
		if (stopFollowing) stopFollowing()
		stopFollowing = null
		watched = []
		waiting.value = {}
	}

	function openPanel(stationName) {
		panel.value = stationName || null
	}

	function closePanel() {
		panel.value = null
		// What the panel made (a ticket started, delivered) is counted again at once, and once more a moment later: the last press of the panel may still be on its way to the server
		read()
		setTimeout(read, 1500)
	}

	return { waiting, panel, watch, stop, read, openPanel, closePanel }
})
