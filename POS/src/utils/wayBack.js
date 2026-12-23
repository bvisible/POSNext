//// Neoffice — added file (no upstream equivalent). Where a till is left for (23.12.2026): the desk's agenda for a till that takes appointments, the shop's page for any other.
//// The address of the agenda is the site's (`agenda_url` of the bootstrap, hook `pos_next_agenda_url`): the till names neither the app that keeps it nor its page.

/** The shop's page of the desk: where the till has always been left for. */
export const SHOP_PAGE = "/app/retail"

// A page of this site's desk, and nothing else: an address the site sends is followed, never one that leaves it
const DESK_PAGE = /^\/(app|desk)(\/[A-Za-z0-9%._~-]+)+$/
const DAY = /^\d{4}-\d{2}-\d{2}$/

/** The address the site gave when it is a page of its desk, else "". */
export function deskPage(url) {
	return typeof url === "string" && DESK_PAGE.test(url) ? url : ""
}

/**
 * The agenda this till is left for, or "" (the shop's page).
 *
 * @param {object} options
 * @param {string|null} options.url - `agenda_url` of the bootstrap
 * @param {boolean} options.hasOpenShift - a till is open
 * @param {boolean} options.takesAppointments - the open till takes appointments; before one is open, the site's answer is enough
 */
export function agendaOfTheTill({ url, hasOpenShift, takesAppointments }) {
	return hasOpenShift && !takesAppointments ? "" : deskPage(url)
}

/** The agenda open on a day (« ?day= », read by its page); as it is without one. */
export function agendaOnTheDay(url, day) {
	return DAY.test(day || "") ? `${url}?day=${day}` : url
}
