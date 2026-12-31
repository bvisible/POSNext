<!-- //// Neoffice — added file (no upstream equivalent). Upstream prints the end-of-day report -->
<!-- //// silently to the one printer saved in the settings, with no way to choose or to put it -->
<!-- //// off. The cashier now picks a QZ Tray printer or the browser print dialog, or prints -->
<!-- //// later; the same dialog serves the shift history (neoffice-maintenance#1235). -->
<!-- //// It also offers the till's own Star receipt printer (the first choice when the till has one), and the -->
<!-- //// normal printer as an A4 sheet through the browser (a tablet hands it to Mopria or the system's print service). -->
<!-- //// It also prints the X ticket (14.12.2026): given the open shift and no closing, the same choices of printer without the QZ Tray -->
<!-- //// ones, and no PDF or e-mail, the shift being still open. -->
<!-- //// It also prints the recap of the whole till (14.12.2026): given `recap`, the same choices, no PDF or e-mail either. -->
<!-- //// And every paper goes out three ways (20.12.2026): as a ticket, as a PDF to save, or by e-mail: a till worked from a computer has no receipt printer. -->
<!-- //// The ticket goes to the receipt printer of the till, with no list of printers to pick from (the browser's A4 sheet and the list are gone): -->
<!-- //// a normal printer takes the PDF. A till with no receipt printer has the ticket greyed and starts on the PDF. -->
<!-- //// And the paper of a closing is the Z (22.12.2026): the same A4 sheet for one session as for all of them, with or without the list of its tickets. -->
<template>
	<!-- //// Neoffice — the cross and Escape are « Print later »: they shut this window alone, and the closing stayed on screen with a session already closed (27.12.2026). -->
	<Dialog
		:model-value="open"
		:options="{ title: dialogTitle, size: 'md' }"
		@update:model-value="(isOpen) => isOpen || later()"
	>
		<template #body-content>
			<div class="flex flex-col gap-3">
				<!-- //// Neoffice — an X printed during the count says what it takes from the window (22.12.2026): « nothing is counted » would be wrong. -->
				<p v-if="saysTheCount" data-x-count class="text-sm text-gray-600">
					{{
						__(
							"The amounts already entered are on it, marked as provisional. Nothing is closed."
						)
					}}
				</p>
				<p v-else-if="recapIsX" class="text-sm text-gray-600">
					{{
						__(
							"The X recap shows every open session so far, person by person. The sessions stay open: nothing is closed and nothing is counted."
						)
					}}
				</p>
				<p v-else-if="isX" class="text-sm text-gray-600">
					{{
						__(
							"The X ticket shows the shift so far. The shift stays open: nothing is closed and nothing is counted."
						)
					}}
				</p>
				<!-- //// Neoffice — a Z asks first whether the tickets are wanted (22.12.2026). -->
				<template v-else>
					<ZPaperChoice v-model="withTickets" :disabled="printing || sendingEmail" />
					<p class="mt-1 text-sm font-semibold text-gray-900">
						{{ __("How should it come out?") }}
					</p>
				</template>
				<!-- //// Neoffice — ticket, PDF or e-mail: three ways out, the choice of the person (20.12.2026) -->
				<div
					class="grid grid-cols-3 gap-2"
					role="radiogroup"
					:aria-label="__('How to get the report')"
				>
					<button
						v-for="way in ways"
						:key="way.value"
						type="button"
						role="radio"
						data-output-way
						:data-way="way.value"
						:aria-checked="outputWay === way.value"
						:disabled="printing || sendingEmail || way.disabled"
						:title="way.disabled ? noTicketText : undefined"
						class="flex min-h-[48px] items-center justify-center gap-2 rounded-lg border-2 px-3 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
						:class="
							outputWay === way.value
								? 'border-gray-900 bg-white text-gray-900'
								: 'border-gray-200 bg-white text-gray-700 hover:border-gray-400'
						"
						@click="pickWay(way.value)"
					>
						<FeatherIcon :name="way.icon" class="h-5 w-5" />
						{{ way.label }}
					</button>
				</div>
				<p v-if="!canPrintTicket" class="text-sm text-gray-600">
					{{ noTicketText }}
				</p>
				<p v-if="outputWay === 'print' && canPrintTicket" class="text-sm text-gray-600">
					{{
						__("The report goes to the till's receipt printer ({0}).", [
							ticketPrinter.label,
						])
					}}
				</p>
				<p v-else-if="outputWay === 'pdf'" class="text-sm text-gray-600">
					{{ __("The report opens as a PDF file (A4 sheet), to save or to print.") }}
				</p>
				<div v-else-if="outputWay === 'email'" class="flex flex-col gap-1">
					<label class="text-sm font-medium text-gray-700" for="eod-recipients">
						{{ __("E-mail address(es), separated by commas") }}
					</label>
					<input
						id="eod-recipients"
						v-model="emailRecipients"
						type="text"
						:disabled="sendingEmail"
						class="rounded-md border border-gray-300 px-3 py-2 text-sm"
					/>
				</div>
				<p v-if="errorMessage" class="text-sm text-red-600">{{ errorMessage }}</p>
				<p v-if="emailMessage" class="text-sm text-green-700">{{ emailMessage }}</p>
			</div>
		</template>
		<template #actions>
			<!-- //// Neoffice — an X or a Z is printed from a pad too: both buttons were 28 px high, too small for a finger (28.12.2026). On a phone they share the width. -->
			<div class="flex justify-end gap-2 w-full">
				<Button
					variant="subtle"
					class="!h-11 flex-1 !px-4 sm:flex-none"
					:disabled="printing || sendingEmail"
					@click="later"
				>
					{{ emailMessage ? __("Close") : noReport ? __("Cancel") : __("Print later") }}
				</Button>
				<Button
					variant="solid"
					theme="gray"
					class="!h-11 flex-1 !px-4 sm:flex-none"
					:loading="printing || sendingEmail"
					:disabled="outputWay === 'email' && !emailRecipients.trim()"
					@click="go"
				>
					{{ goLabel }}
				</Button>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
