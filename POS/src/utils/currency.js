/**
 //// rebrand: rename POS Next to Neopos — 771950b
 * Currency Utility for Neopos
 * Handles formatting and rounding with ERPNext System Settings compatibility
 *
 * Rounding Methods (matches frappe/utils/data.py):
 * - Banker's Rounding: Rounds .5 to nearest even number
 * - Commercial Rounding: Rounds .5 away from zero
 */

// =============================================================================
// Settings (initialized from bootstrap)
// =============================================================================

//// Neoffice — the till writes amounts the way the SITE writes them (System Settings › Number
//// Format, as the desk does: CHF 1'234.50 on a Swiss site), never in the user's language nor the
//// device's: upstream develop moved to Intl with the user's language, so a French user saw
//// "1 234,50" (product owner's decision, 2026-10-28). The format comes with the bootstrap
//// (initPrecision); until it is there, a Desk boot's sysdefaults, else the Swiss pattern.
export const SWISS_NUMBER_FORMAT = "#'###.##";

/** Frappe's number formats and their separators (frappe/public/js/frappe/utils/number_format.js) */
const NUMBER_FORMATS = {
	"#,###.##": { decimal: ".", group: "," },
	"#.###,##": { decimal: ",", group: "." },
	"# ###.##": { decimal: ".", group: " " },
	"# ###,##": { decimal: ",", group: " " },
	"#'###.##": { decimal: ".", group: "'" },
	"#, ###.##": { decimal: ".", group: ", " },
	"#,##,###.##": { decimal: ".", group: ",", indian: true },
	"#,###.###": { decimal: ".", group: "," },
	"#.###": { decimal: "", group: "." },
	"#,###": { decimal: "", group: "," },
};

function siteNumberFormat(format) {
	const candidate = format || globalThis.frappe?.boot?.sysdefaults?.number_format;
	return NUMBER_FORMATS[candidate] ? candidate : SWISS_NUMBER_FORMAT;
}

//// Neoffice — the site's rounding method when System Settings names none is Frappe's own default, « Banker's Rounding
//// (legacy) » (frappe.utils.data.rounded): upstream defaulted to « Banker's Rounding », so a till of such a site (the
//// fleet's) rounded an exact half-cent to even where the invoice rounds it up (NeoResto lot 1, Ruling 70).
const DEFAULT_ROUNDING_METHOD = "Banker's Rounding (legacy)";

let settings = {
	currency: 2,
	float: 3,
	//// Neoffice — Frappe's default method, see DEFAULT_ROUNDING_METHOD above.
	rounding_method: DEFAULT_ROUNDING_METHOD,
	//// Neoffice — the site's format, see SWISS_NUMBER_FORMAT above (upstream: "#,###.##").
	number_format: siteNumberFormat(),
	//// Neoffice — added default. Upstream's precision settings stop at ERPNext's decimal
	//// places; a Swiss till also needs the currency's smallest fraction (0.05 for CHF) or
	//// the grand total cannot be paid in coins. Defaulted to 0 so a currency without one
	//// behaves exactly as upstream (4fdb5df4, 2026-04-04 "rounding total, tips visibility,
	//// cash quick amounts"); initPrecision() below fills it from the bootstrap payload.
	//// rounding total, tips visibility, cash quick amounts — 4fdb5df
	smallest_currency_fraction: 0,
	//// Neoffice — Accounts Settings round_row_wise_tax: the invoice rounds each line's tax before adding it up
	//// (calculate_taxes) where it is set; the till computes the same (utils/invoiceTaxes.js; Ruling 70).
	round_row_wise_tax: false,
};

/** Initialize settings from bootstrap data */
export function initPrecision(data) {
	if (!data) return;
	settings = {
		currency: data.currency ?? 2,
		float: data.float ?? 3,
		//// Neoffice — Frappe's default method when the site names none (DEFAULT_ROUNDING_METHOD above).
		rounding_method: data.rounding_method || DEFAULT_ROUNDING_METHOD,
		//// Neoffice — the site's format, see SWISS_NUMBER_FORMAT above (upstream: "#,###.##").
		number_format: siteNumberFormat(data.number_format),
		//// Neoffice — Swiss cash has no coin under 0.05, so a grand total of CHF 12.37 cannot be
		//// tendered. Upstream carried only ERPNext's decimal precision, so we also read the
		//// Currency doctype's smallest_currency_fraction out of the bootstrap payload and keep it
		//// in the POS precision settings — that is what lets roundTotal() below snap the total to
		//// the 0.05 step (4fdb5df4, 2026-04-04 "rounding total, tips visibility, cash quick
		//// amounts").
		smallest_currency_fraction: data.smallest_currency_fraction || 0,
		//// Neoffice — how the invoice rounds its tax rows (see the default above; bootstrap's precision settings).
		round_row_wise_tax: Boolean(Number(data.round_row_wise_tax)),
	};
	_formatterCache.clear();
}

