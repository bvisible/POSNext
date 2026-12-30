<!-- //// Neoffice — the refund of a ticket is a step of the till's tickets, in the same drawer (validated on 28.12.2026; InvoiceHistoryDialog.vue). Upstream has two windows here: a list of recent
     invoices with a search of its own (by number only over the older ones), and a form whose list, body and page each scrolled. The list is the one of the history now, searched on the server; the
     refund is one screen: the lines at the left, grey and at zero until they are tapped (RefundLine.vue), and at the right what it comes to and how it is given back (RefundCard.vue). -->
<template>
	<!-- //// Neoffice — the drawer of the refund, see above -->
	<NeoDrawer
		:model-value="returnModal.visible"
		:title="__('What does the customer bring back?')"
		:eyebrow="eyebrow"
		:card-stays="wide"
		card-reads
		can-go-back
		:back-label="__('Tickets')"
		still
		quiet-focus
		@back="goBack"
		@update:model-value="(open) => open || leave()"
	>
		<template v-if="originalInvoice" #tools>
			<div class="flex flex-wrap items-center gap-2">
				<p class="text-base text-gray-700">{{ __("Tap what comes back.") }}</p>
				<button
					type="button"
					data-test="refund-everything"
					class="ms-auto min-h-[2.75rem] rounded-lg border border-gray-300 bg-white px-4 text-sm font-semibold text-gray-900 hover:bg-gray-50"
					@click="everythingComesBack ? deselectAllItems() : selectAllFilteredItems()"
				>
					<!-- //// Neoffice — one button: everything, or nothing any more (upstream: two, « Select All » and « Clear All ») -->
					{{ everythingComesBack ? __("Back to zero") : __("Everything comes back") }}
				</button>
			</div>
			<!-- //// Neoffice — the search of a long ticket stays in place above its lines -->
			<label v-if="returnItems.length > 7" class="relative mt-2 block">
				<LucideSearch class="pointer-events-none absolute start-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-500" aria-hidden="true" />
				<input
					v-model="itemSearchFilter"
					type="text"
					autocomplete="off"
					:placeholder="__('Search items by name or code...')"
					:aria-label="__('Search items by name or code...')"
					class="h-11 w-full rounded-xl border border-gray-300 bg-white ps-11 text-base text-gray-900 focus:border-gray-900 focus:outline-none focus:ring-1 focus:ring-gray-900"
				/>
			</label>
		</template>

		<!-- //// Neoffice — grey lines while the ticket is read, then its own (RefundLine.vue) -->
		<div v-if="!originalInvoice" class="flex flex-col gap-2.5 pt-1" aria-hidden="true">
			<div v-for="row in 4" :key="row" class="h-[4.75rem] animate-pulse rounded-xl bg-gray-100"></div>
		</div>
		<div v-else class="refund-lines flex flex-col gap-2.5 pt-1">
			<RefundLine
				v-for="item in filteredReturnItems"
				:key="item.name"
				:item="item"
				@toggle="toggleItemSelection(item)"
				@less="decrementReturnQuantity(item)"
				@more="incrementReturnQuantity(item)"
				@quantity="(typed) => typeReturnQuantity(item, typed)"
			/>
			<p v-if="returnItems.length === 0" class="py-8 text-center text-gray-600">{{ __("No items available for return") }}</p>
			<div>
				<button v-if="!askReason && !returnReason" type="button" data-test="refund-reason-open" class="min-h-[2.75rem] text-sm font-medium text-gray-700 underline underline-offset-2 hover:text-gray-900" @click="askReason = true">
					{{ __("Add a reason") }}
				</button>
				<label v-else class="block text-sm font-medium text-gray-700">
					{{ __("Return Reason") }}
					<input v-model="returnReason" type="text" data-test="refund-reason" class="mt-1 h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-base text-gray-900 focus:border-gray-900 focus:outline-none focus:ring-1 focus:ring-gray-900" />
				</label>
			</div>
			<!-- //// Neoffice — on a phone the card is under the lines, and its button stays at the foot of the screen -->
			<RefundCard v-if="!wide" :model="refund" class="mt-2 border-t border-gray-200 pt-4" />
		</div>

		<template v-if="wide" #card-head>
			<p class="pt-0.5 text-xs font-semibold uppercase tracking-wider text-gray-600" data-test="refund-caption">{{ caption }}</p>
		</template>
		<!-- //// Neoffice — what it comes to, and how it is given back -->
		<template #card>
			<RefundCard v-if="wide && originalInvoice" :model="refund" headed />
		</template>

		<!-- //// Neoffice — the button that gives back, and why it cannot be pressed yet -->
		<template #foot>
			<div class="flex w-full flex-col gap-1.5">
				<p v-if="whyNot" class="text-center text-sm text-gray-700" data-test="refund-why-not">{{ whyNot }}</p>
				<p v-if="submitError" class="text-sm text-red-700" role="alert">{{ submitError }}</p>
				<button
					type="button"
					data-test="refund-create"
					:disabled="!canCreateReturn || isSubmitting"
					class="flex min-h-[3.5rem] w-full items-center justify-center gap-2 rounded-xl bg-gray-900 px-4 text-base font-semibold text-white hover:bg-gray-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-gray-300 disabled:text-gray-700"
					@click="handleCreateReturn"
				>
					<!-- //// Neoffice — the button says how much and by which way (upstream: « Create Return ») -->
					{{ isSubmitting ? __("Refunding…") : createLabel }}
				</button>
				<button type="button" data-test="refund-cancel" class="min-h-[2.75rem] text-sm font-medium text-gray-700 hover:text-gray-900" @click="goBack">
					{{ __("Cancel") }} <kbd class="ms-1 rounded bg-gray-200 px-1.5 py-0.5 text-xs font-medium max-md:hidden">Esc</kbd>
				</button>
			</div>
		</template>
	<!-- //// Neoffice — end of the drawer; upstream's small windows follow -->
	</NeoDrawer>

	<!-- Error Dialog -->
	<Dialog v-model="errorDialog.visible" :options="{ title: errorDialog.title, size: 'sm' }">
		<template #body-content>
			<div
				class="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3"
			>
				<FeatherIcon name="alert-triangle" class="h-5 w-5 flex-shrink-0 text-red-600" />
				<div>
					<p class="text-sm font-semibold text-red-700">{{ errorDialog.title }}</p>
					<p class="mt-1 text-sm text-red-600 whitespace-pre-line">
						{{ errorDialog.message }}
					</p>
				</div>
			</div>
		</template>
		<template #actions>
			<div class="flex justify-end w-full">
				<Button variant="solid" theme="red" @click="closeErrorDialog">{{
					__("OK")
				}}</Button>
			</div>
		</template>
	</Dialog>

	<!-- //// Neoffice — what the provider of the card or TWINT did not give back stays on screen until it is read: a message that goes by itself was missed, and the customer left without her money (26.12.2026) -->
	<Dialog v-model="moneyDialog.visible" :options="{ title: moneyDialog.title, size: 'sm' }">
		<template #body-content>
			<div class="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
				<FeatherIcon name="alert-triangle" class="h-5 w-5 flex-shrink-0 text-amber-600" />
				<div class="flex flex-col gap-2 text-sm text-amber-900">
					<p v-for="line in moneyDialog.toDo" :key="line" class="font-semibold">{{ line }}</p>
					<p v-for="line in moneyDialog.done" :key="line">{{ line }}</p>
				</div>
			</div>
		</template>
		<template #actions>
			<div class="flex justify-end w-full">
				<Button variant="solid" @click="moneyDialog.visible = false">{{ __("OK") }}</Button>
			</div>
		</template>
	</Dialog>

	<!-- Return Period Expired Dialog -->
	<Dialog
		v-model="returnExpiredDialog.visible"
		:options="{ title: __('Return Period Expired'), size: 'md' }"
	>
		<template #body-content>
			<div class="flex flex-col items-center text-center py-4">
				<!-- Clock/Calendar Icon -->
				<div
					class="w-16 h-16 rounded-full bg-orange-100 flex items-center justify-center mb-4"
				>
					<FeatherIcon name="clock" class="w-8 h-8 text-orange-600" />
				</div>

				<!-- Invoice Number -->
				<h3 class="text-lg font-bold text-gray-900 mb-2">
					{{ returnExpiredDialog.invoiceName }}
				</h3>

				<!-- Main Message -->
				<p class="text-gray-600 mb-4">
					{{
						__(
							"This invoice cannot be returned because the return period has expired."
						)
					}}
				</p>

				<!-- Details Box -->
				<div class="w-full bg-gray-50 rounded-lg p-4 space-y-2">
					<div class="flex justify-between text-sm">
						<span class="text-start text-gray-500">{{ __("Invoice Date") }}</span>
						<span class="text-end font-medium text-gray-900">{{
							returnExpiredDialog.invoiceDate
						}}</span>
					</div>
					<div class="flex justify-between text-sm">
						<span class="text-start text-gray-500">{{
							__("Days Since Purchase")
						}}</span>
						<span class="text-end font-medium text-red-600"
							>{{ returnExpiredDialog.daysSince }} {{ __("days") }}</span
						>
					</div>
					<div class="flex justify-between text-sm">
						<span class="text-start text-gray-500">{{
							__("Return Allowed Within")
						}}</span>
						<span class="text-end font-medium text-gray-900"
							>{{ returnExpiredDialog.allowedDays }} {{ __("days") }}</span
						>
					</div>
				</div>

				<!-- Help Text -->
				<p class="text-xs text-gray-500 mt-4">
					{{ __("Please contact your manager if you need to process this return.") }}
				</p>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
