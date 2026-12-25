/**
 * Enterprise-Grade Offline State Manager
 *
 * Features:
 * - Multi-signal detection (browser API + server ping + Network Info API)
 * - Stability buffer (prevents flapping between online/offline)
 * - Adaptive polling intervals
 * - Exponential backoff with jitter
 * - Connection quality tracking
 * - Tab visibility awareness
 * - Cross-tab synchronization via BroadcastChannel
 * - Captive portal detection
 *
 * @module utils/offline/offlineState
 */

import { logger } from "../logger";
//// Neoffice — see _performPing() below (25.12.2026)
import { nobodyBehind } from "../nobodyBehind";
//// Neoffice — a till never comes back online across the border of a training (utils/trainingBorder.js).
import { crossed } from "../trainingBorder";

const log = logger.create("OfflineState");

// ============================================================================
// CONFIGURATION
// ============================================================================

const CONFIG = {
	// Ping settings
	PING_URL: "/api/method/pos_next.api.ping",
	PING_TIMEOUT_MS: 5000,
	PING_RETRY_COUNT: 2,
	//// Neoffice — a server that stays silent is a cut, and the till knows it in seconds (asked on 24.12.2026, utils/serverSilence.js): the patience of the look that a silent request asks
	//// for (longer for a server that has been slow all along) and of the first look of a page (a server at work can take seconds for its first answer; a till opened again in the middle of a cut
	//// does not wait them again), the pace while the till is cut off and for how long, the wait before the return is confirmed.
	QUICK_PING_MS: 3000,
	FIRST_PING_MS: 6000,
	FIRST_PING_IN_A_CUT_MS: 2000,
	CUT_REMEMBERED_FOR_MS: 15 * 60 * 1000,
	INTERVAL_CUT_MS: 5000,
	CUT_PACE_FOR_MS: 10 * 60 * 1000,
	CONFIRM_MS: 1000,

	// Stability buffer - prevents flapping
	OFFLINE_THRESHOLD: 2, // Consecutive failures before going offline
	ONLINE_THRESHOLD: 2, // Consecutive successes before going online

	// Adaptive intervals
	INTERVAL_ONLINE_MS: 30000, // 30s when stable online
	INTERVAL_OFFLINE_MS: 10000, // 10s when offline (try to recover faster)
	INTERVAL_UNSTABLE_MS: 5000, // 5s when connection is unstable
	INTERVAL_HIDDEN_MS: 60000, // 60s when tab is hidden

	// Backoff settings
	BACKOFF_BASE_MS: 1000,
	BACKOFF_MAX_MS: 30000,
	BACKOFF_JITTER: 0.3, // 30% jitter to prevent thundering herd

	// Quality tracking
	LATENCY_HISTORY_SIZE: 10,
	QUALITY_POOR_THRESHOLD_MS: 2000,
	QUALITY_DEGRADED_THRESHOLD_MS: 1000,

	// Debounce
	DEBOUNCE_DELAY_MS: 150,

	// Cross-tab sync
	BROADCAST_CHANNEL_NAME: "pos_next_offline_state",
};

//// Neoffice — since when this device is cut off from its server, kept for the page that opens next (24.12.2026)
const CUT_KEY = "pos_server_silent_since";
function rememberTheCut(silent) {
	try {
		if (silent) localStorage.setItem(CUT_KEY, String(Date.now()));
		else localStorage.removeItem(CUT_KEY);
	} catch {
		// A browser that refuses its storage: the next page takes the longer look
	}
}
function wasCutOffAMomentAgo() {
	try {
		return Date.now() - Number(localStorage.getItem(CUT_KEY) || 0) < CONFIG.CUT_REMEMBERED_FOR_MS;
	} catch {
		return false;
	}
}

// ============================================================================
// NETWORK MONITOR CLASS
// ============================================================================

class NetworkMonitor {
	constructor() {
		this._isMonitoring = false;
		this._pingIntervalId = null;
		this._consecutiveFailures = 0;
		this._consecutiveSuccesses = 0;
		// The first result decides alone: at startup there is no state to protect from
		// flapping, and an offline start must use cached data right away
		this._firstResult = true;
		this._latencyHistory = [];
		this._lastPingTime = 0;
		this._backoffMultiplier = 1;
		this._tabVisible = true;
		this._broadcastChannel = null;
		//// Neoffice — see lookNow(): the look being taken, the last verdict, and since when the till is cut off
		this._look = null;
		this._lastLook = null;
		this._cutSince = 0;
		//// Neoffice — when the server last answered anything of the page (see heard() below)
		this._heardAt = 0;
	}

