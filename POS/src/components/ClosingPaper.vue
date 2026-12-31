<!--
  //// Neoffice — added file (no upstream equivalent). The Z of a closing, on the page the till stays on (validated on 28.12.2026): printed, sent and saved from one place, as many
  //// times as it takes, each way saying when it last came out. The window that asked it once (EodPrintDialog.vue) went away with the closing.
-->
<template>
	<section class="rounded-2xl border border-gray-200 bg-white p-4" :aria-label="__('The Z')" data-test="closing-paper">
		<p class="text-base font-semibold text-gray-900">{{ __("The Z") }}</p>
		<p class="mb-3 text-sm text-gray-600">{{ __("As many times as it takes, as long as this page is open.") }}</p>
		<ZPaperChoice v-model="withTickets" :disabled="Boolean(busy)" plain-when-short />
		<div class="mt-3 grid grid-cols-3 gap-2">
			<button
				v-for="way in ways"
				:key="way.key"
				type="button"
				:data-test="`z-${way.key}`"
				:disabled="Boolean(busy || way.off)"
				:title="way.off || undefined"
				:aria-expanded="way.key === 'email' ? asksAddress : undefined"
				class="flex min-h-[4.25rem] flex-col items-center justify-center gap-1 rounded-xl border border-gray-300 bg-white px-2 text-sm font-semibold text-gray-900 hover:border-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 disabled:cursor-not-allowed disabled:border-gray-200 disabled:text-gray-500"
				@click="way.go"
			>
				<component :is="way.icon" class="h-5 w-5" :class="busy === way.key ? 'animate-pulse' : ''" aria-hidden="true" />
				{{ busy === way.key ? way.doing : way.label }}
			</button>
		</div>
		<form v-if="asksAddress" class="mt-3 flex flex-wrap gap-2" @submit.prevent="send">
			<input
				v-model="address"
				type="text"
				inputmode="email"
				autocomplete="off"
				data-test="z-address"
				:aria-label="__('E-mail address(es), separated by commas')"
				:placeholder="__('E-mail address(es), separated by commas')"
				class="h-11 min-w-0 flex-1 basis-56 rounded-lg border border-gray-300 bg-white px-3 text-base text-gray-900 focus:border-gray-900 focus:outline-none focus:ring-1 focus:ring-gray-900"
			/>
			<button
				type="submit"
				data-test="z-send"
				:disabled="!address.trim() || Boolean(busy)"
				class="min-h-[2.75rem] rounded-lg bg-gray-900 px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-gray-300 disabled:text-gray-700"
			>
				{{ busy === "email" ? __("Sending…") : __("Send") }}
			</button>
		</form>
		<p v-if="noTicket" class="mt-2 text-sm text-gray-600" data-test="z-no-printer">{{ noTicket }}</p>
		<ul v-if="done.length || problem || onItsWay" class="mt-3 flex flex-col gap-1 text-sm" role="status">
			<li v-if="onItsWay" class="flex items-start gap-1.5 font-medium" :class="onItsWay.phase === 'held' ? 'text-amber-800' : 'text-gray-700'" data-test="z-on-its-way">
				<component :is="onItsWay.phase === 'held' ? LucideTriangleAlert : LucidePrinter" class="mt-0.5 h-4 w-4 flex-none" aria-hidden="true" />{{ onItsWay.text }}
			</li>
			<li v-for="line in done" :key="line.key" class="flex items-start gap-1.5 font-medium text-green-800" data-test="z-done">
				<LucideCheck class="mt-0.5 h-4 w-4 flex-none" stroke-width="3" aria-hidden="true" />{{ line.text }}
			</li>
			<li v-if="problem" class="text-red-700" data-test="z-problem">{{ problem }}</li>
		</ul>
	</section>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from "vue";
import LucideCheck from "~icons/lucide/check";
import LucideFileText from "~icons/lucide/file-text";
import LucideMail from "~icons/lucide/mail";
import LucidePrinter from "~icons/lucide/printer";
import LucideTriangleAlert from "~icons/lucide/triangle-alert";
import ZPaperChoice from "./ZPaperChoice.vue";
import { useFormatters } from "../composables/useFormatters";
import { useTicketPrinter } from "../composables/useTicketPrinter";
import { call } from "@/utils/apiWrapper";
import { EOD_TILL_PRINTER, emailDefaultsArgsOf, emailPaper, pdfUrlOf, printEODReport } from "../utils/printEod";
import { followPaper } from "../utils/tillPaper";

