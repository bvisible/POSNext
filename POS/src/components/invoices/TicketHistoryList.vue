<!--
  //// Neoffice — added file (no upstream equivalent). The till's tickets, a row each (28.12.2026): when, which one, what is on it, how it was paid, how much. The dishes that were
  //// searched for come first, with what was typed marked in them. The next page comes by itself when the end of the list is in sight; the list stays where it is meanwhile.
-->
<template>
	<div ref="root" class="ticket-list flex min-w-0 flex-col pt-1" :class="beside ? 'is-beside' : ''" @keydown="walk">
		<div v-if="state === 'failed' && !tickets.length" class="flex flex-col items-center gap-3 py-12 text-center" role="alert">
			<p class="text-base text-gray-700">
				{{ offline ? __("No connection: the tickets are read on the server.") : __("The tickets could not be read.") }}
			</p>
			<button type="button" class="min-h-[2.75rem] rounded-lg border border-gray-300 bg-white px-4 text-sm font-semibold text-gray-900" @click="model.read()">
				{{ __("Try again") }}
			</button>
		</div>
		<div v-else-if="state === 'reading' && !tickets.length" class="flex flex-col" aria-hidden="true">
			<div v-for="row in 6" :key="row" class="flex h-[4.5rem] items-center gap-4 border-t border-gray-100 px-3">
				<span class="h-4 w-16 animate-pulse rounded bg-gray-200"></span>
				<span class="h-4 w-28 animate-pulse rounded bg-gray-200"></span>
				<span class="h-4 flex-1 animate-pulse rounded bg-gray-100"></span>
				<span class="h-4 w-16 animate-pulse rounded bg-gray-200"></span>
			</div>
		</div>
		<p v-else-if="!tickets.length" class="py-12 text-center text-base text-gray-600" data-test="history-empty">
			{{ narrowed ? __("No ticket matches this search.") : empty }}
		</p>
		<ul v-else :class="state === 'reading' ? 'opacity-50' : ''" class="transition-opacity">
			<li v-for="{ ticket, dishes, room, ways } in rows" :key="ticket.name" class="border-t border-gray-100 first:border-t-0">
				<button
					type="button"
					:data-test="`ticket-${ticket.name}`"
					:aria-current="ticket.name === picked ? 'true' : undefined"
					class="ticket-row w-full rounded-lg px-3 py-2.5 text-start text-sm leading-snug text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900"
					:class="ticket.name === picked ? 'is-picked' : 'hover:bg-gray-50'"
					@click="$emit('pick', ticket.name)"
				>
					<span class="ticket-when">
						<span class="block font-semibold">{{ shortDay(ticket.posting_date) }}</span>
						<span class="block text-gray-600">{{ formatTime(ticket.posting_time) }}</span>
					</span>
					<span class="ticket-name min-w-0">
						<span class="block truncate font-semibold">
							<template v-for="(part, at) in partsOf(ticket.name, foundBy)" :key="at"><mark v-if="part.hit">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template>
						</span>
						<span
							v-if="room"
							:data-test="`room-chip-${ticket.name}`"
							class="mt-0.5 inline-block rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-800"
							>{{ room }}</span
						>
						<TicketStatus v-if="!onRoom(ticket)" :ticket="ticket" class="mt-0.5" />
					</span>
					<span class="ticket-dishes min-w-0" data-testid="invoice-preview" :title="dishes.lines.map((line) => line.title).join(' · ') || undefined">
						<span v-if="dishes.lines.length" class="flex min-w-0 gap-2">
							<span class="min-w-0 truncate">
								<template v-for="(line, index) in dishes.lines" :key="index"
									><template v-if="index">, </template
									><template v-for="(part, at) in line.parts" :key="at"><mark v-if="part.hit">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template></template
								>
							</span>
							<span v-if="dishes.hidden" data-testid="invoice-preview-more" class="flex-none font-medium text-gray-600">+{{ dishes.hidden }}</span>
						</span>
						<span class="block truncate text-gray-600">
							<template v-for="(part, at) in partsOf(ticket.customer_name, foundBy)" :key="at"><mark v-if="part.hit">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template>
							<template v-if="posProfile && ticket.pos_profile && ticket.pos_profile !== posProfile"> · {{ ticket.pos_profile }}</template>
						</span>
					</span>
					<!-- Paid several ways: a line for each, with its amount -->
					<span v-if="ways.length > 1" class="ticket-paid flex min-w-0 flex-col text-gray-700" :data-test="`paid-${ticket.name}`">
						<span v-for="way in ways" :key="way.name" class="flex justify-between gap-2">
							<span class="min-w-0 truncate" :title="way.name">{{ way.name }}</span>
							<span class="flex-none tabular-nums">{{ formatCurrency(way.amount) }}</span>
						</span>
					</span>
					<span v-else class="ticket-paid min-w-0 truncate text-gray-700">{{ ways[0]?.name || notPaid(ticket) }}</span>
					<span class="ticket-total text-end font-semibold tabular-nums">
						{{ formatCurrency(ticketTotal(ticket)) }}
						<TotalInCurrency :sale="ticket" />
					</span>
				</button>
			</li>
		</ul>
		<div v-if="tickets.length && hasMore" ref="end" class="flex justify-center py-3">
			<button
				type="button"
				data-test="history-more"
				:disabled="state === 'more'"
				class="min-h-[2.75rem] rounded-lg px-4 text-sm font-medium text-gray-700 hover:bg-gray-50"
				@click="model.more()"
			>
				{{ state === "more" ? __("Loading…") : __("Show the following tickets") }}
			</button>
		</div>
	</div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, toRefs, watch } from "vue";