import { useAuthorization } from "@/composables/useAuthorization";
import { isAuthorizationError } from "@/utils/authorizationError";
//// Neoffice — the drawer of the refund and its pieces (28.12.2026; added files)
import NeoDrawer from "@/components/NeoDrawer.vue";
import { useRoomForTheCard } from "@/composables/useScreenWidth";
import LucideSearch from "~icons/lucide/search";
import { useRefundCard } from "@/composables/useRefundCard";
import RefundCard from "./RefundCard.vue";
import RefundLine from "./RefundLine.vue";
import { useToast } from "@/composables/useToast";
//// Neoffice — the settings store and roundTotal give the refund the till's cash rounding,
//// see returnTotal below.
import { usePOSSettingsStore } from "@/stores/posSettings";
import {
	DEFAULT_CURRENCY,
	DEFAULT_LOCALE,
	roundCurrency,
	//// Neoffice — roundTotal: the refund gets the sale's cash rounding (see returnTotal).
	roundTotal,
} from "@/utils/currency";
import { refundInCoins } from "@/utils/refundInCoins"; //// Neoffice — see the watcher of moneyTotal
import { roundGivenBack } from "@/utils/ticketRow"; //// Neoffice — see returnTotal
import { refundWeight, splitRefund } from "@/utils/returnRefund";
//// Neoffice — an article is found in every way it is written (« roe » finds « Rœsti »), asked on 25.12.2026
import { lookingFor } from "@/utils/spellings";
//// Neoffice — the refund of a sale paid in another currency (asked on 2026-12-24)
import {
	inTheCompanysMoney,
	inTheCurrency,
	mayTakeTheCurrency,
	sayTheRefund,
	withMode,
	withNotes,
} from "@/utils/currencyRefund";
import { notesFields, notesOf } from "@/utils/currencyTender";
//// Neoffice — a sale paid in part with points gives back its part of them (25.12.2026)
import { usePointsGivenBack } from "@/composables/usePointsGivenBack";
import { Button, Dialog, FeatherIcon, createResource } from "frappe-ui";
import { createSubmitRequestTracker, existingSaleMismatch } from "@/utils/submitRequestId";
//// Neoffice — see submitReturnOnce (31.12.2026)
import { isDeadlockError, retryOnDeadlock } from "@/utils/retryOnDeadlock";
import { computed, onMounted, onUnmounted, reactive, ref, watch } from "vue";

const { showSuccess, showError, showWarning } = useToast();
const wide = useRoomForTheCard(1024); //// Neoffice — see the drawer above
const { requireAuthorization } = useAuthorization();
const authorizationToken = ref(null);
const awaitingAuthorization = ref(false);
// One key per return in progress: pressing "Create return" again (a double press, or a retry after
// no answer) is answered with the return already made, never a second one.
const returnRequests = createSubmitRequestTracker();

// ============================================
// Constants (hoisted for performance)
// ============================================
//// Neoffice — the patterns and the delays of upstream's search by number are gone with its list (28.12.2026)
const DATE_FORMAT_OPTIONS = { year: "numeric", month: "short", day: "numeric" };

const props = defineProps({
	modelValue: Boolean,
	posProfile: String,
	posOpeningShift: String,
	currency: { type: String, default: DEFAULT_CURRENCY },
	preselectedInvoice: { type: Object, default: null },
});

//// Neoffice — « back »: to the tickets; « leave »: the whole window is closed (28.12.2026)
const emit = defineEmits(["update:modelValue", "return-created", "back", "leave"]);

// State
const originalInvoice = ref(null);
// Stores the return document created by ERPNext's make_sales_return().
// Contains sales_team, taxes, and other child tables copied from the original invoice.
const preparedReturnDoc = ref(null);
const returnItems = ref([]);
const returnReason = ref("");
const paymentMethods = ref([]);
const refundPayments = ref([]);
//// Neoffice — what the sale left of another currency, null when it was paid in the company's money, and whether this refund gives it back: the
//// setting of the till says how it starts, the cashier may take the other money (asked on 2026-12-24)
const saleCurrency = ref(null);
const refundInCurrency = ref(false);
// What is being typed in the amount of a row, kept as it is typed
const typedAmount = ref(null);
const askReason = ref(false); //// Neoffice — the reason is asked for by a link (28.12.2026)
const itemSearchFilter = ref("");
const submitError = ref("");
const isSubmitting = ref(false);
// When true, return amount is added to customer credit balance instead of cash refund
const addToCustomerCredit = ref(false);

