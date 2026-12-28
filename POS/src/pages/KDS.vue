<template>
	<!-- //// Neoffice — added file (no upstream equivalent). Preparation display (KDS): -->
	<!-- //// the screen in the kitchen and at the bar showing what to cook, per station, -->
	<!-- //// as a post-it grid with per-item status and a timer. A retail POS has nothing -->
	<!-- //// between the cart and the receipt, so upstream has no such screen (458d81a9 -->
	<!-- //// 2026-03-20 added it; e005b94b 2026-03-21 split it per station; 0e226900 -->
	<!-- //// 2026-03-22 made it a grid; f3e620c2 / db5f4ead / 97cf5339 2026-03-22 fixed -->
	<!-- //// the per-item status and the socket — it rides window.frappe.realtime rather -->
	<!-- //// than opening its own namespace, which failed with "Invalid namespace"). -->
	<!-- //// Neoffice — the screen can also be a PANEL over the till (`embedded`): the station chips of the floor plan open it as a page-sized layer, without leaving the till or opening a tab, -->
	<!-- //// which an installed app on a tablet does not have (Daniel, 17.12.2026). Then the screen fills its layer instead of the window, the station and the restaurant come from the props -->
	<!-- //// (the address is the till's), the bar has no switch to the other screens and its exit reads « Close »; the rest is the same page, read the same way. -->
	<!-- //// Neoffice — the dynamic viewport height, the height the browser really leaves, so that the foot of the screen never -->
	<!-- //// sits under a tablet browser's toolbar (fix round 1, ruling 72). `h-screen` is the fallback of a browser that does not -->
	<!-- //// know the unit. Not a bare `h-dvh` beside it: Tailwind writes `.h-dvh` BEFORE `.h-screen` in the stylesheet (measured -->
	<!-- //// in a browser), so `h-screen` would win everywhere; a `supports-` variant is written after the plain utilities. -->
	<!-- //// Neoffice — the text size is a set of CSS variables on the root (task 38a-1, ruling 109): the cards read them, whatever the band they are in -->
	<!-- //// Neoffice — the phone (NeoResto lot 1, smoke-test fix): below 768 px the root never widens the page (`max-md:overflow-x-hidden`). The bar's controls used to push the page to 657 px at 390 px, and a page wider than the phone widens the layout viewport of a mobile browser, which stretched the full-screen ticket (a fixed panel) past the screen with its × and its main button. The bar wraps now (ServiceTopBar), so nothing sticks out; this keeps it so whatever a screen adds later. -->
	<div class="flex flex-col bg-gray-100 dark:bg-gray-900 max-md:overflow-x-hidden" :class="embedded ? 'h-full' : 'h-screen supports-[height:100dvh]:h-dvh'" :style="textSizeStyle" :data-text-size="textSize" data-test="kitchen-screen">
		<!-- //// Neoffice — the red band of a screen that no longer hears the server: it stays until a reading answers (composables/useServerLink.js, Daniel, 15.12.2026) -->
		<ServerLinkBand :lost="serverLink.lost.value" :last-read-at="serverLink.lastReadAt.value" />
		<!-- //// Neoffice — ONE top bar instead of a header of two lines and a line of chips (task 38a-2, rulings 128 and 129). Row 1: the title names the -->
		<!-- //// station the screen is opened on (« Bar », « Cuisine », « Toutes les préparations »), the count on the same line, and at the right the chip of what -->
		<!-- //// waits at the pass (ruling 112), « show completed », the size of the text, the refresh and the exit. Row 2, the rooms and the stations, is drawn only -->
		<!-- //// when there is something to choose: one room has no chip, nor has a screen bound to its station (a paired tablet). -->
		<ServiceTopBar
			:title="pageTitle"
			:count="commandCountLabel"
			:dot-color="titleStation?.color || ''"
			:dot-color-on-dark="titleStation?.color ? onDark(titleStation.color) : ''"
			v-model:completed="showDelivered"
			:text-size="textSize"
			:text-size-label="textSizeLabel"
			:desk-session="deskSession"
			@cycle-size="cycleTextSize"
			@refresh="loadOrders"
			@back="embedded ? $emit('close') : $router.push('/')"
			:close-label="embedded ? __('Close') : ''"
		>
			<!-- //// Neoffice — the switch between the restaurant's screens (task 38a-2, ruling 132), with the filters that are on: the restaurant of the address, the station, the room -->
			<template v-if="!embedded" #switch>
				<RestaurantScreenSwitch
					:current="SCREEN_PREPARATION"
					:desk-session="deskSession"
					:runner-enabled="runnerOn"
					:filters="{ restaurant: screenRestaurant, station: selectedStation, room: activeArea }"
				/>
			</template>
			<!-- //// Neoffice — the theme button of the screen (task 38a-2, ruling 131): these screens have no user menu to change the colour mode from. A desk user's choice is kept on the account too, as the till's menu keeps it; a tablet's stays on the device -->
			<template #theme>
				<ThemeButton :persist-desk-theme="deskSession" />
			</template>
			<!-- //// Neoffice — the awake settings of THIS device, beside the size of the text (task 47): keep the screen on, rest after N minutes, wake on a new ticket, let the tablet sleep -->
			<template #screen>
				<ScreenAwakeSettings :settings="awakeSettings" :wake-lock-supported="wakeLockSupported" :course-order="preparesAhead ? undefined : courseOrder" :oldest-right="oldestRight" :runner-tickets="hasRunnerStation ? showRunnerTickets : undefined" @change="setAwakeSetting" @course-order="setCourseOrder" @oldest-right="setOldestRight" @runner-tickets="setShowRunnerTickets" />
				<!-- //// Neoffice — the choices of the printer button of the tickets (task 44): the button, what prints, the COPY mark. Drawn where a station has a printer; with none the choices would change nothing -->
				<PrintCopySettings v-if="hasCopyPrinters" screen="Kitchen" :settings="copySettings" @change="setCopySetting" />
			</template>
			<template #chip>
				<!-- //// Neoffice — a sound is on but the browser has not been touched yet: it can make none before (NeoResto lot 1, Daniel, 01.11) -->
				<SoundUnlockChip :enabled="nextCourseSoundOn" />
				<!-- The switch of the layout moves up to row 1 when row 2 has no chip left to hold it: a screen bound to its station must not pay a row for it -->
				<KitchenLayoutSwitch v-if="canSplit && !filtersShown" :layout="layout" @update:layout="chooseLayout" />
				<!-- //// Neoffice — the chip "to deliver (N)" of what waits at the pass (task 38a-1, ruling 112): a dish that is ready leaves the kitchen screen when its station has a runner, and the chip keeps its count in view. It opens the list of those dishes. It moved from the filter line to row 1 (task 38a-2, ruling 129). -->
				<button
					v-if="hasRunnerStation"
					type="button"
					data-test="ready-chip"
					:aria-pressed="readyListShown"
					class="inline-flex h-11 flex-none items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-green-500 px-3.5 text-sm font-medium touch-manipulation transition-colors max-[1024px]:px-2.5"
					:class="readyListShown ? 'bg-gray-800 text-white dark:bg-white dark:text-gray-800' : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300'"
					@click="showReady = !showReady"
				>
					{{ kitchenStatusLabel("Ready") }}
					<span data-test="ready-count" class="rounded-full bg-green-500 px-2 text-xs font-bold leading-5 text-gray-900">{{ readyCount }}</span>
				</button>
			</template>
			<template #filters>
				<!-- The rooms and the stations are ONE line, the same on the runner screen -->
				<RoomStationFilterLine
					:rooms="chipRooms"
					:selected-room="activeArea"
					:stations="chipStations"
					:selected-station="selectedStation"
					:all-count="allOrdersOfTheRoom.length"
					@update:selected-room="selectArea"
					@update:selected-station="selectedStation = $event"
				>
					<!-- //// Neoffice — the switch of the layout (bands one above the other, or side by side) ends the filter line, -->
					<!-- //// on the line it already has (NeoResto lot 1, task 23). Offered only where two ticket columns fit. -->
					<template v-if="canSplit && filtersShown" #end>
						<KitchenLayoutSwitch :layout="layout" @update:layout="chooseLayout" />
					</template>
				</RoomStationFilterLine>
			</template>
		</ServiceTopBar>

		<!-- //// Neoffice — the table that has just ordered its next course (NeoResto lot 1, Daniel, 01.11: « il doit y avoir un popup à la cuisine »): a notice per table under the bar, in the page's column, never over a ticket -->

		<!-- //// Neoffice — was ONE grid of tickets, oldest first, with "No Active Orders" in place of it when there was none. -->
		<!-- //// The product owner asked for what is waiting apart from what is in preparation (task 23): two bands, always on -->
		<!-- //// the screen, an empty one keeping its header and one short line, so that a ticket that arrives or leaves never -->
		<!-- //// moves the other band. How they are laid out is the cook's choice, kept on the device (useKitchenLayout). -->
		<main :class="TICKET_AREA" data-test="ticket-area">
			<div v-if="loading || waitingForRooms" class="flex justify-center items-center h-full">
				<div class="animate-spin rounded-full h-12 w-12 border-b-2 border-gray-900 dark:border-white"></div>
			</div>

			<!-- //// Neoffice — what waits at the pass (task 38a-1, ruling 112): the ready dishes of the stations that have a runner, ticket by ticket, -->
			<!-- //// with a call-back to preparation. It replaces the bands while the chip is pressed. -->
			<section v-else-if="readyListShown" data-test="ready-list" aria-labelledby="ready-list-title">
				<h2 id="ready-list-title" class="px-1 pb-1 text-lg font-bold text-gray-900 dark:text-white">
					{{ kitchenStatusLabel("Ready") }}
					<span data-test="ready-list-count" class="font-medium text-gray-500 dark:[&&]:!text-gray-400">({{ readyCount }})</span>
				</h2>
				<p v-if="!readyOrders.length" data-test="ready-list-empty" class="px-1 py-1 text-base text-gray-500 dark:[&&]:!text-gray-400">{{ __("No dishes to deliver") }}</p>
				<div v-else :class="[TICKET_GRID, 'content-start']">
					<div v-for="order in readyOrders" :key="order.name" data-test="ready-cell" class="flex min-w-0 flex-col">
						<KDSOrderCard
							:order="order"
							:stations="stations"
							:show-station-badge="!selectedStation"
							:station="selectedStation"
							:refresh="loadOrders"
							:room-name="roomNameOf(order)"
							mode="ready-list"
						/>
					</div>
				</div>
			</section>

			<!-- //// Neoffice — a band is drawn only when it holds a ticket (Daniel, 01.11: « la colonne est affichée uniquement s'il y a quelque chose dedans »): the other takes its room, and a screen with nothing at all says so once. -->
			<p v-else-if="!bands.waiting.length && !bands.production.length" data-test="bands-empty" class="px-1 py-1 text-base text-gray-500 dark:[&&]:!text-gray-400">{{ __("No orders") }}</p>
			<div v-else :class="bandsClass" :data-layout="layout" data-test="bands">
				<!-- //// Neoffice — the first band says « To do » (it was « Pending »): it holds the new tickets and the tables whose next course is ordered, which blink until the kitchen starts them (Daniel, 01.11) -->
				<KitchenBand
					v-if="bands.waiting.length"
					band="waiting"
					:copy="printCopy"
					:mode="bandMode"
					:label="kitchenStatusLabel('Pending', { board: true })"
					:orders="bands.waiting"
					:stations="stations"
					:show-station-badge="!selectedStation"
					:station="selectedStation"
					:rooms="areas"
					:runner-enabled="runnerOn"
					:flash-orders="flashingOrders"
					:added-lines="addedLines"
					@acknowledge="acknowledgeNextCourse"
					:alone="!bands.production.length"
					:reload="loadOrders"
				/>
				<KitchenBand
					v-if="bands.production.length"
					band="production"
					:copy="printCopy"
					:mode="bandMode"
					:label="kitchenStatusLabel('Preparing')"
					:orders="bands.production"
					:stations="stations"
					:show-station-badge="!selectedStation"
					:station="selectedStation"
					:rooms="areas"
					:runner-enabled="runnerOn"
					:flash-orders="flashingOrders"
					:added-lines="addedLines"
					@acknowledge="acknowledgeNextCourse"
					:reload="loadOrders"
				/>
			</div>
		</main>

		<!-- //// Neoffice — five seconds to take back a « Ready » or a « Deliver » (task 38a-2, ruling 112): the toast is the page's, the ticket's card is gone when it is pressed. Undone, the page reads its tickets again. -->
		<UndoToast @undone="loadOrders" />

		<!-- //// Neoffice — the layer of a screen at REST (task 47): near-black, a small clock and how many orders are waiting. A web page cannot switch the screen off nor dim it, so it is drawn; the wake lock and the live updates run on under it. -->
		<ScreenRestLayer v-if="!embedded" :resting="resting" :label="restLabel" :blank="awakeSettings.rest_style === 'black'" />
	</div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, computed, watch, provide } from "vue"
