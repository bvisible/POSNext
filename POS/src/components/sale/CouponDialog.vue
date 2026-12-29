<!--
  BVISIBLE-FORK divergence markers vs upstream BrainWise-DEV/POSNext.
  Each line corresponds to a logical block of fork-specific change in this file.
  Grep the sha7 to find the originating commit via `git log`.
  //// Neoffice — upstream applies a coupon: a percentage or an amount off the subtotal. A gift
  //// card is different money — already paid, spendable over several visits — so this dialog
  //// also lists the customer's cards with their balance, caps the discount at the net total
  //// AFTER pricing rules (capping on the subtotal over-credited the card and the server then
  //// refused the invoice) and shows what stays on the card (ce505902, 2026-01-12; 8e06bb9c,
  //// 2026-01-16 "calculate discount on net total after pricing rules").
  //// implement gift card API, splitting logic, and frontend components — ce50590 + 458d81a (+1 more)
  //// remove BrainWise branding, add restaurant mode, and code formatting — 458d81a + 8e06bb9
  //// calculate discount on net total after pricing rules — 8e06bb9 + 3890e67
-->
<template>
	<Dialog v-model="show" :options="{ title: __('Coupon'), size: 'md' }">
		<template #body-content>
			<div class="flex flex-col gap-4">
				<!-- Info Banner -->
				<div class="bg-blue-50 border border-blue-200 rounded-lg p-3">
					<div class="flex items-start gap-2">
						<svg
							class="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5"
							fill="currentColor"
							viewBox="0 0 20 20"
						>
							<path
								fill-rule="evenodd"
								d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z"
								clip-rule="evenodd"
							/>
						</svg>
						<div class="flex-1">
							<p class="text-xs font-medium text-blue-900">
								{{ __("Have a coupon code?") }}
							</p>
							<p class="text-xs text-blue-700 mt-0.5">
								{{ __("Enter your promotional or gift card code below") }}
							</p>
						</div>
					</div>
				</div>

				<!-- PN-130: Friends & Family customer — discounts are never combined -->
				<div
					v-if="fnfEligible && !appliedDiscount"
					class="bg-pink-50 border border-pink-200 rounded-lg p-3"
					data-testid="coupon-fnf-hint"
				>
					<p class="text-xs text-pink-800">
						{{
							__(
								"Friends & Family customer ({0}%). Only the better discount applies — coupon or Friends & Family, never both.",
								[fnfPercentText]
							)
						}}
					</p>
				</div>

				<!-- //// Neoffice — the codes of the shop on this sale, with what the server said of each: applied, or why not. -->
				<div v-if="shopCodes.length" class="flex flex-col gap-2" data-testid="coupon-shop-codes">
					<div
						v-for="row in shopCodes"
						:key="row.code"
						class="flex items-center justify-between gap-2 rounded-lg border p-2 text-start"
						:class="row.applied ? 'border-green-200 bg-green-50' : 'border-amber-200 bg-amber-50'"
						:data-testid="'coupon-shop-code-' + row.code"
					>
						<div class="flex-1">
							<p class="text-sm font-medium text-gray-900">{{ row.code }}</p>
							<p class="text-xs text-gray-700">
								{{ row.applied ? __("Applied") : row.message || __("Checking…") }}
							</p>
						</div>
						<Button variant="ghost" @click="emit('shop-code-removed', row.code)">
							{{ __("Remove") }}
						</Button>
					</div>
				</div>

				<!-- Coupon Code Input -->
				<div v-if="!appliedDiscount">
					<label class="block text-sm font-medium text-gray-700 mb-2 text-start">
						{{ __("Coupon Code") }}
					</label>
					<div class="flex gap-2">
						<Input
							v-model="couponCode"
							type="text"
							:placeholder="__('ENTER-CODE-HERE')"
							class="flex-1 uppercase"
							@keyup.enter="applyCoupon"
							:disabled="applying"
						/>
						<!-- //// Neoffice — the button said nothing but a check mark, so a cashier did not -->
						<!-- //// see how to apply the code (only Enter did it): it now reads "Apply". -->
						<Button
							@click="applyCoupon"
							:loading="applying"
							theme="blue"
							variant="solid"
							class="flex-shrink-0"
							:aria-label="__('Apply')"
						>
							{{ __("Apply") }}
						</Button>
					</div>
					<p class="text-xs text-gray-500 mt-1">{{ __("Code is case-insensitive") }}</p>
				</div>

				<!-- My Gift Cards -->
				<div v-if="giftCards.length > 0 && !appliedDiscount">
					<label class="block text-sm font-medium text-gray-700 mb-2 text-start">
						<div class="flex items-center gap-2">
							<svg
								class="w-4 h-4 text-purple-600"
								fill="currentColor"
								viewBox="0 0 20 20"
							>
								<path d="M4 4a2 2 0 00-2 2v1h16V6a2 2 0 00-2-2H4z" />
								<path
									fill-rule="evenodd"
									d="M18 9H2v5a2 2 0 002 2h12a2 2 0 002-2V9zM4 13a1 1 0 011-1h1a1 1 0 110 2H5a1 1 0 01-1-1zm5-1a1 1 0 100 2h1a1 1 0 100-2H9z"
									clip-rule="evenodd"
								/>
							</svg>
							<!-- //// Neoffice — upstream titled this "My Gift Cards": its POS Coupon gift cards -->
							<!-- //// always belonged to a customer. Ours are ERPNext Coupon Codes that can be -->
							<!-- //// issued anonymously (bearer cards sold over the counter), so what the list -->
							<!-- //// shows is not "mine" but what this till can accept (ce505902, 2026-01-12 -->
							<!-- //// "implement gift card API, splitting logic, and frontend components"). -->
							<span>{{ __("Available Gift Cards ({0})", [giftCards.length]) }}</span>
						</div>
					</label>
					<div class="flex flex-col gap-2 max-h-60 overflow-y-auto pe-1">
						<div
							v-for="card in giftCards"
							:key="card.coupon_code"
							@click="applyGiftCard(card)"
							class="bg-gradient-to-r from-purple-50 to-pink-50 border border-purple-200 rounded-lg p-3 cursor-pointer hover:shadow-md hover:border-purple-400 transition-all"
						>
							<div class="flex items-center justify-between">
								<div class="flex-1">
									<div class="flex items-center gap-2">
										<div
											class="w-8 h-8 bg-purple-100 rounded-full flex items-center justify-center"
										>
											<svg
												class="w-4 h-4 text-purple-600"
												fill="currentColor"
												viewBox="0 0 20 20"
											>
												<path
													d="M4 4a2 2 0 00-2 2v1h16V6a2 2 0 00-2-2H4z"
												/>
												<path
													fill-rule="evenodd"
													d="M18 9H2v5a2 2 0 002 2h12a2 2 0 002-2V9zM4 13a1 1 0 011-1h1a1 1 0 110 2H5a1 1 0 01-1-1zm5-1a1 1 0 100 2h1a1 1 0 100-2H9z"
													clip-rule="evenodd"
												/>
											</svg>
										</div>
										<div class="flex-1">
											<h4 class="text-sm font-bold text-gray-900">
												{{ card.coupon_code }}
											</h4>
											<!-- //// Neoffice — flag bearer cards. A gift card sold over the counter has no -->
											<!-- //// customer, and the cashier has to tell it apart from a card tied to the -->
											<!-- //// account being billed. Upstream's POS Coupon was always owned (ce505902). -->
											<p class="text-xs text-gray-600">
												{{ card.coupon_name }}
												<span v-if="!card.customer" class="text-purple-500"
													>({{ __("Anonymous") }})</span
												>
											</p>
										</div>
									</div>
								</div>
								<!-- //// Neoffice — show the remaining balance on the card. Upstream's POS Coupon was -->
								<!-- //// a fixed discount consumed whole; our gift cards keep a balance that survives -->
								<!-- //// the sale, so the cashier must see what is left before applying it (ce505902). -->
								<div class="flex items-center gap-2">
									<div class="text-end">
										<p class="text-sm font-bold text-purple-700">
											{{
												formatCurrency(
													card.balance ||
														card.gift_card_amount ||
														card.discount_amount
												)
											}}
										</p>
										<p class="text-xs text-gray-500">{{ __("Balance") }}</p>
									</div>
									<svg
										class="w-5 h-5 text-purple-600"
										fill="currentColor"
										viewBox="0 0 20 20"
									>
										<path
											fill-rule="evenodd"
											d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z"
											clip-rule="evenodd"
										/>
									</svg>
								</div>
							</div>
						</div>
					</div>
				</div>

				<!-- Applied Coupon Preview -->
				<div
					v-if="appliedDiscount"
					class="bg-green-50 border-2 border-green-500 rounded-lg p-4"
				>
					<div class="flex items-center gap-2 mb-3">
						<div
							class="w-8 h-8 bg-green-100 rounded-full flex items-center justify-center"
						>
							<svg
								class="w-5 h-5 text-green-600"
								fill="currentColor"
								viewBox="0 0 20 20"
							>
								<path
									fill-rule="evenodd"
									d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
									clip-rule="evenodd"
								/>
							</svg>
						</div>
						<!-- //// Neoffice — a gift card is not a coupon to the customer: it is money already -->
						<!-- //// paid. Both confirmations are worded per kind so what the cashier says at the -->
						<!-- //// counter matches what actually happened (ce505902, 2026-01-12). -->
						<!-- //// Neoffice — the heading below is worded per kind, gift card or coupon; see the note -->
						<!-- //// just above (ce505902, 2026-01-12). -->
						<h4 class="text-sm font-bold text-green-900">
							{{
								appliedDiscount.isGiftCard
									? __("Gift Card Applied!")
									: __("Coupon Applied Successfully!")
							}}
						</h4>
					</div>
					<div class="bg-white rounded-lg p-3">
						<div class="flex justify-between items-center mb-2">
							<!-- //// Neoffice — same split wording: "Gift Card Code" vs "Coupon Code" (ce505902). -->
							<span class="text-xs text-gray-600">{{
								appliedDiscount.isGiftCard
									? __("Gift Card Code")
									: __("Coupon Code")
							}}</span>
							<span class="text-sm font-bold text-gray-900">{{
								appliedDiscount.code
							}}</span>
						</div>
						<div class="flex justify-between items-center">
							<span class="text-xs text-gray-600">{{ __("Discount Amount") }}</span>
							<span class="text-lg font-bold text-green-600">
								-{{ formatCurrency(appliedDiscount.amount) }}
							</span>
						</div>
						<!-- //// Neoffice — gift-card splitting made visible: when the card is worth more than -->
						<!-- //// the bill, the surplus stays on the card. Upstream had no balance to show — its -->
						<!-- //// POS Coupon was spent whole — and showing the remainder here is what stops the -->
						<!-- //// customer believing the rest was lost (ce505902, 2026-01-12). -->
						<!-- Gift Card Balance Info -->
						<div
							v-if="appliedDiscount.isGiftCard && appliedDiscount.availableBalance"
							class="mt-2 pt-2 border-t border-gray-200"
						>
							<div class="flex justify-between items-center text-xs">
								<span class="text-gray-500">{{ __("Card Balance") }}</span>
								<span class="text-gray-700">{{
									formatCurrency(appliedDiscount.availableBalance)
								}}</span>
							</div>
							<div
								v-if="appliedDiscount.remainingBalance > 0"
								class="flex justify-between items-center text-xs mt-1"
							>
								<span class="text-purple-600">{{
									__("Remaining after purchase")
								}}</span>
								<span class="text-purple-700 font-medium">{{
									formatCurrency(appliedDiscount.remainingBalance)
								}}</span>
							</div>
						</div>
						<p
							v-if="appliedComparisonMessage"
							class="mt-2 text-xs text-pink-800"
							data-testid="coupon-applied-fnf-message"
						>
							{{ appliedComparisonMessage }}
						</p>
					</div>
				</div>

				<!-- PN-130: coupon not applied because a better discount exists -->
				<div
					v-if="comparisonMessage"
					class="bg-amber-50 border border-amber-200 rounded-lg p-3"
					role="status"
					data-testid="coupon-comparison-message"
				>
					<p class="text-xs font-semibold text-amber-900">
						{{ __("Coupon not applied") }}
					</p>
					<p class="text-xs text-amber-800 mt-0.5">{{ comparisonMessage }}</p>
				</div>

				<!-- Error Message -->
				<div v-if="errorMessage" class="bg-red-50 border border-red-200 rounded-lg p-3">
					<div class="flex items-start gap-2">
						<svg
							class="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5"
							fill="currentColor"
							viewBox="0 0 20 20"
						>
							<path
								fill-rule="evenodd"
								d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
								clip-rule="evenodd"
							/>
						</svg>
						<p class="text-xs text-red-800">{{ errorMessage }}</p>
					</div>
				</div>
			</div>
		</template>
		<template #actions>
			<div class="flex justify-between items-center w-full gap-2">
				<Button
					v-if="appliedDiscount"
					variant="subtle"
					theme="red"
					@click="removeDiscount"
					class="flex-shrink-0"
				>
					<template #prefix>
						<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M6 18L18 6M6 6l12 12"
							/>
						</svg>
					</template>
					{{ __("Remove") }}
				</Button>
				<div class="flex gap-2 ms-auto">
					<Button variant="subtle" @click="show = false">
						{{ __("Close") }}
					</Button>
				</div>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
