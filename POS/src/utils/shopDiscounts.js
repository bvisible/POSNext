//// Neoffice — added file (no upstream equivalent). The till shows the shop's discounts (Commera: Pricing Rules and Coupon Codes of the ERP, the
//// same ones the web cart and the desk give) and computes NONE of them: the server prices the cart (apply_offers, `shop` block) and again when it
//// saves the sale. What is here only puts the server's figures on the cart's lines and takes them off again, so that the payload to the server
//// always carries the lines WITHOUT the shop's share (the server prices that base) and the draft carries the lines WITH it.
import { isHeldAtTheAnnouncedPrice, keepUnderTheShopsShare, takeBackFromUnderTheShopsShare } from "@/utils/announcedPrice";
import { roundCurrency } from "@/utils/currency";

const SHOP_CODES_MAX = 5;

/** The shop's share of a line, per unit, as the server priced it last. */
export function shopUnitOf(item) {
	return Number(item?.shop_discount) || 0;
}

/** The shop's share of a line, for all its units. */
export function shopLineOf(item) {
	return roundCurrency(shopUnitOf(item) * (Number(item?.quantity) || 0));
}

/**
 * The line as it was before the shop's share: the line discount less what the shop took (an amount: a percentage the cashier or an offer
 * gave is read again by the server, and by the offers, on the next pass). One held at the price announced at booking is as the offers left it.
 */
export function stripShopDiscount(item) {
	const part = shopLineOf(item);
	if (part > 0 && !takeBackFromUnderTheShopsShare(item)) {
		const left = Math.max(roundCurrency((Number(item.discount_amount) || 0) - part), 0);
		item.discount_amount = left;
		item.discount_percentage = 0;
		item.discount_mode = left > 0 ? "amount" : null;
	}
	item.shop_discount = 0;
	item.shop_discount_rule = "";
	return item;
}

/**
 * The shop's share put on a line: an amount more off the line, never more than what is left of it. `item.discount_amount` is the line's
 * discount as the invoice holds it (recalculateItem has run), and the line is calculated again after this.
 */
export function addShopDiscount(item, unit, rule) {
	const qty = Number(item.quantity) || 0;
	const wanted = Number(unit) || 0;
	if (!(wanted > 0) || !(qty > 0)) {
		item.shop_discount = 0;
		item.shop_discount_rule = "";
		return false;
	}
	const base = roundCurrency((Number(item.price_list_rate || item.rate) || 0) * qty);
	const current = Number(item.discount_amount) || 0;
	const room = Math.max(roundCurrency(base - current), 0);
	const part = Math.min(roundCurrency(wanted * qty), room);
	if (!(part > 0)) {
		item.shop_discount = 0;
		item.shop_discount_rule = "";
		return false;
	}
	if (isHeldAtTheAnnouncedPrice(item)) keepUnderTheShopsShare(item);
	item.discount_percentage = 0;
	item.discount_amount = roundCurrency(current + part);
	item.discount_mode = "amount";
	item.shop_discount = part / qty;
	item.shop_discount_rule = rule || "";
	return true;
}

/** What the shop took off in all: its shares of the lines and of the order. */
export function shopTotal(items, orderDiscount = 0) {
	const lines = (items || []).reduce((sum, item) => sum + shopLineOf(item), 0);
	return roundCurrency(lines + (Number(orderDiscount) || 0));
}

/** A line of the payload to apply_offers: the line without the shop's share, whatever mode it is in. */
export function withoutShopShare(line, item) {
	const part = shopLineOf(item);
	if (!(part > 0)) return line;
	const left = Math.max(roundCurrency((Number(line.discount_amount) || 0) - part), 0);
	return { ...line, discount_amount: left, discount_percentage: 0 };
}

/** The fields of a line that tell the server how much of its discount is the shop's (it prices the sale again and takes that share off first). */
export function shopLineFields(item) {
	const unit = shopUnitOf(item);
	return unit > 0
		? { custom_code_discount: unit, custom_discount: item.shop_discount_rule || "" }
		: {};
}

/** What the sale says of the shop when it is saved: nothing unless the server priced the cart with the shop. */
export function shopSaleFields({ active, codes, items, orderDiscount }) {
	if (!active) return {};
	return {
		shop_priced: 1,
		shop_codes: [...(codes || [])],
		shop_expected_total: shopTotal(items, orderDiscount),
		custom_code_order_discount: Number(orderDiscount) || 0,
	};
}

/** A code typed at the till, as the server knows it: upper case, once, and no more than the shop allows. */
export function addCodeTo(codes, code) {
	const clean = String(code || "").trim().toUpperCase();
	if (!clean || codes.includes(clean) || codes.length >= SHOP_CODES_MAX) return codes;
	return [...codes, clean];
}

export function removeCodeFrom(codes, code) {
	const clean = String(code || "").trim().toUpperCase();
	return codes.filter((entry) => entry !== clean);
}
