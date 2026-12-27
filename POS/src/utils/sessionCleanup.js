import { clearAllOfflineReceiptPayloads } from "@/utils/offline/offlineReceiptCache";
//// Neoffice — upstream also imported clearAllDrafts here: signing out no longer erases the held tickets (see the end of cleanupUserSession; 08.11.2026).
import { usePOSCartStore } from "@/stores/posCart";
import { usePOSUIStore } from "@/stores/posUI";
import { offlineWorker } from "@/utils/offline/workerClient";
import { useCustomerSearchStore } from "@/stores/customerSearch";
//// Neoffice — the bootstrap and the till's settings carry what the user may do (restaurant_can, NeoResto lot 1,
//// task 3): both are reset at logout, below.
import { useBootstrapStore } from "@/stores/bootstrap";
import { usePOSSettingsStore } from "@/stores/posSettings";
//// Neoffice — the notices of a guest's order are meant for the user who leaves, not for whoever signs in next (the floor alerts, Daniel, 01.11).
import { useFloorNoticesStore } from "@/stores/floorNotices";
//// Neoffice — the next sign-in is a session of its own: the till asks again to keep its staff signed in (utils/keepSignedIn.js).
import { forgetKeepSignedIn } from "@/utils/keepSignedIn";
//// Neoffice — the person who serves, the colleagues listed and the kind of the items belong to the user who leaves (NeoSalon, lot G1).
import { useWhoServesStore } from "@/stores/whoServes";
import { forgetItemKinds } from "@/utils/itemKinds";
import { clearSalesPersonsSessionCache } from "@/utils/salesPersonsList";
//// Neoffice — what the device keeps of the till for a cut is the leaving user's as well (utils/keptAnswers.js, 24.12.2026).
import { forgetWhatIsKept } from "@/utils/offline/serviceStore";
import { useSessionLock } from "@/composables/useSessionLock";
import { shiftState } from "@/composables/useShift";
//// Neoffice — signing out during a training also forgets what the browser put aside of the shop for this person (utils/trainingBorder.js).
import { forgetAside } from "@/utils/trainingBorder";
//// Neoffice — what the page still reads for the person who leaves stops there (utils/signOuts.js).
import { tellOfASignOut } from "@/utils/signOuts";

// All user-specific localStorage keys that must be cleared on logout.
// Device-level settings (pos_qz_printer_name, pos_stock_sync_settings,
// pos_performance_tier, pos_next_language, pos_next_schema_*, pos_next_cache_*)
// are intentionally NOT cleared.
const USER_KEYS = [
	"pos_session_lock",
	"pos_session_pwd_hash",
	"pos_lock_attempts",
	//// Neoffice — the personal till code: what the device knew of it, the hash made for offline use, and the moment of the last use.
	"pos_till_code_state",
	"pos_till_code_hash",
	"pos_last_active",
	"pos_shift_data",
	"pos_recent_customers",
	"pos_frequent_customers",
	"pos_customers_last_sync",
	"pos_invoice_filters",
];

/**
 * Centralized cleanup of all user-specific session state.
 * Call this from every logout path to ensure consistent cleanup
 * regardless of how the user exits (logout button, shift close,
 * lock screen sign-out, or session expiry).
 */
export async function cleanupUserSession() {
	tellOfASignOut(); //// Neoffice — see its import
	// 1. Clear all user-specific localStorage keys
	for (const key of USER_KEYS) {
		localStorage.removeItem(key);
	}
	forgetAside(USER_KEYS); //// Neoffice
	await forgetWhatIsKept().catch(() => {}); //// Neoffice — see its import

	// Clear cashier-specific sessionStorage (offline receipt cache) so the next
	// user on the same tab can't read the previous user's receipts.
	clearAllOfflineReceiptPayloads();

	// 2. Clear Pinia stores
	const cartStore = usePOSCartStore();
	const uiStore = usePOSUIStore();
	//// Neoffice — upstream also drops here its `pendingSubmit` and its saved open cart: neither is in our cart (see stores/posCart.js)
	useCustomerSearchStore().reset();
	cartStore.clearCart();
	// Reset shift/profile refs that persist in the useInvoice singleton
	// (clearCart intentionally does NOT reset these since it's also called between transactions)
	cartStore.posOpeningShift = null;
	cartStore.posProfile = null;
	uiStore.resetAllDialogs();
	//// Neoffice — the page's bootstrap and the till's settings are the user's who leaves: what he could do
	//// (restaurant_can) would show to whoever signs in next in this tab, since the settings are read from the
	//// bootstrap first. Both are reset: the next user's settings come from the server, his own (NeoResto lot 1,
	//// task 3).
	useBootstrapStore().reset();
	usePOSSettingsStore().resetSettings();
	//// Neoffice — and so are the notices of the floor alerts still on the screen, with their timers.
	useFloorNoticesStore().clear();
	//// Neoffice — and the next sign-in asks to keep its staff signed in again (NeoResto lot 1, 01.11.2026).
	forgetKeepSignedIn();
	//// Neoffice — « Who did the work? » is the leaving user's: the person chosen, the list of colleagues loaded with his own marked, the kinds asked (NeoSalon, lot G1, 09.11.2026).
	useWhoServesStore().reset();
	clearSalesPersonsSessionCache();
	forgetItemKinds();

	// 3. Reset composable singletons
	const { clearLock, stopActivityTracking } = useSessionLock();
	clearLock();
	stopActivityTracking();

	// Reset shift state
	shiftState.value = {
		pos_opening_shift: null,
		pos_profile: null,
		company: null,
		isOpen: false,
		_initialElapsedMs: 0,
		_receivedAt: 0,
	};

	//// Neoffice — ours: the customers go with the session, the held tickets stay (see the end of this function)
	// 4. Clear cached customer PII from IndexedDB
	try {
		await offlineWorker.clearCustomersCache?.();
	} catch (error) {
		try {
			const { clearCustomersCache } = await import("@/utils/offline/items");
			await clearCustomersCache();
		} catch (fallbackError) {
			console.error("Failed to clear customer cache:", error, fallbackError);
		}
	}

	//// Neoffice — upstream erased here, in silence, every ticket held on the device. A held ticket is something to do something with (the product owner, 08.11.2026): it stays, with its
	//// owner (utils/draftOwner), and the closing of the shift and the sign-out dialogs list the ones the user holds so that he keeps or deletes them by his own hand.
}
