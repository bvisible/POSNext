//// Neoffice — added file (no upstream equivalent). The lines of the ticket the till prints itself add up to its total, as those of the site's papers do (pos_next/ticket_sums.py, 31.12.2026,
//// neoffice-maintenance#4340). Upstream wrote « Subtotal » the total less its tax, then took off a discount that total had lost already.
import { roundCurrency } from "@/utils/currency";
import { paidByCard, takenByTheHouse } from "@/utils/paidByCard";
import { isOfferedRow } from "@/utils/offeredRows";

const number = (value) => Number.parseFloat(value) || 0;

/** What one line of the ticket says: its price, what the whole line lost, and what it comes to before that. */
export function sumsOfTheLine(item) {
	const qty = number(item.quantity || item.qty);
	const rate = number(item.rate);
	const price = number(item.price_list_rate) || rate;
	if (isOfferedRow(item)) return { price, before: 0, off: 0 };
	if (item.is_free_item) return { price, before: roundCurrency(qty * rate), off: 0 };
	// The rate of a line of the cart can still be its price: its discount is then said beside it, for the whole line
	const off = roundCurrency(rate < price ? qty * (price - rate) : number(item.discount_amount));
	return { price, before: roundCurrency(qty * price), off };
}

/** What is written between the lines and the total: `lines + onTop - byTheHouse - byCard = total`. `taxWithin`: the tax the prices hold, said under the total. */
export function upToTheTotal(invoice, items = invoice.items || []) {
	const lines = roundCurrency(
		items.map(sumsOfTheLine).reduce((sum, { before, off }) => sum + before - off, 0)
	);
	const [byTheHouse, byCard] = [takenByTheHouse(invoice), paidByCard(invoice)];
	const total = number(invoice.grand_total);
	// Less than a coin is the rounding of the sale, no tax; and a paper without lines has nothing to add up
	const over = roundCurrency(total - lines + byTheHouse + byCard);
	const onTop = items.length && over >= 0.05 ? over : 0;
	const tax = roundCurrency(number(invoice.total_taxes_and_charges));
	return { lines, onTop, byTheHouse, byCard, total, taxWithin: tax === onTop ? 0 : tax };
}
