import { call } from "@/utils/apiWrapper";
import { db, getSetting, setSetting } from "./db";
import { offlineState } from "./offlineState";
//// Neoffice — the place of each payment key (26.12.2026)
import { inTheirPlaces, withTheirPlaces } from "../paymentMethodPlaces";

// Cache structure definition - modify this when cache structure changes
const CACHE_STRUCTURE = {
	// Define what gets cached
	items: ["item_code", "item_name", "item_group", "barcodes", "price", "stock"],
	customers: ["name", "customer_name", "mobile_no", "email_id"],
	item_prices: ["price_list", "item_code", "price"],
	local_stock: ["item_code", "warehouse", "actual_qty"],
	payment_methods: ["mode_of_payment", "pos_profile", "default", "allow_in_returns", "type"],
};

// Generate cache version from structure hash
function getCacheStructureHash(structure) {
	const structureString = JSON.stringify(structure);
	let hash = 0;
	for (let i = 0; i < structureString.length; i++) {
		const char = structureString.charCodeAt(i);
		hash = (hash << 5) - hash + char;
		hash = hash & hash;
	}
	return Math.abs(hash);
}

// Auto-increment cache version based on structure changes
function getCacheVersion() {
	const structureHash = getCacheStructureHash(CACHE_STRUCTURE);
	const storedHash = localStorage.getItem("pos_next_cache_structure_hash");
	const storedVersion = Number.parseInt(localStorage.getItem("pos_next_cache_version") || "1");

	if (storedHash !== structureHash.toString()) {
		const newVersion = storedVersion + 1;
		console.log(`Cache structure changed. Upgrading from v${storedVersion} to v${newVersion}`);
		localStorage.setItem("pos_next_cache_structure_hash", structureHash.toString());
		localStorage.setItem("pos_next_cache_version", newVersion.toString());
		return newVersion;
	}

	return storedVersion;
}

export const CACHE_VERSION = getCacheVersion();

// In-memory cache for fast access
export const memory = {
	// Offline queues
	offline_invoices: [],
	offline_customers: [],
	offline_payments: [],

	// Cached data
	items: [],
	customers: [],
	item_prices: {},
	local_stock: {},
	payment_methods: [],

	// Metadata
	items_last_sync: null,
	customers_last_sync: null,
	payment_methods_last_sync: null,
	cache_ready: false,
	stock_cache_ready: false,
	manual_offline: false,

	// Cache version
	cache_version: CACHE_VERSION,
};

// Initialize memory cache from IndexedDB
export const initMemoryCache = async () => {
	try {
		console.log("Initializing memory cache...");

		// Load cache version
		const storedVersion = await getSetting("cache_version", CACHE_VERSION);
		if (storedVersion !== CACHE_VERSION) {
			console.log("Cache version mismatch, clearing cache...");
			await clearAllCache();
			await setSetting("cache_version", CACHE_VERSION);
			memory.cache_version = CACHE_VERSION;
		}

		// Load items last sync timestamp
		memory.items_last_sync = await getSetting("items_last_sync", null);
		memory.customers_last_sync = await getSetting("customers_last_sync", null);
		memory.cache_ready = await getSetting("cache_ready", false);
		memory.stock_cache_ready = await getSetting("stock_cache_ready", false);
		memory.manual_offline = await getSetting("manual_offline", false);

		// Sync manual_offline to centralized state manager
		if (memory.manual_offline) {
			offlineState.setManualOffline(true, { silent: true });
		}

		// Load items count (don't load all items into memory, too heavy)
		const itemsCount = await db.items.count();
		const customersCount = await db.customers.count();

		console.log(`Cache initialized: ${itemsCount} items, ${customersCount} customers`);
		console.log(
			`Cache ready: ${memory.cache_ready}, Stock ready: ${memory.stock_cache_ready}`
		);

		return true;
	} catch (error) {
		console.error("Failed to initialize memory cache:", error);
		return false;
	}
};

