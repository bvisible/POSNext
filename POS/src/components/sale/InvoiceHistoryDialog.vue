<template>
	<Dialog v-model="show" :options="{ title: __('Invoice History'), size: '5xl' }">
		<template #body-content>
			<div class="flex flex-col gap-4">
				<!-- Filters -->
				<div class="flex items-center gap-2">
					<div class="flex-1">
						<Input
							v-model="searchTerm"
							type="text"
							:placeholder="__('Search by invoice number or customer...')"
							@input="onSearchInput"
						>
							<template #prefix>
								<svg
									class="h-4 w-4 text-gray-400"
									fill="none"
									stroke="currentColor"
									viewBox="0 0 24 24"
								>
									<path
										stroke-linecap="round"
										stroke-linejoin="round"
										stroke-width="2"
										d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
									/>
								</svg>
							</template>
						</Input>
					</div>
					<!-- //// Neoffice — the back end of the till reads the history of any till its manager runs: which one, when there are several (asked on 27.12.2026) -->
					<select
						v-if="tills.length > 1"
						:value="posProfile"
						data-test="history-till"
						class="h-7 max-w-[45%] rounded border border-gray-300 bg-white py-0 text-sm text-gray-900"
						:aria-label="__('Till')"
						@change="$emit('update:posProfile', $event.target.value)"
					>
						<option v-for="till in tills" :key="till" :value="till">{{ till }}</option>
					</select>
					<Button
						variant="subtle"
						@click="loadInvoices"
						:loading="invoicesResource.loading && !isLoadingMore"
						:title="__('Refresh')"
					>
						<!-- RotateCcw icon -->
						<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
							/>
						</svg>
					</Button>
				</div>

				<!-- //// Neoffice — what a correction made from a row did, or why the ticket tapped is not corrected, and the closing's correction window (asked on 2026-12-27) -->
				<HistoryCorrection :model="corrections" />

				<!-- Invoices List -->
				<div v-if="invoicesResource.loading" class="text-center py-8">
					<div
						class="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500 mx-auto"
					></div>
					<p class="mt-3 text-xs text-gray-500">{{ __("Loading invoices...") }}</p>
				</div>

				<div v-else-if="filteredInvoices.length === 0" class="text-center py-8">
					<svg
						class="mx-auto h-12 w-12 text-gray-400"
						fill="none"
						stroke="currentColor"
						viewBox="0 0 24 24"
					>
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
						/>
					</svg>
					<p class="mt-2 text-sm text-gray-500">{{ __("No invoices found") }}</p>
				</div>

				<!-- Invoices List -->
				<div v-else class="flex flex-col gap-2 max-h-96 overflow-y-auto pe-2">
					<div
						v-for="(invoice, index) in filteredInvoices"
						:key="invoice.name + invoice.posting_date"
						class="bg-white border border-gray-200 rounded-lg p-3 hover:shadow-md transition-all"
					>
						<!-- //// Neoffice — the row is a grid so that the ticket's preview sits in the MIDDLE, as a column of its own, and the row -->
						<!-- //// keeps its height (a line under the left block made every row taller). From 768 px: a fixed left track (number, -->
						<!-- //// customer, date, payment), the flexible middle, a fixed right track (amount, icons), the same x on every row. -->
						<!-- //// Below: two tracks, as the flex row was, and the preview under the left block (task 29, 2026-10-31). -->
						<div class="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 md:grid-cols-[17rem_minmax(0,1fr)_7rem]">
							<!-- Invoice Info (Start Side) -->
							<div class="col-start-1 row-start-1 min-w-0">
								<div class="flex items-center gap-2 mb-1 flex-wrap">
									<h4 class="text-sm font-semibold text-gray-900">
										{{ invoice.name }}
									</h4>
									<!-- Return badge -->
									<span
										v-if="invoice.is_return"
										class="text-xs px-2 py-0.5 rounded-full font-medium bg-red-100 text-red-800"
									>
										{{ __("Return") }}
									</span>
									<!-- Status badge -->
									<!-- //// Neoffice — not for a meal on a hotel room: a move leaves the sale « Paid » in the accounts while the guest still owes it, the chip below says it -->
									<span
										v-else-if="!onRoom(invoice)"
										:class="[
											'text-xs px-2 py-0.5 rounded-full font-medium',
											getInvoiceStatusColor(invoice),
										]"
									>
										{{ __(invoice.status) }}
									</span>
									<!-- //// Neoffice — a meal put on a hotel room (« On the room »): where it is, or that it was taken off -->
									<span
										v-if="rooms[invoice.name]"
										:data-test="`room-chip-${invoice.name}`"
										class="text-xs px-2 py-0.5 rounded-full font-medium bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-100"
									>
										<!-- //// Neoffice — the chip's text: where the meal is and what the guest still owes (the sale's status is not drawn for it) -->
										{{ rooms[invoice.name].released ? __("Taken off the room") : __("On room {0}: {1} to collect at the desk", [rooms[invoice.name].room_number, formatCurrency(rooms[invoice.name].owed)]) }}
									</span>
								</div>
								<!-- //// Neoffice — the three lines share their row with « Correct », beside the payment it corrects, at the same x on every row; the row keeps its height (asked on 2026-12-27) -->
								<div class="flex items-end justify-between gap-2">
									<div class="min-w-0 flex-1">
										<p class="text-xs text-gray-600 text-start">
											{{ invoice.customer_name }}
										</p>
										<p class="text-xs text-gray-500 text-start">
											{{
												formatDateTime(invoice.posting_date, invoice.posting_time)
											}}
										</p>
										<p class="text-xs text-gray-500 text-start">
											{{ formatPaymentModes(invoice) }}
										</p>
									</div>
									<!-- //// Neoffice — how this ticket was paid, corrected from here (asked on 2026-12-27) -->
									<CorrectPaymentButton :ticket="corrections.ticketOf(invoice)" @correct="corrections.correct" />
								</div>
							</div>

							<!-- //// Neoffice — what the ticket holds, at a glance: its first three dishes, one per line, then « +n items »; the eye icon -->
							<!-- //// stays the way to see everything. Nothing for a ticket with no dish. Under the left block below 768 px. -->
							<InvoiceTicketPreview
								v-if="invoice.preview.lines.length"
								:preview="invoice.preview"
								class="col-start-1 row-start-2 md:col-start-2 md:row-start-1"
							/>

							<!-- Amount & Actions (End Side) -->
							<!-- //// Neoffice — its place in the grid: the right track from 768 px up, else beside the left block (and the preview). -->
							<div class="col-start-2 row-start-1 row-span-2 flex-shrink-0 flex flex-col items-end md:col-start-3 md:row-span-1">
								<p class="text-sm font-bold text-gray-900 text-end">
									{{ formatCurrency(invoice.grand_total) }}
								</p>
								<!-- //// Neoffice — and in the other currency the till takes (asked on 2026-12-25) -->
								<TotalInCurrency :sale="invoice" />
								<div class="flex items-center gap-1 mt-2">
									<Button
										variant="ghost"
										theme="blue"
										size="sm"
										@click="viewInvoice(invoice)"
										:title="__('View Details')"
									>
										<svg
											class="w-4 h-4 text-blue-600"
											fill="none"
											stroke="currentColor"
											viewBox="0 0 24 24"
										>
											<path
												stroke-linecap="round"
												stroke-linejoin="round"
												stroke-width="2"
												d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
											/>
											<path
												stroke-linecap="round"
												stroke-linejoin="round"
												stroke-width="2"
												d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
											/>
										</svg>
									</Button>
									<Button
										variant="ghost"
										theme="green"
										size="sm"
										@click="printInvoice(invoice)"
										:title="__('Print')"
									>
										<svg
											class="w-4 h-4 text-green-600"
											fill="none"
											stroke="currentColor"
											viewBox="0 0 24 24"
										>
											<path
												stroke-linecap="round"
												stroke-linejoin="round"
												stroke-width="2"
												d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"
											/>
										</svg>
									</Button>
									<Button
										v-if="canCreateReturn(invoice)"
										variant="ghost"
										theme="orange"
										size="sm"
										@click="openReturnModal(invoice)"
										:title="__('Create Return')"
									>
										<svg
											class="w-4 h-4 text-orange-600"
											fill="none"
											stroke="currentColor"
											viewBox="0 0 24 24"
										>
											<path
												stroke-linecap="round"
												stroke-linejoin="round"
												stroke-width="2"
												d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6"
											/>
										</svg>
									</Button>
								</div>
								<!-- //// Neoffice — correcting a meal put on the wrong room: another room, or off the room (the sale stays owed, to be paid at the till) -->
								<div v-if="canCorrectRoom(invoice)" class="mt-2 flex flex-col items-end gap-1">
									<button type="button" :data-test="`room-move-${invoice.name}`" class="text-xs text-gray-600 hover:text-gray-800" @click="openRoomCorrection(invoice, 'move')">{{ __("Change room") }}</button>
									<button type="button" :data-test="`room-release-${invoice.name}`" class="text-xs text-gray-600 hover:text-gray-800" @click="openRoomCorrection(invoice, 'release')">{{ __("Take off the room") }}</button>
								</div>
							</div>
						</div>
					</div>
				</div>

				<!-- Load More -->
				<div v-if="hasMore && !invoicesResource.loading" class="text-center">
					<Button variant="subtle" @click="loadMore">
						{{ __("Load More") }}
					</Button>
				</div>
			</div>
		</template>
		<template #actions>
			<Button variant="subtle" @click="show = false">
				{{ __("Close") }}
			</Button>
		</template>
	</Dialog>

	<!-- //// Neoffice — correcting a meal put on a hotel room, from the history (see canCorrectRoom below) -->
	<RoomChargeDialog
		v-model="roomCorrectionOpen"
		:mode="roomCorrection.mode"
		:invoice="roomCorrection.invoice"
		:pin-required="roomCorrection.pinRequired"
		@done="onRoomCorrected"
	/>

	<!-- Return Invoice Dialog -->
	<ReturnInvoiceDialog
		v-model="showReturnDialog"
		:pos-profile="posProfile"
		:pos-opening-shift="posOpeningShift"
		:currency="currency"
		:preselected-invoice="selectedInvoiceForReturn"
		@return-created="handleReturnCreated"
	/>
