import Dexie from "dexie";
import { logger } from "../logger";
//// Neoffice — each training has its own database: the shop's sales waiting for the network, its articles and its prices are not touched (utils/trainingBorder.js).
import { databaseName } from "../trainingBorder";
//// Neoffice — what the device keeps of the till for a cut (utils/keptAnswers.js) is a cache too: it is emptied with the others below.
import { forgetWhatIsKept } from "./serviceStore";

/** @type {import('../logger').Logger} */
const log = logger.create("OfflineDB");

/**
 //// rebrand: rename POS Next to Neopos — 771950b
 * @fileoverview IndexedDB persistence layer for Neopos offline functionality.
 *
 * This module provides:
 * - Auto-versioned Dexie database with schema migration
 * - Offline caching for items, customers, stock, prices
 * - Queue management for offline invoices and payments
 * - Settings persistence and translation cache
 *
 * Schema changes are auto-detected via hash comparison and trigger version bumps.
 *
 * @module db
 * @see {@link https://dexie.org/} Dexie.js documentation
 */

/** @type {Dexie} Main database instance */
//// Neoffice — see the import marker above: per-training database name.
export const db = new Dexie(databaseName("pos_next_offline"));

/**
 * Database schema definition.
 * Modify this object to change the schema - version will auto-increment.
 *
 * Index notation:
 * - `&` = unique primary key
 * - `++` = auto-increment primary key
 * - `*` = multi-entry index (array field)
 * - `[a+b]` = compound index
 *
 * @constant {Object}
 */
const CURRENT_SCHEMA = {
	// Key-value store for settings and metadata
	settings: "&key",

	// Invoice queue for offline submissions
	// offline_id is a unique UUID for deduplication across syncs
	invoice_queue: "++id, &offline_id, timestamp, synced",

	// Expense queue for offline POS expense submissions (with optional Blob attachments)
	expense_queue: "++id, &offline_id, timestamp, synced",

	//// Neoffice — the queue of the till's drawer movements made offline (« Entrées/Sorties de caisse »,
	//// ours: utils/offline/cashMovements.js), with the receipt's photo as a Blob. Same shape as the two
	//// queues above; adding the key bumps the schema hash, which upgrades every browser database by itself.
	cash_movement_queue: "++id, &offline_id, timestamp, synced",

	// Items cache with searchable fields
	// variant_of index allows querying variants by their template item
	// brand index allows efficient brand-based filtering in offline mode
	//// Neoffice — Biome reformat only: the items schema string moved onto its own line
	//// (458d81a9). The index list itself is unchanged; the two restaurant stores this fork
	//// adds to the schema are marked further down.
	//// remove BrainWise branding, add restaurant mode, and code formatting — 458d81a
	items: "&item_code, item_name, item_group, variant_of, has_variants, brand, *barcodes",

	// Customers cache
	customers: "&name, customer_name, mobile_no, email_id",

	// Price list cache
	item_prices: "&[price_list+item_code], price_list, item_code",

	// Local stock cache
	stock: "&[item_code+warehouse], item_code, warehouse",

	// Payment methods cache
	payment_methods: "&mode_of_payment, pos_profile",

	// Sales persons cache
	sales_persons: "&name, pos_profile",

	// Payment queue for offline payments
	payment_queue: "++id, timestamp, synced",

	// Drafts (already handled by draftManager, but keeping for consistency)
	drafts: "++id, draft_id, timestamp",

	// Translations cache for offline language support
	translations: "&locale, timestamp",

	// Promotional offers cache for offline use
	// Indexed by name (unique), filterable by pos_profile
	offers: "&name, pos_profile, apply_on, valid_upto",

	// Invoice history cache for offline viewing
	// Stores submitted invoices for offline access
	invoice_history: "&name, pos_profile, posting_date, customer",

	// Unpaid invoices cache for offline viewing
	// Stores invoices with outstanding amounts for partial payment management
	unpaid_invoices: "&name, pos_profile, outstanding_amount, customer",

	//// Neoffice — two Dexie stores upstream has no equivalent for. Upstream POSNext is
	//// a retail POS: it knows nothing about table service, so nothing here persisted a
	//// floor plan. Neoffice sells the POS to restaurants, where the till must keep
	//// serving a table and its area with the network down — hence the tables cached
	//// offline like items and customers. Adding keys here bumps CURRENT_SCHEMA's hash,
	//// so getSchemaVersion() below upgrades every existing browser database by itself
	//// (458d81a9, 2026-03-20 "remove BrainWise branding, add restaurant mode, and code
	//// formatting").
	// Restaurant module tables
	restaurant_tables: "&name, table_name, area, status",
	restaurant_areas: "&name, area_name",

	// One-time-per-customer offer redemptions cache.
	// Keyed by customer; `rules` is an array of redeemed Pricing Rule names.
	// Populated from the server when a customer is selected (online) and
	// appended to on offline checkout, so the offline offer engine can mirror
	// the server-side one-time gate in apply_offers.
	one_time_redemptions: "&customer",
};

