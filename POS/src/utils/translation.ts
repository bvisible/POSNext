/**
 //// rebrand: rename POS Next to Neopos — 771950b
 * @fileoverview Translation system for Neopos with offline support.
 *
 * This module provides:
 * - Vue plugin for global `__()` translation function
 * - IndexedDB-backed caching via translationCache
 * - Stale-while-revalidate loading strategy
 * - Reactive version counter for component re-renders
 *
 * Usage:
 * ```ts
 * // In templates (via Vue plugin)
 * {{ __('Hello') }}
 *
 * // In scripts
 * import { __ } from '@/utils/translation'
 * const msg = __('Hello')
 *
 * // With placeholders
 * __('Hello {0}', { 0: 'World' })
 * ```
 *
 * @module translation
 */
import { createResource } from "frappe-ui"
//// Neoffice — Biome/TypeScript lint only: `import { App }` became `import { type App }`,
//// an explicit type-only import. Nothing changes in the emitted code (458d81a9, 2026-03-20
//// "remove BrainWise branding, add restaurant mode, and code formatting").
//// remove BrainWise branding, add restaurant mode, and code formatting — 458d81a
import { type App, ref } from "vue"
import { call } from "./apiWrapper"
//// Neoffice — see askAgainAfterTheCut
import { offlineState } from "./offline/offlineState"
import { translationCache } from "./offline/translationCache"
import { logger } from "./logger"

const log = logger.create("Translation")

/** Translation dictionary type: source string → translated string */
type Messages = Record<string, string>

// Extend Window interface with translation globals
declare global {
	//// Neoffice — from here down, every hunk of this file that is not already marked is the
	//// "code formatting" third of 458d81a9 (2026-03-20 "remove BrainWise branding, add
	//// restaurant mode, and code formatting"): the repo-wide Biome pass re-indented this file
	//// from two spaces to tabs and reflowed its long signatures and calls. `git blame -w`
	//// ignores whitespace and therefore still credits the upstream authors for these lines —
	//// the change is ours, and it changes nothing but layout.
	interface Window {
		/** Global translation function */
		__: typeof translate
		/** Current translation dictionary */
		translatedMessages?: Messages
		/** Language switcher function */
		$changeLanguage?: typeof changeLanguage
	}
}

/**
 * Reactive counter that increments when translations change.
 * Watch this to trigger re-renders when language changes.
 * Debounced to avoid multiple remounts during stale-while-revalidate
 * (cache hit + network refresh can fire applyMessages 2-3 times rapidly).
 */
export const translationVersion = ref(0)
let _versionDebounce: ReturnType<typeof setTimeout> | null = null

/** Default locale when none is configured */
const FALLBACK_LOCALE = "en"

/** Options for locale loading behavior */
type LoadOptions = {
	//// Neoffice — same Biome re-indent/reflow pass (458d81a9): layout only.
	/** Try cached translations first before network */
	preferCache?: boolean
	/** Force network fetch even if cache is fresh */
	forceNetwork?: boolean
}

/**
 * Vue plugin that installs translation helpers globally.
 * Adds `__` to component instances and window object.
 *
 * @param app - Vue application instance
 * @example
 * // In main.ts
 * import translationPlugin from '@/utils/translation'
 * app.use(translationPlugin)
 */
export default function translationPlugin(app: App) {
	//// Neoffice — same Biome re-indent/reflow pass (458d81a9): layout only.
	app.config.globalProperties.__ = translate
	window.__ = translate
	window.$changeLanguage = changeLanguage
	init()
}

/**
 * Resolves a translation for the provided key.
 * Supports indexed placeholders and contextual translations.
 *
 * @param msg - Source string to translate
 * @param replace - Indexed placeholder values (e.g., {0}, {1})
 * @param ctx - Optional context for disambiguation
 * @returns Translated string, or original if no translation found
 *
 * @example
 * // Simple translation
 * __('Save')  // → "حفظ" (in Arabic)
 *
 * // With placeholders
 * __('Hello {0}', { 0: 'Ahmed' })  // → "مرحبا Ahmed"
 *
 * // With context (for same source with different meanings)
 * __('Save', null, 'button')  // Uses key "Save:button"
 */
//// Neoffice — same Biome re-indent/reflow pass (458d81a9): layout only.
export function translate(
	msg: string,
	replace?: Record<string, string>,
	ctx?: string | null,
): string {
	const messages = window.translatedMessages || {}
	const key = ctx ? `${msg}:${ctx}` : msg
	let translated = messages[key] || messages[msg] || msg

	//// Neoffice — same Biome re-indent/reflow pass (458d81a9): layout only.
	if (replace) {
		translated = translated.replace(/{(\d+)}/g, (_, n) => replace[n] ?? _)
	}

	//// Neoffice — same Biome re-indent/reflow pass (458d81a9): layout only.
	return translated
}

