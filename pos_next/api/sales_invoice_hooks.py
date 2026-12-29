# Copyright (c) 2025, BrainWise and contributors
# For license information, please see license.txt

"""
Sales Invoice Hooks
Event handlers for Sales Invoice document events
"""

import frappe
from frappe import _
from frappe.utils import cint

from pos_next import coupon_uses  # //// Neoffice — see the file (29.12.2026)

# //// Neoffice — upstream #449: a deadlock or a wait timeout is never swallowed (manifest, "Taken from upstream develop, 2026-12-11")
from pos_next.db_errors import reraise_if_lock_error

# //// Neoffice — the walk-in customer is nobody's account: no program, no points (21.12.2026)
from pos_next.system_records import is_walk_in_customer
from pos_next.utils import log_error_without_telemetry


def validate(doc, method=None):
	"""
	Validate hook for Sales Invoice.
	Apply tax inclusive settings based on POS Profile configuration.
	Auto-assign loyalty program to customer if enabled.
	Keep return invoices aligned with the original invoice's loyalty program.

	Args:
		doc: Sales Invoice document
		method: Hook method name (unused)
	"""
	# //// Neoffice — first: a return of a till whose returns are unticked is refused whoever saves or submits it, the
	# //// desk's API as the till (refuse_a_return_the_till_does_not_take below, maintenance#3063)
	refuse_a_return_the_till_does_not_take(doc)
	apply_tax_inclusive(doc)
	auto_assign_loyalty_program_on_invoice(doc)
	sync_return_loyalty_program(doc)
	blank_rule_tags_of_desk_copy(doc)


def blank_rule_tags_of_desk_copy(doc):
	"""A Desk copy (Amend, Duplicate) of a POS sale keeps its prices, not its rule tags.

	A submitted POS sale's paid rows carry the rules the server confirmed (Ruling 137)
	next to ``ignore_pricing_rule=1``. ``frappe.copy_doc`` copies both, and on the
	copy's next save ERPNext's ``get_pricing_rule_for_item`` takes its
	ignore-pricing-rule branch for a stored row that lists rules and removes the
	discount (N-1). So on the copy's first save (insert: that branch needs a stored
	doc) the paid rows' tags are blanked, as pos_next saves its own drafts.

	Only for a POS invoice inserted outside the pos_next API (Ruling 140): pos_next's
	own saves (``flags.pos_next_api``) keep their tags, which its checks read. Free
	rows keep their gift rule. A return is ERPNext's (its mapping clears the tags).
	"""
	if doc.doctype != "Sales Invoice" or not (doc.flags.in_insert or doc.is_new()):
		return
	if doc.flags.pos_next_api or not cint(doc.get("is_pos")) or not cint(doc.get("ignore_pricing_rule")):
		return
	if cint(doc.get("is_return")):
		return
	for row in doc.get("items") or []:
		if row.get("pricing_rules") and not cint(row.get("is_free_item")):
			row.pricing_rules = ""


def refuse_a_return_the_till_does_not_take(doc):
	"""//// Neoffice — « Returns are allowed » (POS Settings.allow_return) unticked: a return of that till is refused, its
	draft as its validation, by the till's methods and by the desk's API alike (frappe.client.insert, then submit, took one
	at a till that allowed none: the tester's pass of 01.12.2026, bvisible/neoffice-maintenance#3063). A return made outside
	a till (no POS Profile) is as it was, and so is the credit note ERPNext consolidates from a till's own returns."""
	if not cint(doc.get("is_return")) or not doc.get("pos_profile") or cint(doc.get("is_consolidated")):
		return
	from pos_next.api.invoices import _refuse_a_return_the_till_does_not_take

	_refuse_a_return_the_till_does_not_take(doc.pos_profile)