import TicketStatus from "./TicketStatus.vue";
import TotalInCurrency from "./TotalInCurrency.vue";
import { useFormatters } from "@/composables/useFormatters";
import { DEFAULT_LOCALE } from "@/utils/currency";
import { dishesOf, partsOf, ticketTotal, waysPaid } from "@/utils/ticketRow";

const props = defineProps({
	model: { type: Object, required: true },
	// The number of the ticket in hand
	picked: { type: String, default: "" },
	// The ticket in hand is in the card beside the list: a computer, or a tablet lying down
	beside: { type: Boolean, default: false },
	// The till at which one reads: a ticket of another one says which
	posProfile: { type: String, default: "" },
	// What a list with no ticket says when nothing narrows it
	empty: { type: String, default: "" },
	offline: { type: Boolean, default: false },
	// A meal put on a hotel room: what its chip says, "" for the others, and whether it is still there
	roomSaid: { type: Function, default: () => "" },
	onRoom: { type: Function, default: () => false },
});
const emit = defineEmits(["pick"]);
const { tickets, state, foundBy, hasMore, mode, period } = toRefs(props.model);
const { formatTime, formatCurrency } = useFormatters();

const narrowed = computed(() => Boolean(foundBy.value || mode.value || period.value));
const rows = computed(() =>
	tickets.value.map((ticket) => ({ ticket, dishes: dishesOf(ticket, foundBy.value), room: props.roomSaid(ticket), ways: waysPaid(ticket) }))
);

// « 22 déc. », with its year when it is another one
function shortDay(iso) {
	const [year, month, day] = String(iso || "").slice(0, 10).split("-").map(Number);
	if (!day) return "";
	const date = new Date(year, month - 1, day);
	const said = { day: "numeric", month: "short" };
	if (year !== new Date().getFullYear()) said.year = "2-digit";
	return date.toLocaleDateString(DEFAULT_LOCALE, said);
}
const notPaid = (ticket) => (ticket.docstatus === 1 && !ticket.is_return ? __("Not paid") : "");

// The arrows go from ticket to ticket, the card beside follows
const root = ref(null);
async function walk(event) {
	const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
	if (!step || !tickets.value.length) return;
	event.preventDefault();
	const at = tickets.value.findIndex((ticket) => ticket.name === props.picked);
	const next = tickets.value[Math.min(tickets.value.length - 1, Math.max(0, at + step))];
	emit("pick", next.name);
	await nextTick();
	const row = root.value?.querySelector('[aria-current="true"]');
	row?.focus?.();
	row?.scrollIntoView?.({ block: "nearest" });
}

// The end of the list in sight asks for the next page; the button is there for a browser that does not say so
const end = ref(null);
let watcher = null;
onMounted(() => {
	if (typeof IntersectionObserver === "undefined") return;
	watcher = new IntersectionObserver((seen) => seen.some((one) => one.isIntersecting) && props.model.more(), { rootMargin: "200px" });
	if (end.value) watcher.observe(end.value);
});
// Watched again after each page: an end that is still in sight says nothing new to the browser
watch([end, () => tickets.value.length], () => {
	watcher?.disconnect();
	if (end.value) watcher?.observe(end.value);
}, { flush: "post" });
onBeforeUnmount(() => watcher?.disconnect());
</script>

<style scoped>
.ticket-list {
	container-type: inline-size;
}
.ticket-row {
	display: grid;
	/* the second column holds « Partiellement remboursé » whole */
	grid-template-columns: 4.5rem 10rem minmax(0, 1fr) minmax(0, 11.5rem) 5.5rem;
	column-gap: 0.75rem;
	align-items: center;
	min-height: 4.25rem;
}
.is-picked {
	background: var(--signal-50, #ffeae2);
	box-shadow: inset 4px 0 0 var(--signal-400, #f55d1a);
}
mark {
	background: #ffe08a;
	color: inherit;
	border-radius: 3px;
	padding: 0 1px;
}
/* A narrow list (a phone, or a tablet held upright beside the card): the number and the total on the first line, the dishes on the second, the day and the way it was paid on the
   third. It measures its own room, not the window's: the card takes a part of it. */
@container (max-width: 760px) {
	.ticket-row {
		grid-template-columns: minmax(0, 1fr) auto;
		row-gap: 0.25rem;
	}
	.ticket-name {
		grid-area: 1 / 1;
	}
	.ticket-total {
		grid-area: 1 / 2;
	}
	.ticket-dishes {
		grid-area: 2 / 1 / 3 / 3;
	}
	.ticket-when {
		grid-area: 3 / 1;
		display: flex;
		gap: 0.375rem;
	}
	.ticket-paid {
		grid-area: 3 / 2;
		text-align: end;
	}
}
/* A computer of 1 280 to 1 440 px, the ticket beside: the row stays one, a little tighter. On three lines the list showed six tickets where it showed nine (28.12.2026). */
@container (min-width: 640px) and (max-width: 760px) {
	.is-beside .ticket-row {
		grid-template-columns: 4rem 7.75rem minmax(0, 1fr) minmax(0, 8.75rem) 4.25rem;
		column-gap: 0.625rem;
		row-gap: 0;
	}
	.is-beside .ticket-row > * {
		grid-area: auto;
	}
	.is-beside .ticket-when {
		display: block;
	}
	.is-beside .ticket-paid {
		text-align: start;
	}
	.is-beside .ticket-name :deep(.rounded-full) {
		white-space: normal;
	}
}
</style>