/** Alias for translate function */
export const __ = translate

/**
 * Determines the preferred locale for the current session.
 * Priority: Frappe boot config → localStorage → fallback ("en")
 * @returns Lowercase locale code
 */
const getLocale = (): string => {
	//// Neoffice — same Biome re-indent/reflow pass (458d81a9): layout only.
	if (typeof window === "undefined") return FALLBACK_LOCALE

	//// Neoffice — same Biome re-indent/reflow pass (458d81a9): layout only.
	return (
		(window as any)?.frappe?.boot?.lang?.toLowerCase() ||
		window.localStorage?.getItem("pos_next_language")?.toLowerCase() ||
		//// Neoffice — the browser's language for a page with no user (browserLocale below)
		browserLocale() ||
		FALLBACK_LOCALE
	)
}

//// Neoffice — a guest has neither a boot language nor a choice kept by the device: the page a phone opens from the QR code of a table stayed in English
//// (« Order Summary », « Send Order ») for a French-speaking guest (Daniel's test, 01.11). The language of the browser stands in, its main part only
//// (« fr-CH » is « fr »); the server answers the dictionary in the language the request asks for, so a language the app has no words in stays English.
function browserLocale(): string {
	const language = typeof navigator === "undefined" ? "" : navigator.language || ""
	return language.toLowerCase().split(/[-_]/)[0]
}

/**
 * Initializes translations on app startup.
 * Uses stale-while-revalidate: shows cached immediately, refreshes in background.
 */
async function init() {
	//// Neoffice — same Biome re-indent/reflow pass (458d81a9): layout only.
	const locale = getLocale()
	const loaded = await loadLocale(locale, { preferCache: true })
	if (!loaded) {
		fallbackFetch(locale)
		askAgainAfterTheCut()
	}
	//// Neoffice — what start-up has just loaded is as fresh as a check; then again whenever the till comes back to the screen after a while (checkCatalogue).
	lastCatalogueCheck = Date.now()
	watchCatalogue(getLocale)
}

//// Neoffice — added function (no upstream equivalent). A device that opens the till for the very first time in a cut holds no word yet: it went on in English after the network was back (24.12.2026)
function askAgainAfterTheCut() {
	const stop = offlineState.subscribe(async () => {
		if (!offlineState.isOffline && (await loadLocale(getLocale()))) stop()
	})
}

/**
 * Applies new translations and triggers reactivity update.
 * @param messages - New translation dictionary
 */
function applyMessages(messages: Messages) {
	//// Neoffice — same Biome re-indent/reflow pass (458d81a9): layout only.
	window.translatedMessages = messages
	// Debounce: coalesce rapid calls (cache hit + network refresh)
	// into a single version bump to avoid multiple component remounts
	if (_versionDebounce) clearTimeout(_versionDebounce)
	_versionDebounce = setTimeout(() => {
		translationVersion.value++
		_versionDebounce = null
	}, 100)
}

//// Neoffice — added (NeoResto lot 1, kitchen test of 01.11). A phone that kept a dictionary fetched before a French word was added showed it in English for
//// up to 24 hours: a release that only carries new words does not change the build the cache is keyed by, and the clock alone says "fresh". The till asks the
//// server for a short stamp of its dictionary at start-up and when it comes back to the screen after a while, and fetches the dictionary only when the stamp
//// is not the one it holds. Offline, or on any failure, it keeps what it holds.
const STAMP_METHOD = "pos_next.api.localization.get_translations_stamp"

/** How long the till must have been away before coming back to the screen asks for the stamp again */
const STAMP_RECHECK_AFTER_MS = 10 * 60 * 1000

let lastCatalogueCheck = 0

async function requestStamp(locale?: string): Promise<string | null> {
	//// Neoffice — the dictionary is asked in the language the page decided on (`_lang`, the first thing Frappe reads): a guest has no user whose language the server could read.
	const stamp = await call(STAMP_METHOD, locale ? { _lang: locale } : {})
	return typeof stamp === "string" && stamp ? stamp : null
}

/**
 * Compares the server's stamp with the one the cached dictionary carries and, when they differ, fetches the dictionary again and applies it.
 * Never throws: a till that cannot ask keeps the dictionary it has.
 * @param locale - Target locale code
 */
