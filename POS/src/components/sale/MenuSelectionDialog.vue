<template>
	<!-- //// Neoffice — added file (no upstream equivalent). Restaurant mode: a fixed-price -->
	<!-- //// menu is one price spread over several courses, which upstream's retail cart -->
	<!-- //// cannot express. Step-by-step course picker; the first chosen item carries the -->
	<!-- //// whole menu price and the others go in at 0 so the ticket still totals right. -->
	<!-- //// (9f4e85df, 2026-03-21 "Phase 4B - restaurant menus with course selection -->
	<!-- //// dialog".) -->
	<!-- //// Layer 1 of the gastro menus (13.12.2026): the guests of the menu (the covers of the table), a course served to everyone filled for -->
	<!-- //// them, the dishes a guest takes in a course (two of four), one tab per guest when they do not take the same, and the total. The -->
	<!-- //// rules are in utils/menuCompose.js; this draws them. -->
	<Dialog
		v-model="show"
		:options="{ title: menu ? menu.menu_name : __('Select Menu'), size: '3xl' }"
	>
		<template #body-content>
			<!-- //// Neoffice — another dish, or another amount, is a step of this window (layer 3b, 14.12.2026) -->
			<div v-if="change" class="p-4 max-h-[65vh] overflow-y-auto">
				<MenuDishChange
					:menu="menu"
					:course="change.course"
					:candidates="change.candidates"
					:current="change.current"
					:price-only="change.priceOnly"
					:card-dishes="cardDishes"
					:who="whose"
					:format-price="shownPrice"
					:unavailable="greyedOutCode"
					@apply="applyChange"
					@cancel="change = null"
				/>
			</div>
			<div v-else class="p-4 max-h-[72vh] overflow-y-auto">
				<!-- Menu info -->
				<div v-if="menu" class="flex items-center gap-4 mb-4 pb-4 border-b">
					<img v-if="menu.image" :src="menu.image" class="w-16 h-16 rounded-lg object-cover" />
					<div class="flex-1">
						<h3 class="text-lg font-bold text-gray-900">{{ menu.menu_name }}</h3>
						<p v-if="menu.description" class="text-sm text-gray-500 mt-0.5">{{ menu.description }}</p>
					</div>
					<div class="text-right">
						<div class="text-xl font-bold text-blue-600">{{ shownPrice(menu.price) }}</div>
						<div v-if="menu.is_card_menu" class="text-xs text-gray-500">{{ __("per guest") }}</div>
					</div>
				</div>

				<!-- //// Neoffice — the menus the kitchen makes in this service, and the « + » that adds some: the service starts with it, with no trip to the menu's drawer (asked on 21.12.2026) -->
				<div
					v-if="menu && menu.name"
					data-test="menu-portions"
					:data-kind="portionKind"
					class="mb-4 flex flex-wrap items-center gap-2 rounded-xl px-3 py-2"
					:class="{
						'bg-gray-50': portionKind === 'free' || portionKind === 'plenty',
						'bg-amber-50': portionKind === 'few' || portionKind === 'last',
						'bg-red-50': portionKind === 'none',
					}"
				>
					<span class="text-sm font-bold text-gray-900" data-test="menu-portions-text">{{ portionText }}</span>
					<span v-if="leftNow !== null && !canTake && leftNow > 0" class="text-xs font-medium text-red-700" data-test="menu-portions-over">{{
						__("{0} guests asked, {1} left", [state.guests, leftNow])
					}}</span>
					<span class="ms-auto text-xs text-gray-600">{{
						leftNow === null ? __("The kitchen makes:") : __("The kitchen makes more:")
					}}</span>
					<button
						v-for="choice in portionChoices"
						:key="choice"
						type="button"
						data-test="menu-portions-add"
						:disabled="menuBusy"
						class="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-bold text-gray-900 hover:border-gray-400 disabled:opacity-40"
						@click="addMenus(choice)"
					>
						+{{ choice }}
					</button>
				</div>

				<!-- //// Neoffice — one line for the guests, « same choice for everyone » and the guest tabs, so that 3 or 4 guests do not break onto two lines (asked on 21.12.2026) -->
				<div class="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2" data-test="menu-toolbar">
				<!-- The guests of the menu -->
				<div v-if="menu" class="flex flex-wrap items-center gap-3" data-test="menu-guests">
					<span class="text-sm font-bold text-gray-900">{{ __("Guests") }}</span>
					<div class="inline-flex items-center gap-1 rounded-xl bg-gray-100 p-1">
						<button
							type="button"
							data-test="guests-less"
							:disabled="state.guests <= 1"
							:aria-label="__('Fewer guests')"
							class="h-9 w-9 rounded-lg bg-white text-lg font-bold text-gray-800 shadow-sm hover:bg-gray-50 disabled:opacity-30 disabled:shadow-none"
							@click="changeGuests(-1)"
						>
							−
						</button>
						<span data-test="guests-count" class="w-9 text-center text-base font-bold tabular-nums text-gray-900">{{
							state.guests
						}}</span>
						<button
							type="button"
							data-test="guests-more"
							:disabled="state.guests >= MOST_GUESTS || (leftNow !== null && greyOut && state.guests >= leftNow)"
							:aria-label="__('More guests')"
							class="h-9 w-9 rounded-lg bg-white text-lg font-bold text-gray-800 shadow-sm hover:bg-gray-50 disabled:opacity-30 disabled:shadow-none"
							@click="changeGuests(1)"
						>
							+
						</button>
					</div>
					<span v-if="covers" class="text-xs text-gray-500">{{ __("{0} seated at the table", [covers]) }}</span>
				</div>

				<!-- The same choice for everyone, or one tab per guest -->
				<div v-if="menu && state.guests > 1" class="flex flex-wrap items-center gap-2">
					<label class="mr-2 flex items-center gap-2 text-sm font-medium text-gray-700">
						<input
							type="checkbox"
							data-test="same-for-all"
							class="h-4 w-4"
							:checked="state.same"
							@change="onSame($event.target.checked)"
						/>
						{{ __("Same choice for everyone") }}
					</label>
					<template v-if="!state.same">
						<button
							v-for="guest in state.guests"
							:key="guest"
							type="button"
							data-test="guest-tab"
							:aria-pressed="viewed === guest - 1"
							:class="[
								'px-2.5 py-1 text-sm font-medium whitespace-nowrap rounded-lg border-2',
								viewed === guest - 1
									? 'border-blue-500 bg-blue-50 text-blue-700'
									: 'border-gray-200 bg-white text-gray-700 hover:border-gray-300',
							]"
							@click="current = guest - 1"
						>
							{{ __("Guest {0}", [guest]) }}
							<span v-if="guestIsMissing(guest - 1)" class="ml-1 text-red-600">•</span>
						</button>
					</template>
				</div>
				</div>
				<!-- //// Neoffice — a menu asked for a fewest number of guests (layer 2, 13.12.2026): the window says so and never blocks -->
				<p
					v-if="fewGuests"
					role="status"
					data-test="menu-few-guests"
					class="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200"
				>
					{{ __("This menu is for {0} guests or more.", [fewGuests.min]) }}
				</p>

				<!-- Course steps -->
				<div v-for="(course, idx) in courses" :key="course.course_name" class="mb-6" data-test="menu-course">
					<div class="flex items-center gap-2 mb-3">
						<span class="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold"
							:class="courseDone(course) ? 'bg-green-500 text-white' : 'bg-gray-200 text-gray-600'">
							{{ idx + 1 }}
						</span>
						<h4 class="text-sm font-bold text-gray-900">{{ course.course_name }}</h4>
						<span
							v-if="servedToAll(course)"
							data-test="served-to-all"
							class="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600"
							>{{ __("Served to everyone") }}</span
						>
						<span v-else-if="needOf(course) > 1" class="text-xs text-gray-500">{{
							__("choose {0}", [needOf(course)])
						}}</span>
						<span v-else-if="pickedNames(course)" class="text-xs text-green-600 font-medium">
							{{ pickedNames(course) }}
						</span>
						<!-- //// Neoffice — a guest wants another dish than those of the menu (layer 3b): offered where the menu allows it -->
						<button
							v-if="canChange"
							type="button"
							data-test="change-course-dish"
							class="ml-auto rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-bold text-gray-800 hover:border-gray-400 disabled:opacity-40 disabled:cursor-not-allowed"
							:disabled="!picksOf(course).length"
							:title="picksOf(course).length ? null : __('Choose a dish first')"
							@click="openChange(course)"
						>
							{{ __("Change the dish") }}
						</button>
					</div>

					<div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
						<button
							v-for="item in course.items"
							:key="item.item"
							type="button"
							data-test="menu-dish"
							@click="touchDish(course, item)"
							:disabled="fixedDish(course, item) && !greyedOut(item)"
							:data-sold-out="soldOut(item) || null"
							:aria-pressed="isShownTaken(course, item)"
							class="px-3 py-3 text-sm font-medium rounded-lg border-2 transition-all text-left"
							:class="[
								isShownTaken(course, item)
									? 'border-blue-500 bg-blue-50 text-blue-700'
									: 'border-gray-200 bg-white text-gray-700 hover:border-gray-300',
								greyedOut(item) ? 'opacity-50' : '',
								fixedDish(course, item) ? 'cursor-default' : '',
							]"
						>
							{{ item.item_name }}
							<!-- //// Neoffice — a dish the kitchen has no portion of left (NeoResto lot 1, Daniel, 02.11.2026) -->
							<span v-if="soldOut(item)" class="block text-xs font-bold text-red-600">{{ __("Sold out") }}</span>
							<span v-if="greyedOut(item)" data-test="dish-add-portions" class="block text-xs font-semibold text-gray-600">{{ __("Add portions") }}</span>
								<!-- //// Neoffice — what the dish costs more than the menu (gastro menus, layer 3, 13.12.2026) -->
								<span
									v-if="tileSupplement(course, item) > 0"
									data-test="dish-supplement"
									class="block text-xs font-bold text-amber-700 dark:text-amber-300"
									>+ {{ shownPrice(tileSupplement(course, item)) }}</span
								>
						</button>
						<!-- //// Neoffice — what the guest has instead of a dish of the menu (layer 3b) -->
						<button
							v-for="entry in replacements(course)"
							:key="`instead-${entry.dish.item}`"
							type="button"
							data-test="menu-replacement"
							aria-pressed="true"
							class="px-3 py-3 text-sm font-medium rounded-lg border-2 border-blue-500 bg-blue-50 text-left text-blue-700"
							@click="openPrice(course, entry.dish)"
						>
							{{ entry.change.to.item_name }}
							<span class="block text-xs text-gray-600">{{ __("Instead of {0}", [entry.dish.item_name]) }}</span>
							<span v-if="entry.change.supplement > 0" class="block text-xs font-bold text-amber-700 dark:text-amber-300"
								>+ {{ shownPrice(entry.change.supplement) }}</span
							>
						</button>
					</div>

					<!-- //// Neoffice — every amount above the menu can be changed or offered, the menu's own too (asked 14.12.2026) -->
					<ul v-if="priced(course).length" class="mt-2 space-y-1">
						<li
							v-for="entry in priced(course)"
							:key="`price-${entry.dish.item}`"
							data-test="menu-supplement-row"
							class="flex flex-wrap items-center gap-2 text-sm text-gray-700"
						>
							<span class="min-w-0 flex-1">
								{{
									entry.change?.to
										? __("{0} instead of {1}", [
												entry.change.to.item_name,
												entry.dish.item_name,
										  ])
										: entry.dish.item_name
								}}
								·
								<b class="tabular-nums">{{
									entry.amount > 0
										? `+ ${shownPrice(entry.amount)}`
										: entry.listed > 0
										? __("offered")
										: __("no supplement")
								}}</b>
							</span>
							<button
								type="button"
								data-test="change-price"
								class="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-bold text-gray-800 hover:border-gray-400"
								@click="openPrice(course, entry.dish)"
							>
								{{ __("Change the price") }}
							</button>
							<button
								v-if="entry.change"
								type="button"
								data-test="change-undo"
								class="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-bold text-gray-800 hover:border-gray-400"
								@click="undoChange(course, entry.dish)"
							>
								{{ __("Undo the change") }}
							</button>
						</li>
					</ul>
				</div>
			</div>
		</template>

		<template #actions>
			<div v-if="!change" class="flex justify-between items-center w-full">
				<div class="text-sm text-gray-500">
					<div v-if="menu && (state.guests > 1 || supplements > 0)" data-test="menu-total" class="font-bold text-gray-900">
						{{ totalLine }}
					</div>
					<div data-test="menu-progress">
						{{ doneCount }}/{{ courses.length }} {{ __("courses selected") }}
					</div>
				</div>
				<div class="flex gap-2">
					<Button @click="show = false" variant="subtle">{{ __("Cancel") }}</Button>
					<Button @click="confirmMenu" variant="solid" :disabled="!allSelected || !canTake">
						{{ state.guests > 1 ? __("Add {0} menus", [state.guests]) : __("Add Menu") }}
					</Button>
				</div>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from "vue"