/** Get current settings */
export function getPrecision() {
	return { ...settings };
}

// =============================================================================
// Currency Symbols
// =============================================================================

export const DEFAULT_CURRENCY = "USD";
const FALLBACK_LOCALE = "en-US";

/** BCP 47 locale for a language code, with Latin digits (e.g. "ar" → "ar-EG-u-nu-latn") */
function toLocale(lang) {
	const tag = { ar: "ar-EG", en: "en-US" }[lang?.toLowerCase()] || lang;
	try {
		return tag ? Intl.getCanonicalLocales(`${tag}-u-nu-latn`)[0] : FALLBACK_LOCALE;
	} catch {
		return FALLBACK_LOCALE;
	}
}

/** User's locale from boot/session, falling back to en-US; updated by setLocale() */
export let DEFAULT_LOCALE = toLocale(
	globalThis.frappe?.boot?.lang || globalThis.localStorage?.getItem("pos_next_language")
);

/** Switch formatting to the given language code (null resets to en-US) */
export function setLocale(lang) {
	DEFAULT_LOCALE = toLocale(lang);
	_formatterCache.clear();
}

const isArabic = (locale) => locale.startsWith("ar");

const SYMBOLS = {
	USD: "$",
	EUR: "€",
	GBP: "£",
	JPY: "¥",
	CNY: "¥",
	INR: "₹",
	EGP: "E£",
	SAR: "\u00EA",
	AED: "د.إ",
	//// Neoffice — the Swiss franc is written « CHF », as the desk writes it (product owner, 2026-10-28). Upstream asks
	//// Intl for its narrow symbol (getSymbol below), which is the browser's CLDR data: the CLDR of Node 26 (49) names the
	//// franc « Fr. » in en and de, « fr. » in fr, and Safari on macOS 27 already says « Fr. » in fr-CH, where Chrome 152
	//// still says « CHF ». A browser taking that data would have written « Fr. 29.00 » at the till; the suite went red
	//// on Node 26 (2026-11-04).
	CHF: "CHF",
};

const _symbolCache = new Map();

function getSymbol(currency, locale = DEFAULT_LOCALE) {
	if (!currency) return SYMBOLS[DEFAULT_CURRENCY];
	if (currency === "EGP" && isArabic(locale)) return "ج.م";
	if (SYMBOLS[currency]) return SYMBOLS[currency];
	const key = `${locale}:${currency}`;
	if (_symbolCache.has(key)) return _symbolCache.get(key);

	try {
		const parts = new Intl.NumberFormat(locale, {
			style: "currency",
			currency,
			currencyDisplay: "narrowSymbol",
		}).formatToParts(0);
		const symbol = parts.find((p) => p.type === "currency")?.value || currency;
		_symbolCache.set(key, symbol);
		return symbol;
	} catch {
		_symbolCache.set(key, currency);
		return currency;
	}
}

export { getSymbol as getCurrencySymbol };

// =============================================================================
// Number Formatting
// =============================================================================

const _formatterCache = new Map();
//// Neoffice — a deletion: upstream's getFormatter() (an Intl.NumberFormat in the user's language)
//// is gone, amounts are written by formatSiteNumber() below; _formatterCache above is kept only for
//// upstream's two clear() calls (initPrecision, setLocale).

//// Neoffice — the digits of an amount follow the site's number format (separators from
//// System Settings, decimals from its currency precision), rounded with the site's rounding
//// method (round() below, as roundCurrency() does), so the till shows what it stores.
/** Absolute value written with the site's separators, e.g. 1234567.891 → "1'234'567.89" */
function formatSiteNumber(abs, precision) {
	const { decimal, group, indian } = NUMBER_FORMATS[settings.number_format] || NUMBER_FORMATS[SWISS_NUMBER_FORMAT];
	const digits = decimal ? Math.max(0, precision ?? 2) : 0;
	const [integer, fraction] = round(abs, digits).toFixed(digits).split(".");
	const grouped = indian
		? integer.replace(/(\d)(?=(\d{2})+\d$)/g, `$1${group}`)
		: integer.replace(/\B(?=(\d{3})+(?!\d))/g, group);
	return fraction ? `${grouped}${decimal}${fraction}` : grouped;
}

