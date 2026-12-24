//// Neoffice — added file (no upstream equivalent). The line a package of the customer pays when the cashier presses « Use » on its banner (NeoSalon, lots G11, voie 1; the board
//// « Use a package at the till »): the line the cashier chose in the cart when that package can pay it, else the first service line it covers that nothing pays yet. The site decides
//// what it accepts; this only picks the line to ask about, and says no line when none can be asked about (the button is then greyed).
import { covers } from "@/stores/customerPackages";

const sessionsOf = (row) => Math.max(1, Math.trunc(Number(row?.quantity ?? row?.qty) || 1));

/** The sessions of a package that the lines of the cart already take, the line `except` apart. */
export function takenByOtherLines(pack, rows, except = null) {
	return (rows || [])
		.filter((row) => row !== except && row?.customer_package === pack.package)
		.reduce((sum, row) => sum + (Number(row.quantity ?? row.qty) || 0), 0);
}

/** A package whose last day has passed: the till's own day decides, the last day itself still counts. The site is asked all the same, and its word is the one that stands. */
export function expired(pack, today = new Date()) {
	const end = String(pack?.valid_till || "").slice(0, 10);
	if (!end) return false;
	const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
	return end < day;
}

/** Whether the package could pay the line: it covers it, nothing pays it yet, it is not offered, it has not expired, and the package has the sessions left. */
export function canPay(pack, row, rows, isOffered = () => false) {
	if (!pack || !row || !(pack.remaining > 0) || expired(pack)) return false;
	if (row.customer_package || isOffered(row) || !covers(pack, row)) return false;
	return sessionsOf(row) <= pack.remaining - takenByOtherLines(pack, rows, row);
}

/** The line of the cart to pay with the package, or null. @param chosen the line the cashier last chose in the cart (a row of `rows`, or null) */
export function targetLine(pack, rows, chosen = null, isOffered = () => false) {
	const list = rows || [];
	if (chosen && list.includes(chosen) && canPay(pack, chosen, list, isOffered)) return chosen;
	return list.find((row) => canPay(pack, row, list, isOffered)) || null;
}

/**
 * The line to put on what the loyalty programme gives, and how many of its units when it holds more than what is given: two cuts on one line are one free and one paid (24.12.2026).
 * @returns {{row: object, units: number|null}|null} `units` is null for the whole line
 */
export function freePlace(pack, rows, chosen = null, isOffered = () => false) {
	const whole = targetLine(pack, rows, chosen, isOffered);
	if (whole) return { row: whole, units: null };
	const units = Math.trunc((pack?.remaining || 0) - takenByOtherLines(pack, rows));
	if (units < 1) return null;
	const row = (rows || []).find((line) => {
		const quantity = Number(line?.quantity ?? line?.qty);
		return (
			Number.isInteger(quantity) &&
			quantity > units &&
			!line.serial_no &&
			canPay(pack, { ...line, quantity: units, qty: units }, rows, () => isOffered(line))
		);
	});
	return row ? { row, units } : null;
}

/**
 * What the loyalty programme gives on this cart and that nobody gave yet (« the 10th cut is free », 23.12.2026): the first free package that can pay a line, with that line and the units of it
 * that are given (freePlace); null when there is none.
 * @param leftFor the packages the cashier keeps for another day, or that the site refused on this cart
 */
export function freeToGive(packages, rows, leftFor = () => false, isOffered = () => false) {
	for (const pack of packages || []) {
		if (!pack.free || leftFor(pack.package)) continue;
		const place = freePlace(pack, rows, null, isOffered);
		if (place) return { pack, ...place };
	}
	return null;
}

/** « until DD-MM-YYYY » reads as the board writes it: the end of validity of a package, day first. Nothing when it has no end. */
export function dateOf(value) {
	if (!value) return "";
	const [year, month, day] = String(value).slice(0, 10).split("-");
	return year && month && day ? `${day}-${month}-${year}` : "";
}