def apply_tax_inclusive(doc):
	"""
	Mark taxes as inclusive based on POS Profile setting.

	This function reads the tax_inclusive setting from POS Settings
	and applies it to all taxes in the invoice (except Actual charge type).

	Args:
		doc: Sales Invoice document
	"""
	if not doc.pos_profile:
		return
	# A return keeps its original's taxes as they were (Ruling 147)
	if doc.get("is_return") and doc.get("return_against"):
		return

	try:
		# Get POS Settings for this profile
		pos_settings = frappe.db.get_value(
			"POS Settings", {"pos_profile": doc.pos_profile}, ["tax_inclusive"], as_dict=True
		)
		tax_inclusive = pos_settings.get("tax_inclusive", 0) if pos_settings else 0
	except Exception:
		tax_inclusive = 0

	has_changes = False
	for tax in doc.get("taxes", []):
		# Skip Actual charge type - these can't be inclusive
		if tax.charge_type == "Actual":
			if tax.included_in_print_rate:
				tax.included_in_print_rate = 0
				has_changes = True
			continue

		# Apply tax inclusive setting
		if tax_inclusive and not tax.included_in_print_rate:
			tax.included_in_print_rate = 1
			has_changes = True
		elif not tax_inclusive and tax.included_in_print_rate:
			tax.included_in_print_rate = 0
			has_changes = True

	# Recalculate if we made changes
	if has_changes:
		doc.calculate_taxes_and_totals()


# //// Neoffice — `is_walk_in_customer` stood here (21.12.2026): it lives in pos_next/system_records.py, which the doors of the till read too (26.12.2026)
def auto_assign_loyalty_program_on_invoice(doc):
	"""
	Auto-assign loyalty program to customer if loyalty is enabled in POS Settings
	but customer doesn't have a loyalty program yet.

	This ensures customers created before loyalty was enabled can still earn points.
	The invoice itself must also carry loyalty_program — ERPNext's on_submit
	checks the invoice field, not the customer.

	Args:
		doc: Sales Invoice document
	"""
	if doc.get("is_return"):
		return

	if not doc.is_pos or not doc.pos_profile or not doc.customer:
		return

	from pos_next.integrations.registry import is_external_loyalty_mode

	if is_external_loyalty_mode(doc.pos_profile):
		return

	# //// Neoffice — the walk-in customer of the till is never enrolled, and its sale carries no program: this hook
	# //// enrolled it on its first sale, and every anonymous sale after that earned points on one account (asked 20.12.2026).
	if is_walk_in_customer(doc.customer):
		doc.loyalty_program = None
		return

	# Check if customer already has a loyalty program
	customer_loyalty = frappe.db.get_value("Customer", doc.customer, "loyalty_program")
	if customer_loyalty:
		if not doc.loyalty_program:
			doc.loyalty_program = customer_loyalty
		return

	# Get POS Settings
	pos_settings = frappe.db.get_value(
		"POS Settings",
		{"pos_profile": doc.pos_profile},
		["enable_loyalty_program", "default_loyalty_program"],
		as_dict=True,
	)

	if not pos_settings:
		return

	if not cint(pos_settings.get("enable_loyalty_program")):
		return

	loyalty_program = pos_settings.get("default_loyalty_program")
	if not loyalty_program:
		return

	# Assign loyalty program to customer and this invoice
	frappe.db.set_value("Customer", doc.customer, "loyalty_program", loyalty_program, update_modified=False)
	if not doc.loyalty_program:
		doc.loyalty_program = loyalty_program


def sync_return_loyalty_program(doc):
	"""Keep credit notes on the original invoice's loyalty program.

	Sales Invoice.loyalty_program is no_copy and fetch_from customer.loyalty_program.
	If the customer was enrolled after the original invoice was submitted, the
	credit note would pick up that program and ERPNext would recalculate loyalty
	on an original invoice whose loyalty_program is empty — raising
	DoesNotExistError: Loyalty Program None not found.
	"""
	if not doc.get("is_return") or not doc.get("return_against"):
		return

	original_program = frappe.db.get_value("Sales Invoice", doc.return_against, "loyalty_program")
	doc.loyalty_program = original_program or None


USAGE_LOG_TITLE = "One-time offer usage"