</template>

<script setup>
import { useFormatters } from "@/composables/useFormatters";
import { useToast } from "@/composables/useToast";
//// Neoffice — not taken: upstream's « Create Only Sales Order » goes with its recomputed prices
import {
	DEFAULT_CURRENCY,
	DEFAULT_LOCALE,
	formatCurrency as formatCurrencyUtil,
} from "@/utils/currency";
import { getInvoiceStatusColor } from "@/utils/invoice";
//// Neoffice — an invoice says its total in the other currency its till takes, and a payment the notes it was made with (asked on 2026-12-25)
import TotalInCurrency from "@/components/invoices/TotalInCurrency.vue";
import { sayPayment, sayPaymentAndWorth } from "@/utils/currencyTender";
//// Neoffice — the row's preview of its ticket (utils/invoicePreview.js and InvoiceTicketPreview.vue, added files).
import { invoicePreview } from "@/utils/invoicePreview";
import InvoiceTicketPreview from "./InvoiceTicketPreview.vue";
//// Neoffice — « On the room » (hotel restaurant): the same window puts a meal on a room, moves it, or takes it off.
import RoomChargeDialog from "./RoomChargeDialog.vue";
import { call } from "@/utils/apiWrapper";
import { Button, Dialog, Input, createResource } from "frappe-ui";
import { computed, ref, watch } from "vue";
import ReturnInvoiceDialog from "./ReturnInvoiceDialog.vue";
//// Neoffice — how a ticket was paid is corrected from the history too, not from the closing only (asked on 2026-12-27; added files)
import CorrectPaymentButton from "@/components/invoices/CorrectPaymentButton.vue";
import HistoryCorrection from "@/components/invoices/HistoryCorrection.vue";
import { useHistoryCorrections } from "@/composables/useHistoryCorrections";

