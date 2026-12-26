//// Neoffice — added file (no upstream equivalent). The main till (14.12.2026): a till manager sees every session open on the till,
//// person by person (what each sold, the tips, what each payment mode should hold), counts each person's drawer and closes them all
//// in one go. Each session closes under its own cashier's name, as their own closing dialog would close it.
//// The state of that closing lives here since 20.12.2026: it is a MODE of the closing dialog (a second pop-up over the first was
//// unnecessary), so the body and the buttons are two components that read the same state (AllShiftsClosingBody / AllShiftsClosingActions).
import { computed, reactive, ref } from "vue";
import { call } from "@/utils/apiWrapper";
import {
	drawerAmount,
	drawerGap,
	gapsOf,
	hasAmount,
	holdsCash,
	roundCents,
	totalsByCurrency,
} from "@/utils/cashDrawers";
import { piecesFor, worthOfPieces } from "@/utils/cashPieces";
import { withdrawalRefused, withdrawalRows } from "@/utils/cashWithdrawal";
import { varianceTone } from "@/utils/closingTone";
import { receiptsLeftBehind, syncOfflineCashMovements } from "@/utils/offline/cashMovements";
import { movementsWaitingIn } from "@/utils/offline/waitingForColleagues";
import { failureSentence } from "@/utils/ticketCorrection";
import { tipsPayout } from "@/utils/tipsPayout";
import { useCountWay } from "./useCountWay";
import { useToast } from "./useToast";

function unwrap(response) {
	return response?.message ?? response;
}

/**
 * @param {() => string} posProfile the till whose sessions are listed
 */
