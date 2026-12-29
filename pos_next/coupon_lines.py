# //// Neoffice — added file (no upstream equivalent).
"""A coupon made for some articles, priced on the lines of a till's cart (neoffice-maintenance#4038, 29.12.2026).

The rule behind a coupon says what it is for: an article, a group, a brand, or the whole sale. The till was told neither, and took « 10 % on
the haircut » off the haircut and off everything beside it; the desk and the booking page, which ask ERPNext, took it off the haircut. The till
now sends the lines of its cart with the code, and ERPNext's own engine, asked about this one rule, says which of them it covers and what each
costs with it.

A covered line has the stronger of the coupon and of what it had without it (an offer of the house, the discount of the customer, the price she
was told when she booked, a discount the cashier typed), never both. A line that earns an article, or that the shop takes its own share off,
keeps that: nothing is added to it.

The till works the same out by itself without the network (POS/src/utils/couponOnSomeArticles.js).
"""

import frappe
from frappe import _
from frappe.utils import cint, flt, fmt_money, nowdate

OF_SOME_ARTICLES = ("Item Code", "Item Group", "Brand")
BETTER_ALREADY = "better_discount_exists"  # what the till reads (utils/friendsAndFamily.js)
# What keeps a line for itself: the coupon neither replaces it nor comes on top of it
KEPT_FOR = ("earns_a_gift", "shop_discount")


def rule_of_some_articles(coupon: dict):
	"""The rule of a coupon that lowers the price of some articles only; None for one on the whole sale, or that gives an article."""
	name = coupon.get("pricing_rule")
	if not name or coupon.get("is_gift_card"):
		return None
	rule = frappe.get_doc("Pricing Rule", name)
	return rule if rule.apply_on in OF_SOME_ARTICLES and rule.price_or_product_discount == "Price" else None


def price_the_lines(answer: dict, rule, lines, customer=None, company=None, pos_profile=None) -> dict:
	"""The answer to a code, with the lines its coupon takes and what each costs with it; or why it takes none.

	`answer`: what `validate_coupon` says of the code. `lines`: those of the cart, as the till says them (posCart.js, `buildCouponItemsPayload`).
	"""
	if lines is None:
		# A page opened before the update asks without its lines, and would take the discount off the whole cart
		return _refused(
			_("This coupon is for some articles only. Reload the till, then enter the code again.")
		)

	rows = [_as_the_engine_reads(line, place) for place, line in enumerate(frappe.parse_json(lines) or [])]
	rows = [row for row in rows if row]
	sale = _the_sale(answer["coupon"], rows, customer, company, pos_profile)
	named = [row for row in rows if _is_named(rule, row)]
	if not named:
		return _refused(
			_("This coupon is for {0}: nothing in this sale takes it.").format(_what_it_is_for(rule))
		)

	covered = [row for row in rows if _earns(rule, row, sale)]
	if not covered:
		return _refused(_what_is_missing(rule, sale))

	taken, kept = [], []
	for row in covered:
		unit = _unit_with(rule, row, sale)
		cheaper = unit is not None and flt(unit, 2) < flt(row.sold_at, 2)
		if any(flt(row.get(reason)) for reason in KEPT_FOR) or not cheaper:
			kept.append(row.item_code)
			continue
		taken.append(
			{
				"line_key": row.place,
				"item_code": row.item_code,
				"rate": flt(unit, 2),
				# As it is, not at two decimals: the till makes the price again from it, whatever the quantity
				"discount_percentage": flt((1 - unit / row.price_list_rate) * 100, 9),
				"discount_amount": 0,
				"coupon_only_discount": flt((flt(row.price_list_rate, 2) - flt(unit, 2)) * row.qty, 2),
			}
		)
	if not taken:
		return {
			**_refused(_("A better discount already applies — the coupon was not applied.")),
			"reason": BETTER_ALREADY,
		}
	return {
		**answer,
		"line_updates": taken,
		"total_discount": flt(sum(line["coupon_only_discount"] for line in taken), 2),
		"kept_promotion_items": kept,
	}


def _refused(message: str) -> dict:
	return {"valid": False, "message": message}


def _as_the_engine_reads(line: dict, place: int):
	"""A line somebody pays; None for one that is free, offered, or settled by a package. The group and the brand are the article's, whatever the
	browser says of it."""
	line = frappe._dict(line)
	if cint(line.is_free_item) or cint(line.is_fixed) or flt(line.qty) <= 0 or not line.item_code:
		return None
	item = frappe.get_cached_value(
		"Item", line.item_code, ["item_group", "brand", "stock_uom", "variant_of"], as_dict=True
	)
	if not item:
		return None
	# A price typed by the cashier is the price of the line
	price = (
		flt(line.rate) if cint(line.is_rate_manually_edited) else flt(line.price_list_rate) or flt(line.rate)
	)
	if price <= 0:
		return None
	factor = flt(line.conversion_factor) or 1
	return frappe._dict(
		item,
		place=place,
		idx=place + 1,
		doctype="Sales Invoice Item",
		item_code=line.item_code,
		uom=line.uom or item.stock_uom,
		conversion_factor=factor,
		qty=flt(line.qty),
		stock_qty=flt(line.qty) * factor,
		price_list_rate=price,
		rate=price,
		amount=price * flt(line.qty),
		warehouse=line.warehouse,
		sold_at=price if line.sold_at is None else flt(line.sold_at),
		**{reason: line.get(reason) for reason in KEPT_FOR},
	)