import { Dialog, Button } from "frappe-ui"
import {
	DEFAULT_CURRENCY,
	formatCurrency as formatCurrencyUtil,
} from "@/utils/currency"
//// Neoffice — another dish, or another amount, for a guest (layer 3b, 14.12.2026)
import MenuDishChange from "@/components/sale/MenuDishChange.vue"
import { changesDishes } from "@/utils/menuChange"
//// Neoffice — the menus the kitchen makes in a service (21.12.2026)
import { call } from "@/utils/apiWrapper"
import { MORE_CHOICES, START_CHOICES, kindOf, menusLeft } from "@/utils/menuPortions"
import {
	MOST_GUESTS,
	changeOf,
	chargedSupplement,
	setChange,
	supplementFor,
	isComplete,
	linesOf,
	missingOf,
	needOf,
	servedToAll,
	setGuests,
	setSame,
	startCompose,
	togglePick,
	totalOf,
} from "@/utils/menuCompose"
//// Neoffice — the fewest guests a menu is meant for (layer 2 of the gastro menus, 13.12.2026)
import { fewGuestsFor } from "@/utils/menuServed"

const props = defineProps({
	//// Neoffice — the portions left of a dish (null: nothing limits it) and whether a sold-out dish is refused (NeoResto lot 1, Daniel, 02.11.2026)
	leftOf: { type: Function, default: () => null },
	greyOut: { type: Boolean, default: true },
	//// Neoffice — the till's own way of writing a price (its currency): the dialog wrote « $ 24.50 » on a till in francs (13.12.2026)
	formatPrice: { type: Function, default: null },
	//// Neoffice — the people seated at the table, where the till knows them: a menu of the card starts with that many guests (13.12.2026)
	covers: { type: Number, default: 0 },
	//// Neoffice — the dishes of the cards of the till, with their prices: what a guest may have instead of a dish of the menu (layer 3b)
	cardDishes: { type: Array, default: () => [] },
	//// Neoffice — the menus of a name the cart holds, and the order on screen, whose saved lines the cart accounts for (menus per service, 21.12.2026)
	menusInCart: { type: Function, default: () => 0 },
	excludeInvoice: { type: String, default: null },
})
//// Neoffice — a sold-out dish is touched to add portions, as a sold-out tile of a card is (18.12.2026)
const emit = defineEmits(["menu-confirmed", "add-portions"])