//// Neoffice — the state of upstream's suggestions is gone with its list (28.12.2026)
// Invoice payment tracking
const isOriginalCreditSale = ref(false);
const isPartiallyPaid = ref(false);
const originalPaidAmount = ref(0);
const originalOutstandingAmount = ref(0);
//// Neoffice — what the points paid of the sale, and what of it this return gives back: the server counts it (25.12.2026)
const paidWithPoints = ref(0);
const pointsResource = createResource({
	url: "pos_next.api.return_points.get_what_goes_back_as_points",
	auto: false,
});
const {
	amount: pointsAmount,
	said: pointsSaid,
	state: pointsState,
	follow: followPoints,
	forget: forgetPoints,
} = usePointsGivenBack((params) => pointsResource.fetch(params));
//// Neoffice — a gift card that paid the sale has its part back, and the cashier reads it before she accepts (neoffice-maintenance#4340, 29.12.2026). The card pays as a discount: a ticket it
//// paid whole has a total of 0.00 and no payment, which upstream takes for a ticket on account. `paidWithCard`: { amount, given_back } of the sale; `paidNothing`: such a ticket, or a free one.
const paidWithCard = ref(null);
const paidNothing = ref(false);
const cardResource = createResource({
	url: "pos_next.api.return_card.get_what_goes_back_on_the_card",
	auto: false,
});
const {
	amount: cardAmount,
	holds: cardHolds,
	state: cardState,
	follow: followCard,
	forget: forgetCard,
} = usePointsGivenBack((params) => cardResource.fetch(params));

// UI state
const errorDialog = reactive({
	visible: false,
	title: __("Validation Error"),
	message: "",
});
//// Neoffice — see its window above; the form being reset does not close it
const moneyDialog = reactive({ visible: false, title: "", done: [], toDo: [] });
const returnModal = reactive({ visible: false });
const returnExpiredDialog = reactive({
	visible: false,
	invoiceName: "",
	invoiceDate: "",
	daysSince: 0,
	allowedDays: 0,
});

// Resource for loading payment methods from POS Profile
//// Neoffice — the till's own list of its methods, which says the ones kept in another currency: a refund is given back in the company's money, or in
//// the currency of its sale (`saleCurrency`), never in one the sale was not paid in (asked on 2026-12-21 and 2026-12-24). Upstream reads the table of the POS Profile (frappe.client.get), which does not say it.
const loadPaymentMethodsResource = createResource({
	url: "pos_next.api.pos_profile.get_payment_methods",
	makeParams() {
		//// Neoffice — for the list above: it asks for the till, not for the whole payload of the refund (asked on 2026-12-21)
		return { pos_profile: props.posProfile };
	},
	auto: false,
	onSuccess(data) {
		//// Neoffice — see above
		const methods = data?.message || data;
		if (Array.isArray(methods)) {
			paymentMethods.value = methods.filter((method) => !method.currency);
			// Re-initialize refund payments now that we know the current
			// profile's modes. initializePaymentsFromInvoice() may have
			// already run (from fetchInvoiceResource.onSuccess) before
			// paymentMethods were loaded — in that case it skipped the
			// foreign mode remap. Now that modes are available, re-run
			// to validate and remap any foreign modes from cross-branch
			// returns. See initializePaymentsFromInvoice() JSDoc for details.
			if (originalInvoice.value) {
				if (refundPayments.value.length > 0) {
					const defaultMode = paymentMethods.value[0]?.mode_of_payment || "";
					const currentModes = new Set(
						paymentMethods.value.map((m) => m.mode_of_payment)
					);
					refundPayments.value.forEach((payment) => {
						//// Neoffice — a row in the currency of the sale keeps its mode: the list above leaves the drawers of another currency out
						if (!payment.drawer_currency && !currentModes.has(payment.mode_of_payment)) {
							payment.mode_of_payment = defaultMode;
						}
					});
				} else {
					initializePaymentsFromInvoice();
				}
				rememberTheWays(); //// Neoffice — see useRefundCard.js
				shareOut(); //// Neoffice — the lines may have been tapped before the ways were known
			}
		}
	},
	onError(error) {
		console.error("Error loading payment methods:", error);
	},
});

// Resource for fetching a prepared return invoice.
// Uses ERPNext's make_sales_return() which creates a properly structured return document
// with all child tables (sales_team, taxes, etc.) copied from the original invoice.
// This ensures sales commissions are correctly reversed when processing returns.
const fetchInvoiceResource = createResource({
	url: "pos_next.api.invoices.prepare_return_invoice",
	auto: false,
	onSuccess(data) {
		if (data) {
			// Store the complete return document from make_sales_return.
			// This includes sales_team entries needed for commission reversal.
			preparedReturnDoc.value = data;

			// The API returns original invoice data in _original_invoice for reference
			const origInvoice = data._original_invoice || {};

			// Filter items that still have quantity available for return.
			// The API calculates remaining_qty by subtracting previously returned quantities.
			const availableItems = data.items.filter((item) => item.remaining_qty > 0);

			if (availableItems.length === 0) {
				showWarning(__("All items from this invoice have already been returned"));
				goBack(); //// Neoffice — nothing left of this ticket: the list again (upstream leaves an empty form)
				return;
			}

			// Store original invoice data for display in the UI
			originalInvoice.value = {
				name: data.return_against,
				customer: data.customer,
				customer_name: origInvoice.customer_name || data.customer_name,
				// The status pill (D-R4-09 d)
				status: origInvoice.status || "",
				company: data.company,
				posting_date: origInvoice.posting_date,
				grand_total: origInvoice.grand_total,
				//// Neoffice — the ticket as it was paid, and what earlier returns gave back of it (28.12.2026)
				rounded_total: origInvoice.rounded_total,
				already_refunded: origInvoice.already_refunded,
				paid_amount: origInvoice.paid_amount,
				//// Neoffice — ours kept: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
				outstanding_amount: origInvoice.outstanding_amount,
				payments: origInvoice.payments || [],
				//// Neoffice — ours kept: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
				docstatus: 1, // Already validated by backend
				is_return: 0,
			};

			//// Neoffice — see `saleCurrency` (asked on 2026-12-24)
			saleCurrency.value = origInvoice.in_currency || null;
			refundInCurrency.value = Boolean(saleCurrency.value?.by_default);

			// Map items for UI display and selection.
			// - sales_invoice_item: links to original item row for accurate return tracking
			// - remaining_qty: maximum quantity user can return for this item
			returnItems.value = availableItems.map((item) => ({
				...item,
				name: item.sales_invoice_item,
				quantity: item.remaining_qty,
				selected: false,
				return_qty: 0, //// Neoffice — nothing comes back until it is tapped (upstream: the whole of what is left, on every line; 28.12.2026)
				original_qty: item.original_qty,
			}));

			// Calculate payment totals from original invoice for refund handling
			const totalPaidFromPayments =
				origInvoice.payments?.reduce((sum, p) => sum + Math.abs(p.amount || 0), 0) || 0;
			//// Neoffice — the money alone: ERPNext counts the points in `paid_amount`, and no money was paid for them (25.12.2026)
			paidWithPoints.value = origInvoice.paid_with_points || 0;
			originalPaidAmount.value = paidWithPoints.value
				? roundCurrency(Math.max(0, (origInvoice.paid_amount || 0) - paidWithPoints.value))
				: origInvoice.paid_amount || totalPaidFromPayments || 0;
			originalOutstandingAmount.value = origInvoice.outstanding_amount || 0;

			// Detect credit sale (Pay on Account): no payments recorded OR full amount outstanding.
			// Credit sales don't require cash refund - they reverse the accounts receivable.
			const hasNoPayments = !origInvoice.payments || origInvoice.payments.length === 0;
			const isFullyUnpaid =
				Math.abs(origInvoice.outstanding_amount - origInvoice.grand_total) < 0.01;
			//// Neoffice — a sale paid whole with points has no payment either, and owes nothing: it was taken for a sale on account (25.12.2026)
			//// Neoffice — nor is one that costs nothing, whatever paid it (see `paidNothing`)
			paidWithCard.value = origInvoice.paid_with_card || null;
			paidNothing.value =
				!paidWithPoints.value && Math.abs(origInvoice.grand_total || 0) < 0.01 && originalPaidAmount.value < 0.01 && originalOutstandingAmount.value < 0.01;
			isOriginalCreditSale.value = paidWithPoints.value
				? originalPaidAmount.value < 0.01 && originalOutstandingAmount.value >= 0.01
				: !paidNothing.value && (hasNoPayments || (totalPaidFromPayments < 0.01 && isFullyUnpaid)); //// Neoffice — see `paidNothing`

			// Detect partial payment: some amount paid but still has outstanding balance.
			// Partial payments require proportional refund calculation.
			isPartiallyPaid.value =
				originalPaidAmount.value > 0 && originalOutstandingAmount.value > 0;

			// Load payment methods if not already loaded
			if (paymentMethods.value.length === 0 && props.posProfile) {
				loadPaymentMethodsResource.reload();
			}

			// Set up refund payment rows based on original invoice payments
			initializePaymentsFromInvoice();
			rememberTheWays(); //// Neoffice — see useRefundCard.js
		}
	},
	onError(error) {
		console.error("Error fetching invoice:", error);
		// Close the return modal since we can't proceed
		goBack(); //// Neoffice — to the tickets (28.12.2026)
		// Extract and show the actual error message (e.g., return period expired)
		const errorMsg = extractErrorMessage(error, __("Failed to load invoice details"));
		showError(errorMsg);
	},
});

