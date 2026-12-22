// //// Neoffice — added file (no upstream equivalent). The average ticket and the tips of a shift, as the closing dialog says them
// //// (closing data: average_ticket, tickets, tips_total, from pos_next.closing_figures; asked on 13.12.2026).

/**
 * The lines the closing dialog shows under its cards: the average ticket (the takings without the tips, over the sales of the
 * shift) and the tips the shift holds in its total, with the part of each mode of payment (22.12.2026): in the drawer, or gone to
 * the bank. The ones the manager handed out during the session are not said « to hand out » again: somebody would pay them twice.
 * A line is left out when it has nothing to say.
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
		const parts = Object.entries(closing?.tips_by_mode || {})
			.filter(([mode, amount]) => mode && amount)
			.map(([mode, amount]) => `${mode} ${formatAmount(amount)}`);
		const handedOut = Number.parseFloat(closing?.tips_handed_out) || 0;
		const left = Math.round((tips - handedOut) * 100) / 100;
		let line = __("Tips in the total, to hand out: {0}", [formatAmount(tips)]);
		if (handedOut > 0) {
			line =
				left > 0
					? __("Tips in the total: {0}, still to hand out: {1}", [
							formatAmount(tips),
							formatAmount(left),
					  ])
					: __("Tips in the total, already handed out: {0}", [formatAmount(tips)]);
		}
		lines.push(parts.length ? `${line} (${parts.join(" · ")})` : line);
	}
	return lines;
}
