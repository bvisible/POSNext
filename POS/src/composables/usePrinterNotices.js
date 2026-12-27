//// Neoffice — added file (no upstream equivalent). The cashier is told at the moment a printer of the till starts to lack something (asked on 27.12.2026: « est-ce que ça peut remonter un message pour
//// dire il n'y a plus de papier ? »). The sign of the header stays (components/pos/PrinterPill.vue), and somebody who waits for a ticket or for an open drawer does not look at it.
import { computed, ref, watch } from "vue"
import { useToast } from "@/composables/useToast"
import { afterASale, explained, opensTheDrawer, TIME_TO_ACT_MS, troublesOf } from "@/utils/printerTrouble"

/** A roll that will last a while is said by the sign alone. */
const worthAWord = (config) => troublesOf(config).filter(({ trouble }) => trouble !== "low")

/**
 * @param {object} store the till's printers (stores/cloudPrnt.js). Nothing is said when the till is opened on a printer that lacks something already, nor while somebody puts it right:
 *   to change a roll the cover is opened, then shut.
 */
export function usePrinterNotices(store) {
	const { showWarning, showSuccess, showError } = useToast()
	watch(
		() => store.config,
		(now, before) => {
			if (!now || !before) return
			const known = new Set(worthAWord(before).map(({ printer }) => printer))
			const fresh = worthAWord(now).find(({ printer }) => !known.has(printer))
			if (!fresh) return
			const { title, todo } = explained(fresh)
			showWarning(`${title}. ${todo}`, TIME_TO_ACT_MS)
		},
	)

	/** Whether the last sale opens the drawer. */
	const opened = ref(false)
	/** What the last sale did not do at the printer, as long as the printer lacks something: its receipt, its drawer. "" when all went well. */
	const saidAfterTheSale = computed(() => afterASale({ trouble: store.receiptTrouble, opened: opened.value, printed: store.printsOnSubmit }))

	/** To call when a sale is booked, with what its payment window handed over. The printer is looked at again: the roll may have ended with this receipt. */
	function saleBooked(paid) {
		opened.value = opensTheDrawer(store.config?.open_drawer, paid)
		store.lookAgain()
		return saidAfterTheSale.value
	}

	/** The drawer of `printer` was taken away for good, says somebody who sets the printers: its sign goes, until a drawer is plugged in again. */
	async function noMoreDrawer(printer) {
		try {
			await store.forgetTheDrawer(printer)
			showSuccess(__("The till says no more about a drawer. It will know the next one you plug in."))
		} catch {
			showError(__("Failed to save settings"))
		}
	}

	return { saleBooked, saidAfterTheSale, noMoreDrawer }
}