import RoomStationFilterLine from "@/components/restaurant/RoomStationFilterLine.vue"
//// Neoffice — the one top bar of the service screens, and the tab's title (task 38a-2, rulings 128 and 129)
import ServiceTopBar from "@/components/restaurant/ServiceTopBar.vue"
import ServerLinkBand from "@/components/restaurant/ServerLinkBand.vue"
//// Neoffice — the last tickets of the screen, for a tablet opened again in a cut
import { useLastTickets } from "@/composables/useLastTickets"
import { useKeptPresses } from "@/composables/useKeptPresses"
import { useServerLink } from "@/composables/useServerLink"
import { useWork } from "@/utils/atWork"
import { createKitchenReceipt } from "@/utils/kitchenReceipt"
import ThemeButton from "@/components/restaurant/ThemeButton.vue"
import UndoToast from "@/components/restaurant/UndoToast.vue"
import RestaurantScreenSwitch from "@/components/restaurant/RestaurantScreenSwitch.vue"
import { SCREEN_PREPARATION } from "@/utils/restaurantScreens"
import { useDocumentTitle } from "@/composables/useDocumentTitle"
import { onDark } from "@/utils/stationColors"
//// Neoffice — the two bands, their layouts and their switch (NeoResto lot 1, task 23); the ticket card is drawn by the band
import KitchenBand from "@/components/restaurant/KitchenBand.vue"
import KDSOrderCard from "@/components/invoices/KDSOrderCard.vue"
import KitchenLayoutSwitch from "@/components/restaurant/KitchenLayoutSwitch.vue"
import { useKitchenLayout } from "@/composables/useKitchenLayout"
import { useKitchenTextSize } from "@/composables/useKitchenTextSize"
//// Neoffice — keep the screen on, and let it rest on purpose (NeoResto lot 1, task 47)
import ScreenAwakeSettings from "@/components/restaurant/ScreenAwakeSettings.vue"
import ScreenRestLayer from "@/components/restaurant/ScreenRestLayer.vue"
import { useScreenAwake } from "@/composables/useScreenAwake"
//// Neoffice — the kitchen follows the order of the meal unless this device says otherwise (Daniel, 01.11); the cards read the same choice
import { useCourseOrder } from "@/composables/useCourseOrder"
//// Neoffice — and the side where the oldest ticket stands, the device's choice too (Daniel, 01.11)
import { useTicketSide } from "@/composables/useTicketSide"
//// Neoffice — the tickets whose dishes are all with the runner, kept at the end of the column or left off this screen (the device's choice, Daniel, 01.11)
import { useRunnerTickets } from "@/composables/useRunnerTickets"
//// Neoffice — the printer button of the tickets: a copy of the ticket for the pass, printed by the server (NeoResto lot 1, task 44)
import PrintCopySettings from "@/components/restaurant/PrintCopySettings.vue"
import { usePrintCopy } from "@/composables/usePrintCopy"
import { ticketCounts } from "@/utils/screenAwake"
import { kitchenStatusOf, pinFlashing, splitIntoBands } from "@/utils/kitchenBands"
//// Neoffice — the kitchen's last action follows the station's runner setting (task 38a-1, ruling 112)
import {
	countDishes,
	kitchenView,
	readyForTheRunner,
	stationUsesRunner,
} from "@/utils/kitchenRunner"
//// Neoffice — the popup and the sound when the next course of a table is ordered, set in the till's settings (NeoResto lot 1, Daniel, 01.11)
import SoundUnlockChip from "@/components/restaurant/SoundUnlockChip.vue"
import { useKitchenAlertSettings } from "@/composables/useKitchenAlertSettings"
//// Neoffice — the restaurant's service rhythm (NeoResto lot 1, Daniel, 01.11): where the kitchen prepares ahead the order of the meal is off, and the tickets say so
import { SERVICE_RHYTHM_KEY, isPreparedAhead } from "@/utils/serviceRhythm"
//// Neoffice — whether a dish waits behind the course before it, the way the cards grey it (utils/courseOrder)
import { followsTheOrderOfTheMeal, isHeldByCourse } from "@/utils/courseOrder"
import { useNextCourseAlert } from "@/composables/useNextCourseAlert"
import { LAYOUT_COLUMNS } from "@/utils/kitchenLayout"
import { kitchenStatusLabel } from "@/utils/kitchenStatus"
import { TICKET_AREA, TICKET_COLUMNS, TICKET_GRID } from "@/utils/ticketLayout"
import { call } from "@/utils/apiWrapper"
import { useRestaurantStore } from "@/stores/restaurant"
import { initSocket } from "@/socket"
//// Neoffice — the screen reads again when its connection comes back and when it is looked at again, and often while the connection is down (Daniel, 01.11: ten seconds between ordering the next course and the kitchen)
import { followLiveReading } from "@/utils/followLiveReading"
import { isDeskSession, leaveWhenSignedOut } from "@/utils/tabletSession"

