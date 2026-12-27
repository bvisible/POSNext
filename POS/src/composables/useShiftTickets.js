//// Neoffice — added file (no upstream equivalent). The state of the tickets of a closing (20.12.2026): what is read, searched, filtered, sorted and
//// corrected. Two windows show it with the same pieces (ShiftTicketsTools / ShiftTicketsList / ShiftTicketsCard): the tickets drawer, and the
//// « Tickets » step of the closing drawer. `getArgs()` says what to list: { posProfile, openingShifts } (no opening shift: the caller's own session).
import { computed, nextTick, ref } from "vue";
import { call } from "@/utils/apiWrapper";
import {
	dateRange,
	daysOf,
	filterTickets,
	formatTicketDate,
	sortTickets,
	summarize,
} from "@/utils/shiftTickets";
import { failureSentence } from "@/utils/ticketCorrection";
import { fetchStatement } from "@/utils/ticketsStatement";

// The way a column sorts when its title is clicked the first time; a second click turns it round
const FIRST_DIRECTION = { date: "desc", number: "desc", cashier: "asc", total: "desc" };

function unwrap(response) {
	return response?.message ?? response;
}

// The tickets a person has checked off, kept on the device per till: { ticket number: when it was ticked }. A tick is forgotten after two weeks, so that the
// memory of a tablet does not grow with every closing; the closing's own tickets are far younger than that.
const CHECKED_KEY = "pos_next.tickets_checked.";
const CHECKED_KEPT_FOR = 14 * 24 * 60 * 60 * 1000;

function readChecked(profile) {
	if (!profile) return {};
	try {
		const stored = JSON.parse(localStorage.getItem(CHECKED_KEY + profile) || "{}") || {};
		const now = Date.now();
		return Object.fromEntries(
			Object.entries(stored).filter(([, at]) => now - Number(at) < CHECKED_KEPT_FOR)
		);
	} catch {
		return {};
	}
}

function writeChecked(profile, ticks) {
	if (!profile) return;
	try {
		if (Object.keys(ticks).length) localStorage.setItem(CHECKED_KEY + profile, JSON.stringify(ticks));
		else localStorage.removeItem(CHECKED_KEY + profile);
	} catch {
		// a device that refuses to remember still lets the person tick: the ticks last until the window is closed
	}
}