import { isPromotionsAppInstalled, promoApi } from "@/utils/promoApi";
//// Neoffice — roundCurrency: the amount a gift card may cover is rounded to the cent (a subtraction left trailing digits in the discount field).
import { DEFAULT_CURRENCY, formatCurrency as formatCurrencyUtil, roundCurrency } from "@/utils/currency";
import { Button, Dialog, Input, createResource } from "frappe-ui";
import { computed, ref, watch } from "vue";
import { useInvoice } from "@/composables/useInvoice";
import { useToast } from "@/composables/useToast";
import { useLocale } from "@/composables/useLocale";
import { usePOSCartStore } from "@/stores/posCart";
import { call } from "@/utils/apiWrapper";
//// Neoffice — see its use (25.12.2026)
import { isNoAnswer } from "@/utils/noAnswer";
import { balanceOf } from "@/utils/offline/couponsWaiting"; //// Neoffice — see leftOf
import {
	COUPON_REASON_BETTER_DISCOUNT_EXISTS,
	discountTotalsBySource,
	LINE_SOURCE,
	pickLocalizedMessage,
} from "@/utils/friendsAndFamily";

// Get calculateDiscountAmount helper from composable
const { calculateDiscountAmount } = useInvoice();
// Errors show inline in the dialog only
//// Neoffice — showError and showWarning added: upstream v3.0.0 calls both (the refused-coupon and the "better discount"
//// paths of applyCoupon) but destructures only showSuccess, so a coupon the server refused raised a ReferenceError that
//// the catch below turned into "Failed to apply coupon", hiding the server's reason. Remove when upstream destructures them.
const { showSuccess, showError, showWarning } = useToast();