// Resource for submitting the return invoice to the server
const createReturnResource = createResource({
	url: "pos_next.api.invoices.submit_invoice",
	makeParams() {
		// Use the prepared return document as the base.
		// This document was created by ERPNext's make_sales_return() and contains
		// the sales_team entries from the original invoice.
		const baseDoc = preparedReturnDoc.value || {};

		const invoiceData = {
			doctype: "Sales Invoice",
			pos_profile: props.posProfile,
			posa_pos_opening_shift: props.posOpeningShift,
			customer: baseDoc.customer || originalInvoice.value?.customer,
			company: baseDoc.company || originalInvoice.value?.company,
			is_return: 1,
			return_against: baseDoc.return_against || originalInvoice.value?.name,
			// Setting to 0 ensures GL entries point to original invoice,
			// which reduces its outstanding amount and updates its status
			update_outstanding_for_self: 0,
			is_pos: 1,
			update_stock: 1,
			// Include sales_team from the prepared document.
			// This ensures sales commission is reversed for the returned items.
			sales_team:
				baseDoc.sales_team?.map((member) => ({
					sales_person: member.sales_person,
					allocated_percentage: member.allocated_percentage || 0,
				})) || [],
			// Build items array from user's selection with negative quantities for return
			items: selectedItems.value.map((item) => ({
				item_code: item.item_code,
				item_name: item.item_name,
				qty: -Math.abs(item.return_qty),
				rate: item.rate,
				warehouse: item.warehouse,
				uom: item.uom,
				conversion_factor: item.conversion_factor || 1,
				// Link to original invoice item row for accurate return tracking in ERPNext
				sales_invoice_item: item.name,
				// Preserve item-level sales person for commission reversal
				sales_person: item.sales_person || null,
			})),
			// Flag to indicate return amount should be added to customer credit balance
			add_to_customer_balance: addToCustomerCredit.value,
			// A refund is sent as the positive amount handed back; the invoice controller stores it with the return's sign
			// If addToCustomerCredit is true, send empty payments array so outstanding stays negative
			// This negative outstanding becomes customer credit balance
			//// Neoffice — nor any when everything goes back as points, or when no money was paid
			payments:
				addToCustomerCredit.value || allInPoints.value || paidNothing.value
					? []
					: refundPayments.value.map((payment) => ({
							mode_of_payment: payment.mode_of_payment,
							amount: Math.abs(payment.amount),
							//// Neoffice — what leaves the drawer of another currency, and the rate of the ticket (asked on 2026-12-24)
							...notesFields(payment),
					  })),
			remarks: returnReason.value || __("Return against {0}", [originalInvoice.value?.name]),
			authorization_token: authorizationToken.value,
		};

		// The key identifies the return itself. The authorization grant is new on every attempt and
		// is not part of it.
		const { authorization_token: _grant, ...returnPayload } = invoiceData;
		const requestId = returnRequests.idFor(returnPayload);

		// Return in the correct format: invoice as JSON string
		return {
			invoice: JSON.stringify(invoiceData),
			data: JSON.stringify({ client_request_id: requestId }),
		};
	},
	auto: false,
	transform(data) {
		// Check if the response contains an error even on "success"
		if (data && data.exc) {
			throw data;
		}
		return data;
	},
	onSuccess(data) {
		isSubmitting.value = false;
		// An edited return that meets the earlier one made under the same key: do not report this
		// one as done when the other is a different return.
		if (existingSaleMismatch(data, returnTotal.value, returnRequests.edited())) {
			const message = __(
				"Return {0} was already created from an earlier attempt, with a different total. Check Invoice History before creating another return.",
				[data.name]
			);
			submitError.value = message;
			openErrorDialog(message);
			return;
		}
		submitError.value = "";
		returnRequests.reset();
		emit("return-created", data);

		// Close return modal and go back to invoice list
		closeReturnModal();
		//// Neoffice — and what became of the money of the card or TWINT, in the site's words (`card_refunds`)
		const created = __("Return invoice {0} created successfully", [data.name]);
		const said = (done) =>
			(data.card_refunds || []).filter((row) => (row.said === "refunded") === done).map((row) => row.text);
		if (said(false).length) {
			Object.assign(moneyDialog, { visible: true, title: created, done: said(true), toDo: said(false) });
			return;
		}
		showSuccess([created, ...said(true)].join(" "));
	},
	onError(error) {
		if (isDeadlockError(error)) return; //// Neoffice — it is sent again (submitReturnOnce); handleCreateReturn says the last failure
		isSubmitting.value = false;
		const errorMsg = extractErrorMessage(error);
		submitError.value = errorMsg;
		console.error("Error creating return - full error object:", error);
		openErrorDialog(errorMsg);
	},
});

// Lifecycle hooks
onMounted(() => {
	if (props.posProfile) {
		loadPaymentMethodsResource.reload();
	}
	document.addEventListener("keydown", handleKeyboardShortcuts);
});

onUnmounted(() => {
	document.removeEventListener("keydown", handleKeyboardShortcuts); //// Neoffice — no search left to stop here (28.12.2026)
});

// Watchers
watch(
	() => props.modelValue,
	(val) => {
		if (val) {
			//// Neoffice — the ticket is chosen in the list of the tickets, never here (28.12.2026)
			if (props.preselectedInvoice?.name) checkValidityAndOpenModal(props.preselectedInvoice.name, true);
		} else {
			resetForm();
		}
	}
);

// Watch for preselectedInvoice changes to handle subsequent return requests
// This handles the case when the dialog is opened again with a different invoice
watch(
	() => props.preselectedInvoice,
	(newInvoice, oldInvoice) => {
		// Only trigger if modelValue is true and we have a new invoice
		if (props.modelValue && newInvoice?.name && newInvoice.name !== oldInvoice?.name) {
			//// Neoffice — there is no list here to put away any more (28.12.2026)
			checkValidityAndOpenModal(newInvoice.name, true);
		}
	}
);

