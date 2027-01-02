<template>
	<!-- //// Neoffice — added file (no upstream equivalent). « Open a tablet or a phone »: one window, one choice, one QR code (board of 28.12.2026). It takes the place of two windows, « Open a tablet » -->
	<!-- //// (NeoResto lot 1, task 16) and « Open the till on a device », and adds the waiters. A screen: the tablet opens it with an account of its own. A waiter: his phone or his tablet signs him in as -->
	<!-- //// himself. The till: its address, for whoever signs in with a password. Under it, the devices that are open, each with « Disconnect »: a lost phone is signed out from here. -->
	<!-- //// The list of the tablets is read again every few seconds while the window is open, the waiters' while one of them is waited for: nothing tells the till that a device opened. Closing it -->
	<!-- //// retires the codes it made that nobody used. The site decides who may do any of it, and for whom (pos_next.api.restaurant_devices). -->
	<Dialog v-model="show" :options="{ title: __('Open a tablet or a phone'), size: 'xl' }">
		<template #body-content>
			<div class="space-y-5 text-[#141414]" data-test="open-device">
				<section>
					<h4 :class="HEAD">{{ __("Screen") }}</h4>
					<div class="flex flex-wrap gap-2" data-test="screen-choices">
						<button v-for="choice in screens" :key="choice.key" type="button" :class="[CHIP, isChosen(choice) ? CHOSEN : OFF]" :aria-pressed="String(isChosen(choice))" :data-test="`screen-${choice.key}`" @click="choose(choice)">
							<span class="truncate">{{ choice.label }}</span>
						</button>
					</div>
				</section>

				<section v-if="staffKnown">
					<h4 :class="HEAD">{{ __("Waiter") }}</h4>
					<div v-if="waiters.length" class="flex flex-wrap gap-2" data-test="staff-choices">
						<button v-for="choice in waiters" :key="choice.key" type="button" :class="[CHIP, isChosen(choice) ? CHOSEN : OFF]" :aria-pressed="String(isChosen(choice))" :data-test="`staff-${choice.user}`" @click="choose(choice)">
							<span class="truncate">{{ choice.label }}</span>
						</button>
					</div>
					<p v-else class="m-0 text-[14px]" :class="MUTED" data-test="staff-none">{{ __("No waiter yet: add them to the till in the office, « Till settings ».") }}</p>
					<p v-if="byPassword" class="m-0 mt-2 text-[14px]" :class="MUTED" data-test="staff-by-password">{{ __("With their password: {0}.", [byPassword]) }}</p>
					<p v-if="withoutAccess" class="m-0 mt-1 text-[14px]" :class="MUTED" data-test="staff-no-access">{{ __("Without access to the till: {0}.", [withoutAccess]) }}</p>
				</section>

				<!-- The code of the one chosen -->
				<section ref="card" class="flex min-h-[228px] items-center justify-center gap-5 rounded-[14px] border bg-[#FAF6EE] p-4 max-sm:flex-col dark:bg-[rgba(255,251,245,0.04)]" :class="LINE" data-test="pairing">
					<p v-if="!chosen" class="m-0 text-center text-[15px]" :class="MUTED">{{ __("Choose a screen or a waiter: the code to scan shows here.") }}</p>
					<div v-else-if="opened" class="text-center" data-test="pairing-done">
						<span class="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-[#E9F7EE] text-[#11663A]" aria-hidden="true">
							<svg class="h-6 w-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5" /></svg>
						</span>
						<p class="m-0 text-[17px] font-bold">{{ chosen.user ? __("{0} can start.", [chosen.label]) : __("The tablet is open.") }}</p>
					</div>
					<template v-else-if="code">
						<!-- White in the dark theme too, which paints over `bg-white`: a camera finds a code by the white around it -->
						<div class="h-[196px] w-[196px] shrink-0 rounded-[10px] bg-[#FFFFFF] p-2 [&>svg]:h-full [&>svg]:w-full" :class="{ 'opacity-20': expired }" data-test="pairing-qr" v-html="code.svg"></div>
						<div class="min-w-0 flex-1 max-sm:w-full">
							<p class="m-0 text-[16px] leading-snug">{{ whatToDo }}</p>
							<div v-if="chosen.link" class="mt-3 flex items-center gap-2">
								<input type="text" readonly :value="chosen.link" :aria-label="__('Or send this link')" data-test="till-link" class="min-w-0 flex-1" :class="FIELD" @focus="$event.target.select()" />
								<button type="button" data-test="till-link-copy" class="shrink-0" :class="QUIET" @click="copy">{{ copied ? __("Link copied") : __("Copy the link") }}</button>
							</div>
							<template v-else-if="expired">
								<p class="m-0 mt-3 text-[16px] font-bold text-red-600 dark:text-ds-danger" data-test="pairing-expired">{{ __("This code has expired.") }}</p>
								<button type="button" class="mt-3" :class="INK" data-test="pairing-new-code" @click="choose(chosen)">{{ __("New code") }}</button>
							</template>
							<template v-else>
								<p class="m-0 mt-1.5 text-[14px]" :class="MUTED">{{ __("With its camera, or with « Scan the code » in the installed till.") }}</p>
								<p class="m-0 mt-3 text-[16px] font-bold tabular-nums text-[#AA3700] dark:text-[#FF8D64]" data-test="pairing-time-left">{{ timeLeft }}</p>
							</template>
						</div>
					</template>
					<p v-else class="m-0 text-center text-[15px]" :class="MUTED">…</p>
				</section>

				<!-- What is open -->
				<section>
					<h4 :class="HEAD">{{ __("Open devices") }}</h4>
					<p v-if="!devices.length" class="m-0 text-[14px]" :class="MUTED" data-test="devices-none">{{ __("No tablet nor phone yet.") }}</p>
					<ul v-else class="m-0 list-none p-0" data-test="devices">
						<li v-for="device in devices" :key="device.key" class="border-t py-2.5 first:border-t-0 first:pt-0" :class="LINE" :data-test="`${device.user ? 'person' : 'tablet'}-${device.key}`">
							<div class="flex items-center justify-between gap-3">
								<div class="min-w-0">
									<p class="m-0 truncate text-[15px] font-bold">{{ device.label }}</p>
									<p class="m-0 text-[13px]" :class="MUTED">
										<span v-if="!device.disconnected" :data-test="`open-on-${device.key}`">{{ device.openOn }}</span>
										<span v-for="detail in device.details" :key="detail"> · {{ detail }}</span>
									</p>
								</div>
								<span v-if="device.disconnected" class="shrink-0 rounded-full bg-black/5 px-2.5 py-1 text-[13px] font-medium dark:bg-white/10" :class="MUTED">
									<!-- A tablet that is disconnected (its own context: the bare word is the customer display's) -->
									{{ __("Disconnected", null, "Tablet") }}
								</span>
								<button v-else-if="confirming !== device.key" type="button" class="shrink-0" :class="QUIET" :data-test="`disconnect-${device.key}`" @click="confirming = device.key">{{ __("Disconnect") }}</button>
							</div>
							<div v-if="confirming === device.key" class="mt-2 flex flex-wrap items-center justify-end gap-2 rounded-[10px] border border-red-200 bg-red-50 p-3 dark:border-red-900 dark:bg-transparent" :data-test="`confirm-${device.key}`">
								<p class="m-0 min-w-[200px] flex-1 text-[14px] text-red-800 dark:text-ds-danger">{{ device.question }}</p>
								<button type="button" :class="QUIET" @click="confirming = null">{{ __("Cancel") }}</button>
								<button type="button" class="min-h-target rounded-[10px] bg-red-600 px-4 text-[15px] font-bold text-white hover:bg-red-700" :data-test="`disconnect-confirm-${device.key}`" @click="disconnect(device)">{{ __("Disconnect") }}</button>
							</div>
						</li>
					</ul>
				</section>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from "vue"
import { Dialog } from "frappe-ui"
import QRCode from "qrcode"
import { useToast } from "@/composables/useToast"
import { useRestaurantStore } from "@/stores/restaurant"
import { call } from "@/utils/apiWrapper"
import { formatDateTime, formatTime } from "@/utils/currency"
import { CHIP, FIELD, INK, LINE, MUTED, OFF, QUIET } from "@/utils/drawerLook"
import { stationUsesRunner } from "@/utils/kitchenRunner"
import { reasonOf } from "@/utils/noAnswer"
import { KITCHEN, PASS, RUNNER, screenName } from "@/utils/tabletScreens"

const API = "pos_next.api.restaurant_devices"
const REFRESH_EVERY = 3000
// The till's address: the one this page was opened at (the site's own, whatever its domain)
const TILL = `${window.location.origin}/pos`
const HEAD = `m-0 mb-2 text-[13px] font-bold uppercase leading-snug tracking-wide ${MUTED}`
const CHOSEN = "border-[#F55D1A] bg-[#FFEAE2] text-[#141414] dark:bg-[rgba(245,93,26,0.18)] dark:text-ds-paper"

const props = defineProps({
	modelValue: { type: Boolean, default: false },
	// The restaurant of the till (none: the site takes the till's own)
	restaurant: { type: String, default: undefined },
	// //// Neoffice — the screen to open at once, { screen, station }: asked from a station's window (21.12.2026)
	start: { type: Object, default: undefined },
})
const emit = defineEmits(["update:modelValue"])
const show = computed({
	get: () => props.modelValue,
	set: (value) => emit("update:modelValue", value),
})

const { showError } = useToast()
const restaurantStore = useRestaurantStore()
const stations = ref([])
const tablets = ref([])
const staff = ref([])
const staffKnown = ref(false)
const chosen = shallowRef(null)
// The code on screen: { svg, until }; the till's address has no end
const code = shallowRef(null)
const now = ref(Date.now())
const opened = ref(false)
const confirming = ref(null)
const copied = ref(false)
const card = ref(null)
let countdown = null
let refresher = null
// The lists asked for and not answered yet: the next look waits for them
let looking = false
// The one whose code is asked for and not answered yet
let making = null
// The codes this window made since it opened, by the name the site gives each: retired when it closes
let made = []
// When the one waited for had last opened as his code was made, in the site's words: the lists here may be from before that
let before = null

const ofTheRestaurant = () => (props.restaurant ? { restaurant: props.restaurant } : {})
const sameScreen = (tablet, choice) => tablet.screen === choice.screen && (tablet.station || null) === choice.station
const isChosen = (choice) => chosen.value?.key === choice.key

const aScreen = (screen, station) => ({
	key: [screen.toLowerCase(), station?.name].filter(Boolean).join("-"),
	screen,
	station: station?.name || null,
	label: screenName({ screen, ...station }),
})
/** What a tablet may open here: the kitchen, each station that is not on paper, each pass under its own name, the runner's (of one place only where several have one), and the till. */
const screens = computed(() => {
	const passes = stations.value.filter((station) => station.station_type === PASS)
	const cooks = stations.value.filter((station) => station.station_type !== PASS)
	const carried = cooks.filter(stationUsesRunner)
	const offered = [undefined, ...cooks.filter((station) => !Number(station.paper_only))].map((station) => aScreen(KITCHEN, station))
	if (restaurantStore.runnerEnabled) offered.push(...[...passes, undefined, ...(carried.length > 1 ? carried : [])].map((station) => aScreen(RUNNER, station)))
	// Asked for from a station's window (`start`)
	if (chosen.value?.screen && !offered.some(isChosen)) offered.push(chosen.value)
	return [...offered, { key: "till", label: __("Till"), link: TILL }]
})

const waiters = computed(() => staff.value.filter((person) => person.code).map((person) => ({ key: `staff-${person.user}`, user: person.user, label: person.full_name })))
const namesOf = (reasons) => staff.value.filter((person) => reasons.includes(person.why)).map((person) => person.full_name).join(", ")
const byPassword = computed(() => namesOf(["manager", "second_code", "more_rights"]))
const withoutAccess = computed(() => namesOf(["no_role", "disabled"]))

const secondsLeft = computed(() => Math.max(0, Math.ceil(((code.value?.until || 0) - now.value) / 1000)))
const expired = computed(() => Boolean(code.value?.until) && secondsLeft.value === 0)
const timeLeft = computed(() => {
	const seconds = secondsLeft.value
	return seconds < 60 ? __("{0} s left", [seconds]) : __("{0} min {1} left", [Math.floor(seconds / 60), String(seconds % 60).padStart(2, "0")])
})
const whatToDo = computed(() => {
	if (chosen.value.user) return __("{0} scans this code with a phone or a tablet.", [chosen.value.label])
	if (chosen.value.link) return __("The device scans this code, or opens this link: the till opens. The person then signs in with their password.")
	return __("The tablet scans this code: its screen opens, with no password.")
})

/** Today's visits by their time, older ones by their date and time. */
function lastSeen(value) {
	if (!value) return __("Not seen yet")
	const seen = new Date(String(value).replace(" ", "T"))
	return __("Last seen: {0}", [seen.toDateString() === new Date().toDateString() ? formatTime(value) : formatDateTime(value)])
}

/** A row is a screen, or a person: on how many devices it is open are the sessions of its account. */
function openOn(sessions) {
	const count = Number(sessions) || 0
	if (count === 0) return __("Open on no device")
	return count === 1 ? __("Open on 1 device") : __("Open on {0} devices", [count])
}

const devices = computed(() => [
	...tablets.value.map((tablet) => ({
		key: tablet.name,
		isThe: (choice) => sameScreen(tablet, choice),
		label: screenName(tablet),
		disconnected: tablet.disconnected,
		openOn: openOn(tablet.sessions),
		details: [lastSeen(tablet.last_seen), tablet.paired_by_name && __("Paired by {0}", [tablet.paired_by_name])].filter(Boolean),
		question: __("Disconnect this tablet? It must scan a new code to open again."),
	})),
	...staff.value.filter((person) => person.sessions).map((person) => ({
		key: person.user,
		user: person.user,
		isThe: (choice) => choice.user === person.user,
		label: person.full_name,
		openOn: openOn(person.sessions),
		details: [lastSeen(person.last_seen)],
		question: __("Sign {0} out everywhere, computers included? A new code, or the password, opens the till again.", [person.full_name]),
	})),
])

function stopCountdown() {
	clearInterval(countdown)
	countdown = null
}

function stopRefreshing() {
	clearInterval(refresher)
	refresher = null
}

async function loadTablets() {
	try {
		tablets.value = (await call(`${API}.get_devices`, ofTheRestaurant())) || []
	} catch (error) {
		console.error("Failed to load the tablets:", error)
		showError(__("Could not load the tablets."))
	}
}

async function loadStaff() {
	try {
		staff.value = (await call(`${API}.get_staff`, ofTheRestaurant())) || []
		staffKnown.value = true
	} catch (error) {
		console.error("Failed to load the waiters:", error)
	}
}

async function loadStations() {
	try {
		stations.value = (await call("pos_next.api.restaurant.get_preparation_stations", ofTheRestaurant())) || []
	} catch (error) {
		console.error("Failed to load the stations:", error)
	}
}

/** What the lists say of a choice's last opening: it changes when the code on the screen is used, and by nothing else. */
function lastOpening(choice) {
	if (choice.user) return staff.value.find((person) => person.user === choice.user)?.code_used_at || null
	const tablet = tablets.value.find((one) => sameScreen(one, choice))
	return tablet && !tablet.disconnected ? tablet.paired_at : null
}

const draw = (address) => QRCode.toString(address, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#141414", light: "#FFFFFF" } })

/** The code of the one chosen: a new one each time, but for the till's address, which is no secret. */
async function choose(choice) {
	// Pressed twice: his code is on its way, and a second one would put it out
	if (making === choice.key) return
	making = choice.key
	stopCountdown()
	chosen.value = choice
	nextTick(() => card.value?.scrollIntoView?.({ block: "nearest" }))
	code.value = null
	opened.value = copied.value = false
	try {
		let fresh = { url: choice.link }
		if (!choice.link) {
			fresh = choice.user
				? await call(`${API}.create_staff_code`, { user: choice.user, ...ofTheRestaurant() })
				: await call(`${API}.create_pairing_code`, { screen: choice.screen, station: choice.station, ...ofTheRestaurant() })
			made.push(fresh.code)
			if (!show.value) retireTheCodes()
		}
		const svg = await draw(fresh.url)
		// Another one was chosen meanwhile, or the window was closed
		if (chosen.value !== choice) return
		before = fresh.last_opening || null
		now.value = Date.now()
		code.value = { svg, until: fresh.expires_in ? now.value + fresh.expires_in * 1000 : null }
		if (!code.value.until) return
		countdown = setInterval(() => {
			now.value = Date.now()
			if (expired.value) stopCountdown()
		}, 1000)
	} catch (error) {
		console.error("Failed to create a code:", error)
		if (chosen.value === choice) chosen.value = null
		// Why a person gets none is the site's to say
		showError((choice.user && reasonOf(error)) || __("Could not create a code."))
	} finally {
		if (making === choice.key) making = null
	}
}

async function copy() {
	try {
		await navigator.clipboard.writeText(TILL)
		copied.value = true
	} catch (error) {
		console.error("Failed to copy the link:", error)
		copied.value = false
		showError(__("Could not copy the link."))
	}
}

/** One look at the devices, then at whether the one waited for has opened. A look is not made on top of one still running. */
async function look({ everybody = false } = {}) {
	if (looking) return
	looking = true
	try {
		const waitedFor = chosen.value && code.value?.until ? chosen.value : null
		await Promise.all([loadTablets(), everybody || waitedFor?.user ? loadStaff() : null])
		if (!waitedFor || chosen.value !== waitedFor || !code.value) return
		const last = lastOpening(waitedFor)
		// The site writes its times so that they sort as they read: a list read before the code was made says an older one
		if (!last || (before && last <= before)) return
		stopCountdown()
		code.value = null
		opened.value = true
	} finally {
		looking = false
	}
}

function startRefreshing() {
	if (!refresher) refresher = setInterval(look, REFRESH_EVERY)
	return look({ everybody: true })
}

async function disconnect(device) {
	confirming.value = null
	try {
		if (device.user) await call(`${API}.disconnect_staff`, { user: device.user, ...ofTheRestaurant() })
		else await call(`${API}.disconnect_device`, { device: device.key })
		// The one that has just opened: « can start » is not true any more
		if (opened.value && device.isThe(chosen.value)) {
			chosen.value = null
			opened.value = false
		}
	} catch (error) {
		console.error("Failed to disconnect the device:", error)
		showError(__("Could not disconnect the device."))
	}
	await (device.user ? loadStaff() : loadTablets())
}

/**
 * The codes this window made and nobody used stop opening anything once it closes: a QR code photographed or left
 * on a screen must not open a device later. Its own only: another till may be signed in with the same account, and show one.
 */
function retireTheCodes() {
	stopCountdown()
	if (!made.length) return
	const codes = made
	made = []
	call(`${API}.retire_pairing_codes`, { codes, ...ofTheRestaurant() }).catch((error) => {
		console.error("Failed to retire the codes:", error)
	})
}

watch(show, (open) => {
	if (open) return startRefreshing()
	stopRefreshing()
	retireTheCodes()
	chosen.value = code.value = making = null
	opened.value = false
})

onMounted(async () => {
	await Promise.all([show.value && startRefreshing(), loadStations()])
	if (!props.start || !show.value) return
	const { screen, station } = props.start
	choose(aScreen(screen, stations.value.find((one) => one.name === station) || (station && { name: station, station_name: station })))
})
onUnmounted(() => {
	stopRefreshing()
	retireTheCodes()
})
</script>
