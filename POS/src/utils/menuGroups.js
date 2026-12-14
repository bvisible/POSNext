//// Neoffice — added file (no upstream equivalent). The lines of one guest's menu show as one line on the customer's note (gastro menus,
//// layer 1, 13.12.2026): the menu's name, its price, and the dishes beneath without a price. The lines stay what they are
//// everywhere else (the kitchen, the stock, the VAT, the cart, which keeps one line per dish because the dishes leave at different courses): only the note changes. A line with no `menu_group`
//// (every line of before, a menu of the day) is untouched.

import { modifiersPriceAdjustment } from "@/utils/modifiersPrice";

/** A line of a composed menu: it carries the group of its guest's menu. Its quantity is one: one more dish is taken from the card. */
export function isMenuLine(line) {
	return Boolean(line?.menu_group);
}

/**
 * What a line carries of the price of its menu: its unit price less what is its own (the supplement of its dish, its options),
 * to the cent. One line of a guest's menu carries the price, the others carry nothing.
 */
export function menuPriceOn(line) {
	const rate = Number(line?.price_list_rate || line?.rate || 0);
	const own =
		rate -
		Math.max(0, Number(line?.menu_supplement) || 0) -
		modifiersPriceAdjustment(line?.posa_item_modifiers);
	return Math.max(0, Math.round(own * 100) / 100);
}

/** The name of the menu a line belongs to: from the instruction « [Menu] Course » it carries, else its menu name. */
export function menuTitleOf(line) {
	const fromInstruction = /^\[(.+?)\]/.exec(line?.posa_special_instructions || "");
	return fromInstruction?.[1] || line?.menu_name || "Menu";
}

const amountOf = (line) =>
	Number(line.quantity ?? line.qty ?? 0) * Number(line.price_list_rate || line.rate || 0);

/** The groups of a list of lines, in the order of their first line: Map(group → [lines]). */
function groupsOf(lines) {
	const groups = new Map();
	for (const line of lines || []) {
		if (!line?.menu_group) continue;
		if (!groups.has(line.menu_group)) groups.set(line.menu_group, []);
		groups.get(line.menu_group).push(line);
	}
	return groups;
}

/**
 * The lines of a note: each group of a menu becomes one line (the menu's name, one unit, the sum of the group as its price and its
 * discounts added up) with `dishes` holding the names of the dishes to print beneath. Every other line is returned as it is, in place.
 */
export function foldMenuLines(lines) {
	if (!Array.isArray(lines)) return [];
	const groups = groupsOf(lines);
	if (!groups.size) return lines;
	const done = new Set();
	const shown = [];
	for (const line of lines) {
		const group = line?.menu_group;
		if (!group) {
			shown.push(line);
			continue;
		}
		if (done.has(group)) continue;
		done.add(group);
		const members = groups.get(group);
		const total =
			Math.round(members.reduce((sum, member) => sum + amountOf(member), 0) * 100) / 100;
		const discount =
			Math.round(
				members.reduce((sum, member) => sum + Number(member.discount_amount || 0), 0) * 100
			) / 100;
		shown.push({
			...members[0],
			item_name: menuTitleOf(members[0]),
			quantity: 1,
			qty: 1,
			rate: total,
			price_list_rate: total,
			discount_amount: discount,
			discount_percentage: 0,
			dishes: members.map((member) => member.item_name || member.item_code),
			//// Neoffice — what each dish costs more than the menu (a supplement, layer 3, 13.12.2026): zero for a dish that costs none, same order as `dishes`
			dish_supplements: members.map((member) =>
				Math.max(0, Number(member.menu_supplement) || 0)
			),
		});
	}
	return shown;
}