//// Neoffice — the screen says it is out of touch by its red band, not by a toast of four seconds at each failed reading
const serverLink = useServerLink()
//// Neoffice — what it had read before it was opened again
const lastTickets = useLastTickets("kitchen")
const keptPresses = useKeptPresses("kitchen") // what the cook pressed while nobody answered
//// Neoffice — the screen tells the server which lines it displayed, so that the till can say when an order was sent and no screen has shown it (utils/kitchenReceipt.js)
const kitchenReceipt = createKitchenReceipt({ call, station: () => selectedStation.value })
const restaurantStore = useRestaurantStore()
// A kitchen tablet runs on an account of its own (paired by a QR code at the till), with no till behind it
const deskSession = isDeskSession()
// The restaurant whose orders this screen shows: the one in the address (a kitchen tablet has no till of its own),
// else the one of the station in the address (a bookmark made before a site could hold several restaurants names a
// station alone), else the till's restaurant. With none of them the server picks the user's open till, else the default.
//// Neoffice — as a panel over the till the screen reads its station and its restaurant from its props, never from the till's address (see the top of the template)
const props = defineProps({
	embedded: { type: Boolean, default: false },
	station: { type: String, default: "" },
	restaurant: { type: String, default: "" },
})
defineEmits(["close"])
const urlParams = new URLSearchParams(props.embedded ? "" : window.location.search)
const urlStation = props.embedded ? props.station || null : urlParams.get("station")
let screenRestaurant = props.embedded ? props.restaurant || null : urlParams.get("restaurant")
const ofTheRestaurant = () => ({
	restaurant:
		screenRestaurant ||
		(urlStation ? undefined : restaurantStore.tillRestaurant),
})
const orders = ref([])
const loading = ref(true)
// Tickets on the screen are work: what can wait does (the offer to install the till, utils/atWork.js)
useWork(() => loading.value || orders.value.length)
const stations = ref([])
const stationsRead = ref(false)
const selectedStation = ref(null)
//// Neoffice — the tab's title is the page's own (useDocumentTitle below: the station's name, task 38), so the route's generic word is all the tab-title rule gives this screen (utils/tabTitle.js)
const allOrders = ref([]) // Unfiltered orders for counting
const showDelivered = ref(
	localStorage.getItem("pos_kds_show_delivered") === "true",
)
// The rooms of the restaurant, read where the runner reads its own (get_tables), and the room chosen. An order says the
// room of its table (`area`); a takeaway order sits at no table, so it has none and shows under "all rooms" only.
const areas = ref([])
const areasRead = ref(false)
//// Neoffice — the room in the address wins over the one the device remembers (task 38a-2, ruling 132): a switch from another screen carries it
const urlRoom = urlParams.get("room")
const selectedArea = ref(urlRoom || localStorage.getItem("pos_kds_area") || "")
let socket = null
let stopFollowing = null
//// Neoffice — the screen was closed (see onMounted)
let closed = false