	/**
	 * Start monitoring network connectivity
	 */
	start() {
		if (this._isMonitoring) return;

		this._isMonitoring = true;
		this._initBroadcastChannel();
		this._initVisibilityListener();

		// Initial ping
		//// Neoffice — one short try: a page that opens on a silent server waited ten seconds and a half for its verdict, and everything it asks waits with it
		this.lookNow({ within: wasCutOffAMomentAgo() ? CONFIG.FIRST_PING_IN_A_CUT_MS : CONFIG.FIRST_PING_MS });

		// Start adaptive interval
		this._scheduleNextPing();

		log.info("Network monitor started");
	}

	/**
	 * Stop monitoring
	 */
	stop() {
		this._isMonitoring = false;

		if (this._pingIntervalId) {
			clearTimeout(this._pingIntervalId);
			this._pingIntervalId = null;
		}

		if (this._broadcastChannel) {
			this._broadcastChannel.close();
			this._broadcastChannel = null;
		}

		log.info("Network monitor stopped");
	}

	/**
	 * Initialize BroadcastChannel for cross-tab sync
	 */
	_initBroadcastChannel() {
		if (typeof BroadcastChannel === "undefined") return;

		try {
			this._broadcastChannel = new BroadcastChannel(CONFIG.BROADCAST_CHANNEL_NAME);
			this._broadcastChannel.onmessage = (event) => {
				const { type, state } = event.data;
				if (type === "STATE_SYNC") {
					// Another tab detected state change, update our state
					log.debug("Received cross-tab state sync", state);
					offlineState._handleCrossTabSync(state);
				}
			};
		} catch (error) {
			log.warn("BroadcastChannel not available", error);
		}
	}

	/**
	 * Broadcast state to other tabs
	 */
	_broadcastState(state) {
		if (this._broadcastChannel) {
			try {
				this._broadcastChannel.postMessage({ type: "STATE_SYNC", state });
			} catch (error) {
				// Channel might be closed
			}
		}
	}

	/**
	 * Initialize tab visibility listener
	 */
	_initVisibilityListener() {
		if (typeof document === "undefined") return;

		document.addEventListener(
			"visibilitychange",
			() => {
				this._tabVisible = document.visibilityState === "visible";

				if (this._tabVisible) {
					// Tab became visible - do immediate ping
					log.debug("Tab visible, performing immediate ping");
					this._performPing();
				}

				// Reschedule with appropriate interval
				this._scheduleNextPing();
			},
			{ passive: true }
		);
	}

	/**
	 * Calculate next ping interval based on state
	 */
	_getNextInterval() {
		// Slower when tab is hidden
		if (!this._tabVisible) {
			return CONFIG.INTERVAL_HIDDEN_MS;
		}

		//// Neoffice — cut off, the server is looked for every few seconds, and its first answer is confirmed at once: what waits leaves as soon as the network is back. After ten minutes the
		//// till goes back to upstream's slower and slower pace.
		if (offlineState.serverSilent) {
			if (this._consecutiveSuccesses > 0) return CONFIG.CONFIRM_MS;
			if (Date.now() - this._cutSince < CONFIG.CUT_PACE_FOR_MS) {
				return Math.floor(CONFIG.INTERVAL_CUT_MS * (1 + (Math.random() - 0.5) * 2 * CONFIG.BACKOFF_JITTER));
			}
		}

		// If we're in an unstable state (transitioning), check more frequently
		if (
			this._consecutiveFailures > 0 &&
			this._consecutiveFailures < CONFIG.OFFLINE_THRESHOLD
		) {
			return CONFIG.INTERVAL_UNSTABLE_MS;
		}

		if (
			this._consecutiveSuccesses > 0 &&
			this._consecutiveSuccesses < CONFIG.ONLINE_THRESHOLD
		) {
			return CONFIG.INTERVAL_UNSTABLE_MS;
		}

		// Stable offline - try to recover with backoff
		if (offlineState._serverOnline === false) {
			const backoffInterval = Math.min(
				CONFIG.INTERVAL_OFFLINE_MS * this._backoffMultiplier,
				CONFIG.BACKOFF_MAX_MS
			);
			// Add jitter
			const jitter = 1 + (Math.random() - 0.5) * 2 * CONFIG.BACKOFF_JITTER;
			return Math.floor(backoffInterval * jitter);
		}

		// Stable online
		return CONFIG.INTERVAL_ONLINE_MS;
	}

