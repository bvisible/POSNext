//// Neoffice — added file (no upstream equivalent). Where the paper of a closing comes out: the till's own receipt printer, else the QZ Tray one of this device. Taken out of
//// EodPrintDialog.vue so that the end of a session (ClosingPaper.vue) asks the same question (28.12.2026).
import { computed } from "vue";
import { useCloudPrntStore } from "@/stores/cloudPrnt";
import { EOD_TILL_PRINTER, getSavedEodPrinter } from "../utils/printEod";
import { getSavedPrinterName } from "../utils/qzTray";

/**
 * @param {() => string} getProfile the till the paper is for: the sale page follows a till's printer only while a session is open, so it is read again from here
 * @param {() => boolean} onlyTheTills whether the paper is laid out by the server for the till's own printer alone (an X, a recap)
 */
export function useTicketPrinter(getProfile, onlyTheTills = () => false) {
	const tillPrinter = computed(() => useCloudPrntStore().receiptPrinter);
	const ticketPrinter = computed(() => {
		if (tillPrinter.value) return { value: EOD_TILL_PRINTER, label: tillPrinter.value.label };
		if (onlyTheTills()) return null;
		const picked = getSavedEodPrinter();
		const name = getSavedPrinterName() || (picked && !picked.startsWith("__") ? picked : "");
		return name ? { value: name, label: name } : null;
	});
	async function readTillPrinter() {
		const profile = getProfile();
		const store = useCloudPrntStore();
		if (!profile || store.receiptPrinter) return;
		try {
			await store.load(profile);
		} catch {
			// The PDF and the e-mail are there
		}
	}
	//// Neoffice — what the till's printer lacks now, read again: the sale page no longer reads it once the session is closed (31.12.2026)
	async function whatItLacks() {
		const store = useCloudPrntStore();
		const profile = getProfile();
		if (profile) await store.load(profile);
		return store.receiptTrouble || null;
	}
	return { ticketPrinter, readTillPrinter, whatItLacks };
}
