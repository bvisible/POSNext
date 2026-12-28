# //// Neoffice — added file (no upstream equivalent). The till's door to the shop's discounts (Commera). Decision of the product owner, 16.12.2026: the
# //// discounts of the shop are Pricing Rules and Coupon Codes of the ERP; the till gives the same amount as the web cart and the desk. POS Next computes
# //// NOTHING of them: an app that runs the shop declares a provider in the hook `pos_next_shop_discounts`, and this file is the till's only door to it.
# //// With no provider (the shop is not switched on on this site) every function here does nothing and the till is what it was.
"""The till's door to the shop's discounts.

A provider is a function that returns a dict of functions:

- ``price_cart(cart) -> dict``: the discounts a cart earns (``cart``: company, currency, customer, walk_in, taxes_and_charges, codes, items). It gives
  ``lines`` (``index`` of the line in the cart, ``unit_discount``, ``discount``), ``order_discount``, ``apply_discount_on``, ``allocations`` and ``codes``
  (what each typed code did: ``applied``, ``message``);
- ``is_shop_code(code) -> bool`` and ``check_code(code, customer, walk_in) -> dict``: whether a typed code is the shop's, and whether it can join a sale;
- ``prepare_invoice(doc, codes, walk_in)``: marks a draft as one the shop prices, so that its own hooks recompute the discounts on every save;
- ``shop_total(doc) -> float``: what the shop took off a saved draft.

The till's browser shows what ``price_cart`` answers, and sends it back with the sale; the server prices the sale again when it saves it, and refuses
a sale whose discounts are no longer what the cashier and the customer saw.
"""

import frappe
from frappe import _
from frappe.utils import cint, flt

from pos_next.announced_price import at_most

HOOK = "pos_next_shop_discounts"
# What the browser may be away from the server's figure before the sale is refused (a cent of rounding on a few lines).
TOLERANCE = 0.05
# Keys of the payload that are no field of the invoice (read, and removed, before the document is built).
PAYLOAD_KEYS = ("shop_priced", "shop_codes", "shop_expected_total")


def provider() -> dict | None:
	"""The functions the shop gave, or None when no app did (or the shop is off)."""
	for path in frappe.get_hooks(HOOK) or []:
		functions = frappe.get_attr(path)()
		if functions:
			return functions
	return None


def take_the_payload_keys(data: dict) -> dict:
	"""What the till said of the shop in a sale it saves, taken out of the payload."""
	asked = {key: data.pop(key, None) for key in PAYLOAD_KEYS}
	asked["shop_priced"] = bool(cint(asked["shop_priced"]))
	return asked


def is_the_tills_customer_of_passage(customer: str | None, profile) -> bool:
	return not customer or customer == profile.get("customer")


def settle_line(item):
	"""A line the shop discounted is saved as an amount off the list price: the ERP's own recalculation then keeps it,
	and the shop's functions take their share off again before they price the line once more."""
	list_rate = flt(item.price_list_rate)
	item.discount_percentage = 0
	item.discount_amount = flt(max(list_rate - flt(item.rate), 0), item.precision("discount_amount"))
	item.pricing_rules = ""


def has_a_shop_share(item) -> bool:
	return flt(item.get("custom_code_discount")) > 0


def prepare_the_draft(doc, asked: dict, pos_profile_doc) -> float | None:
	"""Marks a draft as priced by the shop, when the till says it priced it so. Gives the total the till expects, None when it asks for nothing."""
	if not asked.get("shop_priced"):
		return None
	functions = provider()
	if not functions:
		frappe.throw(_("The shop's discounts are not available on this site."))
	walk_in = is_the_tills_customer_of_passage(doc.get("customer"), pos_profile_doc or frappe._dict())
	functions["prepare_invoice"](doc, asked.get("shop_codes") or [], walk_in)
	return flt(asked.get("shop_expected_total"))


class ShopDiscountsChanged(frappe.ValidationError):
	"""The sale as saved holds other discounts of the shop than the till showed (the till reads the class name)."""


def require_the_expected_total(doc, expected: float | None):
	"""The sale as saved holds the discounts the till showed: if the shop prices them differently now (a code used up, a budget reached, a rule
	ended), the sale is refused and the till prices it again."""
	if expected is None:
		return
	got = flt(provider()["shop_total"](doc), 2)
	if abs(got - flt(expected)) > TOLERANCE:
		frappe.throw(
			_(
				"The discounts of this sale have changed ({0} instead of {1}). The prices have been recalculated: check the sale and try again."
			).format(
				frappe.format_value(got, {"fieldtype": "Currency"}),
				frappe.format_value(flt(expected), {"fieldtype": "Currency"}),
			),
			exc=ShopDiscountsChanged,
			title=_("Discounts changed"),
		)


