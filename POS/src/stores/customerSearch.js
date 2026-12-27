//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
import { call } from "@/utils/apiWrapper";
//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
import { isOffline } from "@/utils/offline";
import { offlineWorker } from "@/utils/offline/workerClient";
//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
import { logger } from "@/utils/logger";
import { useRealtimeCustomers } from "@/composables/useRealtimeCustomers";
import { defineStore } from "pinia";
import { computed, ref } from "vue";

const log = logger.create("CustomerSearch");

//// Neoffice — the till keeps the whole customer list and searches it on the device. Upstream (develop 74d22c81, « indexed server queries ») asks the server for each search and keeps 50 customers:
//// without the network the others are not found, nor their group and territory, which say whose a reserved discount is. Its `searchCustomers`, `searchResults` and bounds are not here;
//// its server search and its indexes are (pos_next/api/customers.py). To follow it once a till without the network finds its customers another way.

export const useCustomerSearchStore = defineStore("customerSearch", () => {
	// State
	//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
	const allCustomers = ref([]);
	const searchTerm = ref("");
	const loading = ref(false);
	//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
	const selectedIndex = ref(-1);
	const recentSearches = ref([]);
	const frequentCustomers = ref([]);

	// Performance optimization: Pre-computed search indices
	const searchIndex = ref(new Map());
	const resultCache = ref(new Map());

	// Sync state
	const CUSTOMERS_SYNC_KEY = "pos_customers_last_sync";
	let serverDataFresh = false;

	//// tokenized any-order name search (find "Jean Dupont" via "Dupont Jean")
	// Ultra-fast search helper - optimized for speed
	function quickMatch(search, customer) {
		//// Neoffice — .trim() added: the query is split into tokens for the order-independent name
		//// search below, and a trailing space (easy on a touch keyboard) both broke every startsWith
		//// comparison and made the multi-token path see one padded token (d29af088, 2026-07-09
		//// "barcode error toast, UOM dialog dedup, any-order customer search").
		const term = search.toLowerCase().trim();

		// Get or create cached lowercase strings for this customer
		let cached = searchIndex.value.get(customer.name);
		if (!cached) {
			cached = {
				name: (customer.customer_name || "").toLowerCase(),
				mobile: (customer.mobile_no || "").toLowerCase(),
				email: (customer.email_id || "").toLowerCase(),
				id: (customer.name || "").toLowerCase(),
				// Pre-compute word starts for super fast word matching
				nameWords: (customer.customer_name || "").toLowerCase().split(" "),
			};
			searchIndex.value.set(customer.name, cached);
		}
		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50

		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		// Lightning-fast checks in priority order
		// Name checks (most important)
		if (cached.name === term) return 300; // Exact name match
		if (cached.name.startsWith(term)) return 270; // Name starts with

		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		// Check each word start
		for (const word of cached.nameWords) {
			if (word.startsWith(term)) return 240; // Word in name starts with
		}

		if (cached.name.includes(term)) return 180; // Name contains

		// Phone checks (very important for POS)
		if (cached.mobile === term) return 250;
		if (cached.mobile.startsWith(term)) return 225;
		if (cached.mobile.includes(term)) return 150;

		// Email checks
		if (cached.email.startsWith(term)) return 200;
		if (cached.email.includes(term)) return 120;

		// ID checks
		if (cached.id.startsWith(term)) return 135;
		if (cached.id.includes(term)) return 90;

		//// Neoffice — upstream scores only prefixes of the whole stored name, so a cashier who types
		//// the family name first ("Dupont Jean") finds nothing on a record named "Jean Dupont".
		//// Every token must now match some name word or a contact field, in any order; the score is
		//// >= 240 so the hit is collected by the high-priority first pass of filteredCustomers — a
		//// lower one would be dropped once the whole list has been scanned (d29af088, 2026-07-09
		//// "barcode error toast, UOM dialog dedup, any-order customer search").
		// Multi-word, any-order fallback: split the query into tokens and require
		// every token to match some name word (prefix) or a contact field. This
		// finds "Jean Dupont" whether the cashier types "Dupont Jean", "Dupont",
		// "Jean", or "jea dup" — the stored word order no longer matters.
		const tokens = term.split(/\s+/).filter(Boolean);
		if (tokens.length > 1) {
			for (const tok of tokens) {
				const matched =
					cached.nameWords.some((w) => w.startsWith(tok)) ||
					cached.mobile.includes(tok) ||
					cached.email.includes(tok) ||
					cached.id.includes(tok);
				if (!matched) return 0;
			}
			// Score >= 240 so the match is collected by the high-priority first
			// pass in filteredCustomers (the second pass is skipped once the whole
			// list has been scanned, so a lower score would be dropped).
			return 250; // All tokens matched (order-independent)
		}

		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		return 0; // No match
	}

	// Getters - ULTRA OPTIMIZED for zero delay
	const filteredCustomers = computed(() => {
		const term = searchTerm.value.trim();

		// Show recent/frequent customers when no search term (CACHED)
		if (!term) {
			//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
			const cacheKey = "empty";
			let cached = resultCache.value.get(cacheKey);

			if (!cached) {
				// Build index maps once for O(1) lookup
				const recentSet = new Set(recentSearches.value);
				const frequentSet = new Set(frequentCustomers.value);

				// Separate into buckets
				const recent = [];
				const frequent = [];
				const other = [];

				for (const c of allCustomers.value) {
					if (recentSet.has(c.name)) recent.push(c);
					else if (frequentSet.has(c.name)) frequent.push(c);
					else other.push(c);
				}

				cached = [...recent, ...frequent, ...other].slice(0, 50);
				resultCache.value.set(cacheKey, cached);
			}

			//// Neoffice — ours: the list is the one kept on the computer
			return cached;
		}

		// Check result cache first
		const cacheKey = term.toLowerCase();
		const cachedResult = resultCache.value.get(cacheKey);
		if (cachedResult) {
			return cachedResult;
		}

		// Ultra-fast search with early exit
		const results = [];
		const maxResults = 50;
		let scanned = 0;

		// First pass: Get exact and high-scoring matches ONLY
		for (const cust of allCustomers.value) {
			scanned++;
			const score = quickMatch(term, cust);

			if (score >= 240) {
				// High priority matches
				results.push({ customer: cust, score });
				if (results.length >= maxResults) break; // Exit immediately when we have enough
			}
		}

		// Second pass: Fill remaining slots with lower scores if needed
		if (results.length < maxResults && scanned < allCustomers.value.length) {
			for (let i = scanned; i < allCustomers.value.length; i++) {
				const cust = allCustomers.value[i];
				const score = quickMatch(term, cust);

				if (score > 0 && score < 240) {
					results.push({ customer: cust, score });
					if (results.length >= maxResults) break;
				}
			}
			//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		}

		// Sort ONLY what we found (much faster than sorting everything)
		results.sort((a, b) => b.score - a.score);
		const final = results.map((r) => r.customer);

		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		// Cache this result for instant retrieval
		resultCache.value.set(cacheKey, final);

		// Limit cache size to prevent memory bloat
		if (resultCache.value.size > 100) {
			const firstKey = resultCache.value.keys().next().value;
			resultCache.value.delete(firstKey);
		}

		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		return final;
	});

	// Recommendations based on search patterns
	const recommendations = computed(() => {
		const term = searchTerm.value.trim().toLowerCase();
		if (!term || term.length < 2) return [];

		const recs = [];

		// Check if it looks like a phone number
		if (/^\d+$/.test(term)) {
			recs.push({
				type: "phone",
				//// Neoffice — Biome reformat only, no behaviour change: the formatter pass rewrote upstream's
				//// single-quoted string to double quotes (458d81a9, 2026-03-20 "remove BrainWise branding,
				//// add restaurant mode, and code formatting"). At the next merge take upstream's file and
				//// re-run `biome check --write` rather than resolving this by hand.
				//// remove BrainWise branding, add restaurant mode, and code formatting — 458d81a
				text: __("Search by phone: {0}", [term]),
				icon: "📱",
			});
		}

		// Check if it looks like an email
		if (term.includes("@")) {
			recs.push({
				type: "email",
				//// Neoffice — the whole file went through our Biome formatter pass (458d81a9,
				//// 2026-03-20 "remove BrainWise branding, add restaurant mode, and code formatting"):
				//// tabs, double quotes, trailing commas, parenthesised arrow params, 80-column rewrap.
				//// Upstream runs no formatter, so most hunks below are that pass and change no
				//// behaviour — every marker reading "Biome reformat only" is one of them. At the next
				//// upstream merge, take their code and re-run Biome instead of resolving these by hand.
				text: __("Search by email: {0}", [term]),
				icon: "✉️",
			});
		}

		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		// Suggest creating new customer if no exact matches
		const exactMatch = allCustomers.value.some((c) => c.customer_name?.toLowerCase() === term);
		if (!exactMatch && filteredCustomers.value.length < 5) {
			recs.push({
				type: "create",
				//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
				text: __("Create new customer: {0}", [term]),
				icon: "➕",
			});
		}

		return recs;
	});

	//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
	// Actions
	async function loadAllCustomers(posProfile, forceReload = false) {
		if (!posProfile) {
			return;
		}

		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		// Skip if we already have fresh server data this session
		if (!forceReload && serverDataFresh && allCustomers.value.length > 0) {
			return;
		}

		loading.value = true;
		try {
			// Step 1: Load from IndexedDB cache (instant display)
			//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
			const cachedCustomers = await offlineWorker.searchCachedCustomers("", 0);

			if (cachedCustomers && cachedCustomers.length > 0) {
				allCustomers.value = cachedCustomers;
				log.debug(`Loaded ${cachedCustomers.length} customers from cache`);
			}

			// Step 2: If online, fetch delta from server
			if (!isOffline()) {
				//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
				// Empty cache: a delta since the last sync would return nothing, so fetch everything
				const lastSync =
					forceReload || !cachedCustomers?.length
						? null
						: localStorage.getItem(CUSTOMERS_SYNC_KEY);

				const response = await call("pos_next.api.customers.get_customers", {
					pos_profile: posProfile,
					search_term: "",
					//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
					start: 0,
					limit: 0,
					modified_since: lastSync,
				});
				const delta = response?.message || response || [];

				if (delta.length > 0) {
					const active = delta.filter((c) => !c.disabled);
					const disabled = delta.filter((c) => c.disabled);

					// Merge active customers into memory
					//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
					const existingMap = new Map(allCustomers.value.map((c) => [c.name, c]));
					for (const c of active) {
						existingMap.set(c.name, c);
					}
					// Remove disabled customers from memory
					for (const c of disabled) {
						existingMap.delete(c.name);
					}
					allCustomers.value = Array.from(existingMap.values());

					// Persist active to IndexedDB
					if (active.length) {
						await offlineWorker.cacheCustomers(active);
					}
					// Remove disabled from IndexedDB
					if (disabled.length) {
						await offlineWorker.deleteCustomers(disabled.map((c) => c.name));
					}

					//// Neoffice — Biome reformat only, no behaviour change (458d81a9, 2026-03-20).
					log.debug(
						`Synced ${active.length} active, removed ${disabled.length} disabled customers`
					);
				}

				//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
				serverDataFresh = true;
				localStorage.setItem(CUSTOMERS_SYNC_KEY, new Date().toISOString());
			} else if (allCustomers.value.length === 0) {
				// Offline and cache is empty
				log.warn("Offline mode: No cached customers available");
				//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
				allCustomers.value = [];
			}

			//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
			// Clear caches when new data is loaded
			searchIndex.value.clear();
			resultCache.value.clear();
		} catch (error) {
			//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
			log.error("Error loading customers:", error);
			if (allCustomers.value.length === 0) {
				allCustomers.value = [];
			}
		} finally {
			loading.value = false;
		}
	}

	async function addCustomerToCache(customer) {
		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		try {
			//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
			// Add to local array (at the beginning for visibility)
			const existingWithoutNew = allCustomers.value.filter(
				(cust) => cust.name !== customer.name
			);
			allCustomers.value = [customer, ...existingWithoutNew];

			// Cache in worker (IndexedDB)
			await offlineWorker.cacheCustomers([customer]);
			//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50

			// Clear BOTH caches to ensure new customer appears in search
			searchIndex.value.clear();
			resultCache.value.clear();

			log.success(`New customer cached: ${customer.customer_name}`);
		} catch (error) {
			//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
			log.error("Error caching newly created customer:", error);
		}
	}

	// Real-time Push Integration
	const { onCustomerUpdate } = useRealtimeCustomers();
	onCustomerUpdate(async (data) => {
		const {
			name,
			action,
			customer_name,
			mobile_no,
			email_id,
			disabled,
			custom_email_verified,
			custom_verified_email,
			custom_email_verified_on,
		} = data;
		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		console.log("Customer update via real-time:", data);
		if (action === "delete" || disabled) {
			// Remove from memory
			allCustomers.value = allCustomers.value.filter((c) => c.name !== name);
			//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50

			//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
			// Remove from IndexedDB
			await offlineWorker.deleteCustomers([name]);

			// Clear search caches
			searchIndex.value.clear();
			resultCache.value.clear();

			log.info(`Customer removed/disabled via real-time: ${name}`);
		} else {
			// Upsert (Create or Update)
			//// Neoffice — what the message does not say is kept as the till had it: upstream puts these eight fields in place of the whole customer, and the group, the territory and the address
			//// were gone until the next full load. The group and the territory say whose a reserved discount is without the network (24.12.2026).
			const known = allCustomers.value.find((c) => c.name === name);
			const customer = {
				...known,
				name,
				customer_name,
				mobile_no,
				email_id,
				custom_email_verified,
				custom_verified_email,
				custom_email_verified_on,
				customer_group: data.customer_group ?? known?.customer_group, //// Neoffice — said by pos_next/realtime_events.py
				territory: data.territory ?? known?.territory,
				disabled: !!disabled,
			};
			await addCustomerToCache(customer);
		}
	});

	//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
	function setSearchTerm(term) {
		searchTerm.value = term;
		selectedIndex.value = -1;
	}

	function clearSearch() {
		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		searchTerm.value = "";
		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		selectedIndex.value = -1;
		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		// Don't clear resultCache on empty search - it's beneficial
	}

	function setSelectedIndex(index) {
		selectedIndex.value = index;
	}

	function resetSelectedIndex() {
		selectedIndex.value = -1;
	}

	//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
	function trackCustomerSelection(customerId) {
		// Add to recent searches (max 10)
		recentSearches.value = [
			customerId,
			...recentSearches.value.filter((id) => id !== customerId),
		].slice(0, 10);

		// Track frequency
		const index = frequentCustomers.value.indexOf(customerId);
		if (index > -1) {
			// Move to front if already exists
			frequentCustomers.value.splice(index, 1);
		}
		frequentCustomers.value = [customerId, ...frequentCustomers.value].slice(0, 20);

		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		// Persist to localStorage
		try {
			localStorage.setItem("pos_recent_customers", JSON.stringify(recentSearches.value));
			localStorage.setItem(
				"pos_frequent_customers",
				JSON.stringify(frequentCustomers.value)
			);
		} catch (e) {
			log.warn("Failed to persist customer history:", e);
		}
	}

	function loadCustomerHistory() {
		try {
			const recent = localStorage.getItem("pos_recent_customers");
			const frequent = localStorage.getItem("pos_frequent_customers");

			if (recent) recentSearches.value = JSON.parse(recent);
			if (frequent) frequentCustomers.value = JSON.parse(frequent);
		} catch (e) {
			log.warn("Failed to load customer history:", e);
		}
	}

	/** Signing out: the next person does not see the customers and searches of the last one. */
	function reset() {
		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		allCustomers.value = [];
		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		searchTerm.value = "";
		loading.value = false;
		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		selectedIndex.value = -1;
		recentSearches.value = [];
		frequentCustomers.value = [];
		//// Neoffice — our own memories of the list (see the top of the file)
		searchIndex.value.clear();
		resultCache.value.clear();
		serverDataFresh = false;
	}

	return {
		// State
		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		allCustomers,
		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		searchTerm,
		loading,
		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		selectedIndex,
		recentSearches,
		frequentCustomers,

		// Getters
		filteredCustomers,
		recommendations,

		// Actions
		loadAllCustomers,
		//// Neoffice — ours: every customer is kept on the computer and searched there, so a till without a network finds them all; upstream asks the server at each letter and keeps 50
		addCustomerToCache,
		setSearchTerm,
		clearSearch,
		setSelectedIndex,
		resetSelectedIndex,
		trackCustomerSelection,
		loadCustomerHistory,
		reset,
	};
});