import { Button, Dialog, FeatherIcon } from "frappe-ui";
import { computed, ref, watch } from "vue";
import {
	EOD_TILL_PRINTER,
	emailDefaultsArgsOf,
	emailPaper,
	pdfUrlOf,
	printEODReport,
	printXReport,
	printRecap,
} from "../utils/printEod";
import ZPaperChoice from "./ZPaperChoice.vue";
import { call } from "@/utils/apiWrapper";
import { useTicketPrinter } from "../composables/useTicketPrinter";
//// Neoffice — the window shuts once the paper is asked for: what the printer did of it is said by the till (31.12.2026)
import { useToast } from "@/composables/useToast";
import { followPaper } from "../utils/tillPaper";

const TILL = EOD_TILL_PRINTER;

const props = defineProps({
	modelValue: { type: Boolean, required: true },
	closingShiftName: { type: String, default: "" },
	//// Neoffice — the open shift whose X ticket is printed (14.12.2026): given with no closing shift, the dialog prints that.
	openingShift: { type: String, default: "" },
	//// Neoffice — the amounts already typed in the closing window, by mode of payment (22.12.2026): the X ticket says them as provisional.
	counted: { type: Object, default: null },
	//// Neoffice — the recap of the whole till (14.12.2026): { posProfile, closingShifts, counted }, no closing shifts meaning the X recap of
	//// the sessions still open, with the amounts typed so far (`counted`, by opening shift).
	recap: { type: Object, default: null },
	//// Neoffice — the till the paper is for (20.12.2026): the sale page follows a till's printer only while a session is open, so the
	//// window of a closed session reads it again from here.
	posProfile: { type: String, default: "" },
});
const isRecap = computed(() => Boolean(props.recap));
const isX = computed(
	() => !isRecap.value && Boolean(props.openingShift) && !props.closingShiftName
);
// An X ticket and a recap have no QZ Tray printer (the server lays them out for the Star), and no later: the shift is still open
const noReport = computed(() => isX.value || isRecap.value);
//// Neoffice — the receipt printer a ticket goes to, with no list to pick from (20.12.2026): the till's own Star one, or, for the end-of-day
//// report only, the QZ Tray printer saved on this device (useTicketPrinter.js). None: no ticket from here.
const { ticketPrinter, readTillPrinter, whatItLacks } = useTicketPrinter(
	() => props.posProfile || props.recap?.posProfile || "",
	() => noReport.value
);
//// Neoffice — the Z with the list of its tickets (22.12.2026): asked for each time, the sheet alone being what is printed every evening. The
//// list is laid out by the server, for the till's own printer: a QZ Tray one prints a format of the browser's and has only the sheet.
const withTickets = ref(false);
const isZ = computed(() => !isX.value && !recapIsX.value);
const canPrintTicket = computed(
	() =>
		Boolean(ticketPrinter.value) && (!withTickets.value || ticketPrinter.value.value === TILL)
);
const noTicketText = computed(() =>
	ticketPrinter.value
		? __(
				"This receipt printer cannot print the list of the tickets: take the PDF, or send it by e-mail."
		  )
		: __("This till has no receipt printer: take the PDF, or send it by e-mail.")
);
//// Neoffice — the three ways out of a paper (20.12.2026): a ticket, a PDF file, or an e-mail.
const outputWay = ref("print");
const ways = computed(() => [
	{ value: "print", label: __("Ticket"), icon: "printer", disabled: !canPrintTicket.value },
	{ value: "pdf", label: __("PDF"), icon: "file-text" },
	{ value: "email", label: __("E-mail"), icon: "mail" },
]);
const goLabel = computed(() =>
	outputWay.value === "pdf"
		? __("Download the PDF")
		: outputWay.value === "email"
		? __("Send by e-mail")
		: __("Print")
);
// The paper this dialog is about, as the helpers of printEod.js name it
const paper = computed(() => ({
	closingShift: isRecap.value || isX.value ? "" : props.closingShiftName,
	openingShift: isX.value ? props.openingShift : "",
	recap: isRecap.value ? props.recap : null,
	withTickets: isZ.value && withTickets.value,
	counted: isX.value ? props.counted : null,
}));
const recapIsX = computed(() => isRecap.value && !props.recap.closingShifts?.length);
const saysTheCount = computed(
	() =>
		!isZ.value &&
		Object.keys((isRecap.value ? props.recap.counted : props.counted) || {}).length > 0
);
const dialogTitle = computed(() =>
	isZ.value ? __("Print the Z") : isRecap.value ? __("X recap of all sessions") : __("X ticket")
);
// "done": the report was sent; "later": the cashier chose not to print now.
const emit = defineEmits(["update:modelValue", "done", "later"]);

