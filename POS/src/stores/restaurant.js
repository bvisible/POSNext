//// Neoffice — added file (no upstream equivalent). Upstream POSNext is a retail POS: no
//// tables, no floor, no kitchen. Neoffice sells POS to restaurants, so this store holds the
//// whole room — areas and tables with their occupancy, the drawn floor plan (walls, doors,
//// windows, background image), preparation stations with their item and group maps, product
//// option groups (modifiers), time-gated cards and menus, takeaway orders, tips, and the
//// QR / web-ordering settings. It caches to IndexedDB because a dining room has to stay
//// usable when the counter's network drops. (8aa35c29 2026-03-20 "Phase 1 restaurant
//// module" → 4fdb5df4 2026-04-04; see 0ebfda03, 4087a695, aae45a6e, 831857f2, 4df0caf1,
//// 9f4e85df, f2392119, 32f2415d, a750c5e3, 951b53f3, 823cd5d8, a1da8cc0, 34ee11a8,
//// eabe35e7, 644ad918, 3939a848, 34751a29, 032298a3, 27a85667)
import { chooseFlow, placeDish, servesAtTheCounter } from "@/utils/stationRouting"
import { defineStore } from "pinia"
import { ref, computed, toRaw, watch } from "vue"
import { usePOSSettingsStore } from "./posSettings"
import { db } from "../utils/offline/db"
import { logger } from "../utils/logger"
import { call } from "../utils/apiWrapper"
//// Neoffice — the service families (NeoResto lot 1): the map of Item Groups to families is kept where the cart can read it.
import { setGroupFamilies } from "../utils/serviceFamilies"
//// Neoffice — the restaurant's service rhythm (NeoResto lot 1, Daniel, 01.11): the room calls each course, or the kitchen prepares ahead
import { rhythmOf } from "../utils/serviceRhythm"
//// Neoffice — the menus the till sells now: a menu served on certain days or hours (gastro menus, layer 2, 13.12.2026)
import { isServedAt } from "../utils/menuServed"
//// Neoffice — how many beepers the restaurant owns (NeoResto, beepers layer 1)
import {
	BEEPER_MODE_NONE,
	BEEPER_MODE_ON_OPEN,
	beeperCountOf,
	beeperModeOf,
} from "../utils/beeperNumbers"
//// Neoffice — a guest who orders or pays from the QR code of a table is told to the waiter's till here (Daniel, 01.11): a notice and a sound, see stores/floorNotices.
import { useFloorNoticesStore } from "./floorNotices"

const log = logger.create("RestaurantStore")

// The rights the server tells the till of (pos_next.restaurant.permissions.rights_of_the_user): the restaurant's, the
// ERP's on the item sheet and on the price list, and the till's own settings
export const RESTAURANT_RIGHTS = [
	"manage_floor",
	// The service's: a cashier sets the status of a table (frees the tables being cleaned) without laying out the floor
	"set_table_status",
	"manage_cards",
	//// Neoffice — the menus (formulas) are edited from the card editor by whoever may write them (13.12.2026)
	"manage_menus",
	//// Neoffice — ordering from the card and from a recipe, for whoever may write a shopping list (22.12.2026)
	"manage_shopping",
	"manage_options",
	"manage_workflows",
	"manage_settings",
	"view_tips",
	"edit_items",
	"edit_prices",
	"create_items",
	// Who opens the till's settings, for THIS till: its own (its managers', product owner, 30.10.2026), its restaurant's
	"manage_till_settings",
	"manage_restaurant_settings",
	// The card editor offers « Compose with Nora »: the site switched the feature on and the user manages the cards
	"compose_card_with_nora",
]

// The cards a cashier opened by hand stay on THIS till, through a reload of the page, until he closes them or the shift
// closes (NeoResto lot 1, task 25). They are kept in the browser, which may refuse it (a private window, a full
// quota): the till then works as it did, a card opened being lost with the page.
const OPENED_CARDS_KEY = "pos_next_opened_cards"

function readOpenedCards() {
	try {
		const cards = JSON.parse(localStorage.getItem(OPENED_CARDS_KEY) || "[]")
		return Array.isArray(cards) ? cards.filter((card) => card?.name) : []
	} catch {
		return []
	}
}

function writeOpenedCards(cards) {
	try {
		if (cards.length)
			localStorage.setItem(OPENED_CARDS_KEY, JSON.stringify(cards))
		else localStorage.removeItem(OPENED_CARDS_KEY)
	} catch {
		// Nothing to do: the cards stay opened in memory
	}
}