/** Format value as currency string with symbol (after the amount in Arabic: "1,234.50 ج.م") */
export function formatCurrency(value, currency = DEFAULT_CURRENCY, locale = DEFAULT_LOCALE) {
	if (typeof value !== "number" || Number.isNaN(value)) return "";
	const abs = Math.abs(value);
	//// Neoffice — site format (see formatSiteNumber); no minus sign on an amount that shows as 0.
	const number = formatSiteNumber(abs, settings.currency);
	const negative = value < 0 && /[1-9]/.test(number);
	// LTR isolate keeps the minus sign left of the digits in RTL text
	if (isArabic(locale)) {
		//// Neoffice — `negative` instead of `value < 0` (no "-0.00"), see above.
		return `${negative ? `\u2066-${number}\u2069` : number} ${getSymbol(currency, locale)}`;
	}
	//// Neoffice — a negative amount is written like the desk (frappe format_currency): symbol first,
	//// then the minus sign, "CHF -1'234.50" (upstream: "-CHF 1'234.50"; product owner, 2026-10-28).
	return `${getSymbol(currency, locale)} ${negative ? "-" : ""}${number}`;
}

/** Format value as number string (no symbol) */
export function formatCurrencyNumber(value, locale = DEFAULT_LOCALE) {
	//// Neoffice — site format (see formatSiteNumber), the locale argument is no longer used;
	//// a value that is not a number reads as 0 in that format, and "-0.00" is never written.
	if (typeof value !== "number" || Number.isNaN(value)) return formatSiteNumber(0, settings.currency);
	const number = formatSiteNumber(Math.abs(value), settings.currency);
	return value < 0 && /[1-9]/.test(number) ? `-${number}` : number;
}

// =============================================================================
// Date Formatting
// =============================================================================

const DATE_OPTIONS = { day: "numeric", month: "short", year: "numeric" };
//// Neoffice — a 24-hour clock, like the desk: Frappe v15's System Settings only offer 24-hour time formats
//// (HH:mm:ss, HH:mm), so the till must not write "8:53 PM" as upstream's options do (hour12: true). "h23" and not
//// hour12: false, which some engines write as "24:07" just after midnight.
const TIME_OPTIONS = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };

/** Parse a Date, timestamp, "YYYY-MM-DD" (local day), "HH:MM[:SS]" or Frappe datetime string */
function toDate(value) {
	const ymd = typeof value === "string" && value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
	const hms = typeof value === "string" && value.match(/^(\d{1,2}):(\d{2})/);
	const date = ymd
		? new Date(ymd[1], ymd[2] - 1, ymd[3])
		: hms
		? new Date(1970, 0, 1, hms[1], hms[2])
		: new Date(typeof value === "string" ? value.replace(" ", "T") : value);
	return Number.isNaN(date.getTime()) ? null : date;
}

/** Format date with month name: "5 نوفمبر 2026" / "Nov 5, 2026" */
export function formatDate(value, locale = DEFAULT_LOCALE) {
	const date = value ? toDate(value) : null;
	return date ? date.toLocaleDateString(locale, DATE_OPTIONS) : "";
}

/** Format 24h time: "21:15" */
export function formatTime(value, locale = DEFAULT_LOCALE) {
	const date = value ? toDate(value) : null;
	return date ? date.toLocaleTimeString(locale, TIME_OPTIONS) : "";
}

/** Format date and 24h time: "5 نوفمبر 2026، 21:15" / "Nov 5, 2026, 21:15" */
export function formatDateTime(value, locale = DEFAULT_LOCALE) {
	const date = value ? toDate(value) : null;
	return date ? date.toLocaleString(locale, { ...DATE_OPTIONS, ...TIME_OPTIONS }) : "";
}

/** Get CSS class for positive/negative values */
export function getCurrencyClass(value) {
	return value < 0 ? "text-red-600" : "text-gray-900";
}

// =============================================================================
// Rounding (matches frappe/utils/data.py exactly)
// =============================================================================

/**
 * Banker's Rounding - rounds .5 to nearest even
 * Matches frappe _bankers_rounding()
 */