function soldOut(item) {
	const left = props.leftOf(item.item)
	return left !== null && left !== undefined && left <= 0
}
function greyedOut(item) {
	return props.greyOut && soldOut(item)
}

const show = ref(false)
const menu = ref(null)
//// Neoffice — the menus the kitchen makes in this service: {limit, sold, left} from the server, null when nothing limits the menu
const menuPortion = ref(null)
const menuBusy = ref(false)
const leftNow = computed(() => menusLeft(menuPortion.value, menu.value ? props.menusInCart(menu.value.name) : 0))
const portionKind = computed(() => kindOf(leftNow.value))
const portionChoices = computed(() => (leftNow.value === null ? START_CHOICES : MORE_CHOICES))
// More guests than menus left is refused where the restaurant greys sold-out dishes out, as a sold-out dish is
const canTake = computed(() => leftNow.value === null || !props.greyOut || state.value.guests <= leftNow.value)
const portionText = computed(() => {
	const left = leftNow.value
	if (left === null) return __("No number of menus for this service")
	if (left <= 0) return __("Sold out for this service")
	if (left === 1) return __("Last menu")
	return __("{0} menus left", [left])
})
async function loadMenuPortions() {
	if (!menu.value?.name) return (menuPortion.value = null)
	try {
		const answer = await call("pos_next.api.portions.get_menu_portions", {
			menus: JSON.stringify([menu.value.name]),
			exclude_invoice: props.excludeInvoice || undefined,
		})
		menuPortion.value = (answer?.message || answer || {})[menu.value.name] || null
	} catch {
		menuPortion.value = null
	}
}
//// Neoffice — an open window follows the kitchen and the other tills: the server tells which menus' numbers changed (tester, 21.12.2026:
//// a window left open still offered the last menu after the manager lowered the number)
function onPortionsUpdated(data) {
	if (!show.value || !menu.value?.name) return
	const names = data?.menus
	if (!Array.isArray(names) || names.includes(menu.value.name)) loadMenuPortions()
}
onMounted(() => window.frappe?.realtime?.on("pos_menu_portions_updated", onPortionsUpdated))
onBeforeUnmount(() => window.frappe?.realtime?.off("pos_menu_portions_updated", onPortionsUpdated))
async function addMenus(quantity) {
	if (menuBusy.value || !menu.value?.name) return
	menuBusy.value = true
	try {
		await call("pos_next.api.portions.add_menu_portions", { menu: menu.value.name, quantity })
		await loadMenuPortions()
	} finally {
		menuBusy.value = false
	}
}
// What each guest takes in each course (utils/menuCompose.js), and the guest whose tab is open when they do not take the same
const state = ref(startCompose({ courses: [] }))
const current = ref(0)

