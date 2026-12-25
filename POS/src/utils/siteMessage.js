//// Neoffice — added file (no upstream equivalent). What a message of the site says, as text (25.12.2026).

/**
 * A message of the site as it was written. Frappe 16 hands each one through an HTML cleaner (`frappe.utils.html_utils.clean_html`), which writes a no-break space « &nbsp; » and
 * « & » « &amp; »; Frappe 15 sends it as it is. The till shows it as text: « Le nom «&nbsp;Sirop&nbsp;» est déjà pris. »
 *
 * « &lt; » and « &gt; » stay: some readers give the text to the page as HTML to take its tags off, and a name that holds a tag would become one.
 * @param {*} message - What is no text is given back as it is
 */
export const asWritten = (message) =>
	typeof message === "string" ? message.replace(/&nbsp;/g, "\u00a0").replace(/&amp;/g, "&") : message;
