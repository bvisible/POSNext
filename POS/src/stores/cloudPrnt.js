//// Neoffice — added file (no upstream equivalent). The till's Star CloudPRNT printer, read from the cloudprnt
//// app (cloudprnt.till.get_till_printing): which printer prints this till's receipts, whether it prints them by
//// itself when a sale is validated, when the cash drawer opens, and the printer's live status for the header.
//// Upstream prints through QZ Tray or the browser only and knows no cash drawer. Without the cloudprnt app the
//// call fails and the store stays empty: the till behaves as upstream (maintenance#1935).
import { call } from "frappe-ui";
import { defineStore } from "pinia";
import { computed, ref } from "vue";
//// Neoffice — what the printers lack, in words (asked on 2026-12-27)
import { troublesOf } from "@/utils/printerTrouble";

const REFRESH_MS = 30000;
//// Neoffice — a roll ends on a ticket, never between two: the printer is looked at again twice just after one, when it has had the time to say so (asked on 2026-12-27)
const AFTER_A_TICKET_MS = [3000, 9000];
//// Neoffice — and while there is something to put right at the printer, so that the sign goes with the new roll: often, and for a few minutes only
const REPAIR_MS = 5000;
const REPAIR_FOR_MS = 3 * 60 * 1000;
const REPAIRED_BY_HAND = ["cover", "paper", "drawer"];

