// //// Neoffice — added file (no upstream equivalent). The average ticket and the tips of a shift, as the closing dialog says them
// //// (closing data: average_ticket, tickets, tips_total, from pos_next.closing_figures; asked on 13.12.2026).

/**
 * The lines the closing dialog shows under its cards: the average ticket (the takings without the tips, over the sales of the
 * shift) and the tips the shift holds in its total. A line is left out when it has nothing to say.
 */
export function closingFiguresLines(closing, formatAmount) {
	const lines = [];
	const tickets = Number.parseInt(closing?.tickets, 10) || 0;
	if (tickets > 0) {
		lines.push(
			__("Average ticket (without tips): {0}", [
				formatAmount(Number.parseFloat(closing?.average_ticket) || 0),
			])
		);
	}
	const tips = Number.parseFloat(closing?.tips_total) || 0;
	if (tips > 0) {
		lines.push(__("Tips in the total, to hand out: {0}", [formatAmount(tips)]));
	}
	return lines;
}