const courses = computed(() => menu.value?.courses || [])
const viewed = computed(() => (state.value.same ? 0 : Math.min(current.value, state.value.guests - 1)))

const picksOf = (course) => state.value.picks[viewed.value]?.[course.course_name] || []
const isPicked = (course, item) => picksOf(course).includes(item.item)
const pickedNames = (course) =>
	course.items.filter((item) => picksOf(course).includes(item.item)).map((item) => item.item_name).join(", ")
const courseDone = (course) => picksOf(course).length >= needOf(course)

// A course the guest on view has filled; a menu is all there when no guest lacks anything and no dish served to everyone is sold out
//// Neoffice — a course counts as selected when EVERY guest has chosen in it, not only the guest on view (the footer said « 2/2 » while a guest had chosen nothing; tester, 13.12.2026)
const guestsToCount = computed(() =>
	state.value.same ? [0] : Array.from({ length: state.value.guests }, (_, guest) => guest),
)
const doneForAll = (course) =>
	guestsToCount.value.every((guest) => (state.value.picks[guest]?.[course.course_name] || []).length >= needOf(course))
const doneCount = computed(() => courses.value.filter(doneForAll).length)
const missing = computed(() => (menu.value ? missingOf(state.value, menu.value) : []))
//// Neoffice — a dish served to everyone and sold out no longer holds the menu back once every guest has another one (layer 3b)
const soldOutForEveryone = computed(() =>
	courses.value.some(
		(course) =>
			servedToAll(course) &&
			greyedOut(course.items[0]) &&
			!guestsToCount.value.every((guest) => changeOf(state.value, guest, course.course_name, course.items[0].item)?.to),
	),
)
const allSelected = computed(
	() => !!menu.value && isComplete(state.value, menu.value) && !soldOutForEveryone.value,
)
const guestIsMissing = (guest) => missing.value.some((entry) => entry.guest === guest)
const total = computed(() => (menu.value ? totalOf(menu.value, state.value) : 0))
//// Neoffice — what the dishes the guests take cost more than the menu, and the sum said as it is made (gastro menus, layer 3, 13.12.2026)
const supplements = computed(() =>
	menu.value ? Math.round((total.value - Number(menu.value.price || 0) * state.value.guests) * 100) / 100 : 0,
)
const totalLine = computed(() => {
	if (!menu.value) return ""
	const base = state.value.guests > 1 ? `${state.value.guests} × ${shownPrice(menu.value.price)}` : shownPrice(menu.value.price)
	const more = supplements.value > 0 ? ` + ${shownPrice(supplements.value)}` : ""
	return `${base}${more} = ${shownPrice(total.value)}`
})
// A menu asked for a fewest number of guests: said when fewer take it, never a reason to refuse
const fewGuests = computed(() => (menu.value ? fewGuestsFor(menu.value, state.value.guests) : null))