//// Neoffice — « Show completed » asks the server for the orders that went through the kitchen and left (20.12.2026: it sent none, the button showed nothing)
const theFinishedOnes = () => (showDelivered.value ? { include_delivered: 1 } : {})

watch(showDelivered, (val) => {
	localStorage.setItem("pos_kds_show_delivered", val ? "true" : "false")
	loadOrders()
})

// The room that filters the tickets: the one remembered, as long as the restaurant still has it. A room that is gone, or
// rooms that cannot be read, must never hide the tickets with no chip left to show why.
const activeArea = computed(() =>
	areasRead.value && areas.value.some((a) => a.name === selectedArea.value)
		? selectedArea.value
		: "",
)
// A room is remembered but the restaurant's rooms are not known yet: wait, rather than flash every room's tickets
const waitingForRooms = computed(() => !!selectedArea.value && !areasRead.value)
const inTheRoom = (order) =>
	!activeArea.value || order.area === activeArea.value
const ordersOfTheRoom = computed(() => orders.value.filter(inTheRoom))
//// Neoffice — the counts of the filter line are of the tickets still open: the finished ones « Show completed » brings back are shown, never counted (20.12.2026)
const stillOpen = (order) => kitchenStatusOf(order) !== "Delivered"
const allOrdersOfTheRoom = computed(() => allOrders.value.filter((o) => inTheRoom(o) && stillOpen(o)))