export function useAllShiftsClosing(posProfile) {
	const { showError, showSuccess } = useToast();

	const loading = ref(false);
	const loadError = ref("");
	const recap = ref(null);
	const closing = ref(false);
	const result = ref(null);
	// The money of a session moved while it was counted (26.12.2026): it is not closed, the others are, and the window goes back to the count of what is still open. What the earlier
	// presses closed, and what the last one left open: { rows: the site's lines, readAgain: its amounts are the ones of now }
	const closedBefore = ref(null);
	const leftOpen = ref(null);
	// What is closed so far, for who leaves the window: at the last press, or before it
	const outcome = computed(() => result.value || closedBefore.value);
	// What this device still holds of these sessions' cash movements (25.12.2026): no figure below has it
	const waiting = ref([]);
	// The line of them being sent, and why one did not leave, {line: the site's words} (26.12.2026)
	const sendingWaiting = ref("");
	const refusedWaiting = ref({});
	// {opening shift: {payment mode: the text typed}}: a text, so an empty field is told from a counted zero.
	const counted = reactive({});
	// The notes and coins counted, {opening shift: {payment mode: {value in cents: how many}}}, for the drawers counted piece by piece, and where
	// the gap of a person's cash comes from, {opening shift: {reason, note}} (asked on 23.12.2026, pos_next/cash_gap.py)
	const pieces = reactive({});
	const reasons = reactive({});
	// What is taken out of the drawers when the till is closed (20.12.2026), one amount per drawer for the whole till, in its currency
	// (23.12.2026): {payment mode: the text typed}, so that an empty field is told from a zero typed on purpose.
	const takenOut = ref({});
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

	function forgetTheCount() {
		for (const kept of [counted, pieces, reasons]) {
			for (const key of Object.keys(kept)) delete kept[key];
		}
	}

	async function readRecap() {
		const read = unwrap(
			await call("pos_next.api.open_shifts.get_open_shifts_recap", {
				pos_profile: posProfile(),
			})
		);
		// A help: a device whose queue cannot be read closes its sessions all the same
		waiting.value = await movementsWaitingIn(read?.shifts || []).catch(() => []);
		return read;
	}

	async function load() {
		loading.value = true;
		loadError.value = "";
		recap.value = null;
		result.value = null;
		closedBefore.value = null;
		leftOpen.value = null;
		waiting.value = [];
		refusedWaiting.value = {};
		takenOut.value = {};
		tipsAsked.value = [];
		forgetTheCount();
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

	// A ticket corrected from the list moves what the sessions expect in each mode: the recap is read again, what was counted stays. Says whether it was read
	async function refresh() {
		if (result.value) return false;
		try {
			recap.value = await readRecap();
			return true;
		} catch (error) {
			showError(
				failureSentence(
					error,
					__("Unable to load shift data. Please check your connection and try again.")
				)
			);
			return false;
		}
	}

	// « Send » on a line of what waits: a till manager sends it for the colleague who is gone (26.12.2026). The site books it in her session and keeps both names; the amounts to count are read
	// again with it, and what was counted stays. A line that did not leave says why.
	async function sendWaiting(line) {
		if (sendingWaiting.value || closing.value) return;
		sendingWaiting.value = line.key;
		const noAnswer = __("The site did not answer");
		try {
			const { success, errors } = await syncOfflineCashMovements({ only: line.ids }).catch(
				() => ({ success: 0, errors: [] }) // it gives up after a minute
			);
			const why = errors.length
				? errors.map(({ error }) => failureSentence(error, noAnswer)).join(" ")
				: noAnswer;
			refusedWaiting.value = { ...refusedWaiting.value, [line.key]: why };
			if (success) showSuccess(__("Cash movement of {0} sent", [line.full_name]));
			for (const reason of await receiptsLeftBehind(line.ids)) {
				showError(
					__("The photo of the receipt was not attached: {0}", [reason || noAnswer])
				);
			}
			await refresh();
		} finally {
			sendingWaiting.value = "";
		}
	}

	// Leaving the mode: nothing of the sessions stays in memory for the next time
	function reset() {
		loading.value = false;
		loadError.value = "";
		recap.value = null;
		result.value = null;
		closedBefore.value = null;
		leftOpen.value = null;
		waiting.value = [];
		refusedWaiting.value = {};
		closing.value = false;
		showRecapPrint.value = false;
		takenOut.value = {};
		tipsAsked.value = [];
		forgetTheCount();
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

	function setCounted(shift, payment, value, made = {}) {
		counted[shift.opening_shift] = {
			...counted[shift.opening_shift],
			[payment.mode_of_payment]: value,
		};
		// A total typed by hand is no longer what the notes and coins made
		pieces[shift.opening_shift] = {
			...pieces[shift.opening_shift],
			[payment.mode_of_payment]: made,
		};
	}
	const setPieces = (shift, payment, made) =>
		setCounted(shift, payment, worthOfPieces(made), made);
	const piecesOf = (shift, payment) =>
		pieces[shift.opening_shift]?.[payment.mode_of_payment] || {};

	const countWay = useCountWay(
		() => recap.value,
		() => (recap.value?.shifts || []).flatMap(countable)
	);

	// The cash of a person that misses or is too much, one total per currency; nothing until everything they hold is counted
	function cashGapsOf(shift) {
		const mine = countable(shift);
		if (!mine.every((payment) => isCounted(shift, payment))) return [];
		return gapsOf(
			totalsByCurrency(
				mine
					.filter((payment) =>
						holdsCash(
							payment,
							payment.mode_of_payment === recap.value.cash_mode_of_payment
						)
					)
					.map((payment) => ({ ...payment, typed: typed(shift, payment) })),
				(payment) => payment.typed
			)
		);
	}
	const reasonOf = (shift) => reasons[shift.opening_shift] || { reason: "", note: "" };
	function setReason(shift, said) {
		reasons[shift.opening_shift] = { ...reasonOf(shift), ...said };
	}
	// The sessions whose cash has a gap, in the order of the screen, and those that do not say where it comes from yet
	const shiftsWithAGap = computed(() =>
		(recap.value?.shifts || []).filter((shift) => cashGapsOf(shift).length)
	);
	const missingReasons = computed(() =>
		shiftsWithAGap.value.filter((shift) => !reasonOf(shift).reason)
	);
	function setBooking(booking) {
		recap.value.gap_booking = booking;
	}

	function takeOut(mode, value) {
		takenOut.value = { ...takenOut.value, [mode]: value };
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
	//// Neoffice — added block: what the check shows before every session is closed (26.12.2026, ClosingCheck.vue): each method added over
	//// the sessions, in its drawer's currency, and each cash drawer with what it opened with, what is taken out and what stays.
	const checkFigures = computed(() => {
		const shifts = recap.value?.shifts || [];
		const lines = new Map();
		const opened = {};
		for (const shift of shifts) {
			for (const payment of shift.payments) {
				const mode = payment.mode_of_payment;
				opened[mode] = (opened[mode] || 0) + Number(drawerAmount(payment, "opening") || 0);
			}
			for (const payment of countable(shift)) {
				const mode = payment.mode_of_payment;
				const line = lines.get(mode) || {
					key: mode,
					label: mode,
					symbol: payment.currency ? payment.symbol || payment.currency : "",
					expected: 0,
					counted: 0,
				};
				line.expected += Number(drawerAmount(payment, "expected") || 0);
				line.counted += Number(typed(shift, payment) || 0);
				lines.set(mode, line);
			}
		}
		return {
			rows: [...lines.values()].map((line) => ({
				...line,
				gap: Math.round((line.counted - line.expected) * 100) / 100,
			})),
			drawers: withdrawals.value
				.filter((drawer) => drawer.counted !== null)
				.map((drawer) => ({ ...drawer, opened: opened[drawer.mode] || 0 })),
			offersWithdrawal: canWithdraw.value,
			blind: false,
			sales: { total: recap.value?.totals?.grand_total || 0, invoices: recap.value?.totals?.invoices || 0 },
			sessions: shifts.map((shift) => shift.full_name || shift.user),
		};
	});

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
	// What was counted by this mode over every session; null before the first of them: a drawer not counted yet is no empty one (22.12.2026)
	function countedIn(mode) {
		const amounts = (recap.value?.shifts || []).flatMap((shift) =>
			shift.payments
				.filter((row) => row.mode_of_payment === mode && isCounted(shift, row))
				.map((row) => Number(typed(shift, row)) || 0)
		);
		return amounts.length
			? roundCents(amounts.reduce((sum, amount) => sum + amount, 0))
			: null;
	}
	const cashIsCounted = computed(() => countedIn(recap.value?.cash_mode_of_payment) !== null);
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
	// A row per drawer of the till, each in its currency (23.12.2026): the company's money less the tips, then every drawer kept in another
	// currency that a session counts
	const withdrawals = computed(() => {
		const symbols = new Map();
		for (const shift of recap.value?.shifts || []) {
			for (const payment of countable(shift)) {
				if (payment.currency) {
					symbols.set(payment.mode_of_payment, payment.symbol || payment.currency);
				}
			}
		}
		const home = recap.value?.cash_mode_of_payment || "";
		return withdrawalRows(
			[
				{ mode: home, counted: countedIn(home), tips: tips.value.total },
				...[...symbols].map(([mode, symbol]) => ({
					mode,
					symbol,
					givesChange: (recap.value?.change_in_currency || []).includes(mode),
					counted: countedIn(mode),
				})),
			],
			canWithdraw.value ? takenOut.value : {}
		);
	});
	const cashRemaining = computed(() => withdrawals.value[0].left);
	const refusedWithdrawal = computed(() => withdrawalRefused(withdrawals.value));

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

	// Two presses make one closing for who counts: the sessions each of them closed, and what left their drawers
	function withTheEarlier(answer) {
		const before = closedBefore.value;
		if (!before) return answer;
		const add = (one, other, what) => roundCents((one?.[what] || 0) + (other?.[what] || 0));
		const drawers = new Map();
		for (const row of [...(before.drawers || []), ...(answer.drawers || [])]) {
			const same = drawers.get(row.mode_of_payment);
			drawers.set(row.mode_of_payment, {
				...row,
				withdrawn: add(same, row, "withdrawn"),
				left: add(same, row, "left"),
			});
		}
		return {
			...answer,
			closed: [...before.closed, ...answer.closed],
			cash_withdrawn: add(before, answer, "cash_withdrawn"),
			tips_paid: add(before, answer, "tips_paid"),
			drawers: [...drawers.values()],
		};
	}

	// Some sessions are closed and the money of another moved: only what is still open is counted from now on. Its amounts are read again and what was counted stays; what the closed ones
	// took out of their drawers has left, and is not asked a second time
	async function backToTheCount(answer) {
		closedBefore.value = withTheEarlier(answer);
		const gone = new Set(answer.closed.map((row) => row.opening_shift));
		recap.value = {
			...recap.value,
			shifts: recap.value.shifts.filter((shift) => !gone.has(shift.opening_shift)),
		};
		for (const { mode_of_payment: mode, withdrawn } of answer.drawers || []) {
			if (!withdrawn || !hasAmount(takenOut.value[mode])) continue;
			const still = roundCents(Number(takenOut.value[mode]) - withdrawn);
			takeOut(mode, still > 0 ? String(still) : "");
		}
		await countAgain(answer.failed);
	}
	async function countAgain(rows) {
		const readAgain = await refresh();
		leftOpen.value = { rows, readAgain };
		// Closed by somebody else meanwhile: nothing is left to count
		if (closedBefore.value && !recap.value.shifts.length) result.value = closedBefore.value;
	}

	async function closeAll() {
		if (sendingWaiting.value) return;
		closing.value = true;
		leftOpen.value = null;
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
			// What each drawer should hold, as this window says it: a session whose money moved since is not closed on amounts nobody saw
			const shown = Object.fromEntries(
				recap.value.shifts.map((shift) => [
					shift.opening_shift,
					Object.fromEntries(
						shift.payments.map((payment) => [
							payment.mode_of_payment,
							Number(drawerAmount(payment, "expected")) || 0,
						])
					),
				])
			);
			const params = {
				pos_profile: posProfile(),
				counted: JSON.stringify(figures),
				shown: JSON.stringify(shown),
			};
			const inPieces = {};
			for (const shift of recap.value.shifts) {
				const drawers = countable(shift)
					.map((payment) => [
						payment.mode_of_payment,
						piecesFor(piecesOf(shift, payment), typed(shift, payment)),
					])
					.filter(([, made]) => Object.keys(made).length);
				if (drawers.length) inPieces[shift.opening_shift] = Object.fromEntries(drawers);
			}
			if (Object.keys(inPieces).length) params.pieces = JSON.stringify(inPieces);
			if (shiftsWithAGap.value.length) {
				params.gaps = JSON.stringify(
					Object.fromEntries(
						shiftsWithAGap.value.map((shift) => [shift.opening_shift, reasonOf(shift)])
					)
				);
			}
			const [home, ...others] = withdrawals.value;
			if (home.amount > 0) params.withdrawal = home.amount;
			const inCurrency = others.filter((row) => row.amount > 0);
			if (inCurrency.length) {
				params.withdrawal_in_currency = JSON.stringify(
					Object.fromEntries(inCurrency.map((row) => [row.mode, row.amount]))
				);
			}
			if (tips.value.total) params.tips_out = JSON.stringify(tipsAsked.value);
			const answer = unwrap(
				await call("pos_next.api.open_shifts.close_open_shifts", params)
			);
			if (answer.failed.some((row) => row.figures_moved)) await backToTheCount(answer);
			else result.value = withTheEarlier(answer);
		} catch (error) {
			// The money moved while the site was closing them: it undid them all
			if (error?.exc_type === "CashMovementsChanged") return await countAgain([]);
			showError(
				__("Error submitting closing shift: {0}", [
					failureSentence(error, __("The site did not answer")),
				])
			);
		} finally {
			closing.value = false;
		}
	}

	return {
		loading,
		loadError,
		recap,
		waiting,
		sendingWaiting,
		refusedWaiting,
		sendWaiting,
		closing,
		result,
		closedBefore,
		leftOpen,
		outcome,
		counted,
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
		setPieces,
		piecesOf,
		countWay,
		cashGapsOf,
		reasonOf,
		setReason,
		shiftsWithAGap,
		missingReasons,
		setBooking,
		typed,
		rowState,
		totals,
		checkFigures,
		byCurrency,
		taxes,
		totalTax,
		canWithdraw,
		cashIsCounted,
		cashRemaining,
		withdrawals,
		takeOut,
		refusedWithdrawal,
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