def _the_sale(coupon, rows, customer, company, pos_profile):
	"""The cart as a document that nobody saves: the conditions of a rule are read on it."""
	till = frappe.get_cached_doc("POS Profile", pos_profile) if pos_profile else frappe._dict()
	company = company or till.company or frappe.defaults.get_user_default("Company")
	group, territory = (
		frappe.get_cached_value("Customer", customer, ["customer_group", "territory"])
		if customer
		else (None, None)
	)
	return frappe.get_doc(
		{
			"doctype": "Sales Invoice",
			"company": company,
			"customer": customer,
			"customer_group": group,
			"territory": territory,
			"pos_profile": pos_profile,
			"is_pos": 1,
			"posting_date": nowdate(),
			"currency": till.currency or frappe.get_cached_value("Company", company, "default_currency"),
			"conversion_rate": 1,
			"selling_price_list": till.selling_price_list,
			"coupon_code": coupon["name"],
			"total_qty": sum(row.qty for row in rows),
			"total": sum(row.amount for row in rows),
			"net_total": sum(row.amount for row in rows),
			"grand_total": sum(row.amount for row in rows),
			"items": [
				{field: value for field, value in row.items() if field not in ("place", "sold_at", *KEPT_FOR)}
				for row in rows
			],
		}
	)


def _question(row, sale):
	return frappe._dict(
		row,
		doctype=sale.doctype,
		transaction_type="selling",
		company=sale.company,
		customer=sale.customer,
		customer_group=sale.customer_group,
		territory=sale.territory,
		currency=sale.currency,
		conversion_rate=1,
		plc_conversion_rate=1,
		price_list=sale.selling_price_list,
		transaction_date=sale.posting_date,
		coupon_code=sale.coupon_code,
	)


def _earns(rule, row, sale) -> bool:
	"""Whether ERPNext gives this rule to this line: its article, its quantity, its amount, its customer, its dates."""
	from erpnext.accounts.doctype.pricing_rule.pricing_rule import gives_to_another_row
	from erpnext.accounts.doctype.pricing_rule.utils import get_pricing_rules

	seen = []

	def only_this_one(found):
		# An article named twice by its rule (two units, a model and its variant) is one rule, not two that conflict
		if found.name != rule.name or seen:
			return False
		return seen.append(found) is None

	question = _question(row, sale)
	said = list(frappe.local.message_log)
	found = get_pricing_rules(question, sale, keep=only_this_one) or []
	frappe.local.message_log = said  # « Buy one more to have it » is no news to who is giving a code
	return any(not given.get("suggestion") and not gives_to_another_row(given, question) for given in found)


def _unit_with(rule, row, sale):
	from erpnext.accounts.doctype.pricing_rule.pricing_rule import get_rate_by_pricing_rule

	unit = get_rate_by_pricing_rule(rule, _question(row, sale))
	return None if unit is None else max(flt(unit), 0)


def _is_named(rule, row) -> bool:
	"""Whether the article of a line is one the coupon is for, whatever else its rule asks for."""
	from erpnext.accounts.doctype.pricing_rule.utils import get_pricing_rule_items

	for field, names in (
		(rule.apply_on, get_pricing_rule_items(rule)),
		(
			rule.apply_rule_on_other,
			get_pricing_rule_items(rule, other_items=True) if rule.apply_rule_on_other else [],
		),
	):
		if not field:
			continue
		field = frappe.scrub(field)
		if row.get(field) in names or (field == "item_code" and row.variant_of and row.variant_of in names):
			return True
	return False


def _what_it_is_for(rule) -> str:
	field = frappe.scrub(rule.apply_on)
	names = list(
		dict.fromkeys(
			row.get(field)
			for row in rule.get({"item_code": "items", "item_group": "item_groups", "brand": "brands"}[field])
		)
	)
	if field == "item_code":
		names = [frappe.get_cached_value("Item", name, "item_name") or name for name in names]
	return ", ".join(names[:3]) + ("…" if len(names) > 3 else "")


def _what_is_missing(rule, sale) -> str:
	if flt(rule.min_qty) > 1:
		return _("This coupon starts at {0} of the articles it is for.").format(f"{flt(rule.min_qty):g}")
	if flt(rule.min_amt):
		return _("This coupon requires a minimum purchase of {0}").format(
			fmt_money(rule.min_amt, currency=sale.currency)
		)
	return _("This sale does not have what this coupon asks for.")
