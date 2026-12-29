<!-- //// Neoffice — the window is the till's wide drawer (28.12.2026; upstream draws a centered pop-up with a list in it that scrolls in the window that scrolls). The list at the left, searched on the server
     over all the tickets; the ticket in hand at the right, in words, with what can be done with it. « Refund » goes on in the same drawer (ReturnInvoiceDialog.vue). It serves the « Return Invoice »
     entry of the till too (`purpose` « return »): the same list, held to the sales of which something can still be brought back. -->
<!-- //// Neoffice — `card-reads`: the ticket at the right is what one reads and acts on, it takes 40 % of the drawer (28.12.2026) -->
<template>
	<NeoDrawer
		card-reads
		v-model="drawerOpen"
		:title="onTheTicket ? picked.name : heading.title"
		:eyebrow="posProfile"
		:card-stays="wide"
		:can-go-back="onTheTicket"
		:back-label="__('Tickets')"
		:still="still"
		quiet-focus
		@back="reading = false"
	>
		<template #tools>
			<TicketHistoryTools v-if="!onTheTicket" :model="history" :tills="tills" :pos-profile="posProfile" @till="$emit('update:posProfile', $event)" />
			<!-- //// Neoffice — what a correction made from a ticket did, or why it is not corrected, and the closing's correction window (asked on 2026-12-27) -->
			<div class="mt-2.5 empty:hidden"><HistoryCorrection :model="corrections" /></div>
		</template>

		<!-- //// Neoffice — on a phone and on a tablet held upright the ticket takes the place of the list; elsewhere it is beside it, and the rows are held low (28.12.2026) -->
		<div v-show="!onTheTicket">
			<TicketHistoryList
				:beside="wide"
				:model="history"
				:picked="wide ? picked?.name : ''"
				:pos-profile="posProfile"
				:empty="heading.empty"
				:offline="isOffline"
				:room-said="roomSaid"
				:on-room="onRoom"
				@pick="pick"
			/>
		</div>
		<TicketHistoryCard v-if="onTheTicket" headed :ticket="picked" :currency="currency" :room="roomSaid(picked)" :on-room="onRoom(picked)" class="pt-2" />

		<template v-if="wide" #card-head>
			<p class="pt-0.5 text-xs font-semibold uppercase tracking-wider text-gray-600">{{ picked?.name || __("Ticket") }}</p>
		</template>
		<template #card>
			<TicketHistoryCard v-if="wide" headed :ticket="picked" :currency="currency" :room="roomSaid(picked)" :on-room="onRoom(picked)" />
		</template>

		<template #foot>
			<div class="flex w-full flex-col gap-2">
				<template v-if="wide ? picked : onTheTicket">
					<button
						v-if="canCreateReturn(picked)"
						type="button"
						data-test="history-refund"
						:disabled="!posOpeningShift || isOffline"
						class="flex min-h-[3.25rem] w-full items-center justify-center gap-2 rounded-xl bg-gray-900 px-4 text-base font-semibold text-white hover:bg-gray-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-gray-300 disabled:text-gray-600"
						@click="openReturnModal(picked)"
					>
						<LucideUndo2 class="h-5 w-5" aria-hidden="true" />
						<!-- //// Neoffice — a part of a ticket can be given back too, and the button says so (asked on 28.12.2026); a ticket of one thing has no part -->
						{{ isOneThing(picked) ? __("Refund this ticket") : __("Refund all or part") }}
					</button>
					<div class="flex flex-col gap-2 max-md:flex-row max-md:flex-wrap max-md:[&>*]:flex-[1_1_45%]">
						<button type="button" data-test="history-print" :class="quiet" @click="printInvoice(picked)">
							<LucidePrinter class="h-4 w-4" aria-hidden="true" />{{ __("Print") }}
						</button>
						<!-- //// Neoffice — how this ticket was paid, corrected from here (asked on 2026-12-27); a muted one says why when it is tapped -->
						<button
							v-if="purpose !== 'return' && corrections.ticketOf(picked)"
							type="button"
							:data-test="`correct-${picked.name}`"
							:aria-disabled="!corrections.ticketOf(picked).correctable"
							:title="corrections.ticketOf(picked).correctable ? undefined : corrections.ticketOf(picked).why_not"
							:class="[quiet, corrections.ticketOf(picked).correctable ? '' : 'opacity-60']"
							@click="corrections.correct(corrections.ticketOf(picked))"
						>
							<LucidePencil class="h-4 w-4" aria-hidden="true" />{{ __("Correct the payment") }}
						</button>
						<button type="button" data-test="history-view" :class="quiet" @click="viewInvoice(picked)">
							<LucideFileText class="h-4 w-4" aria-hidden="true" />{{ __("View Details") }}
						</button>
						<!-- //// Neoffice — correcting a meal put on the wrong room: another room, or off the room (the sale stays owed, to be paid at the till) -->
						<template v-if="canCorrectRoom(picked)">
							<button type="button" :data-test="`room-move-${picked.name}`" :class="quiet" @click="openRoomCorrection(picked, 'move')">{{ __("Change room") }}</button>
							<button type="button" :data-test="`room-release-${picked.name}`" :class="quiet" @click="openRoomCorrection(picked, 'release')">{{ __("Take off the room") }}</button>
						</template>
					</div>
				</template>
				<!-- //// Neoffice — on a phone the way out is at the foot, where the thumb is -->
				<button v-if="!wide && !onTheTicket" type="button" :class="quiet" @click="show = false">{{ __("Close") }}</button>
			</div>
		</template>
	<!-- //// Neoffice — end of the drawer that replaces upstream's pop-up -->
	</NeoDrawer>

	<!-- //// Neoffice — correcting a meal put on a hotel room, from the history (see canCorrectRoom below) -->
	<RoomChargeDialog
		v-model="roomCorrectionOpen"
		:mode="roomCorrection.mode"
		:invoice="roomCorrection.invoice"
		:pin-required="roomCorrection.pinRequired"
		@done="onRoomCorrected"
	/>

	<!-- //// Neoffice — the same drawer goes on: this one takes the place of the list, and « ← Tickets » gives it back (28.12.2026) -->
	<!-- Return Invoice Dialog -->
	<ReturnInvoiceDialog
		v-model="showReturnDialog"
		:pos-profile="posProfile"
		:pos-opening-shift="posOpeningShift"
		:currency="currency"
		:preselected-invoice="selectedInvoiceForReturn"
		@back="backToTheTickets"
		@leave="show = false"
		@return-created="handleReturnCreated"
	/>