function bankersRound(num, precision) {
	const multiplier = 10 ** precision;
	// Round to 12 decimal places first to handle floating point errors
	let shifted = Number((num * multiplier).toFixed(12));

	if (shifted === 0) return 0;

	const floor = Math.floor(shifted);
	const decimal = shifted - floor;

	// Calculate epsilon for this number's magnitude
	const epsilon = 2 ** (Math.log2(Math.abs(shifted)) - 52);

	if (Math.abs(decimal - 0.5) < epsilon) {
		// Exactly .5 - round to even
		shifted = floor % 2 === 0 ? floor : floor + 1;
	} else {
		shifted = Math.round(shifted);
	}

	return shifted / multiplier;
}

//// Neoffice — added function: Frappe's « Banker's Rounding (legacy) », its default method (_bankers_rounding_legacy):
//// at a precision, an exact half rounds UP (only at precision 0 does it go to the even number). Upstream had no such
//// method and rounded these sites' half-cents to even, a cent away from the invoice (Ruling 70).
function bankersRoundLegacy(num, precision) {
	const multiplier = 10 ** precision;
	// As Python's round(num * multiplier, 8): the float noise of the multiplication goes, a true half stays
	let shifted = Number((precision ? num * multiplier : num).toFixed(8));
	const floor = Math.floor(shifted);
	const decimal = shifted - floor;
	if (!precision && decimal === 0.5) {
		shifted = floor % 2 === 0 ? floor : floor + 1;
	} else if (decimal === 0.5) {
		shifted = floor + 1;
	} else {
		shifted = Math.round(shifted);
	}
	return precision ? shifted / multiplier : shifted;
}

/**
 * Commercial Rounding - .5 rounds away from zero
 * Matches frappe _round_away_from_zero()
 */
function commercialRound(num, precision) {
	if (num === 0) return 0;

	// Calculate epsilon for this number's magnitude
	const epsilon = 2 ** (Math.log2(Math.abs(num)) - 52);

	// Add epsilon in the direction of the sign, then round
	const adjusted = num + Math.sign(num) * epsilon;
	return Number(adjusted.toFixed(precision));
}

/**
 * Round using system rounding method
 * @param {number} value - Value to round
 * @param {number} precision - Decimal places
 * @returns {number} Rounded value
 */
function round(value, precision) {
	if (typeof value !== "number" || Number.isNaN(value)) return 0;

	// Use Frappe's flt() if available in browser context
	if (typeof window !== "undefined" && typeof window.flt === "function") {
		return window.flt(value, precision);
	}

	// Apply rounding based on system setting
	if (settings.rounding_method === "Commercial Rounding") {
		return commercialRound(value, precision);
	}
	//// Neoffice — Frappe's legacy method, its default (bankersRoundLegacy above).
	if (settings.rounding_method === "Banker's Rounding (legacy)") {
		return bankersRoundLegacy(value, precision);
	}
	return bankersRound(value, precision);
}

// =============================================================================
// Exported Rounding Functions
// =============================================================================

/** Round to 2 decimal places */
export function round2(value) {
	return round(value, 2);
}

/** Round to 3 decimal places */
export function round3(value) {
	return round(value, 3);
}

/** Round using system currency precision */
export function roundCurrency(value) {
	return round(value, settings.currency);
}

/** Round to `precision` with the system rounding method (frappe flt), e.g. banker's: 0.325 → 0.32 */
export function roundTo(value, precision = settings.currency) {
	return round(Number(value) || 0, precision);
}

/**
 * The discount of a line % priced per unit, as apply_offers prices it (ERPNext's
 * calculate_item_values formula) and as an invoice row holds it: the unit rate at
 * currency precision, times qty. A Min/Max rule's blended % does not split
 * evenly into units: one free in six at 50 is 41.67 a unit, so the line is 250.02,
 * not 250.00 (G6).
 */
export function unitRateLineDiscount(unitPrice, qty, percentage) {
	const price = roundCurrency(Number(unitPrice) || 0);
	const units = Number(qty) || 0;
	const pct = Math.min(Math.max(Number(percentage) || 0, 0), 100);
	const rate = roundCurrency(price * (1 - pct / 100));
	return roundCurrency(roundCurrency(price * units) - roundCurrency(rate * units));
}

/**
 * A fixed line discount rounded DOWN to a whole per-unit amount (never more than asked,
 * nor than the line), so the unit rate the cart sends reproduces the line the invoice
 * saves: 10 off 3 × 50 is 3.33 a unit, 9.99, so the line is 140.01 (G8). As
 * couponLines' fixedCouponLineDiscount does for a fixed coupon.
 */
