//// Neoffice — added file (no upstream equivalent). A refund shared out over the ways a sale was paid (utils/returnRefund.js, splitRefund) comes to the
//// centime, and the drawer has no coin under 5: half cash, half card, 54.05 was proposed as 27.02 in cash and 27.03 by card (seen on 27.12.2026).
import { getPrecision, roundCurrency, roundToFraction } from "./currency";

/**
 * The shares of a refund with what leaves the drawer in coins that exist, the centimes left over being given back by another mode.
 *
 * Only while something stays on the sale: the last return gives back exactly what is left of each mode, which is what the customer paid.
 * A mode never gives back more than its weight, what the sale left on it; where no such share exists the shares stay as they are.
 * @param {number[]} shares what splitRefund answers
 * @param {number[]} weights what each mode still has to refund, in the same order
 * @param {boolean[]} inCash which modes are the drawer's
 */
export function refundInCoins(
	shares,
	weights,
	inCash,
	step = getPrecision().smallest_currency_fraction
) {
	const sum = (values) => values.reduce((total, value) => total + (Number(value) || 0), 0);
	const cash = inCash.findIndex((drawer, index) => drawer && shares[index] > 0);
	if (!(step > 0) || cash < 0 || roundCurrency(sum(weights) - sum(shares)) <= 0) return shares;

	const room = (index) => roundCurrency((Number(weights[index]) || 0) - shares[index]);
	const others = shares
		.map((_, index) => index)
		.filter((index) => !inCash[index] && weights[index] > 0);
	const other = others.reduce(
		(best, index) => (best < 0 || room(index) > room(best) ? index : best),
		-1
	);
	if (other < 0) return shares;

	const nearest = roundToFraction(shares[cash], step);
	for (const coins of [nearest, nearest - step, nearest + step].map((value) =>
		roundCurrency(value)
	)) {
		const moved = roundCurrency(shares[cash] - coins);
		const fits =
			coins >= 0 &&
			coins <= weights[cash] &&
			moved <= room(other) &&
			shares[other] + moved >= 0;
		if (fits) {
			return shares.map((share, index) => {
				if (index === cash) return coins;
				return index === other ? roundCurrency(share + moved) : share;
			});
		}
	}
	return shares;
}
