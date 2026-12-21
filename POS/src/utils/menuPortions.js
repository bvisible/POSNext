//// Neoffice — added file (no upstream equivalent). The menus the kitchen makes in a service, as the till reasons about them (asked on
//// 21.12.2026: « quand il ne reste plus beaucoup de menus, pouvoir en rajouter +1, +2, +3 depuis la fenêtre de choix »). The server counts
//// (pos_next.restaurant.menu_portions); the till subtracts its own cart and says what is left.

/** The quantities offered when a service has no number yet (« how many menus today »), and when the kitchen can make more. */
export const START_CHOICES = [5, 10, 20];
export const MORE_CHOICES = [1, 3, 5];
/** From this many menus left the window says so in amber: the kitchen may be asked. */
export const FEW_LEFT = 3;

/** The menu a guest's group belongs to: a group is `<menu>:<stamp>:<guest>`, the menu's name may hold a colon of its own. */
export function menuOfGroup(group) {
	if (!group) return "";
	const last = group.lastIndexOf(":");
	const before = last > 0 ? group.lastIndexOf(":", last - 1) : -1;
	return before > 0 ? group.slice(0, before) : "";
}

/** How many menus of a name the lines hold: one per distinct group (one guest's menu is several lines). */
export function menusInLines(lines, name) {
	const groups = new Set();
	for (const line of lines || []) {
		if (line?.menu_group && menuOfGroup(line.menu_group) === name) groups.add(line.menu_group);
	}
	return groups.size;
}

/** What may still be sold of a menu: what the server says is left, less what the cart holds; `null` when nothing limits it. */
export function menusLeft(entry, inCart = 0) {
	if (!entry || entry.left === null || entry.left === undefined) return null;
	return Number(entry.left) - (Number(inCart) || 0);
}

/** How the window says it: « free » (no number yet), « plenty », « few » (the kitchen may be asked), « last », « none ». */
export function kindOf(left) {
	if (left === null) return "free";
	if (left <= 0) return "none";
	if (left === 1) return "last";
	return left <= FEW_LEFT ? "few" : "plenty";
}