const props = defineProps({
	modelValue: Boolean,
	subtotal: {
		type: Number,
		required: true,
		//// Neoffice — netTotal added beside subtotal. A gift card is money already paid, so it
		//// must be capped by what is left to pay AFTER pricing rules, not by the raw cart
		//// subtotal: capping on the subtotal let the discount exceed the discounted price and
		//// the server refused the invoice (8e06bb9c, 2026-01-16 "calculate discount on net
		//// total after pricing rules"). The subtotal note was reworded to say it now serves
		//// regular coupons only.
		note: __("Cart subtotal BEFORE tax - used for regular coupon discount calculations"),
	},
	netTotal: {
		type: Number,
		required: true,
		note: __(
			"Net total AFTER pricing rules but BEFORE additional discount - used for gift card calculations"
		),
	},
	//// Neoffice — what the customer owes BEFORE the coupon, VAT included (the cart's amountDueBeforeAdditionalDiscount): the amount a
	//// gift card may cover. netTotal stands for it when a caller does not give it (the old behaviour).
	dueBeforeDiscount: {
		type: Number,
		default: null,
	},
	taxAmount: {
		type: Number,
		default: 0,
	},
	grandTotal: {
		type: Number,
		default: 0,
	},
	items: Array,
	posProfile: String,
	customer: String,
	company: String,
	currency: {
		type: String,
		default: DEFAULT_CURRENCY,
	},
	appliedCoupon: {
		type: Object,
		default: null,
	},
	//// Neoffice — the codes of the shop on this sale, each with what the server said of it ({ code, applied, message })
	shopCodes: {
		type: Array,
		default: () => [],
	},
	//// Neoffice — what the sales kept on this device leave of a coupon, which the site does not know (utils/offline/couponsWaiting.js, 29.12.2026): (coupon, code) => the coupon, or null
	leftOf: {
		type: Function,
		default: null,
	},
});