# //// Neoffice — removed check_one_time_offers (upstream develop 74d22c81), a before_submit gate that refuses a sale whose customer has used a one-time offer meanwhile: see the hook's
# //// comment in hooks.py. The use is recorded below, never refused once the money is in the drawer.
def record_one_time_offer_usage(doc, method=None):
	"""Record redemption of one-time-per-customer Pricing Rules on submit.

	The applied one-time rules are read from ``pos_applied_one_time_rules`` (a
	JSON list stamped by update_invoice before item.pricing_rules is cleared —
	the cleared field can't be read back here). Inserts a
	``One Time Customer Offer Usage`` row per (customer, rule); the doctype's
	composite name ({customer}:{pricing_rule}) makes a duplicate insert raise
	DuplicateEntryError, so it stays idempotent and race-safe.
	"""
	from pos_next.optional_apps import promotions_installed

	if promotions_installed():
		return

	import json

	if doc.get("is_return") or not doc.get("customer"):
		return

	raw = doc.get("pos_applied_one_time_rules")
	if not raw:
		return
	try:
		rule_names = json.loads(raw)
	except (ValueError, TypeError):
		return
	if not rule_names:
		return

	from frappe.utils import now

	for rule in rule_names:
		try:
			frappe.get_doc(
				{
					"doctype": "One Time Customer Offer Usage",
					"customer": doc.customer,
					"pricing_rule": rule,
					"sales_invoice": doc.name,
					"redemption_date": now(),
				}
			).insert(ignore_permissions=True, ignore_if_duplicate=True)
		except frappe.DuplicateEntryError:
			# Customer already recorded for this rule — one-time guard intact.
			pass
		except frappe.QueryTimeoutError:
			# Another sale holds the key: never fail this submit over the record (Ruling 113).
			log_error_without_telemetry(
				USAGE_LOG_TITLE,
				f"Invoice {doc.name}: usage of {rule} by {doc.customer} not recorded (lock wait timeout)",
			)


def release_one_time_offer_usage(doc, method=None):
	"""Release one-time redemptions on cancel so the customer can redeem again."""
	from pos_next.optional_apps import promotions_installed

	if promotions_installed():
		return

	frappe.db.delete("One Time Customer Offer Usage", {"sales_invoice": doc.name})


# //// Neoffice — added (no upstream equivalent), 28.12.2026. The till keeps the draft of each cart in a row of its sync table, and upstream leaves the row
# //// behind when the draft is deleted. Frappe gives a deleted last number to the next invoice, so the old row then named somebody else's sale: that draft could
# //// not be deleted any more (an appointment paid without the network stayed « to collect », its draft beside its sale), and the old cart, asked again, was
# //// given it as its own. Remove once upstream clears the row itself.
def forget_a_deleted_draft(doc, method=None):
	"""`Sales Invoice.on_trash`, before Frappe looks for links: no cart names a draft that goes. The row of a booked sale is left as it is."""
	if cint(doc.docstatus) != 0:
		return
	# Read first, written by name: an update that looks for its rows would lock the whole table under the other tills
	for row in frappe.get_all("Offline Invoice Sync", filters={"sales_invoice": doc.name}, pluck="name"):
		frappe.db.set_value("Offline Invoice Sync", row, "sales_invoice", "", update_modified=False)


def before_cancel(doc, method=None):
	"""
	Before Cancel hook for Sales Invoice.
	Cancel any credit redemption journal entries.

	Args:
		doc: Sales Invoice document
		method: Hook method name (unused)
	"""
	try:
		# //// Neoffice — the internal function: the endpoint now checks the caller's right to cancel.
		from pos_next.api.credit_sales import _cancel_credit_journal_entries

		_cancel_credit_journal_entries(doc.name)
	except Exception as e:
		frappe.log_error(
			title="Credit Sale JE Cancellation Error",
			message=f"Invoice: {doc.name}, Error: {e!s}\n{frappe.get_traceback()}",
		)
		# Don't block invoice cancellation if JE cancellation fails
		frappe.msgprint(
			_("Warning: Some credit journal entries may not have been cancelled. Please check manually."),
			alert=True,
			indicator="orange",
		)