//// Neoffice — showSuccess: said once a meal put on a room was moved or taken off
const { showError, showSuccess } = useToast();
const { formatDate, formatTime } = useFormatters();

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
const invoices = ref([]);
//// Neoffice — where the meals put on a hotel room are (`{ sale: { room_number, released, owed, pin_required, ... } }`); empty where no hotel is on
const rooms = ref({});
const roomCorrectionOpen = ref(false);
const roomCorrection = ref({ mode: "move", invoice: "", pinRequired: false });
//// Neoffice — the ticket sold again takes the row of the cancelled one, where the person is looking: the list is not read again from its first page (asked on 2026-12-27)
const corrections = useHistoryCorrections(() => props.posProfile, {
	onCorrected({ cancelled, corrected, payments }) {
		invoices.value = invoices.value.map((invoice) =>
			invoice.name === cancelled ? { ...invoice, name: corrected, payments } : invoice
		);
		corrections.ask(invoices.value.filter((invoice) => invoice.name === corrected));
	},
	onRefused: () => loadInvoices(), //// Neoffice — the server refused a ticket the list still offered: another manager corrected it a moment ago
});
const searchTerm = ref("");
const page = ref(0);
const pageSize = 20;
const hasMore = ref(true);

// Return dialog state
const showReturnDialog = ref(false);
const selectedInvoiceForReturn = ref(null);