// A dish with no portion left asks how many more the kitchen can make; any other is taken or put back
function touchDish(course, item) {
	if (greyedOut(item)) return emit("add-portions", item)
	pick(course, item)
}

function pick(course, item) {
	if (!menu.value || greyedOut(item)) return
	// A dish that was changed comes back when it is touched again
	if (isPicked(course, item) && changeOfViewed(course, item)?.to) return undoChange(course, item)
	togglePick(state.value, menu.value, viewed.value, course.course_name, item.item)
}

//// Neoffice — ▼▼▼ another dish, or another amount, for the guest on view (layer 3b, 14.12.2026)
// The step open over the menu: { course, candidates, current, priceOnly }; null shows the menu
const change = ref(null)
const canChange = computed(
	() => !!menu.value && changesDishes(menu.value) && props.cardDishes.length > 0
)
const changeOfViewed = (course, item) =>
	changeOf(state.value, viewed.value, course.course_name, item.item)
const isShownTaken = (course, item) => isPicked(course, item) && !changeOfViewed(course, item)?.to
// A dish served to everyone cannot be touched, unless another one was had instead: touching it takes the change back (tester, 14.12.2026)
const fixedDish = (course, item) => servedToAll(course) && !changeOfViewed(course, item)?.to
const tileSupplement = (course, item) =>
	isShownTaken(course, item)
		? supplementFor(state.value, viewed.value, course, item)
		: chargedSupplement(course, item)