//// Neoffice — "shop-code": a code the shop knows was typed; "shop-code-removed": the cashier takes one off the sale.
const emit = defineEmits([
	"update:modelValue",
	"discount-applied",
	"discount-removed",
	"shop-code",
	"shop-code-removed",
]);

const show = ref(props.modelValue);
const couponCode = ref("");
const giftCards = ref([]);
const appliedDiscount = ref(null);
const applying = ref(false);
const errorMessage = ref("");
// PN-130: "better discount exists" explanation (amber, not an error).
const comparisonMessage = ref("");

const cartStore = usePOSCartStore();
const { locale } = useLocale();

// Friends & Family customers get the best-discount comparison (PN-128): the
// coupon is validated against the cart, and only applied when it beats F&F.
const fnfEligible = computed(() =>
	Boolean(
		cartStore.fnfEligibility?.eligible &&
			cartStore.targetDoctype !== "Sales Order" && // a Sales Order carries no F&F
			promoApi.applyFriendsAndFamilyDiscount()
	)
);
const fnfPercentText = computed(() =>
	String(Number(Number(cartStore.fnfEligibility?.discountPercentage || 0).toFixed(2)))
);
const appliedComparisonMessage = computed(() =>
	appliedDiscount.value?.fnf_message
		? pickLocalizedMessage(appliedDiscount.value.fnf_message, locale.value)
		: ""
);

