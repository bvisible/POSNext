# //// Neoffice — added file (no upstream equivalent).
"""The points of a sale turned into wallet balance are taken off the customer's points (25.12.2026, neoffice-maintenance#374).

ERPNext writes the points a sale earns in the loyalty register, and upstream credits the wallet of their value without touching that register: the
same points paid twice, by the wallet and as points. The « Loyalty Credit » of a sale now takes its points: a row that spends them, as ERPNext
writes one for a sale paid with points. It lives and dies with the credit (WalletTransaction.on_submit, on_cancel), and follows the sale when a
return rewrites what the sale earned (overrides/sales_invoice.py).

Only the points of that sale: those the customer had before stay points. A sale without such a credit, at a till that takes no wallet for one,
reads and writes what ERPNext does. To give up when upstream takes the points itself (develop does not, 25.12.2026).
"""

import frappe


def are_in_a_wallet(sale):
	"""Whether a wallet holds the value of the points this sale earned."""
	return bool(
		frappe.db.exists(
			"Wallet Transaction",
			{
				"reference_doctype": "Sales Invoice",
				"reference_name": sale,
				"transaction_type": "Loyalty Credit",
				"docstatus": 1,
			},
		)
	)


def take(sale):
	"""Spend the points this sale earned."""
	for earned in _earned(sale):
		left = earned.loyalty_points + sum(
			frappe.get_all("Loyalty Point Entry", {"redeem_against": earned.name}, pluck="loyalty_points")
		)
		if left <= 0:
			continue
		spent = frappe.get_doc(
			{
				"doctype": "Loyalty Point Entry",
				**earned,
				"name": None,
				"redeem_against": earned.name,
				"loyalty_points": -left,
				# Not a purchase: the tier of the customer counts what they bought
				"purchase_amount": 0,
			}
		)
		spent.flags.ignore_permissions = True
		spent.insert()


def give_back(sale):
	"""The points of this sale are points again."""
	for earned in _earned(sale):
		frappe.db.delete("Loyalty Point Entry", {"invoice": sale, "redeem_against": earned.name})


def _earned(sale):
	return frappe.get_all(
		"Loyalty Point Entry",
		{
			"invoice_type": "Sales Invoice",
			"invoice": sale,
			"loyalty_points": [">", 0],
			"redeem_against": ["is", "not set"],
		},
		[
			"name",
			"company",
			"customer",
			"loyalty_program",
			"loyalty_program_tier",
			"invoice_type",
			"invoice",
			"loyalty_points",
			"posting_date",
			"expiry_date",
		],
	)