/**
 * Generates a 32-bit hash of the schema for change detection.
 * Uses djb2 algorithm for fast, deterministic hashing.
 * @param {Object} schema - Schema object to hash
 * @returns {number} Positive 32-bit integer hash
 * @private
 */
function getSchemaHash(schema) {
	const schemaString = JSON.stringify(schema);
	let hash = 0;
	for (let i = 0; i < schemaString.length; i++) {
		const char = schemaString.charCodeAt(i);
		hash = (hash << 5) - hash + char;
		hash = hash & hash; // Convert to 32-bit integer
	}
	return Math.abs(hash);
}

/**
 * Determines the current schema version using localStorage tracking.
 * Compares stored hash against current schema hash to detect changes.
 * Auto-increments version when schema changes are detected.
 *
 * @returns {number} Current schema version number
 * @private
 */
function getSchemaVersion() {
	const schemaHash = getSchemaHash(CURRENT_SCHEMA);
	const storedHash = localStorage.getItem("pos_next_schema_hash");
	const storedVersion = Number.parseInt(localStorage.getItem("pos_next_schema_version") || "1");

	if (storedHash !== schemaHash.toString()) {
		// Schema changed, increment version
		const newVersion = storedVersion + 1;
		//// Neoffice — formatting only: Biome wrapped this log call at lineWidth 80
		//// (458d81a9). Same message, same arguments.
		log.info(`Schema changed detected. Upgrading from v${storedVersion} to v${newVersion}`);
		localStorage.setItem("pos_next_schema_hash", schemaHash.toString());
		localStorage.setItem("pos_next_schema_version", newVersion.toString());
		return newVersion;
	}

	return storedVersion;
}

// Apply schema with auto-versioning
const schemaVersion = getSchemaVersion();
log.debug(`Initializing database with schema version: ${schemaVersion}`);
db.version(schemaVersion).stores(CURRENT_SCHEMA);

/**
 * Opens the database connection.
 * Called automatically on module import.
 * @returns {Promise<boolean>} True if opened successfully
 */
export const initDB = async () => {
	try {
		await db.open();
		//// Neoffice — product name in a log line: the POS ships to our customers as Neopos,
		//// not "POS Next", so the console of a till in a shop must not name a product they
		//// have never bought. String only, no logic (771950bd, 2026-04-02 "rebrand: rename
		//// POS Next to Neopos").
		log.success("Neopos offline database initialized");
		return true;
	} catch (error) {
		log.error("Failed to initialize offline database:", error);
		return false;
	}
};

/**
 * Verifies database health and attempts recovery if needed.
 * Handles VersionError and InvalidStateError by recreating the database.
 * @returns {Promise<boolean>} True if database is healthy or recovered
 */
export const checkDBHealth = async () => {
	try {
		await db.settings.get("health_check");
		return true;
	} catch (error) {
		log.error("Database health check failed:", error);

		// Try to reopen
		try {
			if (db.isOpen()) {
				db.close();
			}
			await db.open();
			log.info("Database reopened successfully");
			return true;
		} catch (reopenError) {
			log.error("Failed to reopen database:", reopenError);

			// If corrupted, recreate
			if (reopenError.name === "VersionError" || reopenError.name === "InvalidStateError") {
				log.warn("Database appears corrupted, recreating...");
				try {
					//// Neoffice — see the import marker above: per-training database name.
					await Dexie.delete(databaseName("pos_next_offline"));
					await db.open();
					log.success("Database recreated successfully");
					return true;
				} catch (recreateError) {
					log.error("Failed to recreate database:", recreateError);
					return false;
				}
			}
			return false;
		}
	}
};

/**
 * Retrieves a setting value from the database.
 * @param {string} key - Setting key to retrieve
 * @param {*} [defaultValue=null] - Value to return if key not found
 * @returns {Promise<*>} Stored value or defaultValue
 */