export const useRestaurantStore = defineStore("restaurant", () => {
	const posSettingsStore = usePOSSettingsStore()

	// State
	const tables = ref([])
	const areas = ref([])
	const activeCards = ref([])
	const floorStations = ref([])
	//// Neoffice — what a person laid out and has not saved yet: the place and the size of tables and stations, the walls of rooms, by the record's name (asked on 23.12.2026: « quand on bouge ou on modifie la
	//// taille d'une table des fois ça revient en arrière »). The floor is read again every 30 seconds and at every signal of the server: each reading put back what the server still had, and the save that
	//// followed saved it. A reading takes everything else from the server and leaves these alone, until they are saved or given up.
	const unsavedLayout = { tables: new Map(), stations: new Map(), walls: new Map() }
	// How many times a layout was saved: a reading that left before a save may carry the places of before
	let layoutsSaved = 0
	const layoutOver = (rows, kept) => (rows || []).map((row) => (kept.has(row.name) ? { ...row, ...kept.get(row.name) } : row))
	const stationItemsMap = ref({})
	const stationGroupsMap = ref({})
	//// Neoffice — every station that prepares an item or a group, the stations in service by name, and the flows that say which of them an order goes to (22.12.2026)
	const stationItemCandidates = ref({})
	const stationGroupCandidates = ref({})
	const stationInfos = ref({})
	const serviceFlows = ref([])
	const modifierGroups = ref([])
	const activeMenus = ref([])
	//// Neoffice — the clock the menus served on certain days or hours are judged by (the till's own), read again at each fetch and at each
	//// passage of the minute-by-minute status check: no timer of its own
	const servedClock = ref(Date.now())
	const servedMenus = computed(() =>
		activeMenus.value.filter((menu) => isServedAt(menu, new Date(servedClock.value))),
	)
	const takeawayOrders = ref([])
	const restaurantSettings = ref({
		restaurant: null,
		opening_hours: [],
		enable_tips: false,
		auto_detect_tip: true,
		tip_item: null,
		enable_runner: true,
		//// Neoffice — how the courses reach the kitchen (NeoResto lot 1, Daniel, 01.11): the room calls them unless the restaurant says its kitchen prepares ahead
		service_rhythm: "Called by the room",
		//// Neoffice — a menu keeps its price when a dish is taken off, unless the restaurant asks the waiter (14.12.2026)
		menu_dish_removal: "Keep the menu price",
		//// Neoffice — a dish with no portion left is greyed out and refused unless the restaurant switched this off (NeoResto lot 1, Daniel, 02.11)
		grey_out_sold_out: true,
		//// Neoffice — the till asks how many people are seated the first time a table is opened, unless the restaurant switched this off (NeoResto lot 1, covers). On by default, and when the server does not say.
		ask_covers_on_open: 1,
		//// Neoffice — the beepers handed to the guests (NeoResto, beepers layer 1): none unless the restaurant chose a button or an opening, and how many it owns (20 unless it says otherwise)
		beeper_mode: BEEPER_MODE_NONE,
		beeper_count: 20,
		//// Neoffice — the minutes after which a served, quiet table is marked « Cash in? » on the floor plan, 45 unless the restaurant says otherwise, 0 for never (the product owner, 08.11.2026)
		remind_to_cash_in_minutes: 45,
		//// Neoffice — the minutes after which a table waiting to be cleaned is marked « Guests left? » on the floor plan, 30 unless the restaurant says otherwise, 0 for never (the product owner, 08.11.2026)
		ask_if_guests_left_minutes: 30,
		enable_takeaway: false,
		takeaway_card: null,
		enable_qr_ordering: false,
		guest_menu: null,
		qr_order_validation: "Direct to Kitchen",
		guest_account_mode: "Not Proposed",
		token_expiry_mode: "On Table Close",
		token_expiry_days: null,
		enable_web_takeaway: false,
		takeaway_menu: null,
	})
	const restaurantStatus = ref({
		isOpen: true,
		currentSlot: null,
		hasActiveCards: true,
		warning: null,
	})
	// The cards the opening hours keep off the till right now (by name and description), and the ones the cashier opened
	// by hand from the « ⋯ » (NeoResto lot 1, task 25): see below.
	const hiddenCards = ref([])
	const openedCards = ref(readOpenedCards())
	const lastOpenedCard = ref(null)
	const isEnabled = computed(
		() => posSettingsStore.settings.enable_restaurant_mode,
	)
	// What the user may manage of the restaurant, as the server told the till (`restaurant_can` of the till's settings,
	// NeoResto lot 1, task 3): the floor plan, the cards, the option groups, the workflows, the settings, the tips.
	// A right the server did not grant, or did not send yet, is refused: the till shows only what the server allows,
	// and the server refuses the rest whatever the till shows.
	const can = computed(() => {
		const granted = posSettingsStore.settings.restaurant_can || {}
		return Object.fromEntries(
			RESTAURANT_RIGHTS.map((right) => [right, granted[right] === true]),
		)
	})
	// The restaurant the till belongs to, once the till's settings name it. Until then the server picks the
	// restaurant of the user's open till, else the default one: every call below works without it.
	const tillRestaurant = computed(
		() => posSettingsStore.settings.restaurant || undefined,
	)
	// What every read of the restaurant's rooms, stations, cards, menus, orders and tips passes: the till's restaurant
	// (rooms, tables, stations, cards, menus, reservations and tips belong to a restaurant)
	const ofTheRestaurant = () => ({ restaurant: tillRestaurant.value })
	const restaurantName = computed(
		() => posSettingsStore.settings.restaurant_name || "",
	)
	const defaultArea = computed(
		() => posSettingsStore.settings.default_restaurant_area,
	)
	const hasCardWarning = computed(
		() =>
			restaurantStatus.value.isOpen && !restaurantStatus.value.hasActiveCards,
	)
	let statusInterval = null
	let statusSeen = false // the first status read sets the slot; only later ones are changes

	// Computed - Occupied counts by area, keyed by the NAME of the room (what a table's `area` and the plan's tabs say), not by
	// its label: a room made since the rooms belong to a restaurant is named by a hash, and was never found by its label
	const occupiedCountByArea = computed(() => {
		const counts = {}
		areas.value.forEach((area) => {
			counts[area.name] = tables.value.filter(
				(t) => t.area === area.name && t.status === "Occupied",
			).length
		})
		return counts
	})

	const totalOccupiedCount = computed(() => {
		return tables.value.filter((t) => t.status === "Occupied").length
	})

	// Actions
	async function loadTablesAndAreas() {
		if (!isEnabled.value) return

		try {
			log.info("Loading tables and areas from local cache")
			areas.value = await db.restaurant_areas.toArray()
			tables.value = await db.restaurant_tables.toArray()
		} catch (error) {
			log.error("Failed to load tables from cache:", error)
		}
	}

	//// Neoffice — the tables, the rooms and the stations alone, in ONE call: what a phone reads again when it wakes, when its connection comes back and at a slow pace in between (asked on
	//// 20.12.2026: « les pads ne se rafraîchissent pas »). It was the first half of fetchFromNetwork, which also reads the cards, the menus and the settings: seven calls for a table's status.
	async function fetchTables() {
		if (!isEnabled.value) return

		try {
			log.info("Fetching tables from network")
			const savedBefore = layoutsSaved
			const res = await call("pos_next.api.restaurant.get_tables", ofTheRestaurant())
			// A layout was saved while this reading was on its way: the floor is read again rather than shown as it was
			if (savedBefore !== layoutsSaved) return fetchTables()

			if (res) {
				const {
					areas: fetchedAreas,
					tables: fetchedTables,
					stations: fetchedStations,
				} = res

				areas.value = layoutOver(fetchedAreas, unsavedLayout.walls)
				tables.value = layoutOver(fetchedTables, unsavedLayout.tables)
				floorStations.value = layoutOver(fetchedStations, unsavedLayout.stations)
				//// Neoffice — a guest's order the waiter had to validate is handled once its table has no line left to accept (`qr_waiting_count`): its notice goes with it (Daniel, 01.11).
				useFloorNoticesStore().settle(tables.value)

				await db.transaction(
					"rw",
					db.restaurant_areas,
					db.restaurant_tables,
					async () => {
						// IndexedDB structured-clones its rows, which a reactive proxy cannot be (DataCloneError): it is given
						// the objects behind the proxies
						await db.restaurant_areas.clear()
						if (areas.value.length)
							await db.restaurant_areas.bulkPut(toRaw(areas.value))

						await db.restaurant_tables.clear()
						if (tables.value.length)
							await db.restaurant_tables.bulkPut(toRaw(tables.value))
					},
				)
			}
		} catch (error) {
			log.error("Failed to fetch tables from network:", error)
		}
	}

	//// Neoffice — what changes seldom: the cards, the menus, the options, the families, the stations and the settings. Every gesture that led back to the floor asked for all of it, and an order validated
	//// asked for it twice, the page and the floor each for itself: 16 requests, 14 of them for what had not changed (asked on 27.12.2026: « pourquoi il y a effectivement ces 140-300 appels par minute? »).
	//// Most of it says so itself when it changes (startRealtimeCardListeners); what does not (a price written in the ERP, a station) is found by reading it again once it is old.
	// When all of it was last answered, and the restaurant it was read for
	let seldomReadAt = 0
	let seldomReadFor
	// How many of these questions went without an answer: what was asked meanwhile is not taken as read, the next floor asks again
	let notAnswered = 0
	// The reading on its way, shared by the floors shown meanwhile: a slow site is not asked again at each table opened
	let seldomOnItsWay = null

	async function readWhatChangesSeldom() {
		const restaurant = tillRestaurant.value
		const before = notAnswered
		for (const read of [
			fetchStationItemsMap,
			fetchGroupFamilies,
			fetchModifierGroups,
			fetchActiveMenus,
			fetchActiveCards,
			fetchRestaurantSettings,
		]) {
			//// Neoffice — asked before each of them, not once for all: the person may sign out while an answer is on its way, which takes the till's settings away, and the rest was then asked in nobody's name
			//// and refused (403, 25.12.2026)
			if (!isEnabled.value) return
			await read()
		}
		if (notAnswered !== before) return
		seldomReadAt = Date.now()
		seldomReadFor = restaurant
	}

	function readTheSeldomOnce() {
		const restaurant = tillRestaurant.value
		if (!seldomOnItsWay || seldomOnItsWay.restaurant !== restaurant) {
			const reading = { restaurant }
			reading.done = readWhatChangesSeldom().finally(() => {
				if (seldomOnItsWay === reading) seldomOnItsWay = null
			})
			seldomOnItsWay = reading
		}
		return seldomOnItsWay.done
	}

	/**
	 * Reads the tables, then the rest of the restaurant.
	 *
	 * @param {{ seldomAfterMs?: number }} [options] - `seldomAfterMs`: how old the rest may be before it is read again, for a floor that is only shown again. What the till already holds is then
	 *   shown at once and read again behind it; the first reading is waited for. Left out, everything is read, and waited for
	 */
	async function fetchFromNetwork({ seldomAfterMs = 0 } = {}) {
		if (!isEnabled.value) return
		await fetchTables()
		if (!isEnabled.value) return
		if (!seldomAfterMs) return readWhatChangesSeldom()
		const isHeld = seldomReadAt > 0 && seldomReadFor === tillRestaurant.value
		if (isHeld && Date.now() - seldomReadAt < seldomAfterMs) return
		const reading = readTheSeldomOnce()
		if (!isHeld) await reading
	}

	//// Neoffice — the cards and the options of their dishes, read again together once either was changed: the options were read when the till opened and never again, so that an option just given to a
	//// dish was saved and not asked for (asked on 23.12.2026)
	async function fetchWhatTheCardsOffer() {
		//// Neoffice — and the menus: one switched on or off at another till changed the buttons here only after a reload (asked on 24.12.2026)
		await Promise.all([fetchActiveCards(), fetchModifierGroups(), fetchActiveMenus()])
	}

	async function fetchActiveCards() {
		if (!isEnabled.value) return
		try {
			const res = await call(
				"pos_next.api.restaurant.get_active_cards",
				ofTheRestaurant(),
			)
			if (res) activeCards.value = res
		} catch (error) {
			log.error("Failed to fetch active cards:", error)
			notAnswered += 1
		}
		await fetchHiddenCards()
	}

	// The cards the hours keep off the till right now, by name and description: what the « ⋯ » offers. Their items are
	// not fetched; the server hands them over one card at a time, when a card is opened (openCardByHand).
	async function fetchHiddenCards() {
		if (!isEnabled.value) return
		try {
			const res = await call(
				"pos_next.api.restaurant.get_other_cards",
				ofTheRestaurant(),
			)
			hiddenCards.value = Array.isArray(res) ? res : []
		} catch (error) {
			log.error("Failed to fetch the cards outside their hours:", error)
			hiddenCards.value = []
			notAnswered += 1
		}
	}

	// The shift the till works in, by name, as the order screen tells it (setTillShift): a card opened by hand belongs
	// to it, and goes when it closes. Null until the till has read its shift.
	const shiftName = ref(null)
	function setTillShift(name) {
		shiftName.value = name || null
	}

	// What the row of cards shows: the cards of the hours, the cards opened by hand (marked as such), the permanent card
	// last. A card opened by hand belongs to the shift it was opened in and to the restaurant of the till.
	const shownCards = computed(() => {
		const names = new Set(activeCards.value.map((card) => card.name))
		const byHand = openedCards.value
			.filter(
				(card) =>
					card.shift === shiftName.value &&
					!names.has(card.name) &&
					(!tillRestaurant.value ||
						!card.restaurant ||
						card.restaurant === tillRestaurant.value),
			)
			.map((card) => ({ ...card, opened_by_hand: true }))
		return [
			...activeCards.value.filter((card) => !card.is_permanent),
			...byHand,
			...activeCards.value.filter((card) => card.is_permanent),
		]
	})

	// The cards the « ⋯ » offers: those the hours hide, less the ones already opened
	const pickableCards = computed(() => {
		const opened = new Set(openedCards.value.map((card) => card.name))
		return hiddenCards.value.filter((card) => !opened.has(card.name))
	})

	// Opens a card the hours hide, on this till until it is closed or the shift closes: the server hands over its items,
	// to whoever may sell at the till and, where a rule asks for it, with a manager's grant (the authorization gate).
	async function openCardByHand(card, authorizationToken) {
		const opened = await call(
			"pos_next.api.restaurant.open_card_outside_hours",
			{
				card_name: card.name,
				authorization_token: authorizationToken || undefined,
				...ofTheRestaurant(),
			},
		)
		if (!opened) return null
		openedCards.value = [
			...openedCards.value.filter((other) => other.name !== opened.name),
			{ ...opened, shift: shiftName.value },
		]
		writeOpenedCards(openedCards.value)
		// A new object each time: whoever listens hears a card opened again after it was closed
		lastOpenedCard.value = { name: opened.name }
		return opened
	}

	function closeCardOpenedByHand(name) {
		openedCards.value = openedCards.value.filter((card) => card.name !== name)
		writeOpenedCards(openedCards.value)
	}

	// The shift the cards were opened in has closed (or another one is open): they go, and the hours decide again. Where
	// the till has not read its shift yet (a page just reloaded) nothing is dropped: the shift is read soon after.
	watch(shiftName, (name, previous) => {
		const kept = name
			? openedCards.value.filter((card) => card.shift === name)
			: previous
				? []
				: openedCards.value
		if (kept.length === openedCards.value.length) return
		openedCards.value = kept
		writeOpenedCards(kept)
	})

	// Writes a table to the offline copy. IndexedDB structured-clones what it is given, and a reactive proxy cannot be cloned
	// (DataCloneError): the copy was never written, the error was swallowed, so it is given the object behind the proxy. A
	// copy that cannot be written is logged and never stops what the caller was doing (the server still hears of the change)
	async function cacheTable(table) {
		try {
			await db.restaurant_tables.put(toRaw(table))
		} catch (error) {
			log.error(`Failed to cache table ${table.name}:`, error)
		}
	}

	// Sets the status of a table, here and on the server. Never from a payment: the server sends a paid table to Cleaning when
	// it submits the invoice, and a status sent after it overrides that (the till's own « Empty » after a sale was dead code
	// for as long as the offline copy threw before this reached the server, and would have skipped Cleaning once it did)
	async function updateTableStatus(tableName, status) {
		try {
			const table = tables.value.find((t) => t.name === tableName)
			if (table) {
				table.status = status
				await cacheTable(table)
			}

			if (navigator.onLine) {
				await call("pos_next.api.restaurant.update_table_status", {
					table_name: tableName,
					status,
				})
			}
		} catch (error) {
			log.error(`Failed to update status for table ${tableName}:`, error)
		}
	}

	// Frees every table of a room that is being cleaned, in one call (the « Free the tables being cleaned » item of the
	// floor plan's menu). The server puts them back as it puts one table back, for the till's restaurant, and refuses a room
	// of another one. The tables it answers are shown Empty at once, here and in the offline cache, without waiting for the
	// realtime update. Answers how many were freed.
	async function freeCleaningTables(areaName) {
		const answer = await call("pos_next.api.restaurant.free_cleaning_tables", {
			area: areaName,
			...ofTheRestaurant(),
		})
		const freed = answer?.tables || []
		for (const name of freed) {
			const table = tables.value.find((t) => t.name === name)
			if (!table) continue
			table.status = "Empty"
			// The copy is the offline one: a failure there must not undo a table that is freed on the server
			await cacheTable(table)
		}
		return freed.length
	}

	async function updateTablePosition(tableName, pos_x, pos_y, width, height) {
		unsavedLayout.tables.set(tableName, { pos_x, pos_y, width, height })
		try {
			const table = tables.value.find((t) => t.name === tableName)
			if (table) {
				table.pos_x = pos_x
				table.pos_y = pos_y
				table.width = width
				table.height = height
				await cacheTable(table)
			}
		} catch (error) {
			log.error(`Failed to update position for table ${tableName}:`, error)
		}
	}

	//// Neoffice — the walls of a room, kept with the rest of the unsaved layout: the plan calls it at each stroke, so that they are found again in another room or after another page of the till
	function updateFloorPlanWalls(areaName, wallsData) {
		const area = areas.value.find((a) => a.name === areaName)
		if (!area) return
		area.floor_plan_walls = JSON.stringify(wallsData)
		unsavedLayout.walls.set(areaName, { floor_plan_walls: area.floor_plan_walls })
	}

	/** Gives up what was laid out and not saved: the next reading shows the server's plan again. */
	function discardUnsavedLayout() {
		for (const kept of Object.values(unsavedLayout)) kept.clear()
	}

	/** Whether something was laid out and is not saved: the plan opens in its editor again on it. */
	function hasUnsavedLayout() {
		return Object.values(unsavedLayout).some((kept) => kept.size > 0)
	}

	//// Neoffice — only what was touched is sent (24.12.2026): every table and station of the restaurant used to be, so a till that saved wrote back the old place of what another till had moved
	//// and saved meanwhile. What is moved again while the save is on its way stays to be saved.
	async function saveThePlaces(method, rows, kept) {
		const sent = new Map(kept)
		const positions = [...sent].filter(([name]) => rows.value.some((row) => row.name === name)).map(([name, place]) => ({ name, ...place }))
		if (positions.length) {
			await call(`pos_next.api.restaurant.${method}`, { positions: JSON.stringify(positions) })
			layoutsSaved += 1
		}
		for (const [name, place] of sent) if (kept.get(name) === place) kept.delete(name)
	}

	async function saveAllPositions() {
		try {
			for (const [areaName, kept] of [...unsavedLayout.walls]) {
				await saveFloorPlanWalls(areaName, JSON.parse(kept.floor_plan_walls))
			}
			await saveThePlaces("save_table_positions", tables, unsavedLayout.tables)
		} catch (error) {
			log.error("Failed to save table positions:", error)
			throw error
		}
	}

	async function addTable(tableData) {
		try {
			const newTable = await call(
				"pos_next.api.restaurant.create_table",
				tableData,
			)
			if (newTable) {
				tables.value.push(newTable)
				await db.restaurant_tables.put(newTable)
				await fetchFromNetwork()
			}
		} catch (error) {
			log.error("Failed to add table:", error)
			throw error
		}
	}

	async function fetchStationItemsMap() {
		try {
			const res = await call(
				"pos_next.api.restaurant.get_station_items_map",
				ofTheRestaurant(),
			)
			if (res) {
				if (res.items && res.groups) {
					stationItemsMap.value = res.items
					stationGroupsMap.value = res.groups
					stationItemCandidates.value = res.item_candidates || {}
					stationGroupCandidates.value = res.group_candidates || {}
					stationInfos.value = res.stations || {}
					serviceFlows.value = res.flows || []
				} else {
					// Backward compat: old flat format
					stationItemsMap.value = res
					stationGroupsMap.value = {}
				}
			}
		} catch (error) {
			log.error("Failed to fetch station items map:", error)
			notAnswered += 1
		}
	}

	// The family of every Item Group that has one (its own, else the nearest up its tree), resolved by the server so that the till
	// never walks the group tree: a line takes it when it is added to the cart. A call that fails leaves the map as it was.
	async function fetchGroupFamilies() {
		try {
			const res = await call("pos_next.api.service_families.get_group_families")
			if (res && typeof res === "object") setGroupFamilies(res)
		} catch (error) {
			log.error("Failed to fetch the service families of the item groups:", error)
			notAnswered += 1
		}
	}

	async function fetchModifierGroups() {
		try {
			const res = await call(
				"pos_next.api.restaurant.get_all_product_option_groups",
			)
			if (res) modifierGroups.value = res
		} catch (error) {
			log.error("Failed to fetch modifier groups:", error)
			notAnswered += 1
		}
	}

	async function fetchActiveMenus() {
		try {
			const res = await call(
				"pos_next.api.restaurant.get_active_menus",
				ofTheRestaurant(),
			)
			if (res) activeMenus.value = res
			servedClock.value = Date.now()
		} catch (error) {
			log.error("Failed to fetch active menus:", error)
			notAnswered += 1
		}
	}

	async function updateStationPosition(
		stationName,
		pos_x,
		pos_y,
		width,
		height,
	) {
		unsavedLayout.stations.set(stationName, { pos_x, pos_y, width, height })
		try {
			const station = floorStations.value.find((s) => s.name === stationName)
			if (station) {
				station.pos_x = pos_x
				station.pos_y = pos_y
				station.width = width
				station.height = height
			}
		} catch (error) {
			log.error(`Failed to update position for station ${stationName}:`, error)
		}
	}

	async function saveStationPositions() {
		try {
			await saveThePlaces("save_station_positions", floorStations, unsavedLayout.stations)
		} catch (error) {
			log.error("Failed to save station positions:", error)
			throw error
		}
	}

	function getFloorPlanWalls(areaName) {
		const area = areas.value.find((a) => a.name === areaName)
		if (!area || !area.floor_plan_walls) return { walls: [], doors: [], windows: [] }
		try {
			const data = typeof area.floor_plan_walls === "string"
				? JSON.parse(area.floor_plan_walls)
				: area.floor_plan_walls
			return { walls: data.walls || [], doors: data.doors || [], windows: data.windows || [] }
		} catch {
			return { walls: [], doors: [], windows: [] }
		}
	}

	function getFloorPlanBg(areaName) {
		const area = areas.value.find((a) => a.name === areaName)
		return area?.floor_plan_bg || ""
	}

	async function saveFloorPlanWalls(areaName, wallsData) {
		try {
			await call("pos_next.api.restaurant.save_floor_plan_walls", {
				area: areaName,
				walls_data: JSON.stringify(wallsData),
			})
			unsavedLayout.walls.delete(areaName)
			layoutsSaved += 1
			// Update local state
			const area = areas.value.find((a) => a.name === areaName)
			if (area) area.floor_plan_walls = JSON.stringify(wallsData)
		} catch (error) {
			log.error("Failed to save floor plan walls:", error)
			throw error
		}
	}

	async function saveFloorPlanBg(areaName, fileUrl) {
		try {
			await call("pos_next.api.restaurant.save_floor_plan_bg", {
				area: areaName,
				file_url: fileUrl || "",
			})
			const area = areas.value.find((a) => a.name === areaName)
			if (area) area.floor_plan_bg = fileUrl || ""
		} catch (error) {
			log.error("Failed to save floor plan background:", error)
			throw error
		}
	}

	async function reorderAreas(orderedNames) {
		try {
			await call("pos_next.api.restaurant.reorder_areas", {
				order: JSON.stringify(orderedNames),
			})
			await fetchFromNetwork()
		} catch (error) {
			log.error("Failed to reorder areas:", error)
		}
	}

	async function createArea(areaName) {
		const res = await call("pos_next.api.restaurant.create_area", {
			area_name: areaName,
			...ofTheRestaurant(),
		})
		if (res) await fetchFromNetwork()
		return res
	}

	//// Neoffice — the room's short code is saved with its name (task 38b); left out, the server leaves the code as it is
	async function renameArea(name, newName, shortCode) {
		await call("pos_next.api.restaurant.rename_area", {
			name,
			new_name: newName,
			...(shortCode === undefined ? {} : { short_code: shortCode }),
		})
		await fetchFromNetwork()
	}

	//// Neoffice — a room leaves with its tables, and a table alone, without reading the floor again: what was moved and not saved yet stays where it is (asked on 23.12.2026). The offline copy follows, so that a
	//// till that opens without a network does not show them again
	async function deleteArea(name) {
		await call("pos_next.api.restaurant.delete_area", { name, with_tables: 1 })
		unsavedLayout.walls.delete(name)
		const leaving = tables.value.filter((t) => t.area === name).map((t) => t.name)
		areas.value = areas.value.filter((a) => a.name !== name)
		takeOffThePlan(leaving)
		await forget("restaurant_areas", [name])
		await forget("restaurant_tables", leaving)
	}

	async function deleteTable(name) {
		await call("pos_next.api.restaurant.delete_table", { name })
		takeOffThePlan([name])
		await forget("restaurant_tables", [name])
	}

	function takeOffThePlan(names) {
		for (const name of names) unsavedLayout.tables.delete(name)
		tables.value = tables.value.filter((t) => !names.includes(t.name))
	}

	/** Takes records out of the offline copy. A copy that cannot be written is logged and stops nothing. */
	async function forget(copy, names) {
		try {
			await db[copy].bulkDelete(names)
		} catch (error) {
			log.error(`Failed to take ${names} out of the offline copy:`, error)
		}
	}

	// A page opened for a restaurant of its own (a kitchen or pass tablet has no till) names it; a till reads its own
	async function fetchRestaurantSettings(restaurant) {
		try {
			const res = await call(
				"pos_next.api.restaurant.get_restaurant_settings",
				{
					restaurant: restaurant || tillRestaurant.value,
				},
			)
			if (res) {
				restaurantSettings.value = res
				restaurantStatus.value = {
					isOpen: res.is_open !== false,
					currentSlot: res.current_slot || null,
					hasActiveCards: true,
					warning: null,
				}
			}
		} catch (error) {
			log.error("Failed to fetch restaurant settings:", error)
			notAnswered += 1
		}
	}

	// Saves go to the restaurant the settings on screen were read for
	const savedRestaurant = () =>
		tillRestaurant.value || restaurantSettings.value.restaurant || undefined

	async function updateRestaurantSettings(fields) {
		try {
			await call("pos_next.api.restaurant.save_restaurant_settings", {
				settings: JSON.stringify(fields),
				restaurant: savedRestaurant(),
			})
		} catch (error) {
			log.error("Failed to save restaurant settings:", error)
			throw error
		}
	}

	async function saveRestaurantSettings(openingHours) {
		await updateRestaurantSettings({ opening_hours: openingHours })
		await fetchRestaurantSettings()
	}

	async function saveTipSettings(fields) {
		try {
			return await call("pos_next.api.restaurant.save_tip_settings", {
				settings: JSON.stringify(fields),
				restaurant: savedRestaurant(),
			})
		} catch (error) {
			log.error("Failed to save tip settings:", error)
			throw error
		}
	}

	async function fetchRestaurantStatus() {
		if (!isEnabled.value) return
		servedClock.value = Date.now()
		try {
			const previousSlot = restaurantStatus.value.currentSlot
			const res = await call(
				"pos_next.api.restaurant.get_restaurant_status",
				ofTheRestaurant(),
			)
			if (res) {
				restaurantStatus.value = {
					isOpen: res.is_open !== false,
					currentSlot: res.current_slot || null,
					hasActiveCards: res.has_active_cards !== false,
					warning: res.warning || null,
				}
				// If time slot changed (e.g. Lunch → Dinner), refresh active cards. Closed → open counts too: a till
				// opened before the first slot of the day never loaded that slot's cards (maintenance#1754).
				const currentSlot = res.current_slot || null
				if (statusSeen && currentSlot !== previousSlot) {
					log.info("Time slot changed:", previousSlot, "→", currentSlot)
					await fetchActiveCards()
				}
				statusSeen = true
			}
		} catch (error) {
			log.error("Failed to fetch restaurant status:", error)
		}
	}

	function startStatusPolling() {
		if (statusInterval) return
		fetchRestaurantStatus()
		statusInterval = setInterval(fetchRestaurantStatus, 60000)
		// Start listening for realtime card/settings updates
		startRealtimeCardListeners()
	}

	let _cardRealtimeStarted = false
	function startRealtimeCardListeners() {
		if (_cardRealtimeStarted) return
		const rt = window.frappe?.realtime
		if (!rt) {
			// Retry after 2s if realtime not ready yet
			setTimeout(startRealtimeCardListeners, 2000)
			return
		}
		let debounce = null
		const refresh = () => {
			clearTimeout(debounce)
			debounce = setTimeout(() => {
				log.info("Realtime card update → refreshing active cards")
				fetchWhatTheCardsOffer()
			}, 500)
		}
		rt.on("pos_card_updated", refresh)
		rt.on("pos_restaurant_settings_updated", () => {
			clearTimeout(debounce)
			debounce = setTimeout(() => {
				log.info("Realtime settings update → refreshing cards + settings")
				fetchActiveCards()
				fetchRestaurantSettings()
			}, 500)
		})
		//// Neoffice — added. What the site says while the connection is down is lost for good: a price changed then stayed the old one on this till until its page was opened again. Read again
		//// once it is back; the floor and the open table do it for themselves (25.12.2026)
		let wasCut = false
		rt.on("disconnect", () => {
			wasCut = true
		})
		rt.on("connect", () => {
			if (!wasCut) return
			wasCut = false
			clearTimeout(debounce)
			debounce = setTimeout(() => {
				fetchWhatTheCardsOffer()
				fetchRestaurantSettings()
			}, 500)
		})
		// Guest order realtime events. They reach every till of the site, and a guest alert is about a table of one
		// restaurant: a till answers the alerts of its own restaurant only. An alert that names no restaurant, or a till
		// whose settings do not name theirs yet, answers as it always did.
		const isOfThisRestaurant = (data) =>
			!data?.restaurant ||
			!tillRestaurant.value ||
			data.restaurant === tillRestaurant.value
		//// Neoffice — tells the till's notices, and reads the floor when the table of the alert is one the page does not know yet: the page was reloaded at an open table and the floor plan that reads the tables was never
		//// shown, and a notice names a table by its label, never by its hash (Daniel, 01.11).
		const tellTheFloor = (event, data) => {
			useFloorNoticesStore().tell(event, data)
			if (data?.table && !tables.value.some((table) => table.name === data.table)) fetchFromNetwork()
		}
		rt.on("guest_order_submitted", (data) => {
			if (!isOfThisRestaurant(data)) return
			log.info("Guest order submitted for table:", data?.table)
			//// Neoffice — the till is TOLD: a notice that names the lines and a sound, from the till's own settings (stores/floorNotices; Daniel, 01.11: « regarde comment la caisse sommelier reçoit l'info »). This called
			//// window.frappe.show_alert, which this single-page app does not have (main.js only sets window.frappe.realtime): nothing was shown and nothing rang, the waiter learnt of an order by looking at the list.
			//// `guest_order_pending` has no listener of its own: the server publishes `guest_order_submitted` in BOTH modes, and says in it whether the lines must be validated, so acting on both would tell twice.
			tellTheFloor("order", data)
			// Emit custom event for POSSale to reload cart if this table is open
			window.dispatchEvent(new CustomEvent("pos:guest-order-update", { detail: data }))
		})
		rt.on("guest_payment_received", (data) => {
			if (!isOfThisRestaurant(data)) return
			log.info("Guest payment received for table:", data?.table)
			//// Neoffice — and the cashier is told that the guest paid: what happens to the table is his decision (Daniel, 01.11).
			tellTheFloor("payment", data)
			window.dispatchEvent(new CustomEvent("pos:guest-order-update", { detail: data }))
		})
		//// Neoffice — a dish is ready and the restaurant has no runner: the till is told, with the table and the dishes, and the notice goes by itself (pos_next.restaurant.dish_ready; Daniel, 19.12)
		rt.on("dish_ready", (data) => {
			if (!isOfThisRestaurant(data)) return
			tellTheFloor("ready", data)
		})
		_cardRealtimeStarted = true
		log.info("Realtime card listeners started")
	}

	function stopStatusPolling() {
		if (statusInterval) {
			clearInterval(statusInterval)
			statusInterval = null
		}
	}

	// A room, a table or a station is shown by its label, never by its name: a new one is named by a hash, and the
	// name is only what the invoices and the other records link to.
	//// Neoffice — a station that works on paper alone: its lines show no kitchen state at the table (NeoResto lot 1, Daniel, 02.11.2026)
	function isPaperOnly(stationId) {
		if (!stationId) return false
		if (stationInfos.value[stationId]) return Boolean(Number(stationInfos.value[stationId].paper_only))
		for (const info of [
			...Object.values(stationItemsMap.value),
			...Object.values(stationGroupsMap.value),
		]) {
			if (info.station === stationId) return Boolean(Number(info.paper_only))
		}
		return false
	}

	function stationLabel(stationId) {
		if (!stationId) return ""
		const floorStation = floorStations.value.find((s) => s.name === stationId)
		if (floorStation?.station_name) return floorStation.station_name
		for (const info of [
			...Object.values(stationItemsMap.value),
			...Object.values(stationGroupsMap.value),
		]) {
			if (info.station === stationId && info.station_name)
				return info.station_name
		}
		return stationId
	}

	function tableLabel(tableId) {
		const table = tables.value.find((t) => t.name === tableId)
		return table?.table_name || tableId || ""
	}

	function areaLabel(areaId) {
		const area = areas.value.find((a) => a.name === areaId)
		return area?.area_name || areaId || ""
	}

	//// Neoffice — where a dish of this order goes, by the flow the order takes (22.12.2026, utils/stationRouting.js): `order` is `orderPlace(cart)`, the till is this one.
	//// Answers { station: its card or null, status: "routed" | "unrouted" | "no_station" | "served" (at a counter, by whoever rings it up, 25.12.2026) }
	function routeItem(itemCode, itemGroup, order = {}) {
		return placeIn(flowOf(order), itemCode, itemGroup, order.counter)
	}
	const flowOf = (order) => chooseFlow(serviceFlows.value, { till: posSettingsStore.settings?.pos_profile || null, ...order })

	//// Neoffice — whether a line not sent yet is served at the counter where it is typed, its station seeing nothing of it (asked on 25.12.2026). The site decides at the send
	//// (pos_next/restaurant/served_on_the_spot.py), by the station the line names when it has one: a line put in the cart before the counter was chosen names its own.
	function isServedOnTheSpot(line, order = {}) {
		if (!order.counter) return false
		if (line.preparation_station) return servesAtTheCounter(flowOf(order), line.preparation_station)
		return routeItem(line.item_code, line.item_group, order).status === "served"
	}

	//// Neoffice — where every flow in service sends a dish, the default one first: what its row says on a card (asked on 25.12.2026)
	function placesOfADish(itemCode, itemGroup) {
		const flows = serviceFlows.value.filter((flow) => Number(flow.is_default) || Number(flow.is_active))
		return (flows.length ? flows : [null]).map((flow) => ({ flow: flow?.flow_name || "", station: placeIn(flow, itemCode, itemGroup).station }))
	}

	function placeIn(flow, itemCode, itemGroup, counter = false) {
		const names = (candidates) => (candidates || []).map((info) => info.station)
		const found = placeDish(flow, {
			byItem: names(stationItemCandidates.value[itemCode]),
			byGroup: names(itemGroup ? stationGroupCandidates.value[itemGroup] : null),
			active: Object.keys(stationInfos.value),
			counter,
		})
		return { station: found.station ? stationInfos.value[found.station] : null, status: found.status }
	}

	function getStationForItem(itemCode, itemGroup, order = {}) {
		return routeItem(itemCode, itemGroup, order).station
	}

	function getModifiersForItem(itemCode, itemGroup) {
		return modifierGroups.value.filter(
			(g) =>
				g.apply_to_all_items ||
				g.applicable_items.includes(itemCode) ||
				(itemGroup && g.applicable_item_groups?.includes(itemGroup)),
		)
	}

	async function fetchTakeawayOrders() {
		try {
			const res = await call("pos_next.api.restaurant.get_takeaway_orders", {
				_: Date.now(),
				...ofTheRestaurant(),
			})
			if (res) takeawayOrders.value = res
		} catch (error) {
			console.error("Failed to fetch takeaway orders:", error)
		}
	}

	//// Neoffice — where the screens of the stations open from this till (POS Settings « Stations screens »: Automatic, On the till, In a tab; Daniel, 20.12.2026)
	const stationScreens = computed(() => posSettingsStore.settings.station_screens || "")
	const runnerEnabled = computed(
		() =>
			restaurantSettings.value.enable_runner !== false &&
			restaurantSettings.value.enable_runner !== 0,
	)
	//// Neoffice — the restaurant's service rhythm (utils/serviceRhythm): the till plans a send and orders the next course by it
	const serviceRhythm = computed(() =>
		rhythmOf(restaurantSettings.value.service_rhythm),
	)
	//// Neoffice — whether the till asks the number of people when a table is opened empty (NeoResto lot 1, covers): ON unless the restaurant says 0/false; a server that does not know the setting leaves it ON
	const askCoversOnOpen = computed(() => {
		const value = restaurantSettings.value.ask_covers_on_open
		return !(value === 0 || value === false || value === "0")
	})
	//// Neoffice — what the restaurant chose for its beepers (NeoResto, beepers layer 1): none unless the server says a button or an opening, so that a restaurant that never chose is asked nothing
	const beeperMode = computed(() =>
		beeperModeOf(restaurantSettings.value.beeper_mode),
	)
	const useBeepers = computed(() => beeperMode.value !== BEEPER_MODE_NONE)
	//// Neoffice — whether the till asks the number by itself when a table is opened (the other choice only shows the header's button)
	const beeperAsksOnOpen = computed(
		() => beeperMode.value === BEEPER_MODE_ON_OPEN,
	)
	const beeperCount = computed(() =>
		beeperCountOf(restaurantSettings.value.beeper_count),
	)
	const takeawayEnabled = computed(
		() => !!restaurantSettings.value.enable_takeaway,
	)
	const takeawayCard = computed(() => restaurantSettings.value.takeaway_card)
	const tipsEnabled = computed(
		() => isEnabled.value && !!restaurantSettings.value.enable_tips,
	)
	const autoDetectTip = computed(
		() => restaurantSettings.value.auto_detect_tip !== false,
	)
	const tipItem = computed(() => restaurantSettings.value.tip_item)
	const qrOrderingEnabled = computed(
		() => !!restaurantSettings.value.enable_qr_ordering,
	)
	const webTakeawayEnabled = computed(
		() => !!restaurantSettings.value.enable_web_takeaway,
	)

	return {
		tables,
		areas,
		floorStations,
		stationItemsMap,
		stationGroupsMap,
		stationItemCandidates,
		stationGroupCandidates,
		stationInfos,
		serviceFlows,
		modifierGroups,
		activeMenus,
		servedMenus,
		activeCards,
		hiddenCards,
		openedCards,
		lastOpenedCard,
		shownCards,
		pickableCards,
		restaurantSettings,
		restaurantStatus,
		hasCardWarning,
		runnerEnabled,
		stationScreens,
		serviceRhythm,
		askCoversOnOpen,
		useBeepers,
		beeperMode,
		beeperAsksOnOpen,
		beeperCount,
		takeawayEnabled,
		takeawayCard,
		takeawayOrders,
		fetchTakeawayOrders,
		tipsEnabled,
		can,
		autoDetectTip,
		tipItem,
		qrOrderingEnabled,
		webTakeawayEnabled,
		isEnabled,
		defaultArea,
		occupiedCountByArea,
		totalOccupiedCount,
		loadTablesAndAreas,
		fetchFromNetwork,
		fetchTables,
		updateTableStatus,
		freeCleaningTables,
		updateTablePosition,
		updateFloorPlanWalls,
		discardUnsavedLayout,
		hasUnsavedLayout,
		saveAllPositions,
		addTable,
		updateStationPosition,
		saveStationPositions,
		getFloorPlanWalls,
		getFloorPlanBg,
		saveFloorPlanWalls,
		saveFloorPlanBg,
		reorderAreas,
		createArea,
		renameArea,
		deleteArea,
		deleteTable,
		fetchStationItemsMap,
		fetchGroupFamilies,
		getStationForItem,
		routeItem,
		isServedOnTheSpot,
		//// Neoffice — see its comment (asked on 25.12.2026)
		placesOfADish,
		fetchModifierGroups,
		fetchWhatTheCardsOffer,
		startRealtimeCardListeners,
		getModifiersForItem,
		fetchActiveMenus,
		fetchActiveCards,
		fetchHiddenCards,
		openCardByHand,
		closeCardOpenedByHand,
		setTillShift,
		tillRestaurant,
		ofTheRestaurant,
		restaurantName,
		stationLabel,
		isPaperOnly,
		tableLabel,
		areaLabel,
		fetchRestaurantSettings,
		saveRestaurantSettings,
		updateRestaurantSettings,
		saveTipSettings,
		fetchRestaurantStatus,
		startStatusPolling,
		stopStatusPolling,
	}
})
