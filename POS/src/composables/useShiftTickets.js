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

// The way a column sorts when its title is clicked the first time; a second click turns it round
const FIRST_DIRECTION = { date: "desc", number: "desc", cashier: "asc", total: "desc" };

function unwrap(response) {
	return response?.message ?? response;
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
		// The expected amounts of the closing windows behind this one have moved with the modes
		afterCorrection(result);
		await load(true);
	}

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
		}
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
		chipClass,
		sortBy,
		ariaSort,
		sortClass,
		correct,
		onCorrected,
		load,
	};
}