const open = computed({
	get: () => props.modelValue,
	set: (value) => emit("update:modelValue", value),
});

const printing = ref(false);
const errorMessage = ref("");
const emailRecipients = ref("");
const sendingEmail = ref(false);
const emailMessage = ref("");

//// Neoffice — the sale page stops following the till's printer when the session closes, so the store is empty when the closing report opens:
//// the till is read again here, and the ticket is offered once its printer is known, unless the person has already chosen a way.
let wayPicked = false;
// The window of frappe-ui says it closes two or three times for one Escape
let isLeft = false;
function pickWay(way) {
	wayPicked = true;
	outputWay.value = way;
}
async function offerTheTicket() {
	await readTillPrinter();
	if (props.modelValue && !wayPicked && ticketPrinter.value) outputWay.value = "print";
}
watch(
	() => props.modelValue,
	(isOpen) => {
		if (!isOpen) return;
		isLeft = false;
		errorMessage.value = "";
		emailMessage.value = "";
		// A till with a receipt printer starts on the ticket; without one, on the PDF.
		outputWay.value = ticketPrinter.value ? "print" : "pdf";
		wayPicked = false;
		withTickets.value = false;
		loadEmailDefaults();
		offerTheTicket();
	},
	{ immediate: true }
);
// The ticket goes grey when the printer goes away while it is picked: the PDF takes over
watch(canPrintTicket, (can) => {
	if (!can && outputWay.value === "print") outputWay.value = "pdf";
});

