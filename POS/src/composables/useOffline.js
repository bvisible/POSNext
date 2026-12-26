import { deleteOfflineInvoice, syncOfflineExpenses, syncOfflineInvoices } from "@/utils/offline"; //// Neoffice — `deleteOfflineInvoice`, see deletePending
//// Neoffice — the till's drawer movements made offline (ours) are sent with the sales and the expenses.
import { syncOfflineCashMovements } from "@/utils/offline/cashMovements";
import { offlineState } from "@/utils/offline/offlineState";
import { offlineWorker } from "@/utils/offline/workerClient";
import { computed, onMounted, onUnmounted, ref, watch } from "vue";

export function useOffline() {
	// Reactive state that syncs with centralized offlineState
	const isOffline = ref(offlineState.isOffline);
	const pendingInvoicesCount = ref(0);
	const isSyncing = ref(false);
	const connectionQuality = ref(offlineState.getConnectionQuality());

	// Track previous offline state for transition detection
	let wasOffline = offlineState.isOffline;
	let unsubscribe = null;

	// Update offline status from centralized state
	const updateOfflineStatus = () => {
		isOffline.value = offlineState.isOffline;
		connectionQuality.value = offlineState.getConnectionQuality();
	};

	// Update pending invoices count using worker
	const updatePendingCount = async () => {
		try {
			pendingInvoicesCount.value = await offlineWorker.getOfflineInvoiceCount();
		} catch (error) {
			console.error("[useOffline] Error getting pending count:", error);
		}
	};

	// Save invoice offline using worker
	const saveInvoiceOffline = async (invoiceData) => {
		try {
			await offlineWorker.saveOfflineInvoice(invoiceData);
			await updatePendingCount();
			return true;
		} catch (error) {
			console.error("[useOffline] Error saving invoice offline:", error);
			throw error;
		}
	};

	// Sync pending invoices and expenses
	const syncPending = async () => {
		if (isOffline.value) {
			throw new Error("Cannot sync while offline");
		}

		isSyncing.value = true;
		try {
			//// Neoffice — the drawer movements' queue is sent with the others, as in stores/posSync.js.
			const [invoiceResult, expenseResult, cashMovementResult] = await Promise.all([
				syncOfflineInvoices(),
				syncOfflineExpenses(),
				//// Neoffice — the drawer movements' queue (see above).
				syncOfflineCashMovements(),
			]);
			await updatePendingCount();
			//// Neoffice — the drawer movements' results are added to the others'.
			return {
				success:
					(invoiceResult?.success || 0) +
					(expenseResult?.success || 0) +
					(cashMovementResult?.success || 0),
				failed:
					(invoiceResult?.failed || 0) + (expenseResult?.failed || 0) + (cashMovementResult?.failed || 0),
				skipped:
					(invoiceResult?.skipped || 0) +
					(expenseResult?.skipped || 0) +
					(cashMovementResult?.skipped || 0),
				errors: [
					...(invoiceResult?.errors || []),
					...(expenseResult?.errors || []),
					...(cashMovementResult?.errors || []),
				],
				invoices: invoiceResult,
				expenses: expenseResult,
				//// Neoffice — the drawer movements' own result.
				cashMovements: cashMovementResult,
			};
		} catch (error) {
			console.error("[useOffline] Error syncing offline documents:", error);
			throw error;
		} finally {
			isSyncing.value = false;
		}
	};

	// Get pending invoices using worker
	const getPending = async () => {
		return await offlineWorker.getOfflineInvoices();
	};

	// Delete pending invoice using worker
	const deletePending = async (id) => {
		await deleteOfflineInvoice(id); //// Neoffice — a colleague's is not hers to delete: see the queue (26.12.2026)
		await updatePendingCount();
	};

	// Cache data using worker
	const cacheData = async (items, customers) => {
		try {
			if (items && items.length > 0) {
				await offlineWorker.cacheItems(items);
			}
			if (customers && customers.length > 0) {
				await offlineWorker.cacheCustomers(customers);
			}
			return true;
		} catch (error) {
			console.error("[useOffline] Error caching data:", error);
			return false;
		}
	};

	// Search cached items using worker
	const searchItems = async (searchTerm, limit = 50) => {
		return await offlineWorker.searchCachedItems(searchTerm, limit);
	};

	// Search cached customers using worker
	const searchCustomers = async (searchTerm, limit = 20) => {
		return await offlineWorker.searchCachedCustomers(searchTerm, limit);
	};

	// Check if cache is ready using worker
	const checkCacheReady = async () => {
		return await offlineWorker.isCacheReady();
	};

	// Get cache stats using worker
	const getCacheStats = async () => {
		return await offlineWorker.getCacheStats();
	};

	// Handle state changes from centralized manager
	const handleStateChange = async (state) => {
		const nowOffline = state.isOffline;

		// Update reactive refs
		isOffline.value = nowOffline;
		connectionQuality.value = state.quality || offlineState.getConnectionQuality();

		// Detect transition from offline to online
		if (wasOffline && !nowOffline) {
			console.log("[useOffline] Transition to online detected, syncing...");
			try {
				await syncPending();
			} catch (error) {
				console.error("[useOffline] Auto-sync failed:", error);
			}
		}

		wasOffline = nowOffline;
	};

	// Force immediate connectivity check
	const checkConnectivity = async () => {
		const state = await offlineState.checkConnectivity();
		isOffline.value = state.isOffline;
		connectionQuality.value = state.quality;
		return state;
	};

	// Handle invoice sync completion
	const handleInvoicesSynced = () => {
		console.log("[useOffline] Invoices synced event received, updating count...");
		updatePendingCount();
	};

	onMounted(() => {
		// Initial state sync
		updateOfflineStatus();
		updatePendingCount();

		// Subscribe to centralized state changes
		unsubscribe = offlineState.subscribe(handleStateChange);

		// Listen for sync completion events
		window.addEventListener("offlineInvoicesSynced", handleInvoicesSynced, {
			passive: true,
		});
	});

	onUnmounted(() => {
		// Cleanup subscription
		if (unsubscribe) {
			unsubscribe();
			unsubscribe = null;
		}

		window.removeEventListener("offlineInvoicesSynced", handleInvoicesSynced);
	});

	return {
		isOffline,
		pendingInvoicesCount,
		isSyncing,
		connectionQuality,
		saveInvoiceOffline,
		syncPending,
		getPending,
		deletePending,
		cacheData,
		searchItems,
		searchCustomers,
		checkCacheReady,
		getCacheStats,
		checkConnectivity,
		updateOfflineStatus,
		updatePendingCount,
	};
}