// Track if we're loading more (appending) vs fresh load (replacing)
const isLoadingMore = ref(false);

// Create resource for loading invoices
const invoicesResource = createResource({
	url: "pos_next.api.invoices.get_invoices",
	makeParams() {
		return {
			pos_profile: props.posProfile,
			search: searchTerm.value || undefined,
			limit: pageSize,
			offset: page.value * pageSize,
		};
	},
	auto: false,
	onSuccess(data) {
		if (data && Array.isArray(data)) {
			//// Neoffice — upstream zeroed `items_count` on every row (a leftover: nothing read it); the server now
			//// counts the ticket's lines and the row's preview needs that number, so it is kept; the preview is built
			//// once here from the row (the server's lines, or the row's own lines when it is held on the device).
			const newInvoices = data.map((inv) => ({
				...inv,
				preview: invoicePreview(inv),
			}));

			if (isLoadingMore.value) {
				// Append to existing list
				invoices.value = [...invoices.value, ...newInvoices];
			} else {
				// Replace the list
				invoices.value = newInvoices;
			}

			//// Neoffice — which of these sales are on a hotel room (nothing where no hotel is on)
			loadRooms(newInvoices.map((inv) => inv.name))
			//// Neoffice — and which of them the person may correct (asked on 2026-12-27)
			corrections.ask(newInvoices);

			// Check if there are more results
			hasMore.value = data.length === pageSize;
			isLoadingMore.value = false;
		}
		isLoadingMore.value = false;
	},
	onError(error) {
		console.error("Error loading invoices:", error);
		showError(__("Failed to load invoices"));
		isLoadingMore.value = false;
	},
});

watch(
	() => props.modelValue,
	(val) => {
		show.value = val;
		if (val && props.posProfile) {
			loadInvoices();
		}
	}
);

//// Neoffice — another till chosen: its own tickets, read from the first page (see tills above)
watch(
	() => props.posProfile,
	() => {
		if (!show.value) return;
		invoices.value = [];
		corrections.forget();
		loadInvoices();
	}
);

watch(show, (val) => {
	emit("update:modelValue", val);
	// Dialog cleanup: reset state when dialog closes
	if (!val) {
		searchTerm.value = "";
		page.value = 0;
		invoices.value = [];
		hasMore.value = true;
		corrections.forget(); //// Neoffice — see corrections above (asked on 2026-12-27)
	}
});