async function loadEmailDefaults() {
	try {
		const result = await call(
			"pos_next.api.eod_report.get_eod_email_defaults",
			emailDefaultsArgsOf(paper.value)
		);
		emailRecipients.value = (result?.message || result)?.recipients || "";
	} catch {
		emailRecipients.value = "";
	}
}

async function sendEmail() {
	if (!emailRecipients.value.trim()) return;
	sendingEmail.value = true;
	errorMessage.value = "";
	emailMessage.value = "";
	try {
		await emailPaper(paper.value, emailRecipients.value);
		emailMessage.value = __("The report was sent by e-mail.");
	} catch (err) {
		console.warn("[eod] e-mail failed", err);
		errorMessage.value = __("The e-mail was not sent. Check the address and try again.");
	} finally {
		sendingEmail.value = false;
	}
}

// The PDF opens in a tab of its own: the cashier saves it or prints it from there
function openPdf() {
	errorMessage.value = "";
	emailMessage.value = "";
	window.open(pdfUrlOf(paper.value), "_blank", "noopener");
}

// The button of the dialog does what the chosen way says
function go() {
	if (outputWay.value === "pdf") return openPdf();
	if (outputWay.value === "email") return sendEmail();
	return print();
}

async function print() {
	const target = ticketPrinter.value;
	if (!target || (!props.closingShiftName && !noReport.value)) return;
	printing.value = true;
	errorMessage.value = "";
	try {
		//// Neoffice — `answer` and `printed`: see sayWhatCameOut (31.12.2026)
		let answer;
		const printed = isRecap.value
			? __("Recap printed")
			: isX.value
			? __("X ticket printed")
			: __("EOD report printed successfully");
		if (isRecap.value) {
			answer = await printRecap(props.recap, paper.value.withTickets);
		} else if (isX.value) {
			answer = await printXReport(props.openingShift, props.counted);
		} else {
			answer = await printEODReport(
				props.closingShiftName,
				target.value,
				paper.value.withTickets
			);
		}
		sayWhatCameOut(answer, target, printed);
		isLeft = true;
		open.value = false;
		emit("done");
	} catch (err) {
		console.warn("[eod] print failed", err);
		errorMessage.value = __(
			"The report did not print. Check the receipt printer, or take the PDF or the e-mail."
		);
	} finally {
		printing.value = false;
	}
}

//// Neoffice — « printed » was said as soon as the server had queued the paper, by whoever opened this window (31.12.2026). It is sent, then held by a printer that is away or
//// lacks something, then printed, or not: each is said when it is true, this window being shut. A QZ Tray printer has printed when it answers.
function sayWhatCameOut(answer, target, printed) {
	const { showSuccess, showInfo, showWarning, showError } = useToast();
	if (target.value !== TILL) return showSuccess(printed);
	const aloud = {
		sent: showInfo,
		held: showWarning,
		failed: showError,
		printed: () => showSuccess(printed),
		unknown: () => {},
	};
	let sent = false;
	followPaper(answer, {
		printer: target.label,
		lacks: whatItLacks,
		say: (phase, text) => {
			if (phase === "sent" && sent) return;
			sent = true;
			aloud[phase](text);
		},
	});
}

function later() {
	if (isLeft) return;
	isLeft = true;
	open.value = false;
	emit("later");
}
</script>
