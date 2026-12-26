# //// Neoffice — added file (no upstream equivalent).
"""The records the site works with itself are not changed from a till (asked on 26.12.2026).

The customer a till sells to when nobody gives a name (« Passage ») is on every anonymous sale: renamed from a cart to keep the tab of one
guest, it renamed the tickets of the whole house. An article the site keeps for itself (the tips, the default article) is on lines nobody
typed. neoffice_theme flags both « used by the system » and locks them in the ERP (`neoffice_theme/system_objects.py`); a till holds the
rule by itself, for it can be updated before the theme. Whoever asks is refused, the manager of the till included: a new customer, a new
article can always be made.
"""

import frappe
from frappe import _

# What says that an article is the site's own, where the site has the field (neoffice_theme adds both)
ITEM_FLAGS = ("used_by_system", "is_internal_item")


def is_walk_in_customer(customer):
	"""Whether a customer is the walk-in one (« Passage »): the one the site flags, or, on a site without the flag, the default customer of a till.
	Either way it is nobody's account: it earns no points (21.12.2026), and a till does not change it."""
	if not customer:
		return False
	if frappe.get_meta("Customer").has_field("used_by_system") and frappe.db.get_value(
		"Customer", customer, "used_by_system"
	):
		return True
	return bool(frappe.db.exists("POS Profile", {"customer": customer}))


def customers_of_the_tills() -> set:
	"""The walk-in customer of each till, by name: a site whose theme has not flagged them yet knows them so."""
	return set(frappe.get_all("POS Profile", {"customer": ["is", "set"]}, pluck="customer"))


def refuse_a_change_of_the_customer(customer):
	"""Refuse to change the walk-in customer of a till, or one the site flags."""
	if is_walk_in_customer(customer):
		frappe.throw(
			_(
				"This customer is used by the till itself: it cannot be changed here. Create a new customer instead."
			)
		)


def _item_flags() -> list:
	meta = frappe.get_meta("Item")
	return [field for field in ITEM_FLAGS if meta.has_field(field)]


def of_the_shop() -> dict:
	"""The filters that leave out the articles the site keeps for itself."""
	return {field: ["!=", 1] for field in _item_flags()}


def refuse_a_change_of_the_article(item):
	"""Refuse to change an article the site keeps for itself (its document, which has no value where the site has no such field)."""
	if 1 in [item.get(field) for field in ITEM_FLAGS]:
		frappe.throw(_("This article is used by the system: it cannot be changed from the till."))