export const getSetting = async (key, defaultValue = null) => {
	try {
		const result = await db.settings.get(key);
		return result ? result.value : defaultValue;
	} catch (error) {
		log.error(`Error getting setting ${key}:`, error);
		return defaultValue;
	}
};

/**
 * Stores a setting value in the database.
 * @param {string} key - Setting key
 * @param {*} value - Value to store (must be IndexedDB-serializable)
 * @returns {Promise<void>}
 */
export const setSetting = async (key, value) => {
	try {
		await db.settings.put({ key, value });
		return true;
	} catch (error) {
		log.error(`Error setting ${key}:`, error);
		return false;
	}
};

/**
 * Get the cached one-time-per-customer redeemed Pricing Rule names for a customer.
 * @param {string} customer - Customer name
 * @returns {Promise<string[]>} Redeemed rule names (empty array if none/unknown)
 */
export const getOneTimeRedemptions = async (customer) => {
	if (!customer) return [];
	try {
		const row = await db.one_time_redemptions.get(customer);
		return Array.isArray(row?.rules) ? row.rules : [];
	} catch (error) {
		log.error(`Error reading one-time redemptions for ${customer}:`, error);
		return [];
	}
};

/**
 * Replace the cached redeemed rule names for a customer (used after a server fetch).
 * @param {string} customer - Customer name
 * @param {string[]} rules - Redeemed Pricing Rule names
 * @returns {Promise<void>}
 */
export const setOneTimeRedemptions = async (customer, rules = []) => {
	if (!customer) return;
	try {
		await db.one_time_redemptions.put({ customer, rules: Array.from(new Set(rules)) });
	} catch (error) {
		log.error(`Error saving one-time redemptions for ${customer}:`, error);
	}
};

/**
 * Append redeemed rule names for a customer (used on offline checkout), merging
 * with whatever is already cached.
 * @param {string} customer - Customer name
 * @param {string[]} rules - Newly redeemed Pricing Rule names
 * @returns {Promise<string[]>} The merged list of redeemed rule names
 */
export const addOneTimeRedemptions = async (customer, rules = []) => {
	if (!customer || !rules.length) return await getOneTimeRedemptions(customer);
	try {
		const existing = await getOneTimeRedemptions(customer);
		const merged = Array.from(new Set([...existing, ...rules]));
		await db.one_time_redemptions.put({ customer, rules: merged });
		return merged;
	} catch (error) {
		log.error(`Error appending one-time redemptions for ${customer}:`, error);
		return await getOneTimeRedemptions(customer);
	}
};

/**
 * Clear all cached data (items, customers, stock, etc.)
 * Preserves critical data like invoices, drafts, and settings
 * @param {Object} options - Options for clearing
 * @param {boolean} options.preserveInvoices - Keep invoice queue (default: true)
 * @param {boolean} options.preserveDrafts - Keep drafts (default: true)
 * @param {boolean} options.preserveSettings - Keep settings (default: true)
 * @returns {Promise<Object>} - Status of cleared tables
 */
export const clearCachedData = async (options = {}) => {
	const { preserveInvoices = true, preserveDrafts = true, preserveSettings = true } = options;

	const results = {
		items: 0,
		customers: 0,
		stock: 0,
		item_prices: 0,
		payment_methods: 0,
		sales_persons: 0,
		invoices: 0,
		payments: 0,
		expenses: 0,
		drafts: 0,
		settings: 0,
	};

	try {
		// Always clear these cache tables
		results.items = await db.items.clear();
		results.customers = await db.customers.clear();
		results.stock = await db.stock.clear();
		results.item_prices = await db.item_prices.clear();
		results.payment_methods = await db.payment_methods.clear();
		results.sales_persons = await db.sales_persons.clear();
		await forgetWhatIsKept().catch(() => {}); //// Neoffice — see its import

		// Conditionally clear invoice and payment queues
		if (!preserveInvoices) {
			results.invoices = await db.invoice_queue.clear();
			results.payments = await db.payment_queue.clear();
			results.expenses = await db.expense_queue.clear();
			//// Neoffice — the drawer movements' queue goes with the other queues (see CURRENT_SCHEMA).
			results.cash_movements = await db.cash_movement_queue.clear();
		}

		// Conditionally clear drafts
		if (!preserveDrafts) {
			results.drafts = await db.drafts.clear();
		}

		// Conditionally clear settings
		if (!preserveSettings) {
			results.settings = await db.settings.clear();
		}

		log.info("Cached data cleared:", results);
		return { success: true, cleared: results };
	} catch (error) {
		log.error("Error clearing cached data:", error);
		return { success: false, error: error.message, cleared: results };
	}
};