/** Cart lines in the shape the promotions API expects (qty, price_list_rate, discount_source…). */
function buildCartPayload() {
	return cartStore.buildOfferEvaluationPayload({
		customer: props.customer,
		company: props.company,
	});
}

// Resource to load gift cards
const giftCardsResource = createResource({
	url: promoApi.getActiveCoupons(),
	makeParams() {
		return {
			customer: props.customer,
			company: props.company,
		};
	},
	auto: false,
	onSuccess(data) {
		giftCards.value = data?.message || data || [];
	},
});

// Validate the coupon. Cart lines are sent when posnext_promotions prices
// lines (develop #415 line-level coupons) and for F&F customers, so the
// server can compare the coupon with F&F / promotions (reason=better_discount_exists).
//// Neoffice — always sent: our server prices a coupon made for some articles on its lines, where it was taken off the whole cart (pos_next/coupon_lines.py, maintenance#4038).
async function validateCouponCode() {
	const params = {
		coupon_code: couponCode.value,
		customer: props.customer,
		company: props.company,
		pos_profile: props.posProfile || undefined,
		// Promotions drops F&F as a rival on a Sales Order.
		target_doctype: cartStore.targetDoctype,
	};
	params.items = JSON.stringify(cartStore.buildCouponItemsPayload()); //// Neoffice — see above
	return call(promoApi.validateCoupon(), params);
}

watch(
	() => props.modelValue,
	(val) => {
		show.value = val;
		if (val) {
			loadGiftCards();
			errorMessage.value = "";
			comparisonMessage.value = "";
			couponCode.value = "";
			// Sync with external state
			appliedDiscount.value = props.appliedCoupon;
		}
	}
);

watch(show, (val) => {
	emit("update:modelValue", val);
});

// Watch for external coupon removal
watch(
	() => props.appliedCoupon,
	(val) => {
		appliedDiscount.value = val;
	}
);

async function loadGiftCards() {
	//// Neoffice — the list holds only the chosen customer's own cards; with none chosen it is emptied,
	//// not left on the previous customer's (maintenance#4041).
	if (!props.customer || !props.company) {
		giftCards.value = [];
		return;
	}
	try {
		await giftCardsResource.reload();
	} catch (error) {
		console.error("Error loading gift cards:", error);
	}
}

function applyGiftCard(card) {
	couponCode.value = card.coupon_code;
	applyCoupon();
}

//// Neoffice — a code the customer gave when she booked online (24.12.2026) is applied by the page through this window, which stays closed: the same checks and the same discount as a code
//// the cashier types. Answers why it was refused, "" when it is on the sale.
async function applyCode(code) {
	couponCode.value = code;
	await applyCoupon();
	return errorMessage.value || comparisonMessage.value;
}

function getCouponBaseAmount(coupon) {
	//// Neoffice — « Grand Total » is what is owed with the VAT before any coupon, not the rounded total on screen, which
	//// already holds the coupon being replaced (maintenance#4038).
	if (coupon.apply_on === "Grand Total" && Number.isFinite(props.dueBeforeDiscount)) {
		return roundCurrency(props.dueBeforeDiscount);
	}
	const grandTotal = Number.parseFloat(props.grandTotal || 0);
	const taxAmount = Number.parseFloat(props.taxAmount || 0);
	const netTotal = Math.max(grandTotal - taxAmount, 0);

	return coupon.apply_on === "Grand Total" ? grandTotal : netTotal;
}