def unit_rate_after_the_offers(row: dict) -> float:
	"""What one unit of a line costs once the ERP's offers have taken theirs (the line's rate, or the list price less its discount), and never more than what was announced for it at booking."""
	qty = flt(row.get("qty") or row.get("quantity"))
	list_rate = flt(row.get("price_list_rate") or row.get("rate"))
	rate = flt(row.get("rate")) or list_rate
	percentage = flt(row.get("discount_percentage"))
	line_discount = flt(row.get("discount_amount"))
	if percentage > 0:
		net = list_rate * (100 - percentage) / 100
	elif line_discount > 0 and qty > 0:
		net = list_rate - line_discount / qty
	else:
		net = rate
	return flt(at_most(row, max(min(rate, net), 0)), 6)


def without_the_shops_rules(offers: list) -> list:
	"""The ERP's offers the till lists, less the shop's own rules: the shop prices those (`add_to_the_offers`), the ERP's engine would not apply them."""
	functions = provider()
	if not functions or "is_shop_rule" not in functions:
		return offers
	return [offer for offer in offers if not functions["is_shop_rule"](offer.name)]


def has_rules(row: dict) -> bool:
	"""Whether a line names an offer (a list, or the text ERPNext makes of it)."""
	return bool(row.get("pricing_rules")) and row.get("pricing_rules") != "[]"


def an_offer_priced(row: dict) -> bool:
	"""Whether the ERP's offers took something off this line (the answer of `apply_offers` resets a line first)."""
	return has_rules(row) or flt(row.get("discount_percentage")) > 0 or flt(row.get("discount_amount")) > 0


def add_to_the_offers(result: dict, invoice: dict) -> dict:
	"""What the shop gives on the lines the till sent, added to the answer of `apply_offers` (see the module). A till that does not ask is not answered."""
	if not (isinstance(invoice, dict) and cint(invoice.get("price_shop_discounts"))):
		return result
	functions = provider()
	if not functions or not isinstance(invoice.get("pos_profile"), str) or not invoice.get("pos_profile"):
		return result

	profile = frappe.get_cached_doc("POS Profile", invoice["pos_profile"])
	lines = result.get("items") or []
	sent = invoice.get("items") or []
	cart_items, positions = [], []
	for position, row in enumerate(lines):
		# A free item, a line the cashier priced by hand and a line with nothing to sell are not the shop's to discount.
		if row.get("is_free_item") or cint(row.get("is_rate_manually_edited")):
			continue
		qty = flt(row.get("qty") or row.get("quantity"))
		if not row.get("item_code") or qty <= 0:
			continue
		cart_items.append(
			{
				"item_code": row["item_code"],
				"qty": qty,
				"price_list_rate": flt(row.get("price_list_rate") or row.get("rate")),
				# What the offers left; with no offer on the line, what the cashier gave it by hand (the answer of the offers does not carry it).
				"rate": unit_rate_after_the_offers(
					row
					if an_offer_priced(row) or position >= len(sent)
					else {
						**row,
						**{
							key: sent[position].get(key) for key in ("discount_percentage", "discount_amount")
						},
					}
				),
			}
		)
		positions.append(position)

	customer = invoice.get("customer")
	try:
		priced = functions["price_cart"](
			{
				"company": profile.company,
				"currency": invoice.get("currency") or profile.get("currency"),
				"customer": customer,
				"walk_in": is_the_tills_customer_of_passage(customer, profile),
				"taxes_and_charges": profile.get("taxes_and_charges"),
				"codes": invoice.get("shop_codes") or [],
				"items": cart_items,
			}
		)
	except Exception as error:
		frappe.log_error(
			"The shop's discounts could not be priced at the till", f"{error!s}\n{frappe.get_traceback()}"
		)
		result["shop"] = {
			"error": _("The shop's discounts could not be calculated. The sale is priced without them."),
			"lines": [],
			"codes": [],
		}
		return result

	for line in priced.get("lines") or []:
		row = lines[positions[line["index"]]]
		row["shop_discount"] = flt(line["unit_discount"])
		row["shop_discount_rule"] = line.get("discount")
	result["shop"] = {
		"lines": [{"index": positions[line["index"]], **line} for line in priced.get("lines") or []],
		"order_discount": flt(priced.get("order_discount")),
		"apply_discount_on": priced.get("apply_discount_on"),
		"allocations": priced.get("allocations") or [],
		"codes": priced.get("codes") or [],
	}
	return result


def answer_for_a_code(code: str, customer: str | None) -> dict | None:
	"""The answer of `validate_coupon` for a code that is the shop's, None when it is not (the ERP's coupon is then read as it always was)."""
	functions = provider()
	if not functions or not functions["is_shop_code"](code):
		return None
	# The customer of passage of a till is nobody: what the shop keeps for a customer is refused to it.
	walk_in = not customer or bool(frappe.db.exists("POS Profile", {"customer": customer}))
	answer = functions["check_code"](code, None if walk_in else customer, walk_in)
	return {
		"valid": bool(answer.get("valid")),
		"message": answer.get("message"),
		"shop_code": (answer.get("code") or code or "").strip().upper(),
		"title": answer.get("title"),
	}