const takenDishes = (course) => course.items.filter((item) => isPicked(course, item))
const replacements = (course) =>
	takenDishes(course)
		.map((dish) => ({ dish, change: changeOfViewed(course, dish) }))
		.filter((entry) => entry.change?.to)
// The dishes of the guest whose amount is, or was, above the menu, and those he changed
const priced = (course) =>
	takenDishes(course)
		.map((dish) => ({
			dish,
			change: changeOfViewed(course, dish),
			listed: chargedSupplement(course, dish),
			amount: supplementFor(state.value, viewed.value, course, dish),
		}))
		.filter((entry) => entry.change || entry.listed > 0)
const whose = computed(() => {
	if (!state.value.same) return __("Guest {0}", [viewed.value + 1])
	return state.value.guests > 1 ? __("For all {0} guests", [state.value.guests]) : ""
})
const greyedOutCode = (code) => greyedOut({ item: code })

// « Change the dish » of a course starts from the dishes the guest takes in it
function openChange(course) {
	change.value = { course, candidates: takenDishes(course), current: null, priceOnly: false }
}
// The amount of one dish: of the menu, or of the dish had instead (then its note too)
function openPrice(course, dish) {
	const current = changeOfViewed(course, dish)
	change.value = { course, candidates: [dish], current, priceOnly: !current?.to }
}
function applyChange(code, value) {
	setChange(state.value, viewed.value, change.value.course.course_name, code, value)
	change.value = null
}
function undoChange(course, dish) {
	setChange(state.value, viewed.value, course.course_name, dish.item, null)
}
//// Neoffice — ▲▲▲

function changeGuests(step) {
	setGuests(state.value, menu.value, state.value.guests + step)
	if (current.value >= state.value.guests) current.value = state.value.guests - 1
}

function onSame(same) {
	setSame(state.value, menu.value, same)
	if (same) current.value = 0
}

function shownPrice(amount) {
	if (props.formatPrice) return props.formatPrice(amount)
	return formatCurrencyUtil(amount, DEFAULT_CURRENCY)
}

function open(menuData) {
	menu.value = menuData
	// A menu of the card starts with the guests of the table; a menu of the day with one, as it always did
	state.value = startCompose(menuData, menuData?.is_card_menu ? props.covers || 1 : 1)
	current.value = 0
	change.value = null
	menuPortion.value = null
	show.value = true
	loadMenuPortions()
}

// Each guest's lines share a group: the note shows them as one line. It is unique on the order (the time it is made, and the guest)
function makeGroup(guest) {
	const stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
	return `${menu.value.name || menu.value.menu_name}:${stamp}:${guest}`
}

async function confirmMenu() {
	//// Neoffice — a second click while the window closes added the menus twice (tester, 14.12.2026): the window answers once
	if (!show.value || !allSelected.value || !menu.value || !canTake.value) return
	//// Neoffice — a menu with a number is counted again just before it is taken: the number may have changed since the window opened
	if (menuPortion.value !== null) {
		await loadMenuPortions()
		if (!show.value || !canTake.value) return
	}
	show.value = false
	emit("menu-confirmed", linesOf(menu.value, state.value, makeGroup))
}

defineExpose({ open })
</script>