	/**
	 * Schedule next ping with adaptive interval
	 */
	_scheduleNextPing() {
		if (!this._isMonitoring) return;

		if (this._pingIntervalId) {
			clearTimeout(this._pingIntervalId);
		}

		const interval = this._getNextInterval();
		this._pingIntervalId = setTimeout(() => this._performPing(), interval);
	}

	//// Neoffice — one quick look at the server, shared by all who ask at the same time (utils/serverSilence.js). Its silence decides alone, as the first result of a page does: the request that
	//// asked for it had been waiting already, and two silences are a cut. A server that answers with an error of its own is there. `freshFor`: a verdict younger than this stands.
	lookNow({ within = 0, freshFor = 0 } = {}) {
		if (this._lastLook && Date.now() - this._lastLook.at < freshFor) return Promise.resolve(this._lastLook);
		this._look ||= this._performPing({ within: within || this._quickPatience(), decides: true })
			.then(() => {
				//// Neoffice — who waited for the verdict acts on the state, and so do the screens: a sale whose request failed at once goes on on the device only if they know of the cut by then
				offlineState._tellNow();
				return this._lastLook || { at: 0, answered: true };
			})
			.finally(() => {
				this._look = null;
			});
		return this._look;
	}

	//// Neoffice — twice what the server usually takes, between three seconds and upstream's five
	_quickPatience() {
		const usual = this._latencyHistory.reduce((a, b) => a + b, 0) / (this._latencyHistory.length || 1);
		return Math.min(Math.max(CONFIG.QUICK_PING_MS, 2 * usual), CONFIG.PING_TIMEOUT_MS);
	}

	/**
	 * Perform server ping with retry logic
	 */
	//// Neoffice — `within` and `decides`: the quick look (lookNow above), one try with its own patience. A till that is cut off tries once too: it looks again a few seconds later.
	async _performPing({ within = 0, decides = false } = {}) {
		if (!this._isMonitoring) return;

		// Skip if manual offline mode
		if (offlineState._manualOffline) {
			this._scheduleNextPing();
			return;
		}

		const startTime = performance.now();
		const startedAt = Date.now(); //// Neoffice
		let success = false;
		let latency = 0;
		//// Neoffice — see lookNow() above: whether anything answered, were it an error
		let answered = false;
		const tries = within || offlineState.serverSilent ? 1 : CONFIG.PING_RETRY_COUNT;

		// Try ping with retries
		for (let attempt = 1; attempt <= tries; attempt++) { //// Neoffice — `tries`, above
			try {
				const controller = new AbortController();
				const timeoutId = setTimeout(() => controller.abort(), within || CONFIG.PING_TIMEOUT_MS); //// Neoffice — `within`: the patience of a quick look

				const response = await fetch(CONFIG.PING_URL, {
					method: "GET",
					signal: controller.signal,
					cache: "no-store",
					headers: {
						"Cache-Control": "no-cache",
					},
				});

				clearTimeout(timeoutId);
				//// Neoffice — a site closed for an update, or a proxy that finds nobody behind it, is no answer (utils/nobodyBehind.js)
				answered = !(await nobodyBehind(response));
				latency = Math.round(performance.now() - startTime);

				//// Neoffice — on the other side of a training the page is leaving: this ping is no success, so nothing is sent.
				if (response.ok && crossed(response)) break;

				if (response.ok) {
					// Verify it's not a captive portal (check response content)
					const text = await response.text();
					if (text.includes('"message"') || text.includes("pong") || text.length < 100) {
						success = true;
						break;
					} else {
						// Possible captive portal
						log.warn("Possible captive portal detected");
					}
				}
			} catch (error) {
				if (error.name === "AbortError") {
					log.debug(`Ping timeout (attempt ${attempt})`);
				} else {
					log.debug(`Ping failed (attempt ${attempt})`, error.message);
				}

				// Small delay before retry
				if (attempt < tries) { //// Neoffice — `tries`, above
					await new Promise((r) => setTimeout(r, 500 * attempt));
				}
			}
		}

		// Update latency history
		if (success) {
			this._latencyHistory.push(latency);
			if (this._latencyHistory.length > CONFIG.LATENCY_HISTORY_SIZE) {
				this._latencyHistory.shift();
			}
		}

		//// Neoffice — nothing answered this look, and something else of the page was answered meanwhile: the server is slow, it is not away. The state stays what it was.
		if (!answered && this._heardAt >= startedAt) {
			this._lastPingTime = Date.now();
			this._lastLook = { at: this._lastPingTime, answered: true };
			this._scheduleNextPing();
			return;
		}

		//// Neoffice — a quick look decides alone as well, unless the server answered it with an error (lookNow above)
		const firstResult = this._firstResult || (decides && (success || !answered));
		this._firstResult = false;

		// Update counters
		if (success) {
			this._consecutiveFailures = 0;
			this._consecutiveSuccesses++;
			this._backoffMultiplier = 1; // Reset backoff on success

			// Check if we've reached online threshold
			if (firstResult || this._consecutiveSuccesses >= CONFIG.ONLINE_THRESHOLD) {
				offlineState._setServerSilent(false); //// Neoffice — see serverSilent below
				if (!offlineState._serverOnline) {
					log.info(
						`Server online (${CONFIG.ONLINE_THRESHOLD} consecutive successes, latency: ${latency}ms)`
					);
					offlineState.setServerOnline(true);
					this._broadcastState(offlineState.getState());
				}
			}
		} else {
			this._consecutiveSuccesses = 0;
			this._consecutiveFailures++;

			// Check if we've reached offline threshold
			if (firstResult || this._consecutiveFailures >= CONFIG.OFFLINE_THRESHOLD) {
				offlineState._setServerSilent(!answered); //// Neoffice — see serverSilent below
				if (offlineState._serverOnline) {
					log.warn(`Server offline (${CONFIG.OFFLINE_THRESHOLD} consecutive failures)`);
					offlineState.setServerOnline(false);
					this._broadcastState(offlineState.getState());
				}
				// Increase backoff
				this._backoffMultiplier = Math.min(this._backoffMultiplier * 1.5, 10);
			}
		}

		this._lastPingTime = Date.now();
		this._lastLook = { at: this._lastPingTime, answered }; //// Neoffice — see lookNow() above
		this._scheduleNextPing();
	}

