//// Neoffice — added file (no upstream equivalent). The look of the list of tables (NeoResto lot 1, task 26), shared by
//// its card, its rows and its top: the colours are the waiter mockup's, which takes them from the design system (ink
//// #141414, paper #FAF3EA / #FFFDF8, clay #D68A59, the sand ramp). One place, so that a card and a row say a state in
//// the same colour. The status colours are the design system's tokens (tokens/colors.css, fix round 1): success
//// --green-50 #E9F7EE, --green-100 #CBEDD7, --green-700 #11663A; warning --amber-700 #92610C.

// The QR glyph of the till (the order view's own QR button draws the same)
export const ICON_QR =
	"M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z"

// The badge of a card, by its tone (tablesOfTheService says the tone): ready at the pass in clay, as the mockup; a QR
// order to accept as quiet text, as the mockup; the other states in a soft pill of the design system's tones
//// Neoffice — dark mode (NeoResto lot 1, smoke-test fix): the list was cream whatever the colour mode. Each colour below has its dark counterpart from the design system's dark scope
//// (tokens/colors.css, and the dark ramp of readme 9.1 for the status colours; the names are tailwind.config.js's `ds-*`): the text on paper, the secondary text, the success, warning
//// and danger of the dark ramp, and the soft wash of the paper colour (`--color-primary-soft`, `rgba(255, 251, 245, 0.10)`) where the light mode has a pale pill. The clay "ready"
//// pill is ink on clay in both modes (6.9:1), so it keeps its classes. Every pair reads at 4.5:1 or more on the dark card (this fix's spec computes them).
const PILL = "px-2.5 py-[3px] rounded-xl"
export const BADGE_CLASSES = {
	ready: `${PILL} bg-[#D68A59] text-[#141414] font-bold`,
	quiet: "text-[#6F665A] dark:text-ds-sand-300",
	neutral: `${PILL} bg-[#F6F3ED] text-[#524B41] font-semibold dark:bg-[rgba(255,251,245,0.10)] dark:text-ds-paper`,
	paid: `${PILL} bg-[#E9F7EE] text-[#11663A] font-semibold dark:bg-ds-success/20 dark:text-ds-success-soft`,
	//// Neoffice — « Cash in? »: a served, quiet table, an amber pill that asks without shouting (the product owner, 08.11.2026)
	tocash: `${PILL} bg-[#FDF1D6] text-[#7A4B00] font-bold dark:bg-ds-warning/20 dark:text-ds-warning`,
	free: "text-[#11663A] dark:text-ds-success",
	cleaning: "text-[#6F665A] dark:text-ds-sand-300",
	reserved: "text-[#92610C] dark:text-ds-warning",
	//// Neoffice — « Not received »: the order was sent and no kitchen screen has shown it, a red pill (the design system's danger ramp) that asks to be looked at (the kitchen's receipt, 15.12.2026)
	unseen: `${PILL} bg-[#FBEBE7] text-[#9C2920] font-bold dark:bg-ds-danger/20 dark:text-ds-danger-soft`,
}

// The state word of a row (a free, cleaning or reserved table): plain text in its tone
export const ROW_STATE_CLASSES = {
	free: "text-[#11663A] dark:text-ds-success",
	cleaning: "text-[#6F665A] dark:text-ds-sand-300",
	reserved: "text-[#92610C] dark:text-ds-warning",
}

//// Neoffice — the room's chip before the name of a table (kitchen test, 01.11): « S01 », as the kitchen's tickets draw it, so that a list of every room
//// says where a table is. The paper ramp of the list, with its dark counterpart.
export const ROOM_CHIP =
	"shrink-0 rounded-md bg-[#F6F3ED] px-1.5 text-[11px] font-semibold leading-[18px] tracking-wide text-[#6F665A] dark:bg-[rgba(255,251,245,0.10)] dark:text-ds-sand-300"

// A booking whose guests are late: the warning token's text (--amber-700)
export const LATE_CLASS = "text-[#92610C] font-semibold dark:text-ds-warning"

/** How long a table has been seated: « For 25 min », « For 1 h 15 » */
export function durationOf(minutes) {
	const total = Math.max(0, Math.floor(Number(minutes) || 0))
	if (total < 60) return __("For {0} min", [total])
	return __("For {0} h {1}", [
		Math.floor(total / 60),
		String(total % 60).padStart(2, "0"),
	])
}

// The font of the mockup's text, Karla, where the till loads it; then the till's own stack (index.css), so that the
// riyal sign and Arabic still find their fonts (fix round 1)
export const LIST_FONT = {
	fontFamily:
		'Karla, Inter, SaudiRiyalSymbol, "IBM Plex Sans Arabic", "IBM Plex Sans", sans-serif',
}