export function unitRoundedAmountDiscount(amount, qty, baseAmount) {
	const units = Number(qty) || 0;
	if (units <= 0) return 0;
	const allowed = Math.min(Math.max(Number(amount) || 0, 0), Math.max(Number(baseAmount) || 0, 0));
	const factor = 10 ** settings.currency;
	const perUnit = Math.floor((allowed / units) * factor + 1e-6);
	return roundCurrency((perUnit * units) / factor);
}

/** Round using system float precision */
export function roundFloat(value) {
	return round(value, settings.float);
}

//// Neoffice — added. Upstream rounds to the currency's decimal places and stops there,
//// which leaves a CHF total the till cannot be paid in coins. roundToFraction snaps a
//// value to an arbitrary step and roundTotal applies it to the grand total whenever the
//// company currency declares one (0.05 for CHF), falling back to plain decimal rounding
//// otherwise (4fdb5df4, 2026-04-04 "rounding total, tips visibility, cash quick amounts").
/** Round to nearest currency fraction step (e.g. 0.05 for CHF) */
export function roundToFraction(value, fraction) {
	if (!fraction || fraction <= 0) return roundCurrency(value);
	return Math.round(value / fraction) * fraction;
}

/** Round grand total using smallest currency fraction if configured */
export function roundTotal(value) {
	if (settings.smallest_currency_fraction > 0) {
		return roundToFraction(value, settings.smallest_currency_fraction);
	}
	return roundCurrency(value);
}

// =============================================================================
// Rounded total (matches ERPNext's set_rounded_total)
// =============================================================================

/**
 * frappe.utils.round_based_on_smallest_currency_fraction: with a smallest fraction
 * (e.g. 0.05) round to it, a remainder of exactly half going DOWN; without one
 * (EGP, SAR…) round to a whole unit with the system rounding method (banker's by
 * default: 80.50 → 80, 287.50 → 288). Then round to `precision`.
 */
export function roundBasedOnSmallestCurrencyFraction(value, fraction = 0, precision = settings.currency) {
	let result = Number(value) || 0;
	const smallest = Number(fraction) || 0;
	if (smallest > 0) {
		// frappe.utils.remainder at `precision`, with Python's modulo sign (returns)
		const multiplier = 10 ** precision;
		const divisor = smallest * multiplier;
		const remainder = ((((result * multiplier) % divisor) + divisor) % divisor) / multiplier;
		if (remainder > smallest / 2) result += smallest - remainder;
		else result -= remainder;
	} else {
		result = round(result, 0);
	}
	return round(result, precision);
}

/**
 * What an invoice from this POS Profile is paid at: its rounded total when the
 * profile rounds (`disable_rounded_total` 0), else the grand total. `profile` is the
 * shift's POS Profile; the shift payload adds `smallest_currency_fraction_value`
 * for its currency. No profile, or no fraction in it → no rounding.
 */
export function invoiceRoundedTotal(grandTotal, profile = null) {
	const total = Number(grandTotal) || 0;
	if (!profile || isRoundingDisabled(profile.disable_rounded_total)) return total;
	// A shift cached before the fraction was sent: unknown, so no rounding (0 would round
	// a USD 80.49 to 80). The payment-open check still collects the server's rounded total.
	const fraction = profile.smallest_currency_fraction_value;
	if (fraction === undefined || fraction === null || fraction === "") return total;
	// ERPNext collects `rounded_total or grand_total`: a 0.40 that rounds to 0 is paid at 0.40.
	return roundBasedOnSmallestCurrencyFraction(total, fraction) || total;
}

function isRoundingDisabled(value) {
	return value === undefined || value === null || value === "" || Boolean(Number(value));
}

/**
 * The tax ERPNext saves after a header discount on the Grand Total (D-R2-07). It
 * spreads the discount over the total it was taken from, tax included, so the tax
 * falls by the same share: tax × (1 − discount / total). `total` is the grand total
 * before the discount (net + tax, or the gross when prices include tax). A "Net Total"
 * discount is not handled here: the cart keeps its tax.
 */
export function taxAfterHeaderDiscount({ tax, total, discount, applyDiscountOn = "Grand Total" } = {}) {
	const lineTax = Number(tax) || 0;
	const header = Number(discount) || 0;
	const base = Number(total) || 0;
	if (lineTax <= 0 || header <= 0 || base <= 0 || applyDiscountOn === "Net Total") return lineTax;
	return roundCurrency(Math.max(0, lineTax * (1 - Math.min(header, base) / base)));
}