# //// use native ERPNext coupon_code field on Sales Invoice — 9bc096d


# //// Neoffice — no upstream equivalent: ERPNext validates coupon_code on Sales Order but not on
# //// Sales Invoice, and this till issues invoices directly. Upstream policed its own POS Coupon
# //// doctype instead, which the ERP ignored, so an expired or over-used coupon still passed at
# //// the till. This calls ERPNext's own validate_coupon_code so both agree (9bc096de, 2026-02-05
# //// "use native ERPNext coupon_code field on Sales Invoice").
def resolve_coupon_document_name(code):
	"""Return the Coupon Code DOCUMENT NAME for a coupon code, or the code unchanged.

	//// Neoffice — added. `coupon_code` on Sales Invoice and POS Invoice is a Link to
	//// Coupon Code, so it holds the document NAME. The POS posts what the cashier
	//// typed or scanned, which is the code — a different string as soon as the coupon
	//// is not named after its own code. Every gift card the webshop issues is in that
	//// case: name "Carte cadeau CHF 100.00 - <someone> - YMI2-RYUC-DGM3" for code
	//// "YMI2-RYUC-DGM3". The sale then died at submit on LinkValidationError, with the
	//// basket already shown as fully paid.
	////
	//// This is NOT a document hook on purpose: frappe runs `_validate_links()` BEFORE
	//// `run_before_save_methods()` (frappe/model/document.py:315 then :323), so no
	//// `before_validate` or `validate` hook can ever repair a Link in time. It has to
	//// happen on the payload, before the document is built (2026-09-22, found by
	//// running the till in Chrome).

	An unknown code is returned unchanged, deliberately: blanking it would turn a
	typo into a sale quietly recorded with no coupon at all.
	"""
	code = (code or "").strip()
	if not code:
		return code
	# Already a document name — the common case for POS-issued cards.
	if frappe.db.exists("Coupon Code", code):
		return code
	return frappe.db.get_value("Coupon Code", {"coupon_code": code}, "name") or code


def uses_the_coupon_up(doc):
	"""//// Neoffice — added. Whether this invoice takes one use of its coupon, by this app's count.

	On ERPNext 15 the coupon is written by the till alone, and each invoice that has one uses it. ERPNext 16 has its own field
	and its own rule: a return, an adjustment, or an invoice whose order has already used the coupon takes no other use. Its
	rule is asked there. Where another class than ours is in force, ERPNext counts by itself and nothing is left to count."""
	from erpnext.accounts.doctype.sales_invoice.sales_invoice import SalesInvoice

	rule = getattr(SalesInvoice, "counts_coupon_use", None)
	if not rule or not isinstance(doc, SalesInvoice):
		return True
	return not doc.counts_coupon_use() and bool(rule(doc))


def validate_coupon_on_invoice(doc, method=None):
	"""
	Validate coupon code on Sales Invoice (like Sales Order does).
	This enables native ERPNext coupon validation for Sales Invoice.

	Args:
		doc: Sales Invoice document
		method: Hook method name (unused)
	"""
	# //// Neoffice — see uses_the_coupon_up: the return of a sale whose coupon is spent is not refused for it
	if not doc.coupon_code or not uses_the_coupon_up(doc):
		return
	# //// Neoffice — a sale made without the network has happened, whatever became of its coupon since (pos_next/coupon_uses.py, 29.12.2026)
	if doc.flags.pos_offline_sync:
		return

	try:
		from erpnext.accounts.doctype.pricing_rule.utils import validate_coupon_code

		validate_coupon_code(doc.coupon_code)
	except Exception as e:
		frappe.log_error(
			"Coupon Validation Error", f"Invoice: {doc.name}, Coupon: {doc.coupon_code}, Error: {str(e)}"
		)
		raise


