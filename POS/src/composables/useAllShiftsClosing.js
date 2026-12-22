//// Neoffice — added file (no upstream equivalent). The main till (14.12.2026): a till manager sees every session open on the till,
//// person by person (what each sold, the tips, what each payment mode should hold), counts each person's drawer and closes them all
//// in one go. Each session closes under its own cashier's name, as their own closing dialog would close it.
//// The state of that closing lives here since 20.12.2026: it is a MODE of the closing dialog (a second pop-up over the first was
//// unnecessary), so the body and the buttons are two components that read the same state (AllShiftsClosingBody / AllShiftsClosingActions).
import { computed, reactive, ref } from "vue";
import { call } from "@/utils/apiWrapper";
import { drawerAmount, drawerGap, hasAmount, roundCents, totalsByCurrency } from "@/utils/cashDrawers";
import { varianceTone } from "@/utils/closingTone";
import { failureSentence } from "@/utils/ticketCorrection";
import { tipsPayout } from "@/utils/tipsPayout";
import { useToast } from "./useToast";

function unwrap(response) {
	return response?.message ?? response;
}

/**
 * @param {() => string} posProfile the till whose sessions are listed
 */
export function useAllShiftsClosing(posProfile) {
	const { showError } = useToast();

	const loading = ref(false);
	const loadError = ref("");
	const recap = ref(null);
	const closing = ref(false);
	const result = ref(null);
	// {opening shift: {payment mode: the text typed}}: a text, so an empty field is told from a counted zero.
	const counted = reactive({});
	// The cash taken out of the drawers when the till is closed (20.12.2026): one amount for the whole till, a text so that an empty
	// field is told from a zero typed on purpose.
	const withdrawal = ref("");
	// The tips handed out before the Z (22.12.2026): the ways that are ticked, `cash` and `other` (card, Twint). None is until a person says so.
	const tipsAsked = ref([]);
	// The recap sheet: of the sessions still open (X) before the closing, of the closings after it.
	const showRecapPrint = ref(false);
	// The tickets of the sessions in front of the person: those still open, or the ones just closed (the closing drawer lists them in its « Tickets » step)
	const ticketShifts = computed(() =>
		result.value
			? result.value.closed.map((row) => row.opening_shift)
			: (recap.value?.shifts || []).map((shift) => shift.opening_shift)
	);
	// The X printed during the count says the amounts typed so far, as provisional (22.12.2026); a Z has its closings' own.
	const recapToPrint = computed(() => ({
		posProfile: posProfile(),
		closingShifts: result.value ? result.value.closed.map((row) => row.closing_shift) : [],
		counted: result.value ? {} : countedSoFar(),
	}));

	async function readRecap() {
		return unwrap(
			await call("pos_next.api.open_shifts.get_open_shifts_recap", {
				pos_profile: posProfile(),
			})
		);
	}

	async function load() {
		loading.value = true;
		loadError.value = "";
		recap.value = null;
		result.value = null;
		withdrawal.value = "";
		tipsAsked.value = [];
		Object.keys(counted).forEach((key) => delete counted[key]);
		try {
			recap.value = await readRecap();
		} catch (error) {
			loadError.value = failureSentence(
				error,
				__("Unable to load shift data. Please check your connection and try again.")
			);
		} finally {
			loading.value = false;
		}
	}

	// A ticket corrected from the list moves what the sessions expect in each mode: the recap is read again, what was counted stays
	async function refresh() {
		if (result.value) return;
		try {
			recap.value = await readRecap();
		} catch (error) {
			showError(
				failureSentence(
					error,
					__("Unable to load shift data. Please check your connection and try again.")
				)
			);
		}
	}

	// Leaving the mode: nothing of the sessions stays in memory for the next time
	function reset() {
		loading.value = false;
		loadError.value = "";
		recap.value = null;
		result.value = null;
		closing.value = false;
		showRecapPrint.value = false;
		withdrawal.value = "";
		tipsAsked.value = [];
		Object.keys(counted).forEach((key) => delete counted[key]);
	}

	// A mode that holds no money and should hold none is not counted: the server takes it as zero.
	function countable(shift) {
		return shift.payments.filter(
			(payment) => drawerAmount(payment, "expected") || drawerAmount(payment, "opening")
		);
	}

	function typed(shift, payment) {
		return counted[shift.opening_shift]?.[payment.mode_of_payment];
	}

	function isCounted(shift, payment) {
		return hasAmount(typed(shift, payment));
	}

	function countedSoFar() {
		const figures = {};
		for (const shift of recap.value?.shifts || []) {
			const amounts = countable(shift)
				.filter((payment) => isCounted(shift, payment))
				.map((payment) => [payment.mode_of_payment, Number(typed(shift, payment))]);
			if (amounts.length) figures[shift.opening_shift] = Object.fromEntries(amounts);
		}
		return figures;
	}

	// In the currency of the drawer, as what was typed (22.12.2026)
	function differenceOf(shift, payment) {
		return drawerGap(payment, typed(shift, payment));
	}

	function differenceClass(difference) {
		if (!difference) return "text-green-700";
		return difference > 0 ? "text-blue-700" : "text-red-700";
	}

	function setCounted(shift, payment, value) {
		counted[shift.opening_shift] = {
			...counted[shift.opening_shift],
			[payment.mode_of_payment]: value,
		};
	}

	function setWithdrawal(value) {
		withdrawal.value = value;
	}

	const everyoneCounted = computed(
		() =>
			Boolean(recap.value?.shifts.length) &&
			recap.value.shifts.every((shift) =>
				countable(shift).every((payment) => isCounted(shift, payment))
			)
	);

	// What the card of the closing drawer adds up over every session (20.12.2026), as the closing of one session does over its modes:
	// what is expected, what is counted so far (a mode not counted yet is zero) and the variance; ready once everyone is counted.
	// One total per currency (22.12.2026), the company's money first: the drawers in euros are never added to those in francs.
	const byCurrency = computed(() =>
		totalsByCurrency(
			(recap.value?.shifts || []).flatMap((shift) =>
				countable(shift).map((payment) => ({ ...payment, typed: typed(shift, payment) }))
			),
			(payment) => payment.typed
		)
	);
	const totals = computed(() => {
		const [home, ...others] = byCurrency.value;
		return {
			expected: home.expected,
			actual: home.actual,
			difference: home.difference,
			others,
			ready: everyoneCounted.value,
		};
	});

	// The tax summary of the whole till: the taxes of every session added up, one line per account and rate, as one closing lists them
	const taxes = computed(() => recap.value?.taxes || []);
	const totalTax = computed(() =>
		roundCents(taxes.value.reduce((sum, tax) => sum + (Number(tax.amount) || 0), 0))
	);

	// The cash withdrawal, as the closing of one session offers it (20.12.2026): only where the till has a template to book it with,
	// from the cash counted over every session, and never more than that cash.
	const canWithdraw = computed(() => Boolean(recap.value?.closing_withdrawal_template));
	const cashCounted = computed(() => {
		const mode = recap.value?.cash_mode_of_payment;
		if (!mode) return 0;
		let sum = 0;
		for (const shift of recap.value?.shifts || []) {
			const payment = shift.payments.find((row) => row.mode_of_payment === mode);
			if (payment && isCounted(shift, payment)) sum += Number(typed(shift, payment)) || 0;
		}
		return roundCents(sum);
	});
	// Before the first drawer is counted there is no cash to say, which is not a drawer with nothing in it (22.12.2026)
	const cashIsCounted = computed(() => {
		const mode = recap.value?.cash_mode_of_payment;
		return (recap.value?.shifts || []).some((shift) =>
			shift.payments.some((row) => row.mode_of_payment === mode && isCounted(shift, row))
		);
	});
	// The tips each session hands out from its own drawer, for what is ticked (22.12.2026): they leave it before the withdrawal
	const tips = computed(() => {
		const mode = recap.value?.cash_mode_of_payment;
		return tipsPayout(
			(recap.value?.shifts || []).map((shift) => {
				const cash = shift.payments.find((row) => row.mode_of_payment === mode);
				return {
					key: shift.opening_shift,
					name: shift.full_name,
					cash:
						cash && isCounted(shift, cash)
							? typed(shift, cash)
							: cash?.expected_amount || 0,
					tips: shift.tips_to_pay,
				};
			}),
			tipsAsked.value
		);
	});
	const tipsOffered = computed(() => tips.value.offered.cash + tips.value.offered.other > 0);
	function toggleTips(way) {
		tipsAsked.value = tipsAsked.value.includes(way)
			? tipsAsked.value.filter((asked) => asked !== way)
			: [...tipsAsked.value, way];
	}
	const withdrawalAmount = computed(() =>
		canWithdraw.value ? Number(withdrawal.value) || 0 : 0
	);
	const cashRemaining = computed(() =>
		Math.max(0, roundCents(cashCounted.value - tips.value.total - withdrawalAmount.value))
	);
	const withdrawalExceedsCash = computed(
		() => withdrawalAmount.value > roundCents(cashCounted.value - tips.value.total)
	);

	// How many amounts are still to enter, over every session: the sentence under the closing button says it
	const missingCount = computed(() => {
		let missing = 0;
		for (const shift of recap.value?.shifts || []) {
			for (const payment of countable(shift)) if (!isCounted(shift, payment)) missing += 1;
		}
		return missing;
	});

	// The first amount still to enter, in the order of the screen: its row is drawn stronger than the others (22.12.2026)
	const nextToEnter = computed(() => {
		for (const shift of recap.value?.shifts || []) {
			const payment = countable(shift).find((row) => !isCounted(shift, row));
			if (payment) return { shift: shift.opening_shift, mode: payment.mode_of_payment };
		}
		return null;
	});

	// What a row says (CountRow): to enter (the next one, or a later one), then balanced, over or short
	function rowState(shift, payment) {
		if (isCounted(shift, payment)) return varianceTone(differenceOf(shift, payment));
		const next = nextToEnter.value;
		return next?.shift === shift.opening_shift && next.mode === payment.mode_of_payment
			? "next"
			: "todo";
	}

	function since(started) {
		const date = new Date(started);
		return Number.isNaN(date.getTime())
			? started
			: date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
	}

	async function closeAll() {
		closing.value = true;
		try {
			const figures = {};
			for (const shift of recap.value.shifts) {
				figures[shift.opening_shift] = Object.fromEntries(
					countable(shift).map((payment) => [
						payment.mode_of_payment,
						Number(typed(shift, payment)),
					])
				);
			}
			const params = { pos_profile: posProfile(), counted: JSON.stringify(figures) };
			if (withdrawalAmount.value > 0) params.withdrawal = withdrawalAmount.value;
			if (tips.value.total) params.tips_out = JSON.stringify(tipsAsked.value);
			result.value = unwrap(
				await call("pos_next.api.open_shifts.close_open_shifts", params)
			);
		} catch (error) {
			showError(__("Error submitting closing shift: {0}", [error?.message || ""]));
		} finally {
			closing.value = false;
		}
	}

	return {
		loading,
		loadError,
		recap,
		closing,
		result,
		counted,
		withdrawal,
		setWithdrawal,
		showRecapPrint,
		ticketShifts,
		recapToPrint,
		load,
		refresh,
		reset,
		countable,
		isCounted,
		differenceOf,
		differenceClass,
		setCounted,
		typed,
		rowState,
		totals,
		byCurrency,
		taxes,
		totalTax,
		canWithdraw,
		cashCounted,
		cashIsCounted,
		cashRemaining,
		withdrawalAmount,
		withdrawalExceedsCash,
		tips,
		tipsAsked,
		tipsOffered,
		toggleTips,
		missingCount,
		everyoneCounted,
		since,
		closeAll,
	};
}
