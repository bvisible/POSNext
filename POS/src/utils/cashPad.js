//// Neoffice — added file (no upstream equivalent). What the cash block's keypad and the « Part » field of « To collect » (two components of
//// the payment window that know nothing of each other) have to share: whether the keypad is on, and which field is typing (asked on
//// 2026-12-21 on a tablet: with the keypad on, the part is typed on it too and the tablet's own keyboard stays closed).
import { reactive } from "vue";

export const cashPad = reactive({
	// "pad" when the keypad stands in the place of the tray of notes and coins, else "notes" (CashTender.vue keeps it up to date)
	entry: "notes",
	// The function that takes a key of the keypad while another field than « Received » is the one in use (the « Part » field), else null
	partKey: null,
});
