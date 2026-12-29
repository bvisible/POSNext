//// Neoffice — added file (no upstream equivalent). What the card of a refund says and does (validated on 28.12.2026; components/sale/RefundCard.vue): the sum the amount comes from,
//// the ways to give it back, the words of the button. The rows of the refund (`refundPayments`) and their rules stay those of ReturnInvoiceDialog.vue, which hands them here: a tile
//// writes one row, or the ways of the ticket share it as before; « Share it out » shows them.
import { computed, reactive, ref } from "vue";
import { formatCurrencyNumber, roundCurrency } from "@/utils/currency";
import { mayTakeTheCurrency } from "@/utils/currencyRefund";

// The refund's amounts carry no currency of their own: the card writes it once
const figure = (amount) => formatCurrencyNumber(Number.parseFloat(amount || 0) || 0);

/** `form`: the refs and the functions of ReturnInvoiceDialog.vue, by their names there; `getPicked`: the ticket tapped in the list, until its lines are read. */
export function useRefundCard(form, { getPicked, getCurrency, formatDate }) {
	const { originalInvoice, returnItems, selectedItems, returnTotal, moneyTotal, maxRefundableAmount, summaryRefundAmount, totalPaymentAmount } = form;
	const { isPartiallyPaid, isOriginalCreditSale, creditsTheAccount, allInPoints, moneyIsChosen, moneyIsUnknown, canCreateReturn, hasOpenShift, isSubmitting } = form;
	const { refundPayments, paymentMethods, saleCurrency, refundInCurrency, addToCustomerCredit } = form;
	const { paidWithCard, paidNothing, cardAmount, cardHolds, cardState, askForTheCard } = form;
	const { amountOf, stepOf, setAmount, takeRows, initializePaymentsFromInvoice, shareOut, stopTyping } = form;

	// The ways the ticket was paid by, in the order of its payments
	const paidBy = ref([]);
	// Whether the amounts of each way are open
	const adjusting = ref(false);
	// `plain` waits for the points, `figure` does not: the price of the goods is known
	const plain = (amount) => (moneyIsUnknown.value ? "…" : figure(amount));

	const moneyToGive = () => (isPartiallyPaid.value ? maxRefundableAmount.value : moneyTotal.value);
	const nothingChosen = computed(() => !selectedItems.value.length);
	const everythingComesBack = computed(
		() => returnItems.value.length > 0 && returnItems.value.every((item) => item.selected && item.return_qty >= item.quantity)
	);
	// A gift card pays as a discount: the total of the ticket and of its returns leave it out, and the sum counts it (29.12.2026)
	const ticketTotal = computed(() =>
		roundCurrency(
			(Number(originalInvoice.value?.rounded_total) || Math.abs(Number(originalInvoice.value?.grand_total) || 0)) + (paidWithCard.value?.amount || 0)
		)
	);
	const alreadyGivenBack = computed(() =>
		roundCurrency((Number(originalInvoice.value?.already_refunded) || 0) + (paidWithCard.value?.given_back || 0))
	);
	const givenBackNow = computed(() => roundCurrency(returnTotal.value + cardAmount.value));
	const keptTotal = computed(() =>
		Math.max(0, roundCurrency(ticketTotal.value - alreadyGivenBack.value - givenBackNow.value))
	);
	const eyebrow = computed(() => {
		const ticket = originalInvoice.value || getPicked();
		if (!ticket) return "";
		return [ticket.name, formatDate(ticket.posting_date), paidBy.value.join(" + "), ticket.customer_name].filter(Boolean).join(" · ");
	});
	const caption = computed(() => {
		if (isOriginalCreditSale.value) return __("Comes off the customer's account");
		if (paidNothing.value) return paidWithCard.value ? __("Back on the gift card") : __("Nothing to give back in money");
		return creditsTheAccount.value ? __("Kept for the customer") : __("To give back to the customer");
	});

	function rememberTheWays() {
		const names = refundPayments.value.map((row) => row.mode_of_payment);
		if (saleCurrency.value) names.unshift(saleCurrency.value.mode_of_payment);
		paidBy.value = originalInvoice.value?.payments?.length ? [...new Set(names.filter(Boolean))] : [];
	}
	const wayIcon = (name) => {
		const type = paymentMethods.value.find((method) => method.mode_of_payment === name)?.type;
		if (type === "Cash" || name === saleCurrency.value?.mode_of_payment) return "cash";
		return /twint/i.test(name) ? "phone" : "card";
	};
	const mayTakeTheCurrencyAt = (index) => mayTakeTheCurrency(refundPayments.value, saleCurrency.value, index);
	// The ways to give it back: those of the ticket first, then the till's others, then the customer's account
	const ways = computed(() => {
		const rows = refundPayments.value.filter((row) => row.mode_of_payment);
		const lit = creditsTheAccount.value ? [] : rows.filter((row) => rows.length === 1 || row.amount > 0);
		const names = [...new Set([...paidBy.value, ...paymentMethods.value.map((method) => method.mode_of_payment)])];
		const said = (name) => {
			const row = lit.find((one) => one.mode_of_payment === name);
			if (row && !nothingChosen.value && (lit.length > 1 || row.drawer_currency))
				return moneyIsUnknown.value ? "…" : `${figure(amountOf(row))} ${row.symbol || ""}`.trim();
			return paidBy.value.includes(name) ? __("as it was paid") : "";
		};
		return [
			...names.map((name) => ({ key: name, mode: name, label: name, icon: wayIcon(name), lit: lit.some((row) => row.mode_of_payment === name), said: said(name) })),
			{ key: "account", credit: true, label: __("Customer credit"), icon: "account", lit: creditsTheAccount.value, said: __("for a next purchase") },
		];
	});
	// The ticket was paid several ways, and the cashier gives it back by one
	const leftTheWayItWasPaid = computed(
		() => paidBy.value.length > 1 && !saleCurrency.value && !adjusting.value && refundPayments.value.length < paidBy.value.length
	);

	function giveBackBy(name) {
		addToCustomerCredit.value = false;
		const amount = moneyToGive();
		const foreign = saleCurrency.value;
		refundInCurrency.value = Boolean(foreign) && name === foreign.mode_of_payment;
		takeRows([{ mode_of_payment: refundInCurrency.value ? foreign.home_mode : name, amount }]);
	}
	function giveBackOnAccount() {
		addToCustomerCredit.value = true;
	}
	function giveBackAsPaid() {
		addToCustomerCredit.value = false;
		initializePaymentsFromInvoice();
		shareOut();
	}
	const stepAmount = (index, sign) => {
		const payment = refundPayments.value[index];
		setAmount(index, Math.max(0, amountOf(payment) + sign * stepOf(payment)));
	};

	// Why the button waits, once something is chosen
	const whyNot = computed(() => {
		if (nothingChosen.value || isSubmitting.value) return "";
		if (!hasOpenShift.value) return __("Open a shift before creating a return invoice.");
		if (canCreateReturn.value || moneyIsUnknown.value || !moneyIsChosen.value) return "";
		if (refundPayments.value.some((row) => !row.mode_of_payment)) return __("Choose how to give it back.");
		const short = roundCurrency(moneyToGive() - totalPaymentAmount.value);
		if (short > 0) return __("{0} left to share out", [figure(short)]);
		return short < 0 ? __("{0} too much", [figure(-short)]) : __("An amount is at zero.");
	});
	const createLabel = computed(() => {
		if (nothingChosen.value) return __("Tap an article");
		if (moneyIsUnknown.value) return __("Refund this ticket");
		const amount = figure(summaryRefundAmount.value);
		if (paidNothing.value) return cardAmount.value > 0 ? __("Put {0} back on the gift card", [amount]) : __("Take the articles back");
		if (isOriginalCreditSale.value) return __("Take {0} off the account", [amount]);
		if (creditsTheAccount.value) return __("Keep {0} for the customer", [amount]);
		if (allInPoints.value) return __("Give the points back");
		const rows = refundPayments.value.filter((row) => row.amount > 0);
		if (rows.length !== 1) return __("Give back {0}", [amount]);
		const [row] = rows;
		const given = row.drawer_currency ? `${figure(row.drawer_amount)} ${row.symbol || row.drawer_currency}` : amount;
		return wayIcon(row.mode_of_payment) === "cash" ? __("Give back {0} in cash", [given]) : __("Give back {0} by {1}", [given, row.mode_of_payment]);
	});

	function forgetTheWays() {
		paidBy.value = [];
		adjusting.value = false;
	}

	// What the card has back is a part of the discount of the lines: it is said by itself, and a centime apart is their rounding
	const returnDiscount = computed(() => {
		const others = roundCurrency(form.returnDiscount.value - cardAmount.value);
		return cardAmount.value > 0 && others < 0.02 ? 0 : others;
	});
	const { creditAdjustmentAmount, pointsAreSaid, pointsSaid, pointsAmount, pointsState, askForThePoints } = form;
	const { chooseMode, addPaymentRow, removePaymentRow, shownAmount, typeAmount, startTyping, refundSaid, takeTheOtherMoney } = form;
	const refund = reactive({
		ticketName: computed(() => originalInvoice.value?.name || ""),
		currency: computed(getCurrency),
		caption, nothingChosen, plain, figure, summaryRefundAmount, ticketTotal, alreadyGivenBack, givenBackNow, returnDiscount, keptTotal, creditAdjustmentAmount,
		pointsAreSaid, pointsSaid, pointsAmount, pointsState, askForThePoints, allInPoints, isOriginalCreditSale, creditsTheAccount, moneyIsUnknown,
		cardIsSaid: computed(() => cardAmount.value > 0 || Boolean(cardState.value)), cardAmount, cardHolds, cardState, askForTheCard, paidNothing,
		ways, giveBackBy, giveBackOnAccount, giveBackAsPaid, leftTheWayItWasPaid, adjusting, refundPayments, paymentMethods, saleCurrency, mayTakeTheCurrencyAt,
		chooseMode, addPaymentRow, removePaymentRow, stepAmount, shownAmount, typeAmount, startTyping, stopTyping, refundSaid, takeTheOtherMoney,
	});
	return { refund, caption, eyebrow, everythingComesBack, whyNot, createLabel, rememberTheWays, forgetTheWays };
}