const props = defineProps({
	// The closing whose Z it is: the server prints the sessions closed with it too
	closingShift: { type: String, required: true },
	posProfile: { type: String, default: "" },
});
const { formatTime } = useFormatters();
const { ticketPrinter, readTillPrinter, whatItLacks } = useTicketPrinter(() => props.posProfile);

const withTickets = ref(false);
const busy = ref("");
const problem = ref("");
const asksAddress = ref(false);
const address = ref("");
// The last time each way did it: { print: "…", email: "…", pdf: "…" }
const last = ref({});
// The Z the printer has not said printed yet (31.12.2026): { phase: "sent" | "held" | "unknown", text }. While it waits it is asked for once: it comes out by itself
const onItsWay = ref(null);
const waits = computed(() => (["sent", "held"].includes(onItsWay.value?.phase) ? onItsWay.value.text : ""));
let stopFollowing = () => {};
const done = computed(() => Object.entries(last.value).map(([key, text]) => ({ key, text })));

// The list of the tickets is laid out by the server, for the till's own printer
const canPrint = computed(() => Boolean(ticketPrinter.value) && (!withTickets.value || ticketPrinter.value.value === EOD_TILL_PRINTER));
const noTicket = computed(() => {
	if (canPrint.value) return "";
	return ticketPrinter.value
		? __("This receipt printer cannot print the list of the tickets: take the PDF, or send it by e-mail.")
		: __("This till has no receipt printer: take the PDF, or send it by e-mail.");
});
const paper = computed(() => ({ closingShift: props.closingShift, openingShift: "", recap: null, withTickets: withTickets.value, counted: null }));
const ways = computed(() => [
	{ key: "print", label: __("Print"), doing: __("Printing…"), icon: LucidePrinter, off: noTicket.value || waits.value, go: print },
	{ key: "email", label: __("E-mail"), doing: __("Sending…"), icon: LucideMail, off: "", go: askTheAddress },
	{ key: "pdf", label: __("PDF"), doing: __("PDF"), icon: LucideFileText, off: "", go: openPdf },
]);
const now = () => formatTime(new Date());

async function run(way, work, failed) {
	if (busy.value) return;
	busy.value = way;
	problem.value = "";
	try {
		await work();
	} catch (error) {
		console.warn(`[closing] ${way} failed`, error);
		problem.value = failed;
	} finally {
		busy.value = "";
	}
}
function print() {
	return run(
		"print",
		async () => {
			const printer = ticketPrinter.value;
			forgetThePaper();
			const answer = await printEODReport(props.closingShift, printer.value, withTickets.value);
			const printed = () => {
				last.value = { ...last.value, print: __("Printed at {0} on {1}. Nothing came out? Tap again.", [now(), printer.label]) };
			};
			// A QZ Tray printer has printed when it answers; the till's own has only been sent it
			if (printer.value !== EOD_TILL_PRINTER) return printed();
			stopFollowing = followPaper(answer, {
				printer: printer.label,
				lacks: whatItLacks,
				say: (phase, text) => {
					onItsWay.value = ["printed", "failed"].includes(phase) ? null : { phase, text };
					if (phase === "printed") printed();
					if (phase === "failed") problem.value = text;
				},
			});
		},
		__("The report did not print. Check the receipt printer, or take the PDF or the e-mail.")
	);
}
// What was said of the last Z goes when another one is asked for, or another closing is shown
function forgetThePaper() {
	stopFollowing();
	onItsWay.value = null;
	const { print: _said, ...others } = last.value;
	last.value = others;
}
onBeforeUnmount(() => stopFollowing());
async function askTheAddress() {
	asksAddress.value = !asksAddress.value;
	if (!asksAddress.value || address.value) return;
	try {
		const answer = await call("pos_next.api.eod_report.get_eod_email_defaults", emailDefaultsArgsOf(paper.value));
		if (!address.value) address.value = (answer?.message || answer)?.recipients || "";
	} catch {
		// The address is typed
	}
}
function send() {
	const to = address.value.trim();
	if (!to) return;
	return run(
		"email",
		async () => {
			await emailPaper(paper.value, to);
			last.value = { ...last.value, email: __("Sent at {0} to {1}.", [now(), to]) };
			asksAddress.value = false;
		},
		__("The e-mail was not sent. Check the address and try again.")
	);
}
// The PDF opens in a tab of its own: it is saved or printed from there
function openPdf() {
	problem.value = "";
	window.open(pdfUrlOf(paper.value), "_blank", "noopener");
	last.value = { ...last.value, pdf: __("Opened as a PDF at {0}.", [now()]) };
}

watch(
	() => props.closingShift,
	() => {
		forgetThePaper();
		last.value = {};
		problem.value = "";
		readTillPrinter();
	},
	{ immediate: true }
);
</script>