export function useShiftTickets(getArgs, { onCorrected: afterCorrection = () => {} } = {}) {
	const loading = ref(false);
	const loadError = ref("");
	const data = ref(null);
	const term = ref("");
	const mode = ref("");
	const user = ref("");
	const day = ref("");
	// The column the list is sorted on, and which way: the newest first until a title is clicked
	const sort = ref({ key: "date", dir: "desc" });
	const searchBox = ref(null);
	// The correction of a ticket: the ticket in hand, what the last one did, and why a ticket was refused when it was tapped
	const showCorrection = ref(false);
	const picked = ref(null);
	const done = ref("");
	const whyNot = ref("");
	// The tickets checked off: { number: time ticked }, read from the device when the list is read, and written back at every tick
	const checked = ref({});
	// The statement being made, and why it could not be
	const printing = ref(false);
	const printError = ref("");

	const multiple = computed(() => (getArgs().openingShifts || []).length > 1);
	const title = computed(() =>
		multiple.value ? __("Tickets of the sessions") : __("Tickets of the session")
	);
	const eyebrow = computed(() => {
		const { posProfile, openingShifts = [] } = getArgs();
		return multiple.value
			? `${posProfile} · ${__("{0} sessions", [openingShifts.length])}`
			: posProfile;
	});
	const days = computed(() => (data.value ? daysOf(data.value.tickets) : []));
	const shown = computed(() =>
		data.value
			? sortTickets(
					filterTickets(data.value.tickets, {
						term: term.value,
						mode: mode.value,
						user: user.value,
						date: day.value,
					}),
					sort.value
			  )
			: []
	);
	// The days the list in front of the person covers: « 19.12.2026 – 20.12.2026 », or the one day
	const period = computed(() => {
		const { from, to } = dateRange(shown.value);
		if (!from) return "";
		return from === to
			? formatTicketDate(from)
			: `${formatTicketDate(from)} – ${formatTicketDate(to)}`;
	});
	const summary = computed(() => summarize(shown.value));
	// The other payment modes of the list, once one is picked: what the same tickets took in the other modes
	const otherModes = computed(() =>
		Object.fromEntries(
			Object.entries(summary.value.byMode).filter(([name]) => name !== mode.value)
		)
	);
	const count = computed(() => shown.value.length);

	// What is ticked among the tickets in front of the person, and what it adds up to: the figure to hold against the terminal's slip
	const isChecked = (ticket) => Boolean(checked.value[ticket.name]);
	const checkedShown = computed(() => shown.value.filter(isChecked));
	const checkedCount = computed(() => checkedShown.value.length);
	const checkedSummary = computed(() => summarize(checkedShown.value));
	const allShownChecked = computed(() => count.value > 0 && checkedCount.value === count.value);

	function saveChecked() {
		writeChecked(getArgs().posProfile, checked.value);
	}
	// One ticket ticked or unticked
	function check(ticket, on) {
		const next = { ...checked.value };
		if (on) next[ticket.name] = Date.now();
		else delete next[ticket.name];
		checked.value = next;
		saveChecked();
	}
	// A correction cancels a ticket and sells it again under a new number: the new one is ticked if the old one was (23.12.2026)
	function carryTick(from, to) {
		const at = checked.value[from];
		if (!at) return;
		const next = { ...checked.value, [to]: at };
		delete next[from];
		checked.value = next;
		saveChecked();
	}
	// The tickets in front of the person ticked or unticked together: the others, out of sight, keep what they had
	function checkShown(on) {
		const next = { ...checked.value };
		const now = Date.now();
		for (const ticket of shown.value) {
			if (on) next[ticket.name] = next[ticket.name] || now;
			else delete next[ticket.name];
		}
		checked.value = next;
		saveChecked();
	}
	function uncheckAll() {
		checked.value = {};
		saveChecked();
	}

	// What narrows the list, in words, for the head of the statement
	const filterWords = computed(() => {
		const words = [];
		if (term.value.trim()) words.push(__("Search: {0}", [term.value.trim()]));
		if (day.value) words.push(__("Date: {0}", [formatTicketDate(day.value)]));
		if (user.value) {
			const person = data.value?.cashiers?.find((cashier) => cashier.user === user.value);
			words.push(__("Cashier: {0}", [person?.full_name || user.value]));
		}
		if (mode.value) words.push(__("Payment: {0}", [mode.value]));
		return words;
	});

	// The statement of the tickets in front of the person, in their order, with its boxes: a PDF in a tab of its own
	async function printStatement() {
		if (printing.value || !shown.value.length) return;
		printing.value = true;
		printError.value = "";
		// The tab is opened in the tap itself: a browser lets a page open one then, not after a wait for the server
		const tab = window.open("", "_blank");
		try {
			const { posProfile, openingShifts = [] } = getArgs();
			const blob = await fetchStatement({
				pos_profile: posProfile,
				opening_shifts: openingShifts.length ? openingShifts : undefined,
				tickets: shown.value.map((ticket) => ticket.name),
				checked: checkedShown.value.map((ticket) => ticket.name),
				filters: filterWords.value,
			});
			const url = URL.createObjectURL(blob);
			if (tab) {
				tab.location.href = url;
			} else {
				// No tab could be opened (a browser that refuses pop-ups): the file is saved instead
				const link = document.createElement("a");
				link.href = url;
				link.download = "tickets.pdf";
				link.click();
			}
			setTimeout(() => URL.revokeObjectURL(url), 60000);
		} catch (error) {
			tab?.close();
			printError.value = failureSentence(
				error,
				__("Unable to make the statement. Please try again.")
			);
		} finally {
			printing.value = false;
		}
	}

	function chipClass(active) {
		return [
			"rounded-full border px-3 py-1 text-sm transition-colors",
			active
				? "border-gray-900 bg-gray-900 text-white"
				: "border-gray-300 bg-white text-gray-700 hover:bg-gray-50",
		];
	}

	function sortBy(key) {
		sort.value =
			sort.value.key === key
				? { key, dir: sort.value.dir === "asc" ? "desc" : "asc" }
				: { key, dir: FIRST_DIRECTION[key] || "desc" };
	}
	const ariaSort = (key) =>
		sort.value.key === key
			? sort.value.dir === "asc"
				? "ascending"
				: "descending"
			: undefined;
	const sortClass = (key) => [
		"inline-flex items-center gap-1 rounded uppercase tracking-wide hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
		sort.value.key === key ? "text-gray-900" : "",
	];

	function correct(ticket) {
		done.value = "";
		whyNot.value = "";
		printError.value = "";
		if (!ticket.correctable) {
			whyNot.value = ticket.why_not;
			return;
		}
		picked.value = ticket;
		showCorrection.value = true;
	}

	// The list is read again, the search and the filters kept: the person goes on with the next ticket
	async function onCorrected(result) {
		done.value = __("Ticket {0} was cancelled and sold again as {1}.", [
			result.cancelled,
			result.corrected,
		]);
		// Before the list is read again: it reads the ticks back from the device
		carryTick(result.cancelled, result.corrected);
		// The expected amounts of the closing windows behind this one have moved with the modes
		afterCorrection(result);
		await load(true);
	}

	// Refused by the server: the list still offered a ticket another manager corrected a moment ago
	const onRefused = () => load(true);

	async function load(keepFilters = false) {
		const { posProfile, openingShifts = [] } = getArgs();
		loading.value = true;
		loadError.value = "";
		if (!keepFilters) {
			data.value = null;
			term.value = "";
			mode.value = "";
			user.value = "";
			day.value = "";
			sort.value = { key: "date", dir: "desc" };
			done.value = "";
			whyNot.value = "";
			printError.value = "";
		}
		// The ticks of the device, the old ones forgotten (and the memory tidied at once)
		checked.value = readChecked(posProfile);
		writeChecked(posProfile, checked.value);
		try {
			data.value = unwrap(
				await call("pos_next.api.shift_tickets.get_shift_tickets", {
					pos_profile: posProfile,
					opening_shifts: openingShifts.length ? JSON.stringify(openingShifts) : undefined,
				})
			);
		} catch (error) {
			loadError.value = failureSentence(
				error,
				__("Unable to load the tickets. Please check your connection and try again.")
			);
		} finally {
			loading.value = false;
		}
		await nextTick();
		if (!keepFilters) searchBox.value?.focus();
	}

	return {
		loading,
		loadError,
		data,
		term,
		mode,
		user,
		day,
		sort,
		searchBox,
		showCorrection,
		picked,
		done,
		whyNot,
		multiple,
		title,
		eyebrow,
		days,
		shown,
		period,
		summary,
		otherModes,
		count,
		checked,
		printing,
		printError,
		isChecked,
		checkedCount,
		checkedSummary,
		allShownChecked,
		check,
		checkShown,
		uncheckAll,
		filterWords,
		printStatement,
		chipClass,
		sortBy,
		ariaSort,
		sortClass,
		correct,
		onCorrected,
		onRefused,
		load,
	};
}
