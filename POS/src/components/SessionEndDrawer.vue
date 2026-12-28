<!--
  //// Neoffice — added file (no upstream equivalent). The page the till and the pads stay on once their session is closed (validated on 28.12.2026, proposal A): who closed it and when,
  //// its figures, its Z as many times as it takes, then the choice: sign out, or open a session. Nothing opens by itself. A pad closed from the main till says it the same way, with the
  //// cash its person hands in when they hold no float. State: composables/useSessionEnd.js.
-->
<template>
	<NeoDrawer
		:model-value="shown"
		:title="title"
		:eyebrow="eyebrow"
		:card-stays="wide"
		quiet-focus
		@update:model-value="(open) => (shown = open)"
	>
		<div class="flex flex-col gap-4 pt-1" data-test="session-end">
			<p class="flex items-center gap-3 text-base text-gray-900" role="status">
				<span class="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-green-100 text-green-800">
					<LucideCheck class="h-6 w-6" stroke-width="3" aria-hidden="true" />
				</span>
				<span data-test="session-end-when">{{ when }}</span>
			</p>

			<div v-if="end" class="session-tiles" data-test="session-end-figures">
				<div
					v-for="tile in tiles"
					:key="tile.label"
					class="rounded-2xl border px-4 py-3"
					:class="tile.negative ? 'border-red-300 bg-red-50' : tile.strong ? 'border-gray-900 bg-white' : 'border-gray-200 bg-white'"
				>
					<p class="text-sm text-gray-600">{{ tile.label }}</p>
					<p v-for="(amount, at) in amountsOf(tile.value)" :key="at" class="mt-0.5 flex flex-wrap items-baseline gap-x-1 text-[1.375rem] font-bold sm:text-[1.625rem] leading-tight tracking-tight tabular-nums text-gray-900">
						<span class="whitespace-nowrap">{{ amount.figure }}</span><span v-if="amount.unit" class="text-sm font-semibold tracking-normal text-gray-600">{{ amount.unit }}</span>
					</p>
					<p v-if="tile.note" class="mt-0.5 whitespace-pre-line text-sm" :class="tile.negative ? 'text-red-800' : 'text-gray-600'">{{ tile.note }}</p>
				</div>
			</div>
			<div v-else-if="state === 'failed'" class="rounded-2xl border border-gray-200 p-4 text-base text-gray-800" role="alert">
				<p>{{ __("The session is closed. Its figures could not be read.") }}</p>
				<button type="button" class="mt-2 min-h-[2.75rem] rounded-lg border border-gray-300 bg-white px-4 text-sm font-semibold" @click="read">{{ __("Try again") }}</button>
			</div>
			<div v-else class="session-tiles" aria-hidden="true">
				<div v-for="tile in 3" :key="tile" class="h-28 animate-pulse rounded-2xl bg-gray-100"></div>
			</div>

			<div v-if="end?.people.length" class="rounded-2xl border border-gray-200 px-4 py-2" data-test="session-end-people">
				<div v-for="person in end.people" :key="person.name" class="flex flex-wrap items-baseline gap-x-4 border-t border-gray-100 py-2 text-sm text-gray-900 first:border-t-0">
					<span class="min-w-0 flex-1 basis-32 font-semibold">{{ person.name }}</span>
					<span class="text-gray-600">{{ person.tickets === 1 ? __("1 ticket") : __("{0} tickets", [person.tickets]) }}</span>
					<span class="w-24 text-end tabular-nums">{{ formatCurrency(person.sales) }}</span>
					<span class="min-w-[7rem] text-end tabular-nums" :class="gapsIn(person) ? 'font-semibold text-red-700' : 'text-green-800'">
						{{ gapsIn(person) ? __("gap {0}", [gapsIn(person)]) : __("Balanced") }}
					</span>
				</div>
			</div>

			<ClosingPaper v-if="end" :closing-shift="end.closing_shift" :pos-profile="end.pos_profile" />
		</div>

		<template v-if="wide" #card-head>
			<p class="pt-0.5 text-xs font-semibold uppercase tracking-wider text-gray-600">{{ __("And now?") }}</p>
		</template>
		<template #card>
			<div v-if="wide" class="flex flex-col gap-2.5">
				<button v-for="way in ways" :key="way.key" type="button" :data-test="`session-end-${way.key}`" :class="choice(way)" @click="$emit(way.key)">
					<component :is="way.icon" class="h-6 w-6 flex-none" aria-hidden="true" />
					<span><span class="block text-base font-semibold leading-tight">{{ way.label }}</span><span class="block text-sm" :class="way.main ? 'text-gray-300' : 'text-gray-600'">{{ way.said }}</span></span>
				</button>
			</div>
		</template>
		<template #foot>
			<div class="flex w-full flex-col gap-2">
				<template v-if="!wide">
					<button v-for="way in ways" :key="way.key" type="button" :data-test="`session-end-${way.key}`" :class="choice(way)" @click="$emit(way.key)">
						<component :is="way.icon" class="h-6 w-6 flex-none" aria-hidden="true" />
						<span><span class="block text-base font-semibold leading-tight">{{ way.label }}</span><span class="block text-sm" :class="way.main ? 'text-gray-300' : 'text-gray-600'">{{ way.said }}</span></span>
					</button>
				</template>
				<p v-if="end?.can_reopen" class="text-center text-sm text-gray-600 md:text-start">
					{{ __("Closed too early?") }}
					<button type="button" data-test="session-end-reopen" class="min-h-[2.75rem] font-semibold text-gray-900 underline underline-offset-2" @click="$emit('reopen')">{{ __("Reopen the day") }}</button>
				</p>
			</div>
		</template>
	</NeoDrawer>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import LucideCheck from "~icons/lucide/check";
