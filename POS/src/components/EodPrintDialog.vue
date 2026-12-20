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
<template>
	<Dialog v-model="open" :options="{ title: dialogTitle, size: 'md' }">
		<template #body-content>
			<div class="flex flex-col gap-3">
				<p v-if="isRecap" class="text-sm text-gray-600">
					{{ recapHint }}
				</p>
				<p v-else-if="isX" class="text-sm text-gray-600">
					{{
						__(
							"The X ticket shows the shift so far. The shift stays open: nothing is closed and nothing is counted."
						)
					}}
				</p>
				<p v-else class="text-sm text-gray-600">
					{{
						__(
							"Choose where to print the report. You can also print it later from the shift history."
						)
					}}
				</p>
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
						:title="way.disabled ? noTicketPrinterText : undefined"
						class="flex min-h-[48px] items-center justify-center gap-2 rounded-lg border-2 px-3 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
						:class="
							outputWay === way.value
								? 'border-blue-600 bg-blue-50 text-blue-700'
								: 'border-gray-200 bg-white text-gray-700 hover:border-gray-400'
						"
						@click="pickWay(way.value)"
					>
						<FeatherIcon :name="way.icon" class="h-5 w-5" />
						{{ way.label }}
					</button>
				</div>
				<p v-if="!ticketPrinter" class="text-sm text-gray-600">
					{{ noTicketPrinterText }}
				</p>
				<p v-if="outputWay === 'print' && ticketPrinter" class="text-sm text-gray-600">
					{{ __("The report goes to the till's receipt printer ({0}).", [ticketPrinter.label]) }}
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
			<div class="flex justify-end gap-2 w-full">
				<Button variant="subtle" :disabled="printing || sendingEmail" @click="later">
					{{ emailMessage ? __("Close") : noReport ? __("Cancel") : __("Print later") }}
				</Button>
				<Button
					variant="solid"
					theme="blue"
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
	getSavedEodPrinter,
	pdfUrlOf,
	printEODReport,
	printXReport,
	printRecap,
} from "../utils/printEod";
import { call } from "@/utils/apiWrapper";
import { useCloudPrntStore } from "@/stores/cloudPrnt";
import { getSavedPrinterName } from "../utils/qzTray";

const TILL = EOD_TILL_PRINTER;

// The Star receipt printer of the till, when it has one: a ticket goes there.
const tillPrinter = computed(() => useCloudPrntStore().receiptPrinter);

const props = defineProps({
	modelValue: { type: Boolean, required: true },
	closingShiftName: { type: String, default: "" },
	//// Neoffice — the open shift whose X ticket is printed (14.12.2026): given with no closing shift, the dialog prints that.
	openingShift: { type: String, default: "" },
	//// Neoffice — the recap of the whole till (14.12.2026): { posProfile, closingShifts }, no closing shifts meaning the X recap of
	//// the sessions still open.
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
//// report only, the QZ Tray printer saved on this device (the POS settings, or one picked in this dialog before). None: no ticket from here.
const ticketPrinter = computed(() => {
	if (tillPrinter.value) return { value: TILL, label: tillPrinter.value.label };
	if (noReport.value) return null;
	const picked = getSavedEodPrinter();
	const name = getSavedPrinterName() || (picked && !picked.startsWith("__") ? picked : "");
	return name ? { value: name, label: name } : null;
});
const noTicketPrinterText = computed(() =>
	__("This till has no receipt printer: take the PDF, or send it by e-mail.")
);
//// Neoffice — the three ways out of a paper (20.12.2026): a ticket, a PDF file, or an e-mail.
const outputWay = ref("print");
const ways = computed(() => [
	{ value: "print", label: __("Ticket"), icon: "printer", disabled: !ticketPrinter.value },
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
}));
const recapIsX = computed(() => isRecap.value && !props.recap.closingShifts?.length);
const dialogTitle = computed(() => {
	if (isRecap.value) {
		return recapIsX.value ? __("X recap of all sessions") : __("Recap of all sessions");
	}
	return isX.value ? __("X ticket") : __("End-of-day report");
});
const recapHint = computed(() =>
	recapIsX.value
		? __(
				"The X recap shows every open session so far, person by person. The sessions stay open: nothing is closed and nothing is counted."
		  )
		: __(
				"The recap shows every session closed together, person by person, with the totals of the till."
		  )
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
function pickWay(way) {
	wayPicked = true;
	outputWay.value = way;
}
async function readTillPrinter() {
	const profile = props.posProfile || props.recap?.posProfile || "";
	const store = useCloudPrntStore();
	if (!profile || store.receiptPrinter) return;
	try {
		await store.load(profile);
	} catch {
		return;
	}
	if (props.modelValue && !wayPicked && ticketPrinter.value) outputWay.value = "print";
}
watch(
	() => props.modelValue,
	(isOpen) => {
		if (!isOpen) return;
		errorMessage.value = "";
		emailMessage.value = "";
		// A till with a receipt printer starts on the ticket; without one, on the PDF.
		outputWay.value = ticketPrinter.value ? "print" : "pdf";
		wayPicked = false;
		loadEmailDefaults();
		readTillPrinter();
	},
	{ immediate: true }
);
// The ticket goes grey when the printer goes away while it is picked: the PDF takes over
watch(ticketPrinter, (printer) => {
	if (!printer && outputWay.value === "print") outputWay.value = "pdf";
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
		if (isRecap.value) {
			await printRecap(props.recap);
		} else if (isX.value) {
			await printXReport(props.openingShift);
		} else {
			await printEODReport(props.closingShiftName, target.value);
		}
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

function later() {
	open.value = false;
	emit("later");
}
</script>