</template>

<script setup>
import { useToast } from "@/composables/useToast";
//// Neoffice — not taken: upstream's « Create Only Sales Order » goes with its recomputed prices
import { DEFAULT_CURRENCY, formatCurrency as formatCurrencyUtil } from "@/utils/currency";
//// Neoffice — « On the room » (hotel restaurant): the same window puts a meal on a room, moves it, or takes it off.
import RoomChargeDialog from "./RoomChargeDialog.vue";
import { call } from "@/utils/apiWrapper";
import { computed, nextTick, reactive, ref, watch } from "vue";
import ReturnInvoiceDialog from "./ReturnInvoiceDialog.vue";
//// Neoffice — the drawer, its list and the ticket in hand (28.12.2026; added files)
import NeoDrawer from "@/components/NeoDrawer.vue";
import TicketHistoryCard from "@/components/invoices/TicketHistoryCard.vue";
import TicketHistoryList from "@/components/invoices/TicketHistoryList.vue";
import TicketHistoryTools from "@/components/invoices/TicketHistoryTools.vue";
import { useOfflineStatus } from "@/composables/useOfflineStatus";
import { useRoomForTheCard } from "@/composables/useScreenWidth";
import { useTicketHistory } from "@/composables/useTicketHistory";
import LucideFileText from "~icons/lucide/file-text";
import LucidePencil from "~icons/lucide/pencil";
import LucidePrinter from "~icons/lucide/printer";
import LucideUndo2 from "~icons/lucide/undo-2";
//// Neoffice — how a ticket was paid is corrected from the history too, not from the closing only (asked on 2026-12-27; added files)
import HistoryCorrection from "@/components/invoices/HistoryCorrection.vue";
import { useHistoryCorrections } from "@/composables/useHistoryCorrections";

//// Neoffice — said once a meal put on a room was moved or taken off
const { showSuccess } = useToast();
const { isOffline } = useOfflineStatus();
const wide = useRoomForTheCard(1024);

