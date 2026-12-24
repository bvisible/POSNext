# //// Neoffice — added file (no upstream equivalent). A customer with a discount of her own (« always 10 % » on her file) on a day the house takes something off the whole sale: the stronger of
# //// the two counts, never both, and she never pays more than everybody (decided by the product owner on 24.12.2026). ERPNext chooses between the offers of a line, and adds what comes off the
# //// whole sale to whatever the lines have: a care at 40.00 was sold 32.40 with her 10 % and « 10 % off the whole sale ».
"""Her own discount, or what the house takes off the whole sale.

Three ways to sell a cart are weighed, and the cheapest counts (hers when they cost the same):

- each line with her discount: what the house takes off the sale is for the other lines alone;
- her discount only on the lines where it is stronger than the percentage of the house;
- what everybody pays: her discount on no line.

An amount off the whole sale is one thing for all the lines: it is there only with the last. The till without the network makes the same choice (POS/src/stores/posCart.js,
applyTheOfferOfTheSale).
"""

import frappe
from frappe.utils import flt

RULE = "Pricing Rule"


class Way:
	"""One way to sell the cart: its lines, those that keep her discount, and what comes off the whole of it."""

	def __init__(self, lines, hers, sold_as):
		self.lines = lines
		self.offer, self.costs = sold_as(lines)
		self.kept = {index for index in self.costs if set(rules_of(lines[index])) & hers}
		self.off = flt(self.offer.get("discount_amount"))
		if self.off and self.kept:
			# nothing when it is an amount, which has no percentage
			others = sum(cost for index, cost in self.costs.items() if index not in self.kept)
			self.off = others * self.percentage / 100
		self.total = flt(sum(self.costs.values()) - self.off, 2)

	@property
	def percentage(self):
		return flt(self.offer.get("discount_percentage"))

	def off_the_sale(self, prices):
		"""The offer on the whole sale as the answer says it. `prices`: the rules on the whole sale that lower it, no longer named when they take nothing off."""
		if not self.kept:
			return self.offer
		return {
			**self.offer,
			"discount_amount": self.off,
			# no percentage of the whole sale any more: the amount is what counts
			"discount_percentage": 0,
			"additional_discount_percentage": 0,
			"apply_discount_on": self.offer.get("apply_discount_on") if self.off else None,
			"applied_rules": set(self.offer.get("applied_rules") or ())
			- (set() if self.off else set(prices)),
		}


def rules_of(line):
	"""The names of the offers a line of the answer holds (a list, or the text ERPNext makes of it)."""
	from erpnext.accounts.doctype.pricing_rule.utils import get_applied_pricing_rules

	rules = line.get("pricing_rules") or []
	return rules if isinstance(rules, list) else get_applied_pricing_rules(rules)


def made_to(customer, lines):
	"""The offers on these lines that lower a price for this customer alone."""
	names = {name for line in lines for name in rules_of(line)}
	if not customer or not names:
		return set()
	filters = {"name": ["in", sorted(names)], "customer": customer, "price_or_product_discount": "Price"}
	return set(frappe.get_all(RULE, filters=filters, pluck="name"))


def has_one_on_the_whole_sale(customer):
	"""Whether the house takes something off this customer's whole sales: ERPNext then counts it as one of the house's, and the sale is left as it says."""
	filters = {"apply_on": "Transaction", "customer": customer, "disable": 0, "coupon_code_based": 0}
	return bool(frappe.db.exists(RULE, filters))


def the_stronger(lines, customer, prices, everybodys, sold_as):
	"""The way this cart is sold (`Way`), None when there is nothing to choose.

	`lines`: the answer with her own discounts. `prices`: the rules on the whole sale that lower it. `everybodys()`: the lines as everybody has them, None when ERPNext cannot tell.
	`sold_as(lines)`: what comes off the whole sale with these lines, and the cost of each by its index.
	"""
	hers = made_to(customer, lines) if prices else set()
	if not hers or has_one_on_the_whole_sale(customer):
		return None

	with_hers = Way(lines, hers, sold_as)
	plain = everybodys()
	if not plain:
		return with_hers
	as_everybody = Way(plain, hers, sold_as)

	left = 1 - (with_hers.percentage or as_everybody.percentage) / 100
	weaker = {i for i in with_hers.kept if flt(as_everybody.costs[i] * left, 2) < flt(with_hers.costs[i], 2)}
	ways = [with_hers]
	if weaker and weaker != with_hers.kept:
		ways.append(Way([plain[i] if i in weaker else line for i, line in enumerate(lines)], hers, sold_as))
	return min([*ways, as_everybody], key=lambda way: way.total)