// Check if cache is ready for offline use
export const isCacheReady = () => {
	return memory.cache_ready;
};

// Check if stock cache is ready
export const isStockCacheReady = () => {
	return memory.stock_cache_ready;
};

// Get manual offline state (uses centralized offlineState)
export const isManualOffline = () => {
	return offlineState.manualOffline;
};

// Set manual offline state (uses centralized offlineState)
export const setManualOffline = async (state) => {
	offlineState.setManualOffline(!!state);
	// Also persist to settings for worker initialization
	await setSetting("manual_offline", !!state);
	memory.manual_offline = !!state;
};

// Toggle manual offline (uses centralized offlineState)
export const toggleManualOffline = async () => {
	const newState = offlineState.toggleManualOffline();
	await setSetting("manual_offline", newState);
	memory.manual_offline = newState;
	return newState;
};

// Load items from server (returns data for worker to cache)
export const cacheItemsFromServer = async (posProfile) => {
	try {
		console.log("Fetching items from server...");

		const response = await call("pos_next.api.items.get_items", {
			pos_profile: posProfile,
			start: 0,
			limit: 9999, // Get all items
		});

		if (response.message && Array.isArray(response.message)) {
			const items = response.message;

			// Process items to add searchable fields
			const processedItems = items.map((item) => ({
				...item,
				barcodes: item.item_barcode
					? Array.isArray(item.item_barcode)
						? item.item_barcode.map((b) => b.barcode).filter(Boolean)
						: [item.item_barcode]
					: [],
			}));

			console.log(`Fetched ${processedItems.length} items from server`);
			return { items: processedItems };
		}

		return { items: [] };
	} catch (error) {
		console.error("Error fetching items from server:", error);
		throw error;
	}
};

//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
// Load customers from server (returns data for worker to cache)
export const cacheCustomersFromServer = async (posProfile) => {
	try {
		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		console.log("Fetching customers from server...");

		const response = await call("pos_next.api.customers.get_customers", {
			//// Neoffice — Biome reformat only: the call() payload re-indented onto its own lines
			//// (458d81a9). Same endpoint, same arguments — limit 0 already meant "all" upstream.
			//// remove BrainWise branding, add restaurant mode, and code formatting — 458d81a
			pos_profile: posProfile,
			start: 0,
			limit: 0, // Get all customers
		});

		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		if (response.message && Array.isArray(response.message)) {
			const customers = response.message;

			console.log(`Fetched ${customers.length} customers from server`);
			return { customers };
		}

		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		return { customers: [] };
	} catch (error) {
		console.error("Error fetching customers from server:", error);
		throw error;
	}
};

// Search items in cache
export const searchCachedItems = async (searchTerm = "", limit = 50) => {
	try {
		if (!searchTerm) {
			return await db.items.limit(limit).toArray();
		}

		const term = searchTerm.toLowerCase();

		// Search by item code, name, or barcode
		const results = await db.items
			.where("item_code")
			.startsWithIgnoreCase(term)
			.or("item_name")
			.startsWithIgnoreCase(term)
			.or("barcodes")
			.equals(term)
			.limit(limit)
			.toArray();

		return results;
	} catch (error) {
		console.error("Error searching cached items:", error);
		return [];
	}
};