	/**
	 * Force immediate connectivity check
	 */
	async checkNow() {
		if (this._pingIntervalId) {
			clearTimeout(this._pingIntervalId);
		}
		await this._performPing();
	}

	/**
	 * Get connection quality metrics
	 */
	getQuality() {
		if (this._latencyHistory.length === 0) {
			return { quality: "unknown", avgLatency: 0, successRate: 0 };
		}

		const avgLatency = Math.round(
			this._latencyHistory.reduce((a, b) => a + b, 0) / this._latencyHistory.length
		);

		let quality = "good";
		if (avgLatency > CONFIG.QUALITY_POOR_THRESHOLD_MS) {
			quality = "poor";
		} else if (avgLatency > CONFIG.QUALITY_DEGRADED_THRESHOLD_MS) {
			quality = "degraded";
		}

		return {
			quality,
			avgLatency,
			latencyHistory: [...this._latencyHistory],
			consecutiveSuccesses: this._consecutiveSuccesses,
			consecutiveFailures: this._consecutiveFailures,
		};
	}
}

// ============================================================================
// OFFLINE STATE MANAGER CLASS
// ============================================================================

class OfflineStateManager {
	constructor() {
		// Core state
		this._manualOffline = false;
		this._serverOnline = true;
		//// Neoffice — nothing answers there at all, as opposed to a server that answers with errors (see serverSilent below)
		this._serverSilent = false;
		this._browserOnline = typeof navigator !== "undefined" ? navigator.onLine : true;
		this._initialized = false;

		// Listeners for state changes
		this._listeners = new Set();

		// Debounce timer for rapid changes
		this._debounceTimer = null;

		// Pending state during debounce
		this._pendingState = null;

		// Network monitor instance
		this._networkMonitor = new NetworkMonitor();

		// Previous state for transition detection
		this._previousIsOffline = false;

		// Initialize browser event listeners
		if (typeof window !== "undefined") {
			this._initBrowserListeners();
		}
	}

	/**
	 * Initialize browser online/offline event listeners
	 */
	_initBrowserListeners() {
		window.addEventListener(
			"online",
			() => {
				log.debug("Browser online event");
				this._browserOnline = true;

				// Browser came online - trigger immediate server check
				this._networkMonitor.checkNow();
				this._notifyChange("browser");
			},
			{ passive: true }
		);

		window.addEventListener(
			"offline",
			() => {
				log.debug("Browser offline event");
				this._browserOnline = false;
				this._notifyChange("browser");
			},
			{ passive: true }
		);

		// Also listen for network information changes (if available)
		if ("connection" in navigator) {
			const connection = navigator.connection;
			connection.addEventListener(
				"change",
				() => {
					log.debug("Network connection changed", {
						effectiveType: connection.effectiveType,
						downlink: connection.downlink,
					});
					// Connection changed - trigger immediate check
					this._networkMonitor.checkNow();
				},
				{ passive: true }
			);
		}
	}