async function applyCoupon() {
	if (!couponCode.value.trim()) {
		errorMessage.value = __("Please enter a coupon code");
		return;
	}

	//// Neoffice — no "choose a customer" refusal: a gift card is a bearer card the cashier types or
	//// scans with no customer chosen, and the server decides (a coupon reserved to a customer is
	//// refused there when it does not match) (maintenance#4041).
	applying.value = true;
	errorMessage.value = "";
	comparisonMessage.value = "";

	try {
		// Only posnext_promotions prices cart lines (honouring excluded brands and already
		// discounted items); pos_next's validate_coupon takes no items.
		const linePriced = isPromotionsAppInstalled();
		const validationData = await validateCouponCode(); //// Neoffice — see above

		//// Neoffice — a code of the shop is priced by the server with the cart (the same discount the web cart and the desk give): it joins the sale, nothing is computed here.
		if (validationData?.shop_code) {
			if (!validationData.valid) {
				errorMessage.value = validationData.message || __("The coupon code you entered is not valid");
				showError(errorMessage.value);
				return;
			}
			emit("shop-code", validationData.shop_code);
			couponCode.value = "";
			return;
		}

		if (!validationData || !validationData.valid) {
			if (showBetterDiscountMessage(validationData)) return;
			errorMessage.value =
				pickLocalizedMessage(validationData, locale.value) ||
				__("The coupon code you entered is not valid");
			return;
		}

		//// Neoffice — see leftOf
		const left = props.leftOf ? await props.leftOf(validationData.coupon, couponCode.value) : validationData.coupon;
		if (!left) {
			errorMessage.value = __("This code is on a sale kept on this device, which the site does not have yet.");
			return;
		}

		if (fnfEligible.value) {
			await applyCouponAgainstFriendsAndFamily(validationData.coupon);
			return;
		}

		const coupon = validationData.coupon;
		//// Neoffice — a coupon of ours made for some articles comes back with its lines too (maintenance#4038)
		if (linePriced || validationData.line_updates) {
			applyLineCoupon(coupon, validationData);
			return;
		}
		//// Neoffice — a validated coupon can now be a gift card. Upstream had a single kind
		//// (its own POS Coupon); we route ERPNext Coupon Code plus the gift-card flag through
		//// the same validation endpoint, so the kind is decided once here (ce505902, 2026-01-12).
		const isGiftCard = coupon.coupon_type === "Gift Card" || coupon.is_gift_card;
		const baseAmount = getCouponBaseAmount(coupon);

		// Check minimum amount on the configured coupon base
		if (coupon.min_amount && baseAmount < coupon.min_amount) {
			errorMessage.value = __("This coupon requires a minimum purchase of {0}", [
				formatCurrency(coupon.min_amount),
			]);
			return;
		}

		//// Neoffice — two ways to compute a discount where upstream had one. A gift card is
		//// prepaid money: the discount is the card BALANCE capped at netTotal (what is left to
		//// pay after pricing rules) and the surplus stays on the card for the next sale. A
		//// regular coupon keeps upstream's percentage/amount computation on the subtotal
		//// (ce505902, 2026-01-12 "implement gift card API, splitting logic"; the netTotal
		//// capping is the fix of 8e06bb9c, 2026-01-16).
		let discountAmount = 0;
		let availableBalance = 0;
		let remainingBalance = 0;
		let capped = false;

		//// Neoffice — what a card may cover is what the customer owes WITH the VAT: the card is money already paid. It was capped on
		//// netTotal, and then clamped again by the cart on the grand total minus the tax (base_amount below), so a card worth more
		//// than the sale left the VAT of the sale to pay (a 150.00 card on a 76.60 sale left 5.75, the VAT rounded to the 0.05).
		const giftCardCeiling = Number.isFinite(props.dueBeforeDiscount)
			? roundCurrency(props.dueBeforeDiscount)
			: props.netTotal;

		if (isGiftCard) {
			// Gift card: use balance as discount, cap at what the customer owes (after pricing rules, VAT included)
			// This is critical: gift card discount must be based on the ACTUAL amount to pay
			// after pricing rules have been applied, not the original subtotal
			//// Neoffice — less what the sales kept on this device take of it (see leftOf)
			availableBalance = balanceOf(left);
			//// Neoffice — capped on what the customer owes with the VAT (giftCardCeiling above), not on netTotal; the surplus stays on the card.
			discountAmount = Math.min(availableBalance, giftCardCeiling);
			remainingBalance = roundCurrency(availableBalance - discountAmount);
		} else {
			//// Neoffice — priced on the coupon's own base, no longer on the subtotal, which has no VAT on a till pricing
			//// without it (maintenance#4038).
			// Regular coupon: calculate based on discount type
			const discountObj = {
				percentage: coupon.discount_type === "Percentage" ? coupon.discount_percentage : 0,
				amount: coupon.discount_type === "Amount" ? coupon.discount_amount : 0,
			};
			//// Neoffice — on the coupon's base (maintenance#4038)
			discountAmount = calculateDiscountAmount(discountObj, baseAmount);

			// Apply maximum discount limit if specified
			//// Neoffice — upstream develop's `capped` flag kept: a capped percentage coupon is
			//// applied as a fixed amount (see appliedDiscount below), never recomputed uncapped.
			capped = Boolean(coupon.max_amount && discountAmount > coupon.max_amount);
			if (capped) {
				discountAmount = coupon.max_amount;
			}
		}

		//// Neoffice — upstream clamped everything to baseAmount. A gift card must clamp to
		//// netTotal instead: clamping a card to the pre-pricing-rule base let it exceed the
		//// amount actually due and the invoice was rejected (8e06bb9c, 2026-01-16 "calculate
		//// discount on net total after pricing rules").
		// Clamp discount to the appropriate total based on coupon type
		// Gift cards: clamp to netTotal (after pricing rules)
		// Regular coupons: clamp to baseAmount (respects apply_on setting)
		//// Neoffice — a gift card clamps to what the customer owes with the VAT (giftCardCeiling), no longer to netTotal.
		const maxDiscount = isGiftCard ? giftCardCeiling : baseAmount;
		discountAmount = Math.min(discountAmount, maxDiscount);

		appliedDiscount.value = {
			name: coupon.coupon_name || coupon.coupon_code,
			code: couponCode.value.toUpperCase(),
			// Capped coupons apply as a fixed amount; a percentage would be recomputed uncapped
			percentage:
				coupon.discount_type === "Percentage" && !capped ? coupon.discount_percentage : 0,
			amount: discountAmount,
			type: coupon.discount_type,
			coupon: coupon,
			apply_on: coupon.apply_on,
			//// Neoffice — the applied-discount object now carries the gift-card facts (kind,
			//// balance, remainder) so the cart and this dialog can show what stays on the card.
			//// Upstream's POS Coupon had no balance to carry (ce505902, 2026-01-12).
			isGiftCard: isGiftCard,
			availableBalance: isGiftCard ? availableBalance : null,
			remainingBalance: isGiftCard ? remainingBalance : null,
			//// Neoffice — the cart clamps the discount to this base (useInvoice.applyDiscount): a card's is what it may cover, not
			//// the grand total minus the tax that a promotional coupon is read against.
			base_amount: isGiftCard ? giftCardCeiling : baseAmount,
		};

		emit("discount-applied", appliedDiscount.value);

		//// Neoffice — unless an offer on the whole ticket is in its place: the cart has just said so, and one message shows at a time (neoffice-maintenance#4340, 29.12.2026)
		if (!cartStore.couponSetAside) showSuccess(__("{0} applied successfully", [couponCode.value.toUpperCase()]));

		errorMessage.value = "";
	} catch (error) {
		console.error("Error applying coupon:", error);
		//// Neoffice — a coupon needs the site: in a cut, trying again changes nothing (25.12.2026)
		errorMessage.value = isNoAnswer(error) ? __("The till could not reach the site.") : __("Failed to apply coupon. Please try again.");
	} finally {
		applying.value = false;
	}
}