// Search customers in cache
export const searchCachedCustomers = async (searchTerm = "", limit = 50) => {
	try {
		if (!searchTerm) {
			return await db.customers.limit(limit).toArray();
		}

		const term = searchTerm.toLowerCase();

		//// Neoffice — upstream searched customers with a Dexie startsWithIgnoreCase, so only a
		//// prefix of a single field matched: a cashier typing "Dupont" found nothing for "Jean
		//// Dupont", and "Dupont Jean" found nothing at all. Replaced by an in-memory tokenized
		//// match — every word must appear somewhere in name, mobile or email, in any order
		//// (d29af088, 2026-07-09 "barcode error toast, UOM dialog dedup, any-order customer
		//// search"). The same change was applied to the worker and to the backend query.
		//// tokenized any-order search (was startsWith → missed "Dupont" in "Jean Dupont")
		// Split the query into words and require each to match somewhere in the
		// name / mobile / email, in any order. The previous startsWithIgnoreCase
		// only matched the very beginning of customer_name, so "Dupont" never
		// found "Jean Dupont".
		const tokens = term.split(/\s+/).filter(Boolean);
		const all = await db.customers.toArray();
		const results = all
			.filter((cust) => {
				const haystack =
					(cust.customer_name || "").toLowerCase() +
					" " +
					(cust.mobile_no || "").toLowerCase() +
					" " +
					(cust.email_id || "").toLowerCase();
				return tokens.every((tok) => haystack.includes(tok));
			})
			.slice(0, limit);

		return results;
	} catch (error) {
		console.error("Error searching cached customers:", error);
		return [];
	}
};

// Get item from cache by code
export const getCachedItem = async (itemCode) => {
	try {
		return await db.items.get(itemCode);
	} catch (error) {
		console.error("Error getting cached item:", error);
		return null;
	}
};

// Get customer from cache by name
export const getCachedCustomer = async (customerName) => {
	try {
		return await db.customers.get(customerName);
	} catch (error) {
		console.error("Error getting cached customer:", error);
		return null;
	}
};

// Check if cache needs refresh (older than 24 hours)
export const needsCacheRefresh = () => {
	if (!memory.items_last_sync) return true;

	const ONE_DAY = 24 * 60 * 60 * 1000;
	const now = Date.now();
	return now - memory.items_last_sync > ONE_DAY;
};

// Clear all cached data
export const clearAllCache = async () => {
	try {
		console.log("Clearing all cache...");

		// Clear IndexedDB tables
		await db.items.clear();
		await db.customers.clear();
		await db.item_prices.clear();
		await db.stock.clear();
		await db.sales_persons.clear();

		// Reset memory
		memory.items = [];
		memory.customers = [];
		memory.item_prices = {};
		memory.local_stock = {};
		memory.items_last_sync = null;
		memory.customers_last_sync = null;
		memory.cache_ready = false;
		memory.stock_cache_ready = false;

		// Update settings
		await setSetting("items_last_sync", null);
		await setSetting("customers_last_sync", null);
		await setSetting("cache_ready", false);
		await setSetting("stock_cache_ready", false);

		console.log("Cache cleared successfully");
		return true;
	} catch (error) {
		console.error("Error clearing cache:", error);
		return false;
	}
};

// Get cache stats
export const getCacheStats = async () => {
	try {
		const itemsCount = await db.items.count();
		const customersCount = await db.customers.count();
		const queuedInvoices = await db.invoice_queue
			.filter((inv) => inv.synced === false)
			.count();

		return {
			items: itemsCount,
			customers: customersCount,
			queuedInvoices,
			cacheReady: memory.cache_ready,
			stockReady: memory.stock_cache_ready,
			lastSync: memory.items_last_sync
				? new Date(memory.items_last_sync).toLocaleString()
				: "Never",
		};
	} catch (error) {
		console.error("Error getting cache stats:", error);
		return {
			items: 0,
			customers: 0,
			queuedInvoices: 0,
			cacheReady: false,
			stockReady: false,
			lastSync: "Error",
		};
	}
};

/**
 * Cache payment methods from server
 * @param {string} posProfile - POS Profile name
 * @returns {Promise<object>} - Result with payment methods array
 */