const props = defineProps({
	modelValue: Boolean,
	posProfile: String,
	posOpeningShift: String,
	currency: {
		type: String,
		default: DEFAULT_CURRENCY,
	},
	//// Neoffice — whether the till allows returns (POS Settings.allow_return, bvisible/neoffice-maintenance#3063, decision of 01.12.2026): the page hands it
	allowReturn: {
		type: Boolean,
		default: true,
	},
	//// Neoffice — the tills to choose from, in the back end of the till (POSManage.vue); the till itself reads its own history
	tills: { type: Array, default: () => [] },
	//// Neoffice — « return »: opened to refund, the list holds the sales a customer may bring back, those of the company's other tills with them (28.12.2026)
	purpose: { type: String, default: "history" },
});

function formatCurrency(amount) {
	return formatCurrencyUtil(Number.parseFloat(amount || 0), props.currency);
}

const emit = defineEmits([
	"update:modelValue",
	"update:posProfile", //// Neoffice — see tills above
	"create-return",
	"view-invoice",
	"print-invoice",
	"return-created",
]);

const show = ref(props.modelValue);
//// Neoffice — where the meals put on a hotel room are (`{ sale: { room_number, released, owed, pin_required, ... } }`); empty where no hotel is on
const rooms = ref({});
const roomCorrectionOpen = ref(false);
const roomCorrection = ref({ mode: "move", invoice: "", pinRequired: false });

// Return dialog state
const showReturnDialog = ref(false);
const selectedInvoiceForReturn = ref(null);

//// Neoffice — the list and what narrows it are a state of their own (useTicketHistory.js), searched on the server; upstream loads pages of twenty and searches those (28.12.2026)
const history = reactive(
	useTicketHistory(() => props.posProfile, {
		toReturn: () => props.purpose === "return",
		onPage(page) {
			//// Neoffice — which of these sales are on a hotel room (nothing where no hotel is on)
			loadRooms(page.map((invoice) => invoice.name));
			//// Neoffice — and which of them the person may correct (asked on 2026-12-27)
			if (props.purpose !== "return") corrections.ask(page);
		},
	})
);

//// Neoffice — the ticket in hand: the first one until another is tapped, or when it left the list (28.12.2026)
const pickedName = ref("");
const picked = computed(
	() => history.tickets.find((ticket) => ticket.name === pickedName.value) || history.tickets[0] || null
);
// On a phone: the ticket is open in place of the list
const reading = ref(false);
const onTheTicket = computed(() => !wide.value && reading.value && Boolean(picked.value));
function pick(name) {
	pickedName.value = name;
	if (!wide.value) reading.value = true;
}

const heading = computed(() =>
	props.purpose === "return"
		? { title: __("Which ticket to refund?"), empty: __("No ticket of which something can be refunded.") }
		: { title: __("Tickets"), empty: __("No ticket yet.") }
);
const quiet =
	"inline-flex min-h-[2.75rem] items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-900 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900";

//// Neoffice — the ticket sold again takes the row of the cancelled one, where the person is looking: the list is not read again from its first page (asked on 2026-12-27)
const corrections = useHistoryCorrections(() => props.posProfile, {
	onCorrected({ cancelled, corrected, payments }) {
		history.tickets = history.tickets.map((invoice) =>
			invoice.name === cancelled ? { ...invoice, name: corrected, payments } : invoice
		);
		if (picked.value?.name === corrected || pickedName.value === cancelled) pickedName.value = corrected;
		corrections.ask(history.tickets.filter((invoice) => invoice.name === corrected));
	},
	onRefused: () => history.read({ same: true }), //// Neoffice — the server refused a ticket the list still offered: another manager corrected it a moment ago
});

//// Neoffice — the refund of a ticket goes on in the same drawer (28.12.2026): the list gives its place, and has it back as it was, scrolled where it was
const still = ref(false);
const drawerOpen = computed({
	get: () => show.value && !showReturnDialog.value,
	set: (open) => {
		if (!open) show.value = false;
	},
});
//// Neoffice — where the list was scrolled to when a refund took its place
let scrolledTo = 0;
const scroller = () => document.querySelector("[data-neo-drawer] .ticket-list")?.closest(".overflow-y-auto");
watch(showReturnDialog, async (open) => {
	if (open) {
		scrolledTo = scroller()?.scrollTop || 0;
		still.value = true;
		return;
	}
	selectedInvoiceForReturn.value = null;
	await nextTick();
	await nextTick();
	const list = scroller();
	if (list) list.scrollTop = scrolledTo;
	setTimeout(() => (still.value = false), 300);
}, { flush: "sync" });