	/**
	 * Handle state sync from another tab
	 */
	_handleCrossTabSync(state) {
		let changed = false;

		if (state.serverOnline !== undefined && this._serverOnline !== state.serverOnline) {
			this._serverOnline = state.serverOnline;
			changed = true;
		}
		//// Neoffice — and whether it is silent; this tab then looks for the server at the pace of a cut, the other one may be closed before the network is back
		if (state.serverSilent !== undefined && this._setServerSilent(state.serverSilent)) changed = true;

		if (changed) {
			this._networkMonitor._scheduleNextPing(); //// Neoffice — at the pace of what this tab has just heard
			this._notifyChange("cross-tab");
		}
	}

	/**
	 * Sync state to window variables for backward compatibility
	 */
	_syncToWindow() {
		if (typeof window === "undefined") return;

		window.posNextManualOffline = this._manualOffline;
		window.posNextServerOnline = this._serverOnline;
	}

	/**
	 * Notify listeners of state change with debouncing
	 */
	_notifyChange(source = "unknown") {
		const currentIsOffline = this.isOffline;
		const newState = {
			isOffline: currentIsOffline,
			manualOffline: this._manualOffline,
			serverOnline: this._serverOnline,
			serverSilent: this.serverSilent, //// Neoffice
			browserOnline: this._browserOnline,
			source,
			transition:
				this._previousIsOffline !== currentIsOffline
					? currentIsOffline
						? "went-offline"
						: "went-online"
					: null,
			quality: this._networkMonitor.getQuality(),
		};

		// Store pending state
		this._pendingState = newState;

		// Clear existing timer
		if (this._debounceTimer) {
			clearTimeout(this._debounceTimer);
		}

		// Debounce rapid changes
		//// Neoffice — named, for a look does not wait for it (_tellNow() below)
		this._tell = () => {
			this._debounceTimer = null;

			if (this._pendingState) {
				const state = this._pendingState;
				this._pendingState = null;

				// Sync to window
				this._syncToWindow();

				// Update previous state for transition detection
				this._previousIsOffline = state.isOffline;

				// Notify all listeners
				for (const listener of this._listeners) {
					try {
						listener(state);
					} catch (error) {
						log.error("Error in offline state listener", error);
					}
				}

				// Dispatch DOM event for components
				if (typeof window !== "undefined") {
					window.dispatchEvent(new CustomEvent("offlineStateChange", { detail: state }));
				}

				if (state.transition) {
					log.info(`Connection ${state.transition}`, state);
				}
			}
		//// Neoffice — see above
		};
		this._debounceTimer = setTimeout(this._tell, CONFIG.DEBOUNCE_DELAY_MS);
	}

	/** The change that waits is told at once. */
	_tellNow() {
		if (!this._debounceTimer) return;
		clearTimeout(this._debounceTimer);
		this._tell();
	}

	/**
	 * Get current offline status
	 */
	get isOffline() {
		return this._manualOffline || !this._browserOnline || !this._serverOnline;
	}

	/**
	 * Get manual offline state
	 */
	get manualOffline() {
		return this._manualOffline;
	}

	/**
	 * Get server online state
	 */
	get serverOnline() {
		return this._serverOnline;
	}

	//// Neoffice — the till is cut off: the server is away and nothing answers in its place. What is asked then is refused at once (utils/serverSilence.js); an ill server still answers, and its
	//// errors reach who asked.
	get serverSilent() {
		return !this._serverOnline && this._serverSilent;
	}

	_setServerSilent(value) {
		rememberTheCut(Boolean(value));
		if (this._serverSilent === Boolean(value)) return false;
		this._serverSilent = Boolean(value);
		if (this._serverSilent) this._networkMonitor._cutSince = Date.now();
		// Already away: the change of the server's state, which tells everyone, will not come
		if (!this._serverOnline) this._notifyChange("server");
		return true;
	}

	//// Neoffice — see NetworkMonitor.lookNow
	lookNow(options) {
		return this._networkMonitor.lookNow(options);
	}