//// Neoffice — the next course of a table is ordered (NeoResto lot 1, Daniel, 01.11: « quand on commande la suite il doit y avoir un popup à la cuisine, et aussi un son »). Each reading of the orders below goes through the rule
//// (utils/nextCourseWatch): a ticket already on the screen with a newer send. What is done about it is the till's setting (POS Settings, "Kitchen alerts"), read for the restaurant of the screen: a sound, and the ticket flashing in the « To do » band
//// until the kitchen starts it (no banner: the ticket is the alert). A table of a room the screen does not show is neither flashed nor rung for.
const { settings: alertSettings, rhythm: serviceRhythm } = useKitchenAlertSettings({ restaurant: ofTheRestaurant })
//// Neoffice — the tickets read the rhythm from here (KDSOrderCard); the screen's switch « follow the order of the meal » is without effect where the kitchen prepares ahead, so it is not offered there
provide(SERVICE_RHYTHM_KEY, serviceRhythm)
const preparesAhead = computed(() => isPreparedAhead(serviceRhythm.value))
//// Neoffice — a dish that waits behind the course before it (the order of the meal, the device's choice, never where the kitchen prepares ahead) cannot be started: it does not make its ticket blink (Daniel, 01.11)
const nextCourses = useNextCourseAlert({
	settings: alertSettings,
	accept: (order) => !order || inTheRoom(order),
	holds: (line, lines) => followsTheOrderOfTheMeal(courseOrder.value, serviceRhythm.value) && isHeldByCourse(line, lines, true),
	//// Neoffice — the « to do » of a blinking ticket is told to the server, so that the other tablets of the kitchen that show the same station stop blinking with their next reading (Daniel, 01.11: several tablets in a kitchen). Best effort: this screen has already stopped
	onAcknowledge: (invoice, key) => {
		call("pos_next.api.kitchen_events.acknowledge_kitchen_call", { invoice, call: key, station: selectedStation.value || undefined }).catch(() => {})
	},
})
//// Neoffice — what the additions that flash added to their tickets, told under each ticket's header (Daniel, 05.11)
const { flashing: flashingOrders, added: addedLines, acknowledge: acknowledgeNextCourse } = nextCourses
const nextCourseSoundOn = computed(() => alertSettings.value.nextCourseSound !== "none")

//// Neoffice — was `sortedOrders`: one list, the delivered orders hidden unless asked for, oldest `creation` first. The split
//// into the two bands, and the order in each, are utils/kitchenBands: a ticket is waiting while no dish has begun, and
//// it goes by the time it was last SENT (`modified`), not by the time its table was opened (`creation`), which for a table
//// served in rounds is the time of its starters. The delivered orders still wait for "Show completed".
//// Neoffice — the dishes a runner carries are not the kitchen's any more (task 38a-1, ruling 112): a dish that is Ready at a station with a
//// runner leaves the tickets of this screen and waits in the list behind the chip "to deliver"; a station without a runner keeps its dishes
//// here until the cook delivers them. The restaurant's own runner switch overrides the stations: with no runner at all the kitchen delivers.
const runnerOn = computed(() => restaurantStore.runnerEnabled !== false)
const kitchenOrders = computed(() =>
	kitchenView(ordersOfTheRoom.value, {
		stations: stations.value,
		runnerEnabled: runnerOn.value,
	}),
)
const readyOrders = computed(() =>
	readyForTheRunner(ordersOfTheRoom.value, {
		stations: stations.value,
		runnerEnabled: runnerOn.value,
	}),
)
const readyCount = computed(() => countDishes(readyOrders.value))
// The chip exists where some station hands its dishes to a runner; none of them, nothing waits at a pass
const hasRunnerStation = computed(
	() =>
		runnerOn.value &&
		(stations.value.length === 0 || stations.value.some(stationUsesRunner)),
)
const showReady = ref(false)
const readyListShown = computed(() => showReady.value && hasRunnerStation.value)
// The room of an order as its card shows it (the short code of its name): the order carries the link, the screen knows the rooms
const roomNameOf = (order) =>
	areas.value.find((area) => area.name === order.area)?.area_name || ""