watch(
	() => props.modelValue,
	(val) => {
		show.value = val;
		if (val) history.read(); //// Neoffice — see history above
	}
);

//// Neoffice — another till chosen: its own tickets, read from the first page (see tills above)
watch(
	() => props.posProfile,
	() => {
		if (!show.value) return;
		corrections.forget();
		//// Neoffice — the list of that till is emptied, then read (useTicketHistory)
		pickedName.value = "";
		history.tickets = [];
		history.read();
	}
);

watch(show, (val) => {
	emit("update:modelValue", val);
	// Dialog cleanup: reset state when dialog closes
	if (!val) {
		//// Neoffice — what narrowed the list goes with the window
		history.forget();
		pickedName.value = "";
		reading.value = false;
		showReturnDialog.value = false;
		corrections.forget(); //// Neoffice — see corrections above (asked on 2026-12-27)
	}
});

//// Neoffice — which of these sales were put on a room: the hotel app says (nothing, where none is on). A failure leaves the list as it was.
async function loadRooms(names) {
	if (!names.length || props.posProfile === undefined) return
	try {
		const answer = await call("pos_next.api.room_charge.rooms_of", { invoices: JSON.stringify(names) })
		rooms.value = { ...rooms.value, ...(answer?.message ?? answer ?? {}) }
	} catch (error) {
		//// Neoffice — no hotel, or not reachable: no chip, the history works as it always did
	}
}

//// Neoffice — a meal still on a room (not taken off): its state is the chip's, not the sale's status, which a move leaves « Paid » while the guest still owes it
function onRoom(invoice) {
	const room = rooms.value[invoice?.name]
	return Boolean(room) && !room.released
}

//// Neoffice — the chip's text: where the meal is and what the guest still owes
function roomSaid(invoice) {
	const room = rooms.value[invoice?.name]
	if (!room) return ""
	return room.released ? __("Taken off the room") : __("On room {0}: {1} to collect at the desk", [room.room_number, formatCurrency(room.owed)])
}

//// Neoffice — a meal still on its room, of a submitted sale, can be corrected; the hotel app refuses what cannot (a closed bill, a day gone by)
function canCorrectRoom(invoice) {
	const room = rooms.value[invoice.name]
	return Boolean(room) && !room.released && invoice.docstatus === 1
}

//// Neoffice — the window that corrects a meal put on a room (RoomCorrection)
function openRoomCorrection(invoice, mode) {
	roomCorrection.value = { mode, invoice: invoice.name, pinRequired: Boolean(rooms.value[invoice.name]?.pin_required) }
	roomCorrectionOpen.value = true
}

function onRoomCorrected() {
	showSuccess(__("Done"))
	history.read({ same: true }) //// Neoffice — the list stays where it is
}

function viewInvoice(invoice) {
	emit("view-invoice", invoice);
}

function printInvoice(invoice) {
	emit("print-invoice", invoice);
}

function canCreateReturn(invoice) {
	// Can create return if:
	// 1. Invoice is submitted (docstatus === 1)
	// 2. Not already a return invoice
	//// Neoffice — 3. something of it is left to bring back, as the server counts it: upstream reads « Credit Note Issued », which ERPNext writes from the first article returned
	//// on, so that the second dish of a ticket could not be refunded from here (28.12.2026); and 4. the till allows returns (bvisible/neoffice-maintenance#3063, 01.12.2026)
	return props.allowReturn && invoice.docstatus === 1 && !invoice.is_return && Boolean(invoice.can_return);
}

//// Neoffice — a ticket of one thing has no part to give back (28.12.2026)
const isOneThing = (invoice) => invoice.items?.length === 1 && Number(invoice.items[0].qty) <= 1;

function openReturnModal(invoice) {
	selectedInvoiceForReturn.value = invoice;
	showReturnDialog.value = true;
}

//// Neoffice — « ← Tickets » of the refund
function backToTheTickets() {
	showReturnDialog.value = false;
}

function handleReturnCreated(returnInvoice) {
	// Emit the event to parent
	emit("return-created", returnInvoice);
	//// Neoffice — opened to refund: it is done. From the history, the list says what came back (as many tickets as were on screen; upstream read the last page alone)
	if (props.purpose === "return") show.value = false;
	else history.read({ same: true });
}
</script>