//// Neoffice — upstream empties its search here when the window of an expired period closes: that search is gone (28.12.2026)
// Computed properties
const selectedItems = computed(() =>
	returnItems.value.filter((item) => item.selected && item.return_qty > 0)
);

const filteredReturnItems = computed(() => {
	if (!itemSearchFilter.value) return returnItems.value;
	//// Neoffice — upstream: the letters as typed, in the name or in the code
	const { finds } = lookingFor(itemSearchFilter.value);
	return returnItems.value.filter((item) => finds(item.item_name, item.item_code));
});

const hasOpenShift = computed(() => Boolean(props.posOpeningShift));

//// Neoffice — the refund is rounded like the sale (CHF 0.05, unless the profile disables
//// rounding). The return invoice gets a rounded total (-13.40 for -13.41 of goods); a refund
//// sent unrounded (-13.41) is 0.01 more than that, and ERPNext's set_total_amount_to_default_mop
//// then replaces every refund line of a POS return by that 0.01 on the default mode of payment:
//// the drawer was never debited and the customer was left with -13.39 owed to them.
const posSettingsStore = usePOSSettingsStore();

// Use rate_with_tax (includes tax) for accurate refund calculation
//// Neoffice — a block body now, to round the total below (see the note above).
//// Neoffice — the refund is what the sale cost, not the price of its goods: a sale that spent a gift card (or took any discount
//// on the invoice) was paid less than its goods, and its return gives back the same. Each line carries its part of that
//// discount (`invoice_discount_per_unit`, worked out by the server with the rule the credit note applies, return_discount.py);
//// the credit note takes it by itself, so that nothing is sent. Without it the till refunded the whole goods in cash and the
//// card was credited again.
const returnDiscount = computed(() =>
	roundCurrency(
		selectedItems.value.reduce(
			//// Neoffice — the discount of the returned quantity, per unit (see the note above)
			(sum, item) => sum + item.return_qty * (item.invoice_discount_per_unit || 0),
			0
		)
	)
);

const returnTotal = computed(() => {
	const total = roundCurrency(
		selectedItems.value.reduce(
			(sum, item) =>
				//// Neoffice — rounded as the credit note rounds it, a negative amount (roundGivenBack, 28.12.2026)
				sum + roundGivenBack(item.return_qty * (item.rate_with_tax || item.rate)),
			0
			//// Neoffice — less the part of the sale's discount these lines carry (returnDiscount above)
		) - returnDiscount.value
	);
	//// Neoffice — the till's cash rounding, as on the sale (see the note above returnTotal), of the credit note's negative amount
	return posSettingsStore.disableRoundedTotal ? total : roundGivenBack(total, (value) => roundCurrency(roundTotal(value)));
});

//// Neoffice — what is left to give back in money once the points took their part. Upstream refunds `returnTotal`: it is replaced by this wherever the
//// window speaks of money, and stays the value of the goods (25.12.2026).
const moneyTotal = computed(() =>
	roundCurrency(Math.max(0, returnTotal.value - pointsAmount.value))
);

const totalPaymentAmount = computed(() =>
	roundCurrency(
		refundPayments.value.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0)
	)
);

//// Neoffice — see the watcher of moneyTotal
const weightOfMode = ref({});
const isTheDrawers = (mode) =>
	paymentMethods.value.some((method) => method.mode_of_payment === mode && method.type === "Cash");

const maxRefundableAmount = computed(() => {
	if (!originalInvoice.value) return 0;
	if (!isPartiallyPaid.value && !isOriginalCreditSale.value) return moneyTotal.value; //// Neoffice — see moneyTotal

	const grandTotal = Math.abs(originalInvoice.value.grand_total) || 1;
	const returnRatio = returnTotal.value / grandTotal;
	return roundCurrency(Math.min(moneyTotal.value, originalPaidAmount.value * returnRatio)); //// Neoffice — see moneyTotal
});

//// Neoffice — what a return « on account » gives the customer, as the server counts it (open_credit_of_return): what is taken back first
//// comes off what is still owed on the sale, whole and not in proportion as a refund in cash. The window announced the total of the return:
//// 100.00 where a sale with 70.00 owed on it credits 30.00 (25.12.2026). What goes back as points is not credited either: see moneyTotal.
const creditedAmount = computed(() =>
	roundCurrency(Math.max(0, moneyTotal.value - Math.max(0, originalOutstandingAmount.value)))
);

// Amount that goes toward credit balance (for partially paid invoices)
const creditAdjustmentAmount = computed(() =>
	isPartiallyPaid.value
		? roundCurrency(
				Math.max(
					0,
					moneyTotal.value - //// Neoffice — see moneyTotal
						//// Neoffice — on account, see creditedAmount
						(addToCustomerCredit.value
							? creditedAmount.value
							: maxRefundableAmount.value)
				)
		  )
		: 0
);

// Summary display helpers for the Return Summary section
const showPartialBreakdown = computed(() => isPartiallyPaid.value && !isOriginalCreditSale.value);
//// Neoffice — a return on account refunds nothing: its summary says what is credited (upstream: « Cash Refund: », with the part of a refund in cash)
const creditsTheAccount = computed(
	() => addToCustomerCredit.value && !isOriginalCreditSale.value && !allInPoints.value
);
const summaryRefundAmount = computed(() => {
	if (paidNothing.value) return cardAmount.value; //// Neoffice — see `paidWithCard`
	if (isOriginalCreditSale.value) return returnTotal.value; //// Neoffice — what comes off the account (28.12.2026)
	if (creditsTheAccount.value) return creditedAmount.value;
	return showPartialBreakdown.value ? maxRefundableAmount.value : moneyTotal.value; //// Neoffice — see moneyTotal
});

//// Neoffice — see moneyTotal
const allInPoints = computed(() => pointsAmount.value > 0 && moneyTotal.value < 0.01);
const moneyIsChosen = computed(
	() => !isOriginalCreditSale.value && !addToCustomerCredit.value && !allInPoints.value && !paidNothing.value
);
//// Neoffice — while the server has not said the points, no amount of money is shown: the whole price would be handed over (25.12.2026)
const moneyIsUnknown = computed(() => Boolean(pointsState.value || cardState.value)); //// Neoffice — nor while it has not said what the card has back
const pointsAreSaid = computed(() => pointsAmount.value > 0 || Boolean(pointsState.value));

const canCreateReturn = computed(() => {
	const hasSelectedItems = selectedItems.value.length > 0;
	if (!hasSelectedItems || !hasOpenShift.value) return false;
	//// Neoffice — the money to give back is not known yet (25.12.2026)
	if (moneyIsUnknown.value) return false;
	// Credit sale returns and "add to customer credit" returns don't need payment validation
	if (isOriginalCreditSale.value || addToCustomerCredit.value || paidNothing.value) return true; //// Neoffice — see `paidNothing`

	const payments = refundPayments.value;
	if (isPartiallyPaid.value) {
		if (!payments.length) return true;
		const hasValidPayments = payments.every(
			(payment) => payment.mode_of_payment && payment.amount >= 0
		);
		return (
			hasValidPayments &&
			Math.abs(totalPaymentAmount.value - maxRefundableAmount.value) < 0.01
		);
	}

	//// Neoffice — everything goes back as points: no money, no way to give it (25.12.2026)
	if (allInPoints.value) return true;
	if (!payments.length) return false;
	const hasValidPayments = payments.every(
		(payment) => payment.mode_of_payment && payment.amount > 0
	);
	return hasValidPayments && Math.abs(totalPaymentAmount.value - moneyTotal.value) < 0.01; //// Neoffice — see moneyTotal
});