//// Neoffice — the tickets that blink stand first in their band, in the order they were called (Daniel, 01.11: the second one was out of sight in a long column): the cook takes them one after the other from the head
const bands = computed(() => {
	const split = splitIntoBands(kitchenOrders.value, { includeDelivered: showDelivered.value, withTheRunner: showRunnerTickets.value })
	return {
		waiting: pinFlashing(split.waiting, flashingOrders.value),
		production: pinFlashing(split.production, flashingOrders.value),
	}
})

//// Neoffice — the page's one line (task 38a-2, ruling 128): its title names the STATION the screen is opened on (the one in the address or the
//// one chosen on the chips), with its colour as a dot; « all the preparations » when none is. The word « preparation » stays the name of a state
//// (« In preparation »). The count follows the filters and says how many tickets the screen holds in hand: the two bands together, the delivered ones
//// not counted. The tab's title is the page's.
const titleStation = computed(
	() => stations.value.find((station) => station.name === selectedStation.value) || null,
)
const pageTitle = computed(() => {
	if (!selectedStation.value) return __("All preparations")
	// A station named in the address whose name is not known yet: nothing, rather than its technical name for a moment
	return (
		titleStation.value?.station_name ||
		(stationsRead.value ? selectedStation.value : "")
	)
})
const commandCount = computed(() => {
	const held = splitIntoBands(kitchenOrders.value, { withTheRunner: showRunnerTickets.value })
	return held.waiting.length + held.production.length
})
const commandCountLabel = computed(() =>
	commandCount.value === 1
		? __("{0} order", [commandCount.value])
		: __("{0} orders", [commandCount.value]),
)
//// Neoffice — a panel leaves the tab's title to the till
if (!props.embedded) useDocumentTitle(pageTitle)

//// Neoffice — row 2 of the bar is drawn only when there is something to choose (task 38a-2, ruling 129): a restaurant with one room has no room
//// chips (« all rooms » alone would be a chip that does nothing), one with a single station has no station chips, and a screen BOUND to its station
//// (a tablet paired for it, which has no till and no other station to go to) has none either. A desk user who opens a station's address keeps them.
const boundToItsStation = !deskSession && !!urlStation
const chipRooms = computed(() => (filterRooms.value.length > 1 ? filterRooms.value : []))
const chipStations = computed(() =>
	filterStations.value.length > 1 && !boundToItsStation ? filterStations.value : [],
)
const filtersShown = computed(
	() => chipRooms.value.length > 0 || chipStations.value.length > 0,
)

//// Neoffice — the size of the text, the cook's pick kept on the device; Compact until he asks for more (task 38a-1, ruling 109)
const {
	size: textSize,
	style: textSizeStyle,
	cycle: cycleTextSize,
	label: textSizeLabel,
} = useKitchenTextSize()

//// Neoffice — keep the screen on, and let it rest on purpose (task 47). TWO different things: the browser's Screen Wake Lock keeps the tablet from falling asleep; and, because a web page cannot switch the screen off nor dim it, after N minutes without a touch the page DRAWS a near-black layer (resting) while the lock and the 15-second refresh run on. A touch wakes it, and a NEW ticket wakes it too: a kitchen must never miss one. The settings are this device's (useScreenAwake).
const {
	resting,
	settings: awakeSettings,
	wakeLockSupported,
	setSetting: setAwakeSetting,
	noteTickets,
} = useScreenAwake("kitchen", {
	//// Neoffice — a ticket that blinks is waiting for a cook: the screen does not rest while it does, and wakes if it was resting (product owner, 05.11.2026: « faut la laisser clignoter jusqu'à ce qu'on ait validé »)
	hold: () => flashingOrders.value.length > 0,
})
const { courseOrder, setCourseOrder } = useCourseOrder()
const { oldestRight, setOldestRight } = useTicketSide()
const { showRunnerTickets, setShowRunnerTickets } = useRunnerTickets()
//// Neoffice — the printer button of the tickets (task 44): it prints on the printer of the station the screen is opened on, and is drawn where the setting is on and that station has a printer (the server says which have one)
const printCopy = usePrintCopy("Kitchen", { station: selectedStation, restaurant: ofTheRestaurant })
const { settings: copySettings, hasPrinters: hasCopyPrinters, setSetting: setCopySetting } = printCopy
// The tickets waiting, as the layer says it: the ones in which nothing has begun
const restLabel = computed(() => {
	const waiting = bands.value.waiting.length
	return waiting === 1
		? __("{0} order waiting", [waiting])
		: __("{0} orders waiting", [waiting])
})
// The first reading after the orders are loaded is only what the next ones are compared with; none of it is read while the page is still loading
watch(kitchenOrders, (held) => {
	if (!loading.value) noteTickets(ticketCounts(held))
})