/**
 * NUCLEAR OPTION: Delete entire database and recreate
 * Use with caution - clears EVERYTHING including invoices and drafts
 * @returns {Promise<boolean>} - Success status
 */
export const nukeDatabase = async () => {
	try {
		log.warn("NUKING DATABASE - All data will be lost!");

		// Close database connection
		if (db.isOpen()) {
			db.close();
		}

		// Delete entire database
		//// Neoffice — see the import marker above: per-training database name.
		await Dexie.delete(databaseName("pos_next_offline"));

		// Clear localStorage schema tracking
		localStorage.removeItem("pos_next_schema_hash");
		localStorage.removeItem("pos_next_schema_version");

		// Recreate database
		await db.open();

		log.success("Database nuked and recreated successfully");
		return true;
	} catch (error) {
		log.error("Error nuking database:", error);
		return false;
	}
};

//// Neoffice — added. These two localStorage keys are not cache: they carry the version the
//// Dexie database was actually created with (see getSchemaVersion above). They and the
//// IndexedDB database are destroyed together or not at all — nukeDatabase() deletes both,
//// checkDBHealth() deletes the database on VersionError — because dropping one without the
//// other leaves the till with a database it can no longer open. clearBrowserCache() below
//// used to break exactly that (#218).
const SCHEMA_TRACKING_KEYS = new Set(["pos_next_schema_hash", "pos_next_schema_version"]);

/**
 * Clear browser cache and localStorage (POS-specific data only)
 * @returns {Object} - Status of cleared data
 */
export const clearBrowserCache = () => {
	const results = {
		localStorage: 0,
		sessionStorage: 0,
	};

	try {
		// Clear POS-specific localStorage items
		//// Neoffice — formatting only, down to the log.info below ▼▼▼
		//// Four hunks in this function, all from the Biome pass of 458d81a9: single quotes
		//// became double ('pos_next_' -> "pos_next_") and arrow parameters gained their
		//// parens (key => became (key) =>). The keys matched and the behaviour are
		//// upstream's, untouched.
		const keysToRemove = [];
		for (let i = 0; i < localStorage.length; i++) {
			const key = localStorage.key(i);
			//// Neoffice — Biome reformat only (458d81a9); see the region header opened above.
			if (key?.startsWith("pos_next_") || key?.startsWith("frappe_")) {
				//// Neoffice — added: the schema keys are exempt from the sweep. They matched
				//// "pos_next_" and were wiped along with the cache while the IndexedDB database was
				//// deliberately left in place (this function's only caller, POSSale.confirmClearCache,
				//// asks clearCachedData to PRESERVE invoices, drafts and settings). On the next load
				//// getSchemaVersion() then found no stored hash, computed version 1 + 1 = 2 and asked
				//// Dexie to open a database already at a higher version: VersionError, swallowed by
				//// initDB()'s catch — and the logger is disabled outside dev — so the till went on
				//// selling with no offline layer at all and nothing said so. See
				//// SCHEMA_TRACKING_KEYS above (#218).
				if (SCHEMA_TRACKING_KEYS.has(key)) continue;
				keysToRemove.push(key);
			}
		}

		//// Neoffice — Biome reformat only (458d81a9); see the region header opened above.
		keysToRemove.forEach((key) => {
			localStorage.removeItem(key);
			results.localStorage++;
		});

		// Clear sessionStorage
		const sessionKeys = [];
		for (let i = 0; i < sessionStorage.length; i++) {
			const key = sessionStorage.key(i);
			//// Neoffice — Biome reformat only (458d81a9); see the region header opened above.
			if (key?.startsWith("pos_next_") || key?.startsWith("frappe_")) {
				sessionKeys.push(key);
			}
		}

		//// Neoffice — Biome reformat only (458d81a9); see the region header opened above.
		sessionKeys.forEach((key) => {
			sessionStorage.removeItem(key);
			results.sessionStorage++;
		});

		//// Neoffice — end of the formatting-only region ▲▲▲
		log.info("Browser cache cleared:", results);
		return { success: true, cleared: results };
	} catch (error) {
		log.error("Error clearing browser cache:", error);
		return { success: false, error: error.message, cleared: results };
	}
};

// Initialize database on import
initDB();