//// Neoffice — the part of the points follows what is chosen (25.12.2026)
const chosenLines = computed(() =>
	paidWithPoints.value || paidWithCard.value
		? selectedItems.value.map((item) => ({
				sales_invoice_item: item.name,
				qty: item.return_qty,
		  }))
		: []
);
const askForThePoints = (again = false) =>
	followPoints(originalInvoice.value?.name, paidWithPoints.value ? chosenLines.value : [], again);
//// Neoffice — and the part of the card
const askForTheCard = (again = false) =>
	followCard(originalInvoice.value?.name, paidWithCard.value ? chosenLines.value : [], again);
watch(chosenLines, () => {
	askForThePoints();
	askForTheCard();
});

// Auto-populate payment amounts when return total changes: a single row takes it
// all, rows from the original invoice share it as the customer paid
//// Neoffice — `moneyTotal`: upstream watches the value of the goods. And upstream does nothing while its list of invoices is not open behind this window, which it never is when
//// one comes from the history: the whole ticket stayed proposed, 80.00 for a dish of 23.40 (28.12.2026)
watch(moneyTotal, () => shareOut());
function shareOut(newTotal = moneyTotal.value) {
	if (!returnModal.visible || isOriginalCreditSale.value) return;
	//// Neoffice — the euros and the francs that complete them are one payment: the single row upstream speaks of (asked on 2026-12-24)
	const rows = inTheCompanysMoney(refundPayments.value, saleCurrency.value);
	if (!rows.length || newTotal <= 0) return;
	const weights = rows.map((row) => row.weight ?? weightOfMode.value[row.mode_of_payment] ?? 0);
	if (rows.length > 1 && !weights.some((weight) => weight > 0)) return;

	//// Neoffice — new rows, turned into the currency again when this refund gives it back (upstream writes in the rows)
	const inCash = rows.map((row) => isTheDrawers(row.mode_of_payment));
	const shares = refundInCoins(splitRefund(maxRefundableAmount.value, weights), weights, inCash); //// Neoffice — no coin under 5 centimes (27.12.2026)
	takeRows(rows.map((row, index) => ({ ...row, amount: shares[index] })));
}

//// Neoffice — a sale paid in another currency (asked on 2026-12-24): its refund starts as the till's setting says, and the cashier may take the other
//// money, or another amount of it; the rules are utils/currencyRefund.js.
function takeRows(rows) {
	refundPayments.value =
		saleCurrency.value && refundInCurrency.value ? inTheCurrency(rows, saleCurrency.value) : rows;
}

//// Neoffice — see takeRows
function takeTheOtherMoney(wanted) {
	refundInCurrency.value = wanted;
	takeRows(inTheCompanysMoney(refundPayments.value, saleCurrency.value));
}

//// Neoffice — see takeRows: a mode chosen for a refund in another currency
function chooseMode(index, mode) {
	refundPayments.value = withMode(refundPayments.value, saleCurrency.value, index, mode);
	if (saleCurrency.value) refundInCurrency.value = refundPayments.value.some((row) => row.drawer_currency);
}

//// Neoffice — see takeRows: what a row shows is what leaves the drawer
const amountOf = (payment) =>
	Number(payment.drawer_currency ? payment.drawer_amount : payment.amount) || 0;

//// Neoffice — a till without coins of that currency goes from note to note (see takeRows)
const stepOf = (payment) =>
	payment.drawer_currency && !saleCurrency.value.with_coins
		? notesOf(payment.drawer_currency)[0] / 100
		: 1;

function shownAmount(payment, index) {
	if (moneyIsUnknown.value) return "…"; //// Neoffice — see moneyIsUnknown
	return typedAmount.value?.index === index
		? typedAmount.value.text
		: amountOf(payment).toFixed(2);
}

//// Neoffice — see takeRows: an amount typed in the other money
function setAmount(index, amount) {
	const payment = refundPayments.value[index];
	if (!payment.drawer_currency) {
		payment.amount = amount;
		return;
	}
	const total = isPartiallyPaid.value ? maxRefundableAmount.value : moneyTotal.value; //// Neoffice — see moneyTotal
	refundPayments.value = withNotes(refundPayments.value, saleCurrency.value, amount, total);
}

//// Neoffice — see takeRows: the amount as it is being typed, before it is an amount
function startTyping(index, field) {
	typedAmount.value = { index, text: field.value };
	field.select();
}

//// Neoffice — see startTyping; a comma is a point
function typeAmount(index, text) {
	typedAmount.value = { index, text };
	setAmount(index, Number.parseFloat(text.replace(",", ".")) || 0);
}

//// Neoffice — see takeRows: what the button says is given back, in its money
const refundSaid = computed(() =>
	sayTheRefund(refundPayments.value, saleCurrency.value, props.currency)
);

// Methods
function extractErrorMessage(error, fallbackMessage = __("Failed to create return invoice")) {
	if (!error) return fallbackMessage;
	if (error.messages?.length) return error.messages.join(", ");

	if (error._server_messages) {
		try {
			const serverMessages = JSON.parse(error._server_messages);
			const firstMessage = serverMessages[0] && JSON.parse(serverMessages[0]);
			if (firstMessage?.message) return firstMessage.message;
		} catch (parseError) {
			// Ignore JSON parse errors, continue to other extraction methods
		}
	}

	if (typeof error.exc === "string") {
		const validationMatch = error.exc.match(/ValidationError: (.+?)\\n/);
		if (validationMatch) return validationMatch[1];
	}

	if (error.httpStatusText && error.httpStatusText !== "Expectation Failed")
		return error.httpStatusText;
	if (error.message && error.message !== "ValidationError") return error.message;
	return fallbackMessage;
}

function openErrorDialog(message, title = __("Validation Error")) {
	Object.assign(errorDialog, { visible: true, title, message });
}

function closeErrorDialog() {
	errorDialog.visible = false;
}

//// Neoffice — a quantity is what is left to bring back, or less; none puts the line out (upstream puts one back, which is not what was typed). Rounded as the credit note
//// rounds it, before it is held to what is left: 0.3333 typed at 1000.00 showed 333.30 where the note gives 333.00. Upstream rounds to six decimals, and after (29.12.2026)
function normalizeItemQuantity(item) {
	const most = Number(item.quantity) || 0;
	const asked = roundQuantity(Number(item.return_qty));
	item.return_qty = Number.isFinite(asked) ? Math.min(Math.max(0, asked), most) : Math.min(1, most);
	if (!item.return_qty) item.selected = false;
}
function typeReturnQuantity(item, typed) {
	item.return_qty = Number.parseFloat(String(typed).replace(",", "."));
	//// Neoffice — a unit that cannot be cut comes back whole, and the window says so: the server refused the half after the amount had been shown (29.12.2026)
	if (item.comes_back_whole && !Number.isInteger(item.return_qty) && item.return_qty > 0) {
		item.return_qty = Math.max(1, Math.floor(item.return_qty));
		showWarning(__("{0} cannot be given back in part.", [item.item_name]));
	}
	normalizeItemQuantity(item); //// Neoffice — once typed, as upstream does on « change »
}