//// Neoffice — how the bands are laid out: the cook's pick, or by the way the tablet is held (task 23)
const { layout, canSplit, choose: chooseLayout } = useKitchenLayout()
const bandMode = computed(() => (layout.value === LAYOUT_COLUMNS ? "column" : "lane"))
// Side by side, the wrapper is the shared grid of tickets with one row as tall as the screen leaves it; one above the other,
// it is a column of two bands whose heights are shares of the screen (utils/ticketLayout). The floor under it (the two
// bands' floors, their headers and the gap) makes a short screen scroll the page instead of crushing a band.
//// Neoffice — side by side, the wrapper is a row: the column of waiting tickets one ticket wide, the tickets in preparation taking the rest (task 38a-2: the
//// width of a ticket is the text size's, no longer a share of a grid of columns that the width of the screen decided)
const bandsClass = computed(() =>
	layout.value === LAYOUT_COLUMNS
		? TICKET_COLUMNS
		: "flex h-full min-h-[34rem] flex-col gap-2",
)

// Count orders from ALL orders (not filtered by station) of the room chosen that have items for a station
function getStationOrderCount(stationName) {
	return allOrdersOfTheRoom.value.filter(
		//// Neoffice — only a line still to work counts (as the server keeps a station's ticket): « Cuisine (5) » stood over one ticket to do, the others held a delivered line of it (20.12.2026)
		(o) =>
			o.items &&
			o.items.some(
				(i) =>
					i.preparation_station === stationName &&
					!["Delivered", "Waiting", ""].includes(i.kds_status || ""),
			),
	).length
}

// What the shared line of filters shows, each count as plain text in parentheses: on this screen green means "Ready", and
// a count of open tickets must not wear it. A room: its tickets in the station filter that is on (the count of EVERY
// room, whichever room is chosen, so that the line says where the tickets are); a station: the tickets of the room
// chosen that have a dish for it
const filterRooms = computed(() =>
	areas.value.map((area) => ({
		name: area.name,
		label: area.area_name,
		count: orders.value.filter((o) => o.area === area.name && stillOpen(o)).length,
	})),
)
//// Neoffice — a station that works on paper alone has no screen, so it gets no chip (NeoResto lot 1, Daniel, 02.11.2026)
const filterStations = computed(() =>
	stations.value
		.filter((station) => !Number(station.paper_only))
		.map((station) => ({
			name: station.name,
			label: station.station_name,
			color: station.color || "#d68a59",
			count: getStationOrderCount(station.name),
		})),
)

function selectArea(area) {
	selectedArea.value = area
	localStorage.setItem("pos_kds_area", area)
}

async function loadAreas() {
	try {
		const res = await call("pos_next.api.restaurant.get_tables", {
			_: Date.now(),
			...ofTheRestaurant(),
		})
		if (res?.areas) areas.value = res.areas
	} catch (error) {
		console.error("Failed to load areas:", error)
	} finally {
		areasRead.value = true
	}
}

async function loadOrders() {
	//// Neoffice — what this reading is of: the station chosen when it began. A reading that comes back after the cook chose another station is of the old one, and is no baseline for the new
	const readOf = selectedStation.value
	try {
		//// Neoffice — the two readings (all the orders for counting, the station's for display) are asked TOGETHER, not one after the other: a station's screen waited for twice the server's time (Daniel, 01.11: ten seconds between ordering the next course and the kitchen)
		//// Neoffice — and what the cook pressed before the tablet was opened again, in a cut (composables/useKeptPresses.js, 24.12.2026)
		const [allRes, filteredRes] = await Promise.all([
			// Always load all orders for counting
			call("pos_next.api.restaurant.get_kds_orders", {
				_: Date.now(),
				...ofTheRestaurant(),
				...theFinishedOnes(),
			}),
			// Load filtered orders for display
			readOf
				? call("pos_next.api.restaurant.get_kds_orders", {
						station: readOf,
						_: Date.now(),
						...ofTheRestaurant(),
						...theFinishedOnes(),
					})
				: null,
			keptPresses.restored(),
		])
		if (allRes) allOrders.value = allRes

		if (readOf) {
			if (filteredRes) orders.value = filteredRes
		} else {
			orders.value = allOrders.value
		}
		//// Neoffice — what was pressed while nobody answered is put on this reading, and leaves with it (24.12.2026)
		const someLeft = keptPresses.settle(call, readingsOf(readOf))
		//// Neoffice — a next course ordered at a table already on the screen (NeoResto lot 1, Daniel, 01.11)
		if (readOf === selectedStation.value) nextCourses.read(orders.value, { station: readOf || "" })
		//// Neoffice — and they are kept on the tablet, which may be switched off and on during a cut (24.12.2026)
		lastTickets.keep(screenOf(readOf), { all: allOrders.value, shown: orders.value })
		//// Neoffice — a reading answered: the band, if it was up, goes down
		serverLink.read()
		//// Neoffice — and the lines it shows are told to the server, once each (the kitchen's receipt)
		kitchenReceipt.acknowledge(ordersOfTheRoom.value)
		//// Neoffice — the server has moved lines: it is read again (24.12.2026)
		someLeft.then((some) => some && loadOrders())
	} catch (error) {
		// A tablet disconnected at the till, or whose session ended: it is shown how to pair it again
		if (leaveWhenSignedOut()) return
		console.error("Failed to load KDS orders:", error)
		//// Neoffice — was a toast of four seconds at each failed reading (see the band above)
		serverLink.fail()
		//// Neoffice — opened during a cut, it shows the last tickets it had
		if (serverLink.lastReadAt.value === null) await showTheLastTickets(readOf)
	} finally {
		loading.value = false
	}
}

