//// Neoffice — added file (no upstream equivalent). Which tip settings a payment dialog follows (tips at a shop till, NeoCoiffeur
//// study, product owner, 09.11.2026: « les pourboires, comme dans le restaurant »). A restaurant till follows its restaurant's tip
//// settings, as it always did; a shop till follows its own (POS Settings). The server picks the same way for the same till
//// (`pos_next.api.invoices._tip_settings_of`), so the dialog never offers a tip the server would drop. The dialog is too large
//// to mount in a test, so the rule lives here.

/** @returns {{available: boolean, autoDetect: boolean}} whether the change can become a tip, and whether it does by itself. */
export function tipRules({
	restaurantMode,
	restaurantTips,
	restaurantAutoDetect,
	tillTips,
	tillAutoDetect,
}) {
	if (restaurantMode) {
		return { available: Boolean(restaurantTips), autoDetect: Boolean(restaurantAutoDetect) };
	}
	return { available: Boolean(tillTips), autoDetect: Boolean(tillTips && tillAutoDetect) };
}

/**
 * The tip a payment window takes from an overpayment, in currency units (asked on 2026-12-21).
 * - `statedTip` is what the cash block said: the cashier read the change to give back and kept some of it as a tip, or none. The change
 *   the block says to give back is change, never a tip taken by itself, whatever the till's detection says.
 * - without it (an overpayment typed on the numpad) the till's own rule stays: the whole surplus is the tip when the till detects tips.
 * - `paidAhead` is the part of it that the guests of a table had paid from a phone, before a dish was taken off (25.12.2026): the tip they left there is
 *   counted apart, so this is theirs to have back, and a tip only when the cashier says so.
 */
export function tipOfTheChange({ change, available, autoDetect, statedTip = null, paidAhead = 0 }) {
	if (!available || !(change > 0)) return 0;
	if (statedTip !== null) return Math.min(Math.max(0, statedTip), change);
	return autoDetect ? Math.max(0, Math.round((change - paidAhead) * 100) / 100) : 0;
}

/**
 * What the paper of a sale the site does not know yet says of its tip: a line of its own, counted in the total, as the invoice booked
 * later holds it (`pos_next.api.invoices._add_tip_to_invoice`). The paper of a sale with no tip is the one given (neoffice-maintenance#4252).
 */
export function paperWithTheTip(paper, tip, label) {
	const amount = Number.parseFloat(tip) || 0;
	if (!(amount > 0)) return paper;
	return {
		...paper,
		items: [...(paper.items || []), { item_name: label, qty: 1, quantity: 1, rate: amount, price_list_rate: amount, amount }],
		grand_total: Math.round(((paper.grand_total || 0) + amount) * 100) / 100,
	};
}