/** Show the PN-128 comparison when F&F (or a promotion) beats the coupon. */
function showBetterDiscountMessage(response) {
	if (response?.reason !== COUPON_REASON_BETTER_DISCOUNT_EXISTS) return false;
	comparisonMessage.value =
		pickLocalizedMessage(response, locale.value) ||
		__("A better discount already applies — the coupon was not applied.");
	return true;
}

function fnfComparisonMessage(data) {
	const hasMessage =
		Boolean(data.best_discount) && Boolean(data.message_en || data.message_ar || data.message);
	return hasMessage
		? { message: data.message, message_en: data.message_en, message_ar: data.message_ar }
		: null;
}

/**
 * F&F customer: calculate_coupon_discount compares the coupon with F&F as Friends and
 * Family Settings "F&F and a Coupon on One Cart" says (whole cart, or per line). The
 * coupon is always a line discount, before tax (posnext_promotions K1).
 */
async function applyCouponAgainstFriendsAndFamily(coupon) {
	const payload = buildCartPayload();
	const response = await call(promoApi.calculateCouponDiscount(), {
		coupon_code: couponCode.value,
		invoice_data: payload,
		customer: props.customer,
		company: props.company,
		target_doctype: cartStore.targetDoctype,
	});
	const data =
		response?.message && typeof response.message === "object" ? response.message : response;

	if (!data || !data.valid) {
		if (showBetterDiscountMessage(data)) return;
		errorMessage.value =
			pickLocalizedMessage(data, locale.value) || __("The coupon code you entered is not valid");
		showError(errorMessage.value);
		return;
	}

	// Every coupon comes back per line: the coupon takes the lines the server gave it.
	// Under "per line" the other lines keep their Friends & Family discount; under
	// "whole cart" (replaces_friends_and_family_on_cart) the cart strips F&F from every
	// line, those the coupon does not cover too (the invoice refuses the two mixed).
	if (data.granularity === "line" && Array.isArray(data.line_updates) && data.line_updates.length) {
		applyLineCoupon(coupon || data.coupon || {}, {
			...data,
			total_discount: data.discount,
			suppress_friends_and_family: Boolean(data.replaces_friends_and_family_on_cart),
		});
		return;
	}

	// Order discount: only a posnext_promotions older than K1 answers this way. Remove once
	// pos_next's gate requires the K1 release.
	const discountAmount = Math.max(Number.parseFloat(data.discount) || 0, 0);
	const suppress = Boolean(data.suppress_friends_and_family);
	// Coupon base without the F&F line discounts it replaces.
	const fnfLineTotal = suppress
		? discountTotalsBySource(cartStore.invoiceItems)[LINE_SOURCE.FRIENDS_AND_FAMILY]
		: 0;
	const baseAmount = getCouponBaseAmount(coupon || data.coupon || {}) + fnfLineTotal;
	const code = couponCode.value.toUpperCase();
	// Only the F&F comparison text (best_discount present), not the plain coupon message.
	const fnfMessage = fnfComparisonMessage(data);

	appliedDiscount.value = {
		name: coupon?.coupon_name || coupon?.coupon_code || code,
		code,
		// Exact server amount: percentage 0 so applyDiscount() keeps it as-is.
		percentage: 0,
		coupon_percentage: coupon?.discount_type === "Percentage" ? coupon.discount_percentage : 0,
		amount: Math.min(discountAmount, baseAmount || discountAmount),
		type: coupon?.discount_type,
		coupon,
		apply_on: coupon?.apply_on,
		base_amount: baseAmount,
		suppress_friends_and_family: suppress,
		fnf_message: fnfMessage,
	};

	emit("discount-applied", appliedDiscount.value);
	if (!cartStore.couponSetAside) showSuccess(__("{0} applied successfully", [code])); //// Neoffice — see applyCoupon
	errorMessage.value = "";
}