function validateSelectedItems() {
	const invalidItems = selectedItems.value.filter((item) => item.return_qty > item.quantity);
	if (!invalidItems.length) return true;

	invalidItems.forEach(normalizeItemQuantity);
	const errorDetails = invalidItems
		.map((item) => __("{0}: maximum {1}", [item.item_name || item.item_code, item.quantity]))
		.join("\n");
	const errorMessage = __("Adjust return quantities before submitting.\n\n{0}", [errorDetails]);
	submitError.value = errorMessage;
	openErrorDialog(errorMessage);
	return false;
}

function addPaymentRow() {
	refundPayments.value.push({ mode_of_payment: "", amount: 0 });
}

function removePaymentRow(paymentIndex) {
	refundPayments.value.splice(paymentIndex, 1);
}

/**
 * Cross-branch return — frontend safety net (Layer 2).
 *
 * Pre-fills refund payment rows from the original invoice's payments.
 * The backend (prepare_return_invoice) already remaps foreign payment modes
 * by type (Cash→Cash, Bank→Bank) via _remap_foreign_payment_modes. This
 * function provides a second line of defense: if a mode in the original
 * invoice doesn't exist in the current POS profile's paymentMethods, it
 * falls back to the profile's default (first) mode.
 *
 * Timing:
 *   - Called from fetchInvoiceResource.onSuccess (may run before
 *     paymentMethods are loaded from the async profile fetch).
 *   - If paymentMethods is empty, we skip the remap and trust the
 *     backend's remapped values. loadPaymentMethodsResource.onSuccess
 *     will re-call this function once methods are available.
 *
 * The payment mode dropdown (<select>) only shows modes from the current
 * profile's paymentMethods. A foreign mode would appear as an unselectable
 * value, so this remap also ensures the dropdown works correctly.
 */
function initializePaymentsFromInvoice() {
	if (isOriginalCreditSale.value || paidNothing.value) { //// Neoffice — see `paidNothing`
		refundPayments.value = [];
		return;
	}

	const defaultMode = paymentMethods.value[0]?.mode_of_payment || "";

	const invoicePayments = (originalInvoice.value?.payments || []).filter(
		(payment) => Math.abs(Number(payment.amount) || 0) > 0
	);
	//// Neoffice — ours kept: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
	if (invoicePayments.length) {
		// Only remap when paymentMethods are loaded. When null (not yet loaded),
		// the backend has already remapped via _remap_foreign_payment_modes,
		// so the modes are safe to use as-is.
		const currentModes = paymentMethods.value.length
			? new Set(paymentMethods.value.map((m) => m.mode_of_payment))
			: null;

		//// Neoffice — the rows go through takeRows, which puts them in the currency of the sale when the till says so (asked on 2026-12-24)
		const rows = invoicePayments.map((payment) => ({
			mode_of_payment:
				currentModes && !currentModes.has(payment.mode_of_payment)
					? defaultMode
					: payment.mode_of_payment,
			//// Neoffice — ours kept: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
			amount: 0, //// Neoffice — nothing is given back yet: shareOut() writes the amounts as the lines are tapped (28.12.2026)
			// What this mode still has to refund: its share of the refund (D-R3-03)
			weight: refundWeight(payment),
		}));
		//// Neoffice — kept by mode too: a row turned into the currency of the sale and back is a new row (utils/currencyRefund.js)
		weightOfMode.value = Object.fromEntries(rows.map((row) => [row.mode_of_payment, row.weight]));
		//// Neoffice — in the currency of the sale when the till refunds in it (asked on 2026-12-24)
		takeRows(rows);
	} else {
		refundPayments.value = [
			{
				mode_of_payment: defaultMode,
				//// Neoffice — ours kept: return_discount.py and the dialog share out a refund; upstream's server-side cap and rounding of a refund are not taken
				amount: 0,
			},
		];
	}
}

// Resource for checking invoice return validity (defined early for use in helpers)
const checkInvoiceValidityResource = createResource({
	url: "pos_next.api.invoices.check_invoice_return_validity",
	auto: false,
});

/**
 * Shared validity handler - processes validity response and shows appropriate UI
 * Returns true if invoice is valid, false otherwise
 */
function handleValidityResponse(validity) {
	if (validity.valid) return true;

	if (validity.error_type === "return_period_expired") {
		Object.assign(returnExpiredDialog, {
			invoiceName: validity.invoice_name,
			invoiceDate: validity.invoice_date,
			daysSince: validity.days_since,
			allowedDays: validity.allowed_days,
			visible: true,
		});
	} else if (validity.error_type === "not_found") {
		showError(validity.message || __("Invoice not found"));
	} else {
		showError(validity.message || __("Cannot process return for this invoice"));
	}
	return false;
}

//// Neoffice — upstream's openReturnModal is gone with its list: a ticket is always checked first (28.12.2026)
/**
 * Check validity and open return modal if valid
 * @param {string} invoiceName - Invoice name to check
 * @param {boolean} fallbackOnError - If true, opens modal directly on validity check error
 */
//// Neoffice — « Create a return » sets the invoice and opens the dialog in the same tick, so the two watchers above both
//// ask for it: the second ask of an invoice already being checked is dropped (maintenance#3625).
let invoiceBeingChecked = null;
async function checkValidityAndOpenModal(invoiceName, fallbackOnError = false) {
	if (invoiceBeingChecked === invoiceName) return;
	invoiceBeingChecked = invoiceName;
	returnModal.visible = true; //// Neoffice — the drawer takes the place of the tickets at once, its lines come when they are read (28.12.2026)
	const fetchTheTicket = () => fetchInvoiceResource.fetch({ invoice_name: invoiceName, pos_opening_shift: props.posOpeningShift });
	try {
		const validity = await checkInvoiceValidityResource.fetch({
			invoice_name: invoiceName,
		});
		//// Neoffice — refused: the reason is said over the list of the tickets
		if (handleValidityResponse(validity)) fetchTheTicket();
		else goBack();
	} catch (error) {
		console.error("Error checking invoice validity:", error);
		if (fallbackOnError) {
			// Fallback to direct open if validity check fails
			fetchTheTicket(); //// Neoffice — the drawer is open already
		} else {
			showError(__("Failed to check invoice"));
			goBack(); //// Neoffice
		}
	} finally {
		invoiceBeingChecked = null; //// Neoffice
	}
}

function closeReturnModal() {
	returnModal.visible = false;
	resetForm();
	// Notify parent that the return dialog is closed
	emit("update:modelValue", false);
}

//// Neoffice — « ← Tickets », Escape and « Cancel » go back to the list; the cross closes the whole window (28.12.2026). Not while a manager is asked for an approval over it.
function goBack() {
	if (awaitingAuthorization.value) return;
	closeReturnModal();
	emit("back");
}
function leave() {
	if (awaitingAuthorization.value) return;
	closeReturnModal();
	emit("leave");
}

function selectAllFilteredItems() {
	filteredReturnItems.value.forEach((item) => {
		item.selected = true;
		item.return_qty = item.quantity;
	});
}

function deselectAllItems() {
	returnItems.value.forEach((item) => {
		item.selected = false;
		item.return_qty = 0; //// Neoffice — see returnItems
	});
}

function toggleItemSelection(item) {
	item.selected = !item.selected;
	//// Neoffice — one comes back, the others are asked for (upstream: all of them); what is weighed comes back whole (28.12.2026)
	if (item.selected) item.return_qty = Number.isInteger(Number(item.quantity)) ? 1 : item.quantity;
	else item.return_qty = 0;
}