//// Neoffice — what the screen holds, and of which station: a dish handed on is done on the screen of the station it left, to do at the next one on the screen of them all (25.12.2026)
const readingsOf = (station) => [{ orders: allOrders.value }, ...(station ? [{ orders: orders.value, station }] : [])]

//// Neoffice — what this tablet had read before it was opened again, in a cut (composables/useLastTickets.js, 24.12.2026): the band says since when. By the address, which is the same at each opening, and
//// by the station shown.
function screenOf(station) {
	return [props.restaurant || urlParams.get("restaurant") || "", urlStation || "", station || "", showDelivered.value ? "finished too" : ""]
}
async function showTheLastTickets(readOf) {
	const [last] = await Promise.all([lastTickets.last(screenOf(readOf)), keptPresses.restored()])
	// A reading has answered meanwhile, or the cook has chosen another station
	if (!last || serverLink.lastReadAt.value !== null || readOf !== selectedStation.value) return
	allOrders.value = last.all
	orders.value = readOf ? last.shown : allOrders.value
	keptPresses.show(readingsOf(readOf))
	nextCourses.read(orders.value, { station: readOf || "" })
	serverLink.lastReadAt.value = last.at
}

//// Neoffice — the stations are asked for again while the screen stays open, once a minute at most: one whose tickets now leave in one tap, or that takes a runner, is followed without reloading the tablet (24.12.2026)
const STATIONS_REFRESH_MS = 60_000
let stationsAskedAt = 0
function askForStations() {
	stationsAskedAt = Date.now()
	return call("pos_next.api.restaurant.get_preparation_stations", { ...ofTheRestaurant(), ...(urlStation ? { station: urlStation } : {}) })
}
async function refreshStations() {
	if (Date.now() - stationsAskedAt < STATIONS_REFRESH_MS) return
	try {
		const read = await askForStations()
		if (read?.length) stations.value = read
	} catch {
		// They could not be read: the tickets stand as they were
	}
}

onMounted(async () => {
	try {
		// Load preparation stations (those of the restaurant of the station in the address, when only it is named)
		const stationsRes = await askForStations()
		if (stationsRes) {
			stations.value = stationsRes
			// The server answered for the station's restaurant: the orders of this screen are that restaurant's too
			if (!screenRestaurant && urlStation) {
				screenRestaurant = stationsRes[0]?.restaurant || null
			}
		}

	} catch (error) {
		console.error("Failed to load stations:", error)
	} finally {
		// Check URL query param for pre-selection
		//// Neoffice — was above, only when the stations had answered: a bar's tablet opened during a cut showed the whole kitchen, and went on doing so once the server was back (24.12.2026)
		if (urlStation) selectedStation.value = urlStation
		stationsRead.value = true
	}

	//// Neoffice — closed before the stations had answered (the bar's panel over the till, one press): onUnmounted has run, and what would start below would go on reading the orders until the
	//// page was reloaded (asked on 26.12.2026; the floor did the same)
	if (closed) return

	// After the stations: a bookmark that names a station alone only knows its restaurant once they have answered
	loadAreas()
	loadOrders()
	//// Neoffice — which stations have a printer, for the printer button of the tickets (task 44)
	printCopy.refreshPrinters({ force: true })

	// Use the existing frappe.realtime socket (already initialized by main app)
	socket = window.frappe?.realtime || initSocket()
	if (socket?.disconnected) socket.connect()
	//// Neoffice — was: two listeners and a timer of 15 seconds in case the socket is not connected. A signal sent while the tablet's connection is down is lost and the order was found at the next timed reading, up to 15 s later
	//// (measured on osiris: save 1.6 s, signal under 1 s, reading 0.2 s): the reading also follows the connection coming back and the page being looked at again, and goes to 4 s while the connection is down (utils/followLiveReading)
	stopFollowing = followLiveReading({
		socket,
		events: ["kds_update", "table_update"],
		read: () => {
			loadOrders()
			// Asked again once a minute at most (a printer is plugged in or out while the screen is open)
			printCopy.refreshPrinters()
			refreshStations()
		},
		everyMs: 15000,
	})
})

watch(selectedStation, () => {
	//// Neoffice — another station is another set of dishes: its first reading is a baseline, not a comparison with the last station's (NeoResto lot 1, Daniel, 01.11)
	nextCourses.reset()
	loadOrders()
})

onUnmounted(() => {
	closed = true //// Neoffice — see onMounted
	if (stopFollowing) stopFollowing()
})
</script>
