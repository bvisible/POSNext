<!-- //// Neoffice — added file (no upstream equivalent). Upstream prints the end-of-day report -->
<!-- //// silently to the one printer saved in the settings, with no way to choose or to put it -->
<!-- //// off. The cashier now picks a QZ Tray printer or the browser print dialog, or prints -->
<!-- //// later; the same dialog serves the shift history (neoffice-maintenance#1235). -->
<!-- //// It also offers the till's own Star receipt printer (the first choice when the till has one), and the -->
<!-- //// normal printer as an A4 sheet through the browser (a tablet hands it to Mopria or the system's print service). -->
<!-- //// It also prints the X ticket (14.12.2026): given the open shift and no closing, the same choices of printer without the QZ Tray -->
<!-- //// ones, and no PDF or e-mail, the shift being still open. -->
<!-- //// It also prints the recap of the whole till (14.12.2026): given `recap`, the same choices, no PDF or e-mail either. -->
<!-- //// And every paper goes out three ways (20.12.2026): printed, as a PDF to save, or by e-mail: a till worked from a computer has no receipt printer. -->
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
				<!-- //// Neoffice — print, PDF or e-mail: three ways out, the choice of the person (20.12.2026) -->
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
						:disabled="printing || sendingEmail"
						class="flex min-h-[48px] items-center justify-center gap-2 rounded-lg border-2 px-3 py-2 text-sm font-medium transition-colors"
						:class="
							outputWay === way.value
								? 'border-blue-600 bg-blue-50 text-blue-700'
								: 'border-gray-200 bg-white text-gray-700 hover:border-gray-400'
						"
						@click="outputWay = way.value"
					>
						<FeatherIcon :name="way.icon" class="h-5 w-5" />
						{{ way.label }}
					</button>
				</div>
				<template v-if="outputWay === 'print'">
					<label class="flex flex-col gap-1 text-sm font-medium text-gray-700">
						{{ __("Printer") }}
						<select
							v-model="selectedPrinter"
							:disabled="loadingPrinters || printing"
							class="rounded-md border border-gray-300 bg-white px-3 py-2 text-sm"
						>
							<option v-if="tillPrinter" :value="TILL">
								{{ __("Till receipt printer ({0})", [tillPrinter.label]) }}
							</option>
							<option :value="BROWSER">
								{{ __("Normal printer, A4 sheet (print dialog)") }}
							</option>
							<option v-for="name in noQz ? [] : printers" :key="name" :value="name">
								{{ name }}
							</option>
						</select>
					</label>
					<p v-if="loadingPrinters" class="text-xs text-gray-500">
						{{ __("Looking for printers...") }}
					</p>
				</template>
				<p v-else-if="outputWay === 'pdf'" class="text-sm text-gray-600">
					{{ __("The report opens as a PDF file (A4 sheet), to save or to print.") }}
				</p>
				<div v-else class="flex flex-col gap-1">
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
	EOD_BROWSER_PRINTER,
	EOD_TILL_PRINTER,
	emailDefaultsArgsOf,
	emailPaper,
	getSavedEodPrinter,
	pdfUrlOf,
	printEODReport,
	printXReport,
	printRecap,
	saveEodPrinter,
} from "../utils/printEod";
import { call } from "@/utils/apiWrapper";
import { useCloudPrntStore } from "@/stores/cloudPrnt";
import { findPrinters } from "../utils/qzTray";

const BROWSER = EOD_BROWSER_PRINTER;
const TILL = EOD_TILL_PRINTER;

// The Star receipt printer of the till, when it has one: the report goes there first.
const tillPrinter = computed(() => useCloudPrntStore().receiptPrinter);

const props = defineProps({
	modelValue: { type: Boolean, required: true },
	closingShiftName: { type: String, default: "" },
	//// Neoffice — the open shift whose X ticket is printed (14.12.2026): given with no closing shift, the dialog prints that.
	openingShift: { type: String, default: "" },
	//// Neoffice — the recap of the whole till (14.12.2026): { posProfile, closingShifts }, no closing shifts meaning the X recap of
	//// the sessions still open.
	recap: { type: Object, default: null },
});
const isRecap = computed(() => Boolean(props.recap));
const isX = computed(
	() => !isRecap.value && Boolean(props.openingShift) && !props.closingShiftName
);
// An X ticket and a recap have no QZ Tray printer to look for (the server lays them out), and no later: the shift is still open
const noReport = computed(() => isX.value || isRecap.value);
const noQz = noReport;
//// Neoffice — the three ways out of a paper (20.12.2026): printed, as a PDF file, or by e-mail.
const outputWay = ref("print");
const ways = computed(() => [
	{ value: "print", label: __("Paper"), icon: "printer" },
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

const printers = ref([]);
const selectedPrinter = ref(BROWSER);
const loadingPrinters = ref(false);
const printing = ref(false);
const errorMessage = ref("");
const emailRecipients = ref("");
const sendingEmail = ref(false);
const emailMessage = ref("");

watch(
	() => props.modelValue,
	async (isOpen) => {
		if (!isOpen) return;
		errorMessage.value = "";
		emailMessage.value = "";
		outputWay.value = "print";
		selectedPrinter.value = tillPrinter.value ? TILL : BROWSER;
		loadEmailDefaults();
		if (noQz.value) return;
		loadingPrinters.value = true;
		try {
			printers.value = await findPrinters();
		} catch {
			printers.value = [];
		} finally {
			loadingPrinters.value = false;
		}
		// A till with its own printer starts on it, whatever was picked last time; without one, the last pick.
		if (tillPrinter.value) return;
		const saved = getSavedEodPrinter();
		if (saved === BROWSER || printers.value.includes(saved)) {
			selectedPrinter.value = saved;
		}
	},
	{ immediate: true }
);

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
	if (!props.closingShiftName && !noReport.value) return;
	printing.value = true;
	errorMessage.value = "";
	try {
		if (isRecap.value) {
			await printRecap(props.recap, selectedPrinter.value);
		} else if (isX.value) {
			await printXReport(props.openingShift, selectedPrinter.value);
		} else {
			await printEODReport(props.closingShiftName, selectedPrinter.value);
			saveEodPrinter(selectedPrinter.value);
		}
		open.value = false;
		emit("done");
	} catch (err) {
		console.warn("[eod] print failed", err);
		errorMessage.value = __(
			"The report did not print. Pick another printer or the browser dialog, or print it later."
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
