//// Neoffice — added file (no upstream equivalent). What a ticket of the history says on its row and in the card beside the list (28.12.2026).
import { useFormatters } from "@/composables/useFormatters";
import { roundCurrency } from "@/utils/currency";
import { sayPayment } from "@/utils/currencyTender";
import { invoicePreview } from "@/utils/invoicePreview";
import { lookingFor, patternOf } from "@/utils/spellings";

const { formatQuantity } = useFormatters();

/** What a ticket comes to as it was paid: rounded to the coin where the sale was. */
export function ticketTotal(ticket) {
	return Number(ticket?.rounded_total) || Number(ticket?.grand_total) || 0;
}

const wordsOf = (search) => String(search || "").split(/\s+/).filter(Boolean);

/** A text cut where the words of a search are in it: `[{ text, hit }]`. */
export function partsOf(text, search) {
	const said = String(text ?? "");
	const words = wordsOf(search);
	if (!words.length || !said) return [{ text: said, hit: false }];
	// split() with a group puts what matched at the odd places
	return said
		.split(new RegExp(`(${words.map(patternOf).join("|")})`, "iu"))
		.map((part, index) => ({ text: part, hit: index % 2 === 1 }))
		.filter((part) => part.text);
}

/**
 * The dishes a row names, those that were searched for first: « 2× Carpaccio de bœuf » is why the ticket is in the list, wherever it stands on it.
 * @returns {{ lines: { parts: { text: string, hit: boolean }[], title: string }[], hidden: number }}
 */
export function dishesOf(ticket, search) {
	const words = wordsOf(search).map((word) => lookingFor(word));
	const sought = words.length
		? (ticket.items || []).filter((line) => words.some((word) => word.finds(line.item_name, line.item_code)))
		: [];
	const first = ticket.items_preview || [];
	const others = first.filter((line) => !sought.some((one) => one.item_name === line.item_name));
	const count = Number(ticket.items_count) || first.length;
	const preview = invoicePreview(
		sought.length ? { items_preview: [...sought, ...others], items_count: Math.max(count, sought.length) } : ticket
	);
	return {
		lines: preview.lines.map((line) => ({ parts: partsOf(line.text, search), title: line.title })),
		hidden: preview.hidden,
	};
}

/**
 * How a ticket was paid, a line for each way with its amount (asked on 28.12.2026). They add up to the ticket: the change of a note comes off the cash it was handed with, and a way used
 * twice is said once.
 * @returns {{ name: string, amount: number }[]}
 */
export function waysPaid(ticket) {
	const ways = [];
	for (const payment of ticket?.payments || []) {
		const amount = Number(payment.amount) || 0;
		if (!payment.mode_of_payment || !amount) continue;
		const name = sayPayment(payment);
		const known = ways.find((way) => way.name === name);
		if (known) known.amount = roundCurrency(known.amount + amount);
		else ways.push({ name, amount, inHand: payment.type === "Cash" && !payment.drawer_currency });
	}
	const change = Number(ticket?.change_amount) || 0;
	const drawer = change > 0 && ways.find((way) => way.inHand && way.amount > change);
	if (drawer) drawer.amount = roundCurrency(drawer.amount - change);
	return ways.map(({ name, amount }) => ({ name, amount }));
}

/** « Refunded », « Refunded in part », or nothing. */
export function refundedState(ticket) {
	if (!ticket || ticket.is_return || !(Number(ticket.returned) > 0)) return "";
	return ticket.can_return ? "part" : "whole";
}

/**
 * The lines of a ticket and what turns their sum into its total: the discount of the sale, and the tax a till adds to its prices.
 * @returns {{ lines: { name: string, quantity: string, amount: number }[], discount: number, added: number }}
 */
export function sumOf(ticket) {
	const lines = (ticket?.items || []).map((line) => ({
		name: line.item_name || line.item_code,
		quantity: formatQuantity(line.qty),
		amount: Number(line.amount) || 0,
	}));
	const discount = Number(ticket?.discount_amount) || 0;
	const goods = lines.reduce((sum, line) => sum + line.amount, 0);
	const added = roundCurrency((Number(ticket?.grand_total) || 0) - (goods - discount));
	return { lines, discount, added: lines.length && Math.abs(added) >= 0.01 ? added : 0 };
}