// Clear selected invoice when return dialog closes
watch(showReturnDialog, (val) => {
	if (!val) {
		selectedInvoiceForReturn.value = null;
	}
});

const filteredInvoices = computed(() => {
	if (!searchTerm.value) return invoices.value;

	const term = searchTerm.value.toLowerCase();
	return invoices.value.filter(
		(inv) =>
			inv.name.toLowerCase().includes(term) ||
			inv.customer_name?.toLowerCase().includes(term)
	);
});

//// Neoffice — which of these sales were put on a room: the hotel app says (nothing, where none is on). A failure leaves the list as it was.
async function loadRooms(names) {
	if (!names.length || props.posProfile === undefined) return
	try {
		const answer = await call("pos_next.api.room_charge.rooms_of", { invoices: JSON.stringify(names) })
		rooms.value = { ...rooms.value, ...(answer?.message ?? answer ?? {}) }
	} catch (error) {
		// no hotel, or not reachable: no chip, the history works as it always did
	}
}

//// Neoffice — a meal still on a room (not taken off): its state is the chip's, not the sale's status
function onRoom(invoice) {
	const room = rooms.value[invoice.name]
	return Boolean(room) && !room.released
}

//// Neoffice — a meal still on its room, of a submitted sale, can be corrected; the hotel app refuses what cannot (a closed bill, a day gone by)
function canCorrectRoom(invoice) {
	const room = rooms.value[invoice.name]
	return Boolean(room) && !room.released && invoice.docstatus === 1
}

function openRoomCorrection(invoice, mode) {
	roomCorrection.value = { mode, invoice: invoice.name, pinRequired: Boolean(rooms.value[invoice.name]?.pin_required) }
	roomCorrectionOpen.value = true
}

function onRoomCorrected() {
	showSuccess(__("Done"))
	loadInvoices()
}

function loadInvoices() {
	if (props.posProfile) {
		// Reset to first page for fresh load
		page.value = 0;
		isLoadingMore.value = false;
		invoicesResource.reload();
	}
}

function loadMore() {
	page.value++;
	isLoadingMore.value = true;
	invoicesResource.reload();
}

function debounce(fn, wait) {
	let timer;
	return (...args) => {
		clearTimeout(timer);
		timer = setTimeout(() => fn(...args), wait);
	};
}

const _debouncedSearch = debounce(() => {
	loadInvoices();
}, 300);

function onSearchInput() {
	_debouncedSearch();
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
	// 3. Status is not "Credit Note Issued" (already has a return)
	//// Neoffice — and 4. the till allows returns (bvisible/neoffice-maintenance#3063, decision of 01.12.2026)
	return props.allowReturn && invoice.docstatus === 1 && !invoice.is_return && invoice.status !== "Credit Note Issued";
}

function openReturnModal(invoice) {
	selectedInvoiceForReturn.value = invoice;
	showReturnDialog.value = true;
}

function handleReturnCreated(returnInvoice) {
	// Refresh the invoice list to show updated statuses
	invoicesResource.reload();
	// Emit the event to parent
	emit("return-created", returnInvoice);
}

function formatDateTime(date, time) {
	const dateStr = formatDate(date);
	const timeStr = formatTime(time);
	return [dateStr, timeStr].filter(Boolean).join(" ");
}

function formatPaymentModes(invoice) {
	const payments = Array.isArray(invoice?.payments) ? invoice.payments : [];
	const validPayments = payments.filter((payment) => payment.mode_of_payment);

	if (validPayments.length === 0) {
		return __("No payment mode");
	}

	if (validPayments.length === 1) {
		//// Neoffice — with the notes of another currency when there were any (asked on 2026-12-25)
		return sayPayment(validPayments[0]);
	}

	//// Neoffice — same: the notes, and what they are worth between brackets
	return validPayments
		.map((payment) => sayPaymentAndWorth(payment, formatCurrency))
		.join(", ");
}
</script>
