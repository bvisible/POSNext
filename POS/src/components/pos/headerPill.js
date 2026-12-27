//// Neoffice — added file (no upstream equivalent). The look of the signs of the header that say in a word what waits for the waiter: OfflinePill.vue, MoneyToGiveBack.vue (25.12.2026), PrinterPill.vue (27.12.2026).
/** As wide as its words, or as the room there is: then a word is cut, and the menu of the person stays on the screen (27.12.2026). */
const SHAPE = "flex min-h-target max-w-full items-center gap-1 rounded-full px-2.5 sm:gap-1.5 sm:px-3 ring-1 ring-inset transition-colors touch-manipulation"
export const PILL = `${SHAPE} bg-amber-100 text-amber-900 ring-amber-300 hover:bg-amber-200`
/** Something stands still until somebody goes and puts it right: the printer without paper (27.12.2026). */
export const PILL_STOPPED = `${SHAPE} bg-red-100 text-red-900 ring-red-300 hover:bg-red-200`
export const COUNT = "min-w-[20px] flex-shrink-0 whitespace-nowrap rounded-full bg-amber-900 px-1.5 text-center text-[12px] font-bold leading-5 tabular-nums text-white"
export const COUNT_STOPPED = "min-w-[20px] flex-shrink-0 whitespace-nowrap rounded-full bg-red-900 px-1.5 text-center text-[12px] font-bold leading-5 tabular-nums text-white"
export const WORD = "min-w-0 truncate text-[13px] font-semibold"
/** The word of each sign, when `signs` of them stand in the header: two have no room for it on a phone, three none on a tablet held upright either. The numbers stay, and a tap says it all. */
export const leftOut = (signs) => (signs > 2 ? "max-lg:sr-only" : signs > 1 ? "max-sm:sr-only" : "")
