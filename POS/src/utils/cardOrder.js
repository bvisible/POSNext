//// Neoffice — added file (no upstream equivalent). The rules of ordering from the card, as the till shows them (22.12.2026): which articles of the
//// card are on the screen, what is sent, and how the lines the list would get are read. The server works everything out (pos_next/restaurant/card_order.py).

import { lookingFor } from "@/utils/spellings";

/** The three ways an article of a card is ordered, as the filter of the window names them. */
export const WAYS = ["supply", "recipe", "none"];

export function wayLabel(way) {
	return (
		{
			supply: __("Bought as it is sold"),
			recipe: __("Made from its ingredients"),
			none: __("Not said where it is bought"),
		}[way] || way
	);
}

/** The sections of the card with the articles that fit: every word typed is in the name, the heading or the supplier; one heading; one way. */
export function sectionsShown(sections, { text = "", heading = "", way = "" } = {}) {
	//// Neoffice — a word in every way it is written (« roe » finds « Rœsti », utils/spellings.js), asked on 25.12.2026
	const { finds } = lookingFor(text);
	return (sections || [])
		.map((section, index) => ({ ...section, key: String(index) }))
		.filter((section) => heading === "" || section.key === String(heading))
		.map((section) => ({
			...section,
			items: section.items.filter((item) => {
				if (way && item.how !== way) return false;
				return finds(item.item_name, section.label, item.pack?.supplier);
			}),
		}))
		.filter((section) => section.items.length);
}

/** A quantity typed, as a number; 0 for what is not one. */
export function quantityOf(value) {
	const qty = Number(String(value ?? "").replace(",", "."));
	return Number.isFinite(qty) && qty > 0 ? qty : 0;
}

/** A price typed: null when nothing is, NaN for what is not a number of zero or more (« abc » became a price of nothing). */
export function priceOf(value) {
	const typed = String(value ?? "").trim();
	if (!typed) return null;
	const price = Number(typed.replace(",", "."));
	return Number.isFinite(price) && price >= 0 ? price : NaN;
}

/** What is sent to the server: the articles given a quantity, by their code. */
export function rowsAsked(quantities) {
	return Object.entries(quantities || {})
		.map(([item, value]) => ({ item, qty: quantityOf(value) }))
		.filter((row) => row.qty > 0);
}

/** The lines the list would get, under the supplier each one is bought from (the server's order of the suppliers). */
export function linesBySupplier(plan) {
	return (plan?.groups || []).map((group) => ({
		...group,
		rows: plan.lines.filter((line) => (line.pack?.supplier || "") === group.supplier),
	}));
}

/** Why an ingredient could not be worked out, in words. */
export function reasonOf(left) {
	if (left.why === "to_convert") return __("its quantity is to convert");
	if (left.why === "unit") return __("{0} cannot be counted in {1}", [left.unit || "—", left.article_unit || "—"]);
	return __("no quantity");
}

/** How a supplier is ordered from, in words. */
export function modeLabel(mode) {
	return { Email: __("By e-mail"), Phone: __("By phone"), "On site": __("On site") }[mode] || "";
}