function handleKeyboardShortcuts(event) {
	if (!returnModal.visible) return;

	const isModifierPressed = event.ctrlKey || event.metaKey;

	// Ctrl/Cmd+A selects all filtered items (respects search filter)
	if (isModifierPressed && event.key === "a") {
		event.preventDefault();
		selectAllFilteredItems();
	}
	if (
		isModifierPressed &&
		event.key === "Enter" &&
		canCreateReturn.value &&
		!isSubmitting.value
	) {
		event.preventDefault();
		handleCreateReturn();
	}
	//// Neoffice — Escape is the drawer's (goBack)
}

const roundQuantity = (quantity) => Math.round(quantity * 1000) / 1000; //// Neoffice — 1.35 - 1 is 0.35, not 0.3500000000000001
function incrementReturnQuantity(item) {
	item.return_qty = Math.min(item.quantity, roundQuantity(item.return_qty + 1)); //// Neoffice — never past what is left (2 of 2.35, then 2.35)
}

function decrementReturnQuantity(item) {
	//// Neoffice — the last one put back puts the line out (upstream stops at one)
	item.return_qty = Math.max(0, roundQuantity(item.return_qty - 1));
	if (!item.return_qty) item.selected = false;
}

async function handleCreateReturn() {
	// awaitingAuthorization: a second press while the manager's approval is open would start a
	// second approval and a second return
	if (!canCreateReturn.value || isSubmitting.value || awaitingAuthorization.value) return;
	if (!hasOpenShift.value) {
		const message = __("Open a shift before creating a return invoice.");
		submitError.value = message;
		openErrorDialog(message);
		return;
	}

	if (!validateSelectedItems()) {
		return;
	}

	submitError.value = "";

	const returnAgainst = preparedReturnDoc.value?.return_against || originalInvoice.value?.name;
	const action = returnAgainst ? "Sales Invoice Return" : "Sales Return Without Invoice";

	authorizationToken.value = null;
	awaitingAuthorization.value = true;
	let grant;
	try {
		grant = await requireAuthorization(action, {
			pos_profile: props.posProfile,
			return_against: returnAgainst,
			customer: preparedReturnDoc.value?.customer || originalInvoice.value?.customer,
			amount: returnTotal.value,
		});
	} finally {
		awaitingAuthorization.value = false;
	}

	if (!grant) return;

	if (!originalInvoice.value) {
		openErrorDialog(
			__("This return was closed before authorization completed. Please start again.")
		);
		return;
	}

	authorizationToken.value = grant.grant_token || null;
	isSubmitting.value = true;

	try {
		await submitReturnOnce();
	} catch (error) {
		let failure = error;

		if (isAuthorizationError(failure) && !authorizationToken.value) {
			try {
				const retryGrant = await requireAuthorization(
					action,
					{
						pos_profile: props.posProfile,
						return_against: returnAgainst,
						customer:
							preparedReturnDoc.value?.customer || originalInvoice.value?.customer,
						amount: returnTotal.value,
					},
					{ force: true }
				);

				if (!retryGrant) return;
				if (retryGrant.grant_token) {
					authorizationToken.value = retryGrant.grant_token;
					await submitReturnOnce();
					return;
				}
			} catch (retryError) {
				failure = retryError;
			}
		}

		console.error("Caught error in handleCreateReturn:", failure);
		if (!submitError.value) {
			const errorMsg = extractErrorMessage(failure);
			submitError.value = errorMsg;
			openErrorDialog(errorMsg);
		}
	} finally {
		isSubmitting.value = false;
		authorizationToken.value = null;
	}
}

//// Neoffice — the database undid it whole for another request's sake: it is sent again by itself, as a sale is, where the cashier read « Deadlock found when trying to get lock » and had to press
//// again (31.12.2026). The same key goes with it each time, so the site books it once; it refuses in other words a return whose card was already asked for (invoices._before_it_is_sent_again).
async function submitReturnOnce() {
	const result = await retryOnDeadlock(() => createReturnResource.submit(), {
		onRetry: (attempt) => console.warn(`The database undid the return (attempt ${attempt}); sent again`),
	});

	if (result && result.exc) {
		throw result;
	}
	return result;
}

function resetForm() {
	returnRequests.reset(); // a new return, a new key
	// Reset invoice and return document state
	originalInvoice.value = null;
	preparedReturnDoc.value = null;
	returnItems.value = [];
	returnReason.value = "";
	refundPayments.value = [];
	weightOfMode.value = {}; //// Neoffice — see the watcher of moneyTotal
	//// Neoffice — see `saleCurrency`
	saleCurrency.value = null;
	refundInCurrency.value = false;
	typedAmount.value = null;

	// Reset list and search state
	itemSearchFilter.value = "";
	//// Neoffice — see their declaration
	askReason.value = false;
	forgetTheWays();

	// Reset submission state
	submitError.value = "";
	isSubmitting.value = false;

	// Reset modal/dialog state
	returnModal.visible = false;
	errorDialog.visible = false;
	errorDialog.message = "";

	// Reset payment tracking state
	isOriginalCreditSale.value = false;
	isPartiallyPaid.value = false;
	originalPaidAmount.value = 0;
	originalOutstandingAmount.value = 0;
	//// Neoffice — see `paidWithPoints`
	paidWithPoints.value = 0;
	forgetPoints();
	//// Neoffice — see `paidWithCard`
	paidWithCard.value = null;
	paidNothing.value = false;
	forgetCard();

	// Reset customer credit option
	addToCustomerCredit.value = false;
}

// Date formatter instance (reused for performance)
const dateFormatter = new Intl.DateTimeFormat(DEFAULT_LOCALE, DATE_FORMAT_OPTIONS);

function formatDate(dateStr) {
	if (!dateStr) return "";
	return dateFormatter.format(new Date(dateStr));
}

//// Neoffice — what the drawer says and how the refund is given back are a file of their own (useRefundCard.js, 28.12.2026): it reads this window's refs and writes in its rows
const { refund, caption, eyebrow, everythingComesBack, whyNot, createLabel, rememberTheWays, forgetTheWays } = useRefundCard(
	{
		originalInvoice, returnItems, selectedItems, returnTotal, returnDiscount, moneyTotal, maxRefundableAmount, creditAdjustmentAmount, summaryRefundAmount, totalPaymentAmount,
		isPartiallyPaid, isOriginalCreditSale, creditsTheAccount, allInPoints, moneyIsChosen, moneyIsUnknown, canCreateReturn, hasOpenShift, isSubmitting,
		refundPayments, paymentMethods, saleCurrency, refundInCurrency, addToCustomerCredit, refundSaid, pointsAreSaid, pointsSaid, pointsAmount, pointsState,
		paidWithCard, paidNothing, cardAmount, cardHolds, cardState, askForTheCard, //// Neoffice — see `paidWithCard`
		amountOf, stepOf, setAmount, takeRows, initializePaymentsFromInvoice, shareOut, askForThePoints, chooseMode, addPaymentRow, removePaymentRow,
		shownAmount, typeAmount, startTyping, stopTyping: () => (typedAmount.value = null), takeTheOtherMoney,
	},
	{ getPicked: () => props.preselectedInvoice, getCurrency: () => props.currency, formatDate }
);
</script>

<style scoped>
/* //// Neoffice — a line measures the room it has, not the window's: the card takes a part of it */
.refund-lines {
	container-type: inline-size;
}
</style>