import LucideLogOut from "~icons/lucide/log-out";
import LucideSun from "~icons/lucide/sun";
import ClosingPaper from "./ClosingPaper.vue";
import NeoDrawer from "./NeoDrawer.vue";
import { useFormatters } from "../composables/useFormatters";
import { useRoomForTheCard } from "../composables/useScreenWidth";
import { useSessionEnd } from "../composables/useSessionEnd";
import { sayGaps } from "@/utils/cashDrawers";
import { DEFAULT_LOCALE } from "@/utils/currency";

defineEmits(["sign-out", "open-session", "reopen"]);
const { end, shown, state, read } = useSessionEnd();
const { formatCurrency, formatTime } = useFormatters();
const wide = useRoomForTheCard();

// « 2026-12-28 22:41:07.123 » of the site, read as a time of this device
const closedAt = computed(() => {
	const at = new Date(String(end.value?.closed_on || "").replace(" ", "T").slice(0, 19));
	return Number.isNaN(at.getTime()) ? null : at;
});
const title = computed(() => (end.value?.without_float || end.value?.closed_by ? __("Your session is closed") : __("The till is closed")));
const eyebrow = computed(() => [__("Closing"), end.value?.pos_profile].filter(Boolean).join(" · "));
const when = computed(() => {
	if (!closedAt.value) return __("Closed");
	const day = closedAt.value.toLocaleDateString(DEFAULT_LOCALE, { weekday: "long", day: "numeric", month: "long" });
	const at = [day, formatTime(closedAt.value)];
	return end.value.closed_by ? __("Closed on {0} at {1} by {2}", [...at, end.value.closed_by]) : __("Closed on {0} at {1}", at);
});

// « 2'480.00 CHF »: the figure in large, its currency small beside it; a till with two drawers has a line for each
const amountsOf = (value) =>
	String(value)
		.split("\n")
		.map((line) => {
			const [, figure, unit = ""] = /^(.*?)(?:\s+([^\d\s]+))?$/.exec(line.trim()) || [];
			return { figure: figure || line, unit };
		});

// What is missing or too much, in each money by itself: « -5.00 € », « +1.00 · -5.00 € »
const gapsIn = (person) => sayGaps(person.differences.map(({ amount, symbol }) => ({ difference: amount, symbol })), formatCurrency);

// A person without a float hands the cash in: what left the drawer and what stays in it is the main till's to say. The order of the tiles is the Z's (open_shifts.py)
const tiles = computed(() => {
	if (!end.value) return [];
	if (!end.value.without_float) return end.value.tiles;
	const home = amountsOf(end.value.tiles[0]?.value || "")[0].unit;
	return [
		{ label: __("Cash to hand in"), value: end.value.in_hand.map(({ symbol, amount }) => `${formatCurrency(amount)} ${symbol || home}`).join("\n"), note: __("to the main till"), strong: true },
		...end.value.tiles.slice(0, 3),
	];
});

// In the evening one signs out; a page still there the next day is where the till opens from
const LONG_AFTER = 5 * 60 * 60 * 1000;
const now = ref(Date.now());
const tick = () => (now.value = Date.now());
let clock = null;
onMounted(() => {
	clock = setInterval(tick, 5 * 60 * 1000);
	document.addEventListener("visibilitychange", tick);
});
onUnmounted(() => {
	clearInterval(clock);
	document.removeEventListener("visibilitychange", tick);
});
watch(shown, tick);
const ways = computed(() => {
	const nextDay = Boolean(closedAt.value) && now.value - closedAt.value.getTime() > LONG_AFTER;
	const signOut = { key: "sign-out", label: __("Sign out now"), said: __("the day is over"), icon: LucideLogOut };
	const open = {
		key: "open-session",
		label: __("Open a session"),
		said: end.value?.without_float ? __("nothing to count: one tap") : __("another service begins"),
		icon: LucideSun,
	};
	const [main, other] = nextDay ? [open, signOut] : [signOut, open];
	return [{ ...main, main: true }, other];
});
const choice = (way) => [
	"flex min-h-[4.25rem] w-full items-center gap-3 rounded-xl border-2 px-4 text-start focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 focus-visible:ring-offset-2",
	way.main ? "border-gray-900 bg-gray-900 text-white hover:bg-gray-800" : "border-gray-300 bg-white text-gray-900 hover:border-gray-500",
];
</script>

<style scoped>
.session-tiles {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(10.5rem, 1fr));
	gap: 0.75rem;
}
</style>