export async function cachePaymentMethodsFromServer(posProfile) {
	try {
		const result = await call("pos_next.api.pos_profile.get_payment_methods", {
			pos_profile: posProfile,
		});
		const paymentMethods = result?.message || result || [];

		// Add pos_profile to each method for indexing
		//// Neoffice — and its place in the list, which IndexedDB does not keep (utils/paymentMethodPlaces.js, 26.12.2026)
		const methodsWithProfile = withTheirPlaces(paymentMethods).map((method) => ({
			...method,
			pos_profile: posProfile,
		}));

		// Store in IndexedDB
		//// Neoffice — the methods taken off the till leave the copy too: upstream only added to it, so a method removed was still offered offline
		//// (asked on 2026-12-22).
		await db.transaction("rw", db.payment_methods, async () => {
			await db.payment_methods.where("pos_profile").equals(posProfile).delete();
			await db.payment_methods.bulkPut(methodsWithProfile);
		});

		// Update last sync timestamp
		const timestamp = Date.now();
		await setSetting("payment_methods_last_sync", timestamp);
		memory.payment_methods_last_sync = timestamp;

		console.log(`Cached ${paymentMethods.length} payment methods for ${posProfile}`);

		return { payment_methods: paymentMethods };
	} catch (error) {
		console.error("Error caching payment methods:", error);
		throw error;
	}
}

/**
 * Get cached payment methods for a POS Profile
 * @param {string} posProfile - POS Profile name
 * @returns {Promise<Array>} - Array of payment methods
 */
export async function getCachedPaymentMethods(posProfile) {
	try {
		const methods = await db.payment_methods.where("pos_profile").equals(posProfile).toArray();

		return inTheirPlaces(methods); //// Neoffice — was: in the order of the alphabet (26.12.2026)
	} catch (error) {
		console.error("Error getting cached payment methods:", error);
		return [];
	}
}

/**
 * Cache sales persons from server for offline use
 * @param {string} posProfile - POS Profile name
 * @returns {Promise<object>} - Result with sales_persons array
 */
export async function cacheSalesPersonsFromServer(posProfile) {
	try {
		const result = await call("pos_next.api.pos_profile.get_sales_persons", {
			pos_profile: posProfile,
		});
		const salesPersons = result?.message || result || [];

		//// Neoffice — `is_mine` says who the cashier is: it belongs to the user who loaded the list, and the cache is read by whoever opens this till next, so it is not kept
		//// (the payment dialog does the same). And the list REPLACES the till's rows: a person who has left the salon (disabled) stayed in the offline picker for ever (NeoSalon, lot G1).
		// Add pos_profile to each person for indexing
		const personsWithProfile = salesPersons.map(({ is_mine: _mine, ...person }) => ({
			...person,
			pos_profile: posProfile,
		}));

		// Store in IndexedDB
		//// Neoffice — the list replaces the till's rows (see above)
		await db.sales_persons.where("pos_profile").equals(posProfile).delete();
		await db.sales_persons.bulkPut(personsWithProfile);

		// Update last sync timestamp
		const timestamp = Date.now();
		await setSetting("sales_persons_last_sync", timestamp);

		//// Neoffice — formatting only. The Biome pass rejoined this call onto one line
		//// (it now fits lineWidth 80); upstream had it split over three. No behaviour
		//// change — at the next merge take upstream's line and re-run `biome check
		//// --write` rather than resolving by hand (458d81a9, 2026-03-20 "remove BrainWise
		//// branding, add restaurant mode, and code formatting").
		console.log(`Cached ${salesPersons.length} sales persons for ${posProfile}`);

		return { sales_persons: salesPersons };
	} catch (error) {
		console.error("Error caching sales persons:", error);
		throw error;
	}
}

/**
 * Get cached sales persons for a POS Profile
 * @param {string} posProfile - POS Profile name
 * @returns {Promise<Array>} - Array of sales persons
 */
export async function getCachedSalesPersons(posProfile) {
	try {
		const persons = await db.sales_persons.where("pos_profile").equals(posProfile).toArray();

		return persons;
	} catch (error) {
		console.error("Error getting cached sales persons:", error);
		return [];
	}
}

// Initialize cache on import
initMemoryCache();