def update_coupon_usage_on_submit(doc, method=None):
	"""
	Increment coupon usage counter on submit.
	This mirrors the behavior in Sales Order for ERPNext coupon tracking.

	Args:
		doc: Sales Invoice document
		method: Hook method name (unused)
	"""
	# //// Neoffice — the return of a whole sale gives its coupon back (pos_next/coupon_uses.py, 29.12.2026)
	if doc.get("is_return"):
		return coupon_uses.settle_a_return(doc)
	# //// Neoffice — see uses_the_coupon_up
	if not doc.coupon_code or not uses_the_coupon_up(doc):
		return

	# //// Neoffice — the cap holds under the row's lock (maintenance#2296). Two tills passed ERPNext's check
	# //// at the same moment, and the second one's refusal was swallowed below: a single-use coupon served
	# //// twice. A coupon with no maximum (0) was refused there on every use, which is what the swallow hid:
	# //// it is counted here instead. A sale made offline has already happened, so it is never refused: it is
	# //// counted beyond the maximum, and says so (pos_next/coupon_uses.py, 29.12.2026). Gift
	# //// cards follow their balance (gift_cards.process_gift_card_on_submit), not this count.
	from pos_next.api.gift_cards import is_gift_card

	coupon = frappe.db.get_value(
		"Coupon Code",
		doc.coupon_code,
		["name", "coupon_type", "pos_next_gift_card", "maximum_use", "used", "customer"],  # //// Neoffice — what is said of an offline sale
		as_dict=True,
		for_update=True,
	)
	if coupon and not is_gift_card(coupon):
		# //// Neoffice — booked at the price the customer paid, counted beyond the maximum, and told (29.12.2026)
		if doc.flags.pos_offline_sync:
			coupon_uses.say_what_is_wrong(doc, coupon)
		elif cint(coupon.maximum_use) and cint(coupon.used) >= cint(coupon.maximum_use):
			frappe.throw(_("Sorry, this coupon code is no longer valid"))
		# //// Neoffice — an offline sale too: what serves beyond the maximum is counted (29.12.2026)
		frappe.db.set_value("Coupon Code", doc.coupon_code, "used", cint(coupon.used) + 1)
		return

	# //// Neoffice — a gift card with no maximum has no use to count: ERPNext refused it ("allowed quantity is
	# //// exhausted") and every gift card sale wrote an Error Log (maintenance#3201).
	if coupon and not cint(coupon.maximum_use):
		return

	try:
		from erpnext.accounts.doctype.pricing_rule.utils import update_coupon_code_count

		update_coupon_code_count(doc.coupon_code, "used")
	except Exception as e:
		# //// Neoffice — a lock error (deadlock, wait timeout) is never swallowed here: InnoDB has rolled the whole sale back (see db_errors.py).
		reraise_if_lock_error(e)
		frappe.log_error(
			"Coupon Usage Update Error",
			f"Invoice: {doc.name}, Coupon: {doc.coupon_code}, Action: used, Error: {str(e)}",
		)
		# Don't block invoice submission if coupon update fails


def update_coupon_usage_on_cancel(doc, method=None):
	"""
	Decrement coupon usage counter on cancel.
	This mirrors the behavior in Sales Order for ERPNext coupon tracking.

	Args:
		doc: Sales Invoice document
		method: Hook method name (unused)
	"""
	# //// Neoffice — see update_coupon_usage_on_submit
	if doc.get("is_return"):
		return coupon_uses.settle_a_return(doc, cancelled=True)
	# //// Neoffice — see uses_the_coupon_up
	if not doc.coupon_code or not uses_the_coupon_up(doc):
		return

	try:
		from erpnext.accounts.doctype.pricing_rule.utils import update_coupon_code_count

		update_coupon_code_count(doc.coupon_code, "cancelled")
	except Exception as e:
		frappe.log_error(
			"Coupon Usage Update Error",
			f"Invoice: {doc.name}, Coupon: {doc.coupon_code}, Action: cancelled, Error: {str(e)}",
		)