async function checkCatalogue(locale: string) {
	lastCatalogueCheck = Date.now()
	try {
		//// Neoffice — the stamp and the dictionary are asked in the language the page decided on (_lang)
		const stamp = await requestStamp(locale)
		if (!stamp) return
		const cached = await translationCache.get(locale)
		if (cached?.stamp === stamp) return
		const entry = await translationCache.getFresh(
			locale,
			//// Neoffice — in the language the page decided on (_lang)
			() => requestTranslations(locale),
			{ force: true, stampOf: () => stamp },
		)
		if (entry?.messages) applyMessages(entry.messages)
	} catch (error) {
		log.warn("Could not check the dictionary stamp, keeping the cached one", error)
	}
}

/** Asks again for the stamp when the till comes back to the screen after a while (a till can stay open for days). */
function watchCatalogue(locale: () => string) {
	if (typeof document === "undefined") return
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "hidden") return
		if (Date.now() - lastCatalogueCheck < STAMP_RECHECK_AFTER_MS) return
		void checkCatalogue(locale())
	})
}

/**
 * Fetches translations from Frappe API.
 * @returns Translation dictionary or null on failure
 */
//// Neoffice — takes the language the page decided on and asks the dictionary in it (_lang), as requestStamp does
async function requestTranslations(locale?: string) {
	//// Neoffice — same Biome re-indent/reflow pass (458d81a9): layout only.
	const messages = await call(
		"pos_next.api.localization.get_app_translations",
		locale ? { _lang: locale } : {},
	)
	return (messages as Messages) || null
}

/**
 * Loads translations for a locale using cache-first strategy.
 *
 * Flow:
 * 1. If preferCache: apply cached translations immediately (fast initial render)
 * 2. If cache is stale or forceNetwork: fetch fresh from API
 * 3. Update cache and re-apply if new translations received
 *
 * @param locale - Target locale code
 * @param options - Loading behavior options
 * @returns True if translations were successfully applied
 */
async function loadLocale(locale: string, options: LoadOptions = {}) {
	//// Neoffice — same Biome re-indent/reflow pass (458d81a9): layout only.
	const { preferCache = false, forceNetwork = false } = options
	const target = locale || FALLBACK_LOCALE
	let appliedFromCache = false

	//// Neoffice — ours: indented as the rest of the file
	if (preferCache) {
		const cached = await translationCache.get(target)
		if (cached?.messages) {
			applyMessages(cached.messages)
			appliedFromCache = true

			//// Neoffice — upstream's isStale(timestamp) alone: its cache entries carry the build they were stored under
			//// (CACHE_VERSION) and read back as expired when it differs, which is what the build stamp we used to pass
			//// here as a third argument did (91864420 and 35e5b084, 2026-08-19). That argument went with our stamp.
			if (!translationCache.isStale(cached.timestamp) && !forceNetwork) {
				//// Neoffice — fresh by the clock is not fresh by content: ask the server whether a word was added or corrected since (checkCatalogue).
				void checkCatalogue(target)
				return true
			}
		}
	}

	//// Neoffice — the dictionary is stored with the stamp asked just before it (checkCatalogue); a stamp that cannot be had stores none and the next check refetches once.
	let fetchedStamp: string | null = null
	const entry = await translationCache.getFresh(
		target,
		//// Neoffice — the stamp is asked just before the dictionary, so the two are stored together.
		async () => {
			fetchedStamp = await requestStamp(target).catch(() => null)
			return requestTranslations(target)
		},
		{
			force: forceNetwork,
			//// Neoffice — read after the fetch: the stamp the dictionary is stored with.
			stampOf: () => fetchedStamp || undefined,
		},
	)

	//// Neoffice — ours: indented as the rest of the file
	if (entry?.messages) {
		applyMessages(entry.messages)
		return true
	}

	//// Neoffice — ours: indented as the rest of the file
	return appliedFromCache
}

/**
 * Fallback translation loader using frappe-ui's createResource.
 * Used when direct API calls fail (e.g., CORS issues, auth problems).
 * @param locale - Locale code for logging
 */
function fallbackFetch(locale?: string) {
	//// Neoffice — same Biome re-indent/reflow pass (458d81a9): layout only.
	createResource({
		url: "pos_next.api.localization.get_app_translations",
		method: "GET",
		cache: "translations",
		auto: true,
		transform: (messages: Messages) => applyMessages(messages),
		onError: () =>
			log.warn(`Failed to load translations for ${locale || FALLBACK_LOCALE}`),
	})
}

/**
 * Public API to switch the application language.
 * Persists to cache and triggers UI re-render.
 *
 * @param locale - Target locale code (e.g., "ar", "en")
 * @returns Promise that resolves when translations are loaded
 *
 * @example
 * await changeLanguage('ar')
 */
export async function changeLanguage(locale: string): Promise<void> {
	//// Neoffice — same Biome re-indent/reflow pass (458d81a9): layout only.
	const success = await loadLocale(locale, {
		preferCache: true,
		forceNetwork: true,
	})
	if (!success) fallbackFetch(locale)
}
