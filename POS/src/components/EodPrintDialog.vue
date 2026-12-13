<!-- //// Neoffice — added file (no upstream equivalent). Upstream prints the end-of-day report -->
<!-- //// silently to the one printer saved in the settings, with no way to choose or to put it -->
<!-- //// off. The cashier now picks a QZ Tray printer or the browser print dialog, or prints -->
<!-- //// later; the same dialog serves the shift history (neoffice-maintenance#1235). -->
<!-- //// It also offers the till's own Star receipt printer (the first choice when the till has one), and the -->
<!-- //// normal printer as an A4 sheet through the browser (a tablet hands it to Mopria or the system's print service). -->
<!-- //// It also prints the X ticket (14.12.2026): given the open shift and no closing, the same choices of printer without the QZ Tray -->
<!-- //// ones, and no PDF or e-mail, the shift being still open. -->
<!-- //// It also prints the recap of the whole till (14.12.2026): given `recap`, the same choices, no PDF or e-mail either. -->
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
						<option v-for="name in noReport ? [] : printers" :key="name" :value="name">
							{{ name }}
						</option>
					</select>
				</label>
				<p v-if="loadingPrinters" class="text-xs text-gray-500">
					{{ __("Looking for printers...") }}
				</p>
				<p v-if="errorMessage" class="text-sm text-red-600">{{ errorMessage }}</p>
				<!-- PDF: download, or send by e-mail (recipients set in the POS settings) -->
				<div v-if="!noReport" class="flex flex-col gap-2 border-t border-gray-200 pt-3">
					<span class="text-sm font-medium text-gray-700">{{
						__("Or keep it as a PDF")
					}}</span>
					<div class="flex items-center gap-2">
						<input
							v-model="emailRecipients"
							type="text"
							:disabled="sendingEmail"
							:placeholder="__('E-mail address(es), separated by commas')"
							class="flex-1 rounded-md border border-gray-300 px-3 py-2 text-sm"
						/>
						<Button
							variant="subtle"
							:loading="sendingEmail"
							:disabled="!emailRecipients.trim()"
							@click="sendEmail"
						>
							{{ __("Send by e-mail") }}
						</Button>
					</div>
					<p v-if="emailMessage" class="text-sm text-green-700">{{ emailMessage }}</p>
					<a
						:href="pdfUrl"
						target="_blank"
						rel="noopener"
						class="text-sm text-blue-600 hover:underline"
					>
						{{ __("Download the PDF") }}
					</a>
				</div>
			</div>
		</template>
		<template #actions>
			<div class="flex justify-end gap-2 w-full">
				<Button variant="subtle" :disabled="printing" @click="later">
					{{ noReport ? __("Cancel") : __("Print later") }}
				</Button>
				<Button variant="solid" theme="blue" :loading="printing" @click="print">
					{{ __("Print") }}
				</Button>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
import { Button, Dialog } from "frappe-ui";
import { computed, ref, watch } from "vue";
import {
	EOD_BROWSER_PRINTER,
	EOD_TILL_PRINTER,
	getSavedEodPrinter,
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
// An X ticket and a recap have neither a PDF to mail nor a QZ Tray printer to look for
const noReport = computed(() => isX.value || isRecap.value);
const recapIsX = computed(() => isRecap.value && !props.recap.closingShifts?.length);
const dialogTitle = computed(() => {
	if (isRecap.value) {
		return recapIsX.value
			? __("Print the X recap of all sessions")
			: __("Print the recap of all sessions");
	}
	return isX.value ? __("Print the X ticket") : __("Print the end-of-day report");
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

const pdfUrl = computed(
	() =>
		`/api/method/frappe.utils.print_format.download_pdf?doctype=${encodeURIComponent(
			"POS Closing Shift"
		)}&name=${encodeURIComponent(props.closingShiftName)}&format=${encodeURIComponent(
			"POS Next EOD Report"
		)}&no_letterhead=1&paper=a4`
);

watch(
	() => props.modelValue,
	async (isOpen) => {
		if (!isOpen) return;
		errorMessage.value = "";
		emailMessage.value = "";
		selectedPrinter.value = tillPrinter.value ? TILL : BROWSER;
		if (noReport.value) return;
		loadEmailDefaults();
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
		const result = await call("pos_next.api.eod_report.get_eod_email_defaults", {
			closing_shift: props.closingShiftName,
		});
		emailRecipients.value = (result?.message || result)?.recipients || "";
	} catch {
		emailRecipients.value = "";
	}
}

async function sendEmail() {
	if (!props.closingShiftName || !emailRecipients.value.trim()) return;
	sendingEmail.value = true;
	errorMessage.value = "";
	emailMessage.value = "";
	try {
		await call("pos_next.api.eod_report.send_eod_email", {
			closing_shift: props.closingShiftName,
			recipients: emailRecipients.value,
		});
		emailMessage.value = __("The report was sent by e-mail.");
	} catch (err) {
		console.warn("[eod] e-mail failed", err);
		errorMessage.value = __("The e-mail was not sent. Check the address and try again.");
	} finally {
		sendingEmail.value = false;
	}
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