// Priced by the server per cart line; min amount is checked on eligible lines there.
function applyLineCoupon(coupon, result) {
	const code = couponCode.value.toUpperCase();
	appliedDiscount.value = {
		name: coupon.coupon_name || coupon.coupon_code,
		code,
		percentage: 0,
		amount: Number.parseFloat(result.total_discount) || 0,
		type: coupon.discount_type,
		coupon,
		apply_on: coupon.apply_on,
		line_level: true,
		line_updates: result.line_updates || [],
		// The F&F comparison text, when the coupon took F&F lines (D-15)
		fnf_message: fnfComparisonMessage(result),
		// The coupon holds the whole cart: posCart strips F&F from every line (K1)
		suppress_friends_and_family: Boolean(result.suppress_friends_and_family),
	};
	emit("discount-applied", appliedDiscount.value);
	// Lines whose own promotion beats the coupon (coupon set to "Better of the two")
	const kept = (result.kept_promotion_items || []).map(
		(itemCode) =>
			cartStore.invoiceItems.find((i) => i.item_code === itemCode)?.item_name || itemCode
	);
	showSuccess(
		kept.length
			? __("{0} applied. The current promotion saves more on: {1}", [code, kept.join(", ")])
			: __("{0} applied successfully", [code])
	);
	errorMessage.value = "";
}

function removeDiscount() {
	appliedDiscount.value = null;
	emit("discount-removed");
	showSuccess(__("Discount has been removed"));
}

function formatCurrency(amount) {
	return formatCurrencyUtil(Number.parseFloat(amount || 0), props.currency);
}

//// Neoffice — see applyCode
defineExpose({ applyCode });
</script>