	//// Neoffice — the server has just answered something of the page, were it an error (utils/serverSilence.js): it is not away, and a till that was cut off is not any more
	heard() {
		this._networkMonitor._heardAt = Date.now();
		if (this.serverSilent) this.lookNow();
	}

	/**
	 * Get browser online state
	 */
	get browserOnline() {
		return this._browserOnline;
	}

	/**
	 * Set manual offline mode
	 */
	setManualOffline(value, { silent = false } = {}) {
		const newValue = !!value;
		if (this._manualOffline === newValue) return;

		this._manualOffline = newValue;
		log.info(`Manual offline mode ${newValue ? "enabled" : "disabled"}`);

		if (!silent) {
			this._notifyChange("manual");
		} else {
			this._syncToWindow();
		}
	}

	/**
	 * Toggle manual offline mode
	 */
	toggleManualOffline() {
		this.setManualOffline(!this._manualOffline);
		return this._manualOffline;
	}

	/**
	 * Update server online status
	 */
	setServerOnline(isOnline, { silent = false } = {}) {
		const newValue = !!isOnline;
		if (this._serverOnline === newValue) return;

		this._serverOnline = newValue;

		if (!silent) {
			this._notifyChange("server");
		} else {
			this._syncToWindow();
		}
	}

	/**
	 * Batch update state (for worker sync)
	 */
	updateState({ serverOnline, manualOffline } = {}) {
		let changed = false;

		if (serverOnline !== undefined && this._serverOnline !== serverOnline) {
			this._serverOnline = serverOnline;
			changed = true;
		}

		if (manualOffline !== undefined && this._manualOffline !== manualOffline) {
			this._manualOffline = manualOffline;
			changed = true;
		}

		if (changed) {
			this._notifyChange("batch");
		}
	}

	/**
	 * Subscribe to state changes
	 */
	subscribe(listener) {
		if (typeof listener !== "function") {
			throw new Error("Listener must be a function");
		}

		this._listeners.add(listener);

		// Return unsubscribe function
		return () => {
			this._listeners.delete(listener);
		};
	}

	/**
	 * Get current state snapshot
	 */
	getState() {
		return {
			isOffline: this.isOffline,
			manualOffline: this._manualOffline,
			serverOnline: this._serverOnline,
			serverSilent: this.serverSilent, //// Neoffice
			browserOnline: this._browserOnline,
			quality: this._networkMonitor.getQuality(),
		};
	}

	/**
	 * Initialize state and start network monitoring
	 */
	initialize(initialState = {}) {
		if (this._initialized) return;

		const { serverOnline = true, manualOffline = false } = initialState;

		this._serverOnline = serverOnline;
		this._manualOffline = manualOffline;
		this._initialized = true;
		this._previousIsOffline = this.isOffline;

		this._syncToWindow();

		// Start network monitoring
		this._networkMonitor.start();

		log.info("Offline state initialized", this.getState());
	}

	/**
	 * Force immediate connectivity check
	 */
	async checkConnectivity() {
		await this._networkMonitor.checkNow();
		return this.getState();
	}

	/**
	 * Get connection quality metrics
	 */
	getConnectionQuality() {
		return this._networkMonitor.getQuality();
	}

	/**
	 * Reset state to defaults
	 */
	reset() {
		this._manualOffline = false;
		this._serverOnline = true;
		this._syncToWindow();
		this._notifyChange("reset");
	}

	/**
	 * Cleanup resources
	 */
	destroy() {
		this._networkMonitor.stop();
		this._listeners.clear();
		if (this._debounceTimer) {
			clearTimeout(this._debounceTimer);
		}
	}
}

// ============================================================================
// SINGLETON INSTANCE & EXPORTS
// ============================================================================

// Create singleton instance
export const offlineState = new OfflineStateManager();

// Legacy compatibility - isOffline function
export function isOffline() {
	return offlineState.isOffline;
}

// Export convenience functions
export const setManualOffline = (value) => offlineState.setManualOffline(value);
export const toggleManualOffline = () => offlineState.toggleManualOffline();
export const getOfflineState = () => offlineState.getState();
export const checkConnectivity = () => offlineState.checkConnectivity();
export const getConnectionQuality = () => offlineState.getConnectionQuality();

// Auto-initialize when module loads (if in browser context)
if (typeof window !== "undefined") {
	// Defer initialization to after DOM is ready
	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", () => {
			offlineState.initialize();
		});
	} else {
		// DOM already ready, initialize immediately
		setTimeout(() => offlineState.initialize(), 0);
	}
}
