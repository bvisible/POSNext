// //// Neoffice — added file (no upstream equivalent).
import { isLocalOnlyInvoiceName } from "@/utils/printInvoice"

/**
 * What the window after a payment says (24.12.2026). An invoice that is booked is named, as upstream has it. A sale the server does not know yet has no number: upstream gave the waiter the
 * key of the device (« Invoice pos_offline_6c69fddf-… created successfully ») and a button to mail an invoice that does not exist. It stays here, and leaves by itself.
 * @param {string} name the invoice of the site, or the key under which this device keeps the sale
 */
export function afterThePayment(name) {
	if (isLocalOnlyInvoiceName(name)) {
		return {
			title: __("Sale kept on this device"),
			said: __("It is sent by itself once the network is back."),
			canBeMailed: false,
		}
	}
	return {
		title: __("Invoice Created Successfully"),
		said: __("Invoice {0} created successfully!", [name]),
		canBeMailed: true,
	}
}
