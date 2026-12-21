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
 */
export function tipOfTheChange({ change, available, autoDetect, statedTip = null }) {
	if (!available || !(change > 0)) return 0;
	if (statedTip !== null) return Math.min(Math.max(0, statedTip), change);
	return autoDetect ? change : 0;
}