export const useCloudPrntStore = defineStore("cloudPrnt", () => {
	const config = ref(null);
	const profile = ref(null);
	let timer = null;
	//// Neoffice — the readings planned after a ticket, and those made while somebody is at the printer
	let looks = [];
	let repair = null;
	let underRepair = "";

	const receiptPrinter = computed(() => {
		const name = config.value?.receipt_printer;
		return (config.value?.printers || []).find((printer) => printer.name === name) || null;
	});
	// The receipt prints on the server when the sale is validated: the till must not print it again.
	const printsOnSubmit = computed(() =>
		Boolean(receiptPrinter.value && config.value?.auto_print)
	);
	const drawerAvailable = computed(() => Boolean(receiptPrinter.value));
	// The mode of payment whose cash is in the second drawer wired to the printer; null: the till has one drawer
	const secondDrawerMode = computed(() =>
		receiptPrinter.value ? config.value?.second_drawer_mode || null : null
	);
	const canConfigure = computed(() => Boolean(config.value?.can_configure));
	const printerStatus = computed(() => {
		const printer = receiptPrinter.value;
		if (!printer) return null;
		if (!printer.online) return "offline";
		if (printer.paper_empty || printer.cover_open) return "error";
		if (printer.paper_low) return "warning";
		return "ready";
	});
	//// Neoffice — what the printers this till counts on lack, the most pressing first, and what its own lacks (utils/printerTrouble.js, asked on 2026-12-27)
	const troubles = computed(() => troublesOf(config.value));
	const receiptTrouble = computed(() => troubles.value.find(({ receipts }) => receipts)?.trouble || null);

	// The till the config was read for: a refresh that fails (the till is offline for a moment) keeps what was read
	// for the same till, so the till does not suddenly believe it has no printer; another till's config is dropped.
	let loadedFor = null;

	async function load(posProfile) {
		profile.value = posProfile;
		try {
			config.value = await call("cloudprnt.till.get_till_printing", {
				pos_profile: posProfile,
			});
			loadedFor = posProfile;
		} catch {
			if (loadedFor !== posProfile) config.value = null;
		}
		watchTheRepair();
		return config.value;
	}

	//// Neoffice — once something can be put right at the printer, it is read every few seconds; after three minutes nobody is at it, and the usual reading is enough. The three minutes begin
	//// again with what is new: a drawer may stay unplugged for days, and the roll that ended meanwhile took half a minute to be seen changed
	function watchTheRepair() {
		const toRepair = troubles.value
			.filter(({ trouble }) => REPAIRED_BY_HAND.includes(trouble))
			.map(({ printer, trouble }) => `${printer} ${trouble}`)
			.sort()
			.join();
		if (timer && toRepair === underRepair) return;
		endOfTheRepair();
		if (!timer || !toRepair) return;
		underRepair = toRepair;
		const since = Date.now();
		repair = setInterval(() => {
			if (Date.now() - since < REPAIR_FOR_MS) return load(profile.value);
			clearInterval(repair);
			repair = null;
		}, REPAIR_MS);
	}

	function endOfTheRepair() {
		clearInterval(repair);
		repair = null;
		underRepair = "";
	}

	//// Neoffice — asked right after a ticket (a sale, a receipt, a bill, a drawer)
	function lookAgain() {
		looks.forEach(clearTimeout);
		looks = timer && receiptPrinter.value ? AFTER_A_TICKET_MS.map((ms) => setTimeout(() => load(profile.value), ms)) : [];
	}

	function follow(posProfile) {
		stop();
		if (!posProfile) {
			config.value = null;
			return;
		}
		//// Neoffice — the printer of another till says nothing of this one: what it lacked must not be taken for what this one lacks
		if (loadedFor !== posProfile) config.value = null;
		//// Neoffice — the timer first: a reading counts on it (watchTheRepair)
		timer = setInterval(() => load(posProfile), REFRESH_MS);
		load(posProfile);
	}

	function stop() {
		if (timer) clearInterval(timer);
		timer = null;
		//// Neoffice — nor what was planned after a ticket, or beside somebody at the printer
		looks.forEach(clearTimeout);
		looks = [];
		endOfTheRepair();
	}

	async function save(values) {
		config.value = await call("cloudprnt.till.set_till_printing", {
			pos_profile: profile.value,
			...values,
		});
		return config.value;
	}

	//// Neoffice — the drawer of `printer` was taken away for good: the till says no more that its cable is out (asked on 2026-12-27)
	async function forgetTheDrawer(printer) {
		await call("cloudprnt.till.forget_the_drawer", { printer });
		return load(profile.value);
	}

	function printReceipt(invoiceName) {
		lookAgain(); //// Neoffice — this ticket may be the last of the roll
		return call("cloudprnt.api.print_receipt", {
			doctype: "Sales Invoice",
			name: invoiceName,
		});
	}

	// The provisional ticket of `order`, the order the till shows (utils/provisionalTicket.js orderToPrint): priced by
	// the server without saving anything and queued for the receipt printer of the till it names. It never opens the
	// cash drawer, and the caller cannot choose the printer (NeoResto task 28a).
	function printProvisionalTicket(order) {
		lookAgain(); //// Neoffice — this ticket may be the last of the roll
		return call("cloudprnt.provisional_ticket.print_provisional_ticket", {
			order: JSON.stringify(order),
		});
	}

	// Where a provisional ticket the server queued stands: Pending, Fetched, Printed, Failed or Expired.
	function ticketStatus(job) {
		return call("cloudprnt.provisional_ticket.ticket_status", { job });
	}

	function testPrint(printer) {
		return call(
			"cloudprnt.cloudprnt.doctype.cloudprnt_settings.cloudprnt_settings.test_print",
			{ printer }
		);
	}

	// Opens drawer `number` of `printer` alone (1 or 2, as the printer numbers them), to see whether it is wired; the
	// journal of the openings writes it down
	function tryDrawer(printer, number) {
		return call("cloudprnt.api.open_cash_drawer", { printer, drawer_no: number });
	}

	return {
		config,
		profile,
		receiptPrinter,
		printsOnSubmit,
		drawerAvailable,
		secondDrawerMode,
		canConfigure,
		printerStatus,
		troubles, //// Neoffice — asked on 2026-12-27
		receiptTrouble,
		lookAgain,
		forgetTheDrawer,
		load,
		follow,
		stop,
		save,
		printReceipt,
		printProvisionalTicket,
		ticketStatus,
		testPrint,
		tryDrawer,
	};
});
